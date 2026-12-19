"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.requestDeadline = void 0;
const DEFAULT_TIMEOUT_MS = 15_000; // 15s cho API nghiệp vụ thông thường
const HEAVY_ROUTE_TIMEOUT_MS = 90_000; // 90s cho route export Excel/PDF, báo cáo, resync Meilisearch
function resolveTimeoutMs(req) {
    const path = req.originalUrl || req.path || "";
    // Không áp deadline cho tải file cài đặt tĩnh
    if (path.startsWith("/updates")) {
        return null;
    }
    // Nới rộng timeout cho các route chạy nặng (export, report, synthetic, resync Meilisearch)
    if (path.includes("export") ||
        path.startsWith("/api/meilisearch") ||
        path.startsWith("/api/report") ||
        path.startsWith("/api/synthetic")) {
        return HEAVY_ROUTE_TIMEOUT_MS;
    }
    return DEFAULT_TIMEOUT_MS;
}
/**
 * Middleware giới hạn thời gian tổng cho mỗi HTTP request:
 * - Gắn req.abortSignal & req.getRemainingBudgetMs() để service sử dụng
 * - Hết thời gian mà chưa trả response -> tự trả 504 Gateway Timeout
 * - Client đóng kết nối sớm -> tự abort và dọn timer
 */
const requestDeadline = (req, res, next) => {
    const timeoutMs = resolveTimeoutMs(req);
    if (!timeoutMs) {
        return next();
    }
    const deadlineAt = Date.now() + timeoutMs;
    const controller = new AbortController();
    req.abortSignal = controller.signal;
    req.getRemainingBudgetMs = () => Math.max(0, deadlineAt - Date.now());
    const timer = setTimeout(() => {
        if (!controller.signal.aborted) {
            controller.abort();
        }
        if (!res.headersSent) {
            res.status(504).json({
                message: "Yêu cầu xử lý quá thời gian cho phép, vui lòng thử lại.",
                errorCode: "REQUEST_TIMEOUT",
            });
        }
    }, timeoutMs);
    const cleanup = () => {
        clearTimeout(timer);
        res.off("finish", cleanup);
        res.off("close", onClose);
    };
    const onClose = () => {
        // Client ngắt kết nối trước khi server ghi xong response
        if (!res.writableEnded && !controller.signal.aborted) {
            controller.abort();
        }
        cleanup();
    };
    res.on("finish", cleanup);
    res.on("close", onClose);
    next();
};
exports.requestDeadline = requestDeadline;
//# sourceMappingURL=requestDeadlineMiddleware.js.map