import dotenv from "dotenv";
dotenv.config();
import "./assets/configs/dayjs/dayjs.config";

import express, { Request, Response, NextFunction } from "express";
import cors from "cors";
import http from "http";
import path from "path";

import { connectDB, sequelize } from "./assets/configs/connect/database.connect";
import authenticate from "./middlewares/authMiddleware";
import { blockReadOnlyRole } from "./middlewares/permissionMiddleware";
import { normalizeUnicodeMiddleware } from "./middlewares/normalizeUnicodeMiddleware";
import { requestDeadline } from "./middlewares/requestDeadlineMiddleware";
import {
  getEventLoopStats,
  overloadGuard,
  stopEventLoopMonitor,
} from "./middlewares/eventLoopMonitor";

//routes
import {
  authRoutes,
  adminRoutes,
  customerRoutes,
  orderRoutes,
  productRoutes,
  planningRoutes,
  usersRoutes,
  manufactureRoutes,
  reportRoutes,
  employeeRoutes,
  warehouseRoutes,
  qcRoutes,
  deliveryRoutes,
  badgeRoutes,
  systemRoutes,
  meilisearchRoutes,
  syntheticRoutes,
  scrapRoutes,
  notificationRoutes,
  debtManagementRoutes,
} from "./routes/index";

import "./models/index";

import { initSocket } from "./utils/socket/socket";
import { AppError } from "./utils/appError";
import {
  buildProcessCrashAlertMessage,
  buildServerErrorAlertMessage,
  sendTelegramAlertError,
} from "./utils/telegram/telegramSendAlert";

//cron job
import { stopCronJobs } from "./utils/cronJob/cronjob";
import { closeInspectionWorker } from "./assets/configs/queue/inspection.worker";
import { closeInspectionQueue } from "./assets/configs/queue/inspection.queue";
import { closeMeiliSyncWorker } from "./assets/configs/queue/meiliSync.worker";
import { closeMeiliSyncQueue } from "./assets/configs/queue/meiliSync.queue";
import { closeRedisConnections } from "./assets/configs/connect/redis.connect";
import { startOutboxRelay, stopOutboxRelay } from "./utils/helper/outboxRelay";

import { connectMeilisearch } from "./assets/configs/connect/meilisearch.connect";
import { setupMeilisearch } from "./assets/configs/meilisearch/configs";

const isPrimaryInstance =
  process.env.NODE_APP_INSTANCE === undefined || process.env.NODE_APP_INSTANCE === "0";

const app = express();

const server = http.createServer(app);
const io = initSocket(server);

// Gắn io vào req
app.use((req: Request, res: Response, next: NextFunction) => {
  req.io = io;
  next();
});

app.use(
  cors({
    origin: [
      "http://localhost:5000", //FE DEV
      "http://192.168.1.150:5000", //domain name when running on internal server
    ],
    credentials: true,
  }),
);
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(normalizeUnicodeMiddleware);
//test: curl -I http://localhost:5000/updates/dongtam.exe
app.use("/updates", express.static(path.join(process.cwd(), "updates")));

// Route nội bộ theo dõi Event Loop (đặt TRƯỚC overloadGuard để luôn đọc được lúc server đang lag)
app.get("/internal/metrics", (req: Request, res: Response) => {
  return res.status(200).json({
    pid: process.pid,
    instance: process.env.NODE_APP_INSTANCE ?? "0",
    ...getEventLoopStats(),
  });
});

// Bảo vệ Event Loop quá tải (503) & giới hạn deadline tổng cho HTTP request (504)
app.use(overloadGuard);
app.use(requestDeadline);

// const pathApp = path.join(process.cwd(), "updates");
// console.log("Static files served from:", pathApp);

// app.use("/updates", express.static(pathApp));

// ========================
//        ROUTES
// ========================
app.use("/auth", authRoutes);

//sau khi đi qua authenticate thì mới vào được các route dưới đây
app.use(authenticate);
app.use(blockReadOnlyRole);
app.use("/api/admin", adminRoutes);
app.use("/api/synthetic", syntheticRoutes);
app.use("/api/customer", customerRoutes);
app.use("/api/order", orderRoutes);
app.use("/api/product", productRoutes);
app.use("/api/planning", planningRoutes);
app.use("/api/user", usersRoutes);
app.use("/api/manufacture", manufactureRoutes);
app.use("/api/report", reportRoutes);
app.use("/api/employee", employeeRoutes);
app.use("/api/warehouse", warehouseRoutes);
app.use("/api/qc", qcRoutes);
app.use("/api/delivery", deliveryRoutes);
app.use("/api/scrapReports", scrapRoutes);
app.use("/api/debts", debtManagementRoutes);

app.use("/api/badge", badgeRoutes);
app.use("/api/system", systemRoutes);
app.use("/api/notification", notificationRoutes);
app.use("/api/meilisearch", meilisearchRoutes);

//xóa index cho các bảng sau nếu dùng alter: true quá nhiều
//users, delivery_plans, outbound_histories
sequelize
  // .sync({ alter: true })
  .sync()
  .then(() => {
    console.log("✅ Database & tables synchronized");
    startOutboxRelay();
  })
  .catch((err) => console.error("❌ Error syncing database:", err));

app.use((err: any, req: Request, res: Response, next: NextFunction) => {
  const rootErrorName = err?.cause?.name ?? err?.name;
  if (res.headersSent || req.abortSignal?.aborted || rootErrorName === "ClientDisconnectedError") {
    return;
  }

  if (rootErrorName === "RequestDeadlineError") {
    return res.status(504).json({
      message: "Yêu cầu xử lý quá thời gian cho phép, vui lòng thử lại.",
      errorCode: "REQUEST_TIMEOUT",
    });
  }

  // Lỗi nghiệp vụ (client gây ra)
  if (err instanceof AppError && err.isOperational) {
    if (process.env.NODE_ENV !== "production") {
      console.warn(
        `[${err.statusCode}] ${req.method} ${req.originalUrl} -> ${err.errorCode ?? err.status}: ${err.message}`,
      );
    }
    return res.status(err.statusCode).json({
      message: err.message,
      errorCode: err.errorCode,
    });
  }

  const alertMessage = buildServerErrorAlertMessage(err, req);
  sendTelegramAlertError(alertMessage).catch(console.error);

  // Lỗi server thật (bug, DB lỗi, runtime crash)
  console.error("🔥 SERVER ERROR:", {
    message: err.message,
    cause: err.cause ?? null,
    stack: err.cause instanceof Error ? err.cause.stack : err.stack,
    path: req.originalUrl,
  });

  return res.status(500).json({
    message: "Internal server error",
    errorCode: "SERVER_ERROR",
  });
});

process.on("unhandledRejection", (reason) => {
  console.error("🔥 UNHANDLED REJECTION:", reason);
  const alertMessage = buildProcessCrashAlertMessage("unhandledRejection", reason);
  sendTelegramAlertError(alertMessage).catch(console.error);
});

process.on("uncaughtException", async (error) => {
  console.error("💀 UNCAUGHT EXCEPTION:", error);
  const alertMessage = buildProcessCrashAlertMessage("uncaughtException", error);
  await sendTelegramAlertError(alertMessage).catch(console.error);
  process.exit(1);
});

server.listen({ port: Number(process.env.PORT) || 5000, host: "0.0.0.0" }, async (err?: Error) => {
  if (err) console.error(err);

  await connectDB();

  // Meilisearch: không chặn/crash boot nếu LAN rớt; chỉ instance 0 chạy setupMeilisearch()
  const meiliConnected = await connectMeilisearch();
  if (meiliConnected && isPrimaryInstance) {
    try {
      await setupMeilisearch();
    } catch (meiliErr) {
      console.warn("⚠️ Không thể cập nhật settings Meilisearch lúc khởi động:", meiliErr);
    }
  }
});

let isShuttingDown = false;
const gracefulShutdown = async (signal: string) => {
  if (isShuttingDown) return;
  isShuttingDown = true;
  console.log(`\n🛑 [${signal}] Đang thực hiện Graceful Shutdown (PID: ${process.pid})...`);

  const forceExitTimer = setTimeout(() => {
    console.error("⚠️ Graceful Shutdown vượt quá 7s, buộc thoát tiến trình.");
    process.exit(1);
  }, 7000);
  forceExitTimer.unref();

  try {
    stopCronJobs();
    await stopOutboxRelay();
    stopEventLoopMonitor();

    // Ngắt Socket.IO đang kết nối và đóng các HTTP Keep-Alive rảnh (có timeout bảo vệ 2.5s)
    io.disconnectSockets(true);
    let ioCloseTimer: NodeJS.Timeout | undefined;
    try {
      await Promise.race([
        new Promise<void>((resolve) => {
          io.close(() => resolve());
          server.closeIdleConnections?.();
        }),
        new Promise<void>((resolve) => {
          ioCloseTimer = setTimeout(resolve, 2500);
          ioCloseTimer.unref();
        }),
      ]);
    } finally {
      if (ioCloseTimer) clearTimeout(ioCloseTimer);
    }
    server.closeIdleConnections?.();
    if (server.listening) {
      let srvCloseTimer: NodeJS.Timeout | undefined;
      try {
        await Promise.race([
          new Promise<void>((resolve) => {
            server.close(() => resolve());
            server.closeIdleConnections?.();
          }),
          new Promise<void>((resolve) => {
            srvCloseTimer = setTimeout(resolve, 1500);
            srvCloseTimer.unref();
          }),
        ]);
      } finally {
        if (srvCloseTimer) clearTimeout(srvCloseTimer);
      }
    }

    await Promise.allSettled([
      closeInspectionWorker(),
      closeInspectionQueue(),
      closeMeiliSyncWorker(),
      closeMeiliSyncQueue(),
    ]);
    await closeRedisConnections();
    await sequelize.close();

    clearTimeout(forceExitTimer);
    console.log(`✅ Graceful Shutdown hoàn tất (PID: ${process.pid}).`);
    process.exit(0);
  } catch (err) {
    clearTimeout(forceExitTimer);
    console.error("❌ Lỗi trong quá trình Graceful Shutdown:", err);
    process.exit(1);
  }
};

process.on("SIGINT", () => void gracefulShutdown("SIGINT"));
process.on("SIGTERM", () => void gracefulShutdown("SIGTERM"));
process.on("message", (msg) => {
  if (msg === "shutdown") {
    void gracefulShutdown("PM2_SHUTDOWN");
  }
});
