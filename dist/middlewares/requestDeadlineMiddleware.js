"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.requestDeadline = exports.RequestDeadlineError = exports.ClientDisconnectedError = void 0;
exports.getRequestDeadlineContext = getRequestDeadlineContext;
const dotenv_1 = __importDefault(require("dotenv"));
dotenv_1.default.config();
const async_hooks_1 = require("async_hooks");
const parsePositiveInt = (raw, fallback) => {
    const parsed = Number(raw);
    return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : fallback;
};
const DEFAULT_TIMEOUT_MS = parsePositiveInt(process.env.REQUEST_DEFAULT_TIMEOUT_MS, 15_000); // 15s cho API nghiệp vụ thông thường
const HEAVY_ROUTE_TIMEOUT_MS = parsePositiveInt(process.env.REQUEST_HEAVY_ROUTE_TIMEOUT_MS, 90_000); // 90s cho route export Excel/PDF, báo cáo, resync Meilisearch
const requestDeadlineStorage = new async_hooks_1.AsyncLocalStorage();
/**
 * Lấy abortSignal & ngân sách thời gian còn lại của HTTP request hiện tại.
 * Giúp safeMeiliSearch tự động đọc ngầm cho cả 20/20 màn hình tìm kiếm mà không cần truyền tay qua tham số.
 */
function getRequestDeadlineContext() {
    return requestDeadlineStorage.getStore();
}
class ClientDisconnectedError extends Error {
    constructor(message = "Client disconnected before response completed") {
        super(message);
        this.name = "ClientDisconnectedError";
    }
}
exports.ClientDisconnectedError = ClientDisconnectedError;
class RequestDeadlineError extends Error {
    constructor(message = "Request deadline exceeded") {
        super(message);
        this.name = "RequestDeadlineError";
    }
}
exports.RequestDeadlineError = RequestDeadlineError;
function resolveTimeoutMs(req) {
    // Dùng req.path (hoặc cắt query string) để tránh ?keyword=export bị nới nhầm lên 90s
    const path = req.path || (req.originalUrl || "").split("?")[0];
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
 * - Lưu abortSignal & getRemainingBudgetMs vào AsyncLocalStorage (và gắn lên req)
 * - Hết thời gian mà chưa trả response -> abort(RequestDeadlineError) và trả 504 Gateway Timeout
 * - Client đóng kết nối sớm -> abort(ClientDisconnectedError) và dọn timer
 */
const requestDeadline = (req, res, next) => {
    const timeoutMs = resolveTimeoutMs(req);
    if (!timeoutMs) {
        return next();
    }
    const deadlineAt = Date.now() + timeoutMs;
    const controller = new AbortController();
    const getRemainingBudgetMs = () => Math.max(0, deadlineAt - Date.now());
    req.abortSignal = controller.signal;
    req.getRemainingBudgetMs = getRemainingBudgetMs;
    const timer = setTimeout(() => {
        if (!controller.signal.aborted) {
            controller.abort(new RequestDeadlineError());
        }
        if (!res.headersSent) {
            res.status(504).json({
                message: "Yêu cầu xử lý quá thời gian cho phép, vui lòng thử lại.",
                errorCode: "REQUEST_TIMEOUT",
            });
        }
    }, timeoutMs);
    timer.unref();
    const cleanup = () => {
        clearTimeout(timer);
        res.off("finish", cleanup);
        res.off("close", onClose);
    };
    const onClose = () => {
        // Client ngắt kết nối trước khi server ghi xong response
        if (!res.writableEnded && !controller.signal.aborted) {
            controller.abort(new ClientDisconnectedError());
        }
        cleanup();
    };
    res.on("finish", cleanup);
    res.on("close", onClose);
    requestDeadlineStorage.run({ abortSignal: controller.signal, getRemainingBudgetMs }, () => next());
};
exports.requestDeadline = requestDeadline;
//# sourceMappingURL=requestDeadlineMiddleware.js.map