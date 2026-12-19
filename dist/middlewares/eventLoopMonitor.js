"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.stopEventLoopMonitor = exports.getEventLoopStats = exports.overloadGuard = void 0;
const perf_hooks_1 = require("perf_hooks");
const SAMPLE_INTERVAL_MS = 2000;
const WARN_LAG_MS = 100;
const OVERLOAD_LAG_MS = 250;
const histogram = (0, perf_hooks_1.monitorEventLoopDelay)({ resolution: 20 });
histogram.enable();
let prevElu = perf_hooks_1.performance.eventLoopUtilization();
let currentP99Ms = 0;
let currentEluPercent = 0;
let isOverloaded = false;
let lastWarnAt = 0;
const monitorTimer = setInterval(() => {
    // Đổi nanosecond -> millisecond
    currentP99Ms = Math.round((histogram.percentile(99) / 1e6) * 100) / 100;
    histogram.reset();
    const nextElu = perf_hooks_1.performance.eventLoopUtilization(prevElu);
    prevElu = perf_hooks_1.performance.eventLoopUtilization();
    currentEluPercent = Math.round(nextElu.utilization * 1000) / 10;
    isOverloaded = currentP99Ms > OVERLOAD_LAG_MS;
    if (currentP99Ms >= WARN_LAG_MS) {
        const now = Date.now();
        if (now - lastWarnAt >= 5000) {
            lastWarnAt = now;
            console.warn(`⚠️ [EventLoop PID:${process.pid}] p99 lag = ${currentP99Ms}ms, ELU = ${currentEluPercent}%` +
                (isOverloaded ? " -> BẬT load-shedding 503!" : ""));
        }
    }
}, SAMPLE_INTERVAL_MS);
// Không chặn Node thoát tiến trình nếu các tài nguyên khác đã đóng
monitorTimer.unref();
/**
 * Middleware chống quá tải Event Loop:
 * - Nếu p99 lag > 250ms -> tạm từ chối request mới bằng 503 để cứu PM2 worker không bị đứng cứng.
 */
const overloadGuard = (req, res, next) => {
    if (!isOverloaded) {
        return next();
    }
    res.setHeader("Retry-After", "2");
    return res.status(503).json({
        message: "Máy chủ đang xử lý quá tải tạm thời, vui lòng thử lại sau ít giây.",
        errorCode: "SERVER_OVERLOADED",
    });
};
exports.overloadGuard = overloadGuard;
const getEventLoopStats = () => ({
    p99LagMs: currentP99Ms,
    eluPercent: currentEluPercent,
    isOverloaded,
});
exports.getEventLoopStats = getEventLoopStats;
const stopEventLoopMonitor = () => {
    clearInterval(monitorTimer);
    histogram.disable();
};
exports.stopEventLoopMonitor = stopEventLoopMonitor;
//# sourceMappingURL=eventLoopMonitor.js.map