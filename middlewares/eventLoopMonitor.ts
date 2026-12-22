import dotenv from "dotenv";
dotenv.config();

import { monitorEventLoopDelay, performance } from "perf_hooks";
import { NextFunction, Request, Response } from "express";

const parsePositiveInt = (raw: string | undefined, fallback: number): number => {
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : fallback;
};

const parseBool = (raw: string | undefined, fallback: boolean): boolean => {
  if (raw === undefined || raw.trim() === "") return fallback;
  return !["false", "0", "no", "off"].includes(raw.trim().toLowerCase());
};

const SAMPLE_INTERVAL_MS = parsePositiveInt(process.env.EVENT_LOOP_SAMPLE_INTERVAL_MS, 2000);
const WARN_LAG_MS = parsePositiveInt(process.env.EVENT_LOOP_WARN_LAG_MS, 100);
const WARN_THROTTLE_MS = parsePositiveInt(process.env.EVENT_LOOP_WARN_THROTTLE_MS, 5000);
const OVERLOAD_LAG_MS = parsePositiveInt(process.env.EVENT_LOOP_OVERLOAD_LAG_MS, 250);
const OVERLOAD_ELU_PERCENT = parsePositiveInt(process.env.EVENT_LOOP_OVERLOAD_ELU_PERCENT, 75);
const OVERLOAD_CONSECUTIVE_SAMPLES = parsePositiveInt(
  process.env.EVENT_LOOP_OVERLOAD_CONSECUTIVE_SAMPLES,
  2,
);
const OVERLOAD_GUARD_ENABLED = parseBool(process.env.EVENT_LOOP_OVERLOAD_GUARD_ENABLED, true);

const histogram = monitorEventLoopDelay({ resolution: 20 });
histogram.enable();

let prevElu = performance.eventLoopUtilization();
let currentP99Ms = 0;
let currentEluPercent = 0;
let consecutiveOverloadSamples = 0;
let isOverloaded = false;
let lastWarnAt = 0;

const monitorTimer = setInterval(() => {
  // Bảo vệ histogram.count > 0 trước khi đọc percentile(99)
  currentP99Ms = histogram.count > 0 ? Math.round((histogram.percentile(99) / 1e6) * 100) / 100 : 0;
  histogram.reset();

  // Dùng chung 1 mốc currentElu để tránh hở thời gian giữa 2 lần gọi eventLoopUtilization
  const currentElu = performance.eventLoopUtilization();
  const diffElu = performance.eventLoopUtilization(currentElu, prevElu);
  prevElu = currentElu;
  currentEluPercent = Math.round(diffElu.utilization * 1000) / 10;

  if (currentP99Ms > OVERLOAD_LAG_MS) {
    consecutiveOverloadSamples += 1;
  } else {
    consecutiveOverloadSamples = 0;
  }

  // Yêu cầu N chu kỳ liên tiếp > OVERLOAD_LAG_MS HOẶC đồng thời lag > OVERLOAD_LAG_MS & ELU > OVERLOAD_ELU_PERCENT để tránh báo động giả
  isOverloaded =
    consecutiveOverloadSamples >= OVERLOAD_CONSECUTIVE_SAMPLES ||
    (currentP99Ms > OVERLOAD_LAG_MS && currentEluPercent > OVERLOAD_ELU_PERCENT);

  if (currentP99Ms >= WARN_LAG_MS) {
    const now = Date.now();
    if (now - lastWarnAt >= WARN_THROTTLE_MS) {
      lastWarnAt = now;
      console.warn(
        `⚠️ [EventLoop PID:${process.pid}] p99 lag = ${currentP99Ms}ms, ELU = ${currentEluPercent}%` +
          (isOverloaded && OVERLOAD_GUARD_ENABLED ? " -> BẬT load-shedding 503!" : ""),
      );
    }
  }
}, SAMPLE_INTERVAL_MS);

// Không chặn Node thoát tiến trình nếu các tài nguyên khác đã đóng
monitorTimer.unref();

/**
 * Middleware chống quá tải Event Loop:
 * - Nếu quá tải thật sự -> tạm từ chối request mới bằng 503 để cứu PM2 worker không bị đứng cứng.
 */
export const overloadGuard = (req: Request, res: Response, next: NextFunction) => {
  if (!OVERLOAD_GUARD_ENABLED || !isOverloaded) {
    return next();
  }

  res.setHeader("Retry-After", String(Math.max(1, Math.ceil(SAMPLE_INTERVAL_MS / 1000))));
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
