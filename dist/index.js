"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const dotenv_1 = __importDefault(require("dotenv"));
dotenv_1.default.config();
require("./assets/configs/dayjs/dayjs.config");
const express_1 = __importDefault(require("express"));
const cors_1 = __importDefault(require("cors"));
const http_1 = __importDefault(require("http"));
const path_1 = __importDefault(require("path"));
const database_connect_1 = require("./assets/configs/connect/database.connect");
const authMiddleware_1 = __importDefault(require("./middlewares/authMiddleware"));
const permissionMiddleware_1 = require("./middlewares/permissionMiddleware");
const normalizeUnicodeMiddleware_1 = require("./middlewares/normalizeUnicodeMiddleware");
const requestDeadlineMiddleware_1 = require("./middlewares/requestDeadlineMiddleware");
const eventLoopMonitor_1 = require("./middlewares/eventLoopMonitor");
//routes
const index_1 = require("./routes/index");
require("./models/index");
const socket_1 = require("./utils/socket/socket");
const appError_1 = require("./utils/appError");
const telegramSendAlert_1 = require("./utils/telegram/telegramSendAlert");
//cron job
const cronjob_1 = require("./utils/cronJob/cronjob");
const inspection_worker_1 = require("./assets/configs/queue/inspection.worker");
const inspection_queue_1 = require("./assets/configs/queue/inspection.queue");
const meiliSync_worker_1 = require("./assets/configs/queue/meiliSync.worker");
const meiliSync_queue_1 = require("./assets/configs/queue/meiliSync.queue");
const redis_connect_1 = require("./assets/configs/connect/redis.connect");
const outboxRelay_1 = require("./utils/helper/outboxRelay");
const meilisearch_connect_1 = require("./assets/configs/connect/meilisearch.connect");
const configs_1 = require("./assets/configs/meilisearch/configs");
const isPrimaryInstance = process.env.NODE_APP_INSTANCE === undefined || process.env.NODE_APP_INSTANCE === "0";
const app = (0, express_1.default)();
const server = http_1.default.createServer(app);
const io = (0, socket_1.initSocket)(server);
// Gắn io vào req
app.use((req, res, next) => {
    req.io = io;
    next();
});
app.use((0, cors_1.default)({
    origin: [
        "http://localhost:5000", //FE DEV
        "http://192.168.1.150:5000", //domain name when running on internal server
    ],
    credentials: true,
}));
app.use(express_1.default.json());
app.use(express_1.default.urlencoded({ extended: true }));
app.use(normalizeUnicodeMiddleware_1.normalizeUnicodeMiddleware);
//test: curl -I http://localhost:5000/updates/dongtam.exe
app.use("/updates", express_1.default.static(path_1.default.join(process.cwd(), "updates")));
// Route nội bộ theo dõi Event Loop (đặt TRƯỚC overloadGuard để luôn đọc được lúc server đang lag)
app.get("/internal/metrics", (req, res) => {
    return res.status(200).json({
        pid: process.pid,
        instance: process.env.NODE_APP_INSTANCE ?? "0",
        ...(0, eventLoopMonitor_1.getEventLoopStats)(),
    });
});
// Bảo vệ Event Loop quá tải (503) & giới hạn deadline tổng cho HTTP request (504)
app.use(eventLoopMonitor_1.overloadGuard);
app.use(requestDeadlineMiddleware_1.requestDeadline);
// const pathApp = path.join(process.cwd(), "updates");
// console.log("Static files served from:", pathApp);
// app.use("/updates", express.static(pathApp));
// ========================
//        ROUTES
// ========================
app.use("/auth", index_1.authRoutes);
//sau khi đi qua authenticate thì mới vào được các route dưới đây
app.use(authMiddleware_1.default);
app.use(permissionMiddleware_1.blockReadOnlyRole);
app.use("/api/admin", index_1.adminRoutes);
app.use("/api/synthetic", index_1.syntheticRoutes);
app.use("/api/customer", index_1.customerRoutes);
app.use("/api/order", index_1.orderRoutes);
app.use("/api/product", index_1.productRoutes);
app.use("/api/planning", index_1.planningRoutes);
app.use("/api/user", index_1.usersRoutes);
app.use("/api/manufacture", index_1.manufactureRoutes);
app.use("/api/report", index_1.reportRoutes);
app.use("/api/employee", index_1.employeeRoutes);
app.use("/api/warehouse", index_1.warehouseRoutes);
app.use("/api/qc", index_1.qcRoutes);
app.use("/api/delivery", index_1.deliveryRoutes);
app.use("/api/scrapReports", index_1.scrapRoutes);
app.use("/api/debts", index_1.debtManagementRoutes);
app.use("/api/badge", index_1.badgeRoutes);
app.use("/api/system", index_1.systemRoutes);
app.use("/api/notification", index_1.notificationRoutes);
app.use("/api/meilisearch", index_1.meilisearchRoutes);
//xóa index cho các bảng sau nếu dùng alter: true quá nhiều
//users, delivery_plans, outbound_histories
database_connect_1.sequelize
    // .sync({ alter: true })
    .sync()
    .then(() => {
    console.log("✅ Database & tables synchronized");
    (0, outboxRelay_1.startOutboxRelay)();
})
    .catch((err) => console.error("❌ Error syncing database:", err));
app.use((err, req, res, next) => {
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
    if (err instanceof appError_1.AppError && err.isOperational) {
        if (process.env.NODE_ENV !== "production") {
            console.warn(`[${err.statusCode}] ${req.method} ${req.originalUrl} -> ${err.errorCode ?? err.status}: ${err.message}`);
        }
        return res.status(err.statusCode).json({
            message: err.message,
            errorCode: err.errorCode,
        });
    }
    const alertMessage = (0, telegramSendAlert_1.buildServerErrorAlertMessage)(err, req);
    (0, telegramSendAlert_1.sendTelegramAlertError)(alertMessage).catch(console.error);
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
    const alertMessage = (0, telegramSendAlert_1.buildProcessCrashAlertMessage)("unhandledRejection", reason);
    (0, telegramSendAlert_1.sendTelegramAlertError)(alertMessage).catch(console.error);
});
process.on("uncaughtException", async (error) => {
    console.error("💀 UNCAUGHT EXCEPTION:", error);
    const alertMessage = (0, telegramSendAlert_1.buildProcessCrashAlertMessage)("uncaughtException", error);
    await (0, telegramSendAlert_1.sendTelegramAlertError)(alertMessage).catch(console.error);
    process.exit(1);
});
server.listen({ port: Number(process.env.PORT) || 5000, host: "0.0.0.0" }, async (err) => {
    if (err)
        console.error(err);
    await (0, database_connect_1.connectDB)();
    // Meilisearch: không chặn/crash boot nếu LAN rớt; chỉ instance 0 chạy setupMeilisearch()
    const meiliConnected = await (0, meilisearch_connect_1.connectMeilisearch)();
    if (meiliConnected && isPrimaryInstance) {
        try {
            await (0, configs_1.setupMeilisearch)();
        }
        catch (meiliErr) {
            console.warn("⚠️ Không thể cập nhật settings Meilisearch lúc khởi động:", meiliErr);
        }
    }
});
let isShuttingDown = false;
const gracefulShutdown = async (signal) => {
    if (isShuttingDown)
        return;
    isShuttingDown = true;
    console.log(`\n🛑 [${signal}] Đang thực hiện Graceful Shutdown (PID: ${process.pid})...`);
    const forceExitTimer = setTimeout(() => {
        console.error("⚠️ Graceful Shutdown vượt quá 7s, buộc thoát tiến trình.");
        process.exit(1);
    }, 7000);
    forceExitTimer.unref();
    try {
        (0, cronjob_1.stopCronJobs)();
        await (0, outboxRelay_1.stopOutboxRelay)();
        (0, eventLoopMonitor_1.stopEventLoopMonitor)();
        // Ngắt Socket.IO đang kết nối và đóng các HTTP Keep-Alive rảnh (có timeout bảo vệ 2.5s)
        io.disconnectSockets(true);
        let ioCloseTimer;
        try {
            await Promise.race([
                new Promise((resolve) => {
                    io.close(() => resolve());
                    server.closeIdleConnections?.();
                }),
                new Promise((resolve) => {
                    ioCloseTimer = setTimeout(resolve, 2500);
                    ioCloseTimer.unref();
                }),
            ]);
        }
        finally {
            if (ioCloseTimer)
                clearTimeout(ioCloseTimer);
        }
        server.closeIdleConnections?.();
        if (server.listening) {
            let srvCloseTimer;
            try {
                await Promise.race([
                    new Promise((resolve) => {
                        server.close(() => resolve());
                        server.closeIdleConnections?.();
                    }),
                    new Promise((resolve) => {
                        srvCloseTimer = setTimeout(resolve, 1500);
                        srvCloseTimer.unref();
                    }),
                ]);
            }
            finally {
                if (srvCloseTimer)
                    clearTimeout(srvCloseTimer);
            }
        }
        await Promise.allSettled([
            (0, inspection_worker_1.closeInspectionWorker)(),
            (0, inspection_queue_1.closeInspectionQueue)(),
            (0, meiliSync_worker_1.closeMeiliSyncWorker)(),
            (0, meiliSync_queue_1.closeMeiliSyncQueue)(),
        ]);
        await (0, redis_connect_1.closeRedisConnections)();
        await database_connect_1.sequelize.close();
        clearTimeout(forceExitTimer);
        console.log(`✅ Graceful Shutdown hoàn tất (PID: ${process.pid}).`);
        process.exit(0);
    }
    catch (err) {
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
//# sourceMappingURL=index.js.map