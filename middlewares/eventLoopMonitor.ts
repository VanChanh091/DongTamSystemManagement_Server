import { monitorEventLoopDelay, performance } from "perf_hooks";
import { NextFunction, Request, Response } from "express";

const SAMPLE_INTERVAL_MS = 2000;
const WARN_LAG_MS = 100;
const OVERLOAD_LAG_MS = 250;

const histogram = monitorEventLoopDelay({ resolution: 20 });
histogram.enable();

let prevElu = performance.eventLoopUtilization();
let currentP99Ms = 0;
let currentEluPercent = 0;
let isOverloaded = false;
let lastWarnAt = 0;

const monitorTimer = setInterval(() => {
  // Đổi nanosecond -> millisecond
  currentP99Ms = Math.round((histogram.percentile(99) / 1e6) * 100) / 100;
  histogram.reset();

  const nextElu = performance.eventLoopUtilization(prevElu);
  prevElu = performance.eventLoopUtilization();
  currentEluPercent = Math.round(nextElu.utilization * 1000) / 10;

  isOverloaded = currentP99Ms > OVERLOAD_LAG_MS;

  if (currentP99Ms >= WARN_LAG_MS) {
    const now = Date.now();
    if (now - lastWarnAt >= 5000) {
      lastWarnAt = now;
      console.warn(
        `⚠️ [EventLoop PID:${process.pid}] p99 lag = ${currentP99Ms}ms, ELU = ${currentEluPercent}%` +
          (isOverloaded ? " -> BẬT load-shedding 503!" : ""),
      );
    }
  }
}, SAMPLE_INTERVAL_MS);

// Không chặn Node thoát tiến trình nếu các tài nguyên khác đã đóng
monitorTimer.unref();

/**
 * Middleware chống quá tải Event Loop:
 * - Nếu p99 lag > 250ms -> tạm từ chối request mới bằng 503 để cứu PM2 worker không bị đứng cứng.
 */
export const overloadGuard = (req: Request, res: Response, next: NextFunction) => {
  if (!isOverloaded) {
    return next();
  }

  res.setHeader("Retry-After", "2");
  return res.status(503).json({
    message: "Máy chủ đang xử lý quá tải tạm thời, vui lòng thử lại sau ít giây.",
    errorCode: "SERVER_OVERLOADED",
  });
};

export const getEventLoopStats = () => ({
  p99LagMs: currentP99Ms,
  eluPercent: currentEluPercent,
  isOverloaded,
});

export const stopEventLoopMonitor = () => {
  clearInterval(monitorTimer);
  histogram.disable();
};
