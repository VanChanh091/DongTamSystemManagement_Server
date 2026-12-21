"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.meiliSearchBreaker = void 0;
exports.escapeLike = escapeLike;
exports.isMeiliUnavailableError = isMeiliUnavailableError;
exports.safeMeiliSearch = safeMeiliSearch;
exports.setDegradedHeaderIfNeeded = setDegradedHeaderIfNeeded;
const meilisearch_connect_1 = require("../../assets/configs/connect/meilisearch.connect");
const circuitBreaker_1 = require("./resilience/circuitBreaker");
const appError_1 = require("../appError");
const requestDeadlineMiddleware_1 = require("../../middlewares/requestDeadlineMiddleware");
const SEARCH_TIMEOUT_MS = 850;
const FALLBACK_RESERVE_MS = 1200; // Chừa ngân sách tối thiểu cho MySQL fallback khi có deadline tổng
const SOCKET_ERROR_CODES = ["ECONNRESET", "EPIPE", "UND_ERR_SOCKET"];
function isClientOrDeadlineAbort(err) {
    return err?.name === "ClientDisconnectedError" || err?.name === "RequestDeadlineError";
}
function isClientHttp4xx(err) {
    const status = err?.httpStatus ?? err?.status ?? err?.response?.status;
    return (typeof status === "number" &&
        status >= 400 &&
        status < 500 &&
        status !== 408 &&
        status !== 429);
}
// Circuit Breaker riêng cho Meilisearch (mỗi PM2 worker tự quản lý trong RAM)
exports.meiliSearchBreaker = new circuitBreaker_1.LocalCircuitBreaker({
    name: "Meilisearch",
    failureThreshold: 3,
    cooldownMs: 10000,
    cooldownJitterMs: 2000,
    shouldCountFailure: (err) => {
        if (isClientOrDeadlineAbort(err) || isClientHttp4xx(err)) {
            return false;
        }
        return true;
    },
});
// Escape các ký tự đại diện SQL LIKE (%, _, \) để tránh khớp sai mã ERP có dấu '_'
function escapeLike(value) {
    return value.replace(/[\\%_]/g, "\\$&");
}
// Chỉ retry khi rớt socket đột ngột, tuyệt đối KHÔNG retry khi bị timeout
function isTransientSocketError(err) {
    if (!err ||
        err.name === "AbortError" ||
        err.name === "TimeoutError" ||
        isClientOrDeadlineAbort(err)) {
        return false;
    }
    const code = err.code || err.cause?.code;
    return Boolean(code && SOCKET_ERROR_CODES.includes(code));
}
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
// Kiểm tra lỗi có phải do Meilisearch không khả dụng (để service fallback sang MySQL)
function isMeiliUnavailableError(error) {
    return error instanceof appError_1.AppError && error.errorCode === "SEARCH_UNAVAILABLE";
}
/**
 * Gọi Meilisearch search an toàn:
 * - Tự động đọc abortSignal & ngân sách thời gian từ AsyncLocalStorage (requestDeadlineMiddleware) cho cả 20/20 màn search
 * - Circuit Breaker: đang OPEN thì ngắt ngay trong 0ms
 * - Hard timeout: mặc định 850ms bằng AbortController (tự co theo ngân sách còn lại của request nếu có)
 * - Retry tối đa 1 lần (80-150ms) nếu gặp lỗi socket tức thời
 */
async function safeMeiliSearch(indexName, keyword, options = {}, timeoutMs = SEARCH_TIMEOUT_MS, parentSignal, getRemainingBudgetMs) {
    // Đọc ngữ cảnh request hiện tại từ AsyncLocalStorage (vẫn ưu tiên tham số truyền tay nếu test truyền trực tiếp)
    const reqCtx = (0, requestDeadlineMiddleware_1.getRequestDeadlineContext)();
    const effectiveParentSignal = parentSignal ?? reqCtx?.abortSignal;
    const effectiveBudgetFn = getRemainingBudgetMs ?? reqCtx?.getRemainingBudgetMs;
    // 0. Nếu client đã ngắt kết nối hoặc hết deadline tổng -> dừng ngay, không đụng Circuit Breaker
    if (effectiveParentSignal?.aborted) {
        throw effectiveParentSignal.reason instanceof Error
            ? effectiveParentSignal.reason
            : new requestDeadlineMiddleware_1.ClientDisconnectedError();
    }
    let effectiveTimeoutMs = timeoutMs;
    if (typeof effectiveBudgetFn === "function") {
        const remainingMs = effectiveBudgetFn();
        if (remainingMs <= 0) {
            throw new requestDeadlineMiddleware_1.RequestDeadlineError();
        }
        // Chừa ngân sách cho MySQL fallback nếu vẫn đủ thời gian
        const budgetForMeili = remainingMs > FALLBACK_RESERVE_MS + 200 ? remainingMs - FALLBACK_RESERVE_MS : remainingMs;
        effectiveTimeoutMs = Math.min(timeoutMs, Math.max(200, budgetForMeili));
    }
    // 1. Hỏi Circuit Breaker xem có được phép gọi không
    const permit = exports.meiliSearchBreaker.beginRequest();
    if (!permit.allowed) {
        throw appError_1.AppError.ServiceUnavailable("Dịch vụ tìm kiếm đang tạm gián đoạn, vui lòng thử lại sau ít giây.", "SEARCH_UNAVAILABLE");
    }
    // 2. Gọi Meilisearch (thử tối đa 2 lần nếu lỗi socket tức thời)
    for (let attempt = 1; attempt <= 2; attempt++) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), effectiveTimeoutMs);
        timer.unref();
        const onParentAbort = () => {
            controller.abort(effectiveParentSignal?.reason ?? new requestDeadlineMiddleware_1.ClientDisconnectedError());
        };
        if (effectiveParentSignal) {
            effectiveParentSignal.addEventListener("abort", onParentAbort, { once: true });
        }
        try {
            const index = meilisearch_connect_1.meiliClient.index(indexName);
            const result = await index.search(keyword, options, { signal: controller.signal });
            clearTimeout(timer);
            effectiveParentSignal?.removeEventListener("abort", onParentAbort);
            exports.meiliSearchBreaker.onSuccess(permit.isProbe);
            return result;
        }
        catch (err) {
            clearTimeout(timer);
            effectiveParentSignal?.removeEventListener("abort", onParentAbort);
            // Client đóng kết nối sớm hoặc hết deadline tổng -> nhả cờ probe (không cộng failureCount) và ném thẳng ra ngoài
            if (effectiveParentSignal?.aborted || isClientOrDeadlineAbort(err)) {
                const abortReason = effectiveParentSignal?.reason instanceof Error
                    ? effectiveParentSignal.reason
                    : isClientOrDeadlineAbort(err)
                        ? err
                        : new requestDeadlineMiddleware_1.ClientDisconnectedError();
                exports.meiliSearchBreaker.onFailure(abortReason, permit.isProbe);
                throw abortReason;
            }
            // Lỗi 4xx phía client/cú pháp query (trừ 408, 429): giải phóng probe, không mở mạch và không fallback MySQL
            if (isClientHttp4xx(err)) {
                exports.meiliSearchBreaker.onSuccess(permit.isProbe);
                throw appError_1.AppError.BadRequest(err?.message || "Invalid search query", "INVALID_SEARCH_QUERY");
            }
            // Lần 1 gặp lỗi socket tức thời -> nghỉ 80-150ms rồi thử lại 1 lần
            if (attempt === 1 && isTransientSocketError(err)) {
                const waitMs = 80 + Math.floor(Math.random() * 70);
                await delay(waitMs);
                if (effectiveParentSignal?.aborted) {
                    const abortReason = effectiveParentSignal.reason instanceof Error
                        ? effectiveParentSignal.reason
                        : new requestDeadlineMiddleware_1.ClientDisconnectedError();
                    exports.meiliSearchBreaker.onFailure(abortReason, permit.isProbe);
                    throw abortReason;
                }
                continue;
            }
            // Timeout hoặc lỗi mạng -> báo Circuit Breaker và trả 503
            exports.meiliSearchBreaker.onFailure(err, permit.isProbe);
            throw appError_1.AppError.ServiceUnavailable("Dịch vụ tìm kiếm đang tạm gián đoạn, vui lòng thử lại sau ít giây.", "SEARCH_UNAVAILABLE", err);
        }
    }
    throw appError_1.AppError.ServiceUnavailable("Dịch vụ tìm kiếm đang tạm gián đoạn, vui lòng thử lại sau ít giây.", "SEARCH_UNAVAILABLE");
}
/**
 * Nếu service vừa dùng MySQL fallback (có cờ isDegraded), gắn header X-Search-Degraded: true
 * và xóa cờ isDegraded để JSON trả về Flutter giữ nguyên cấu trúc cũ.
 */
function setDegradedHeaderIfNeeded(res, response) {
    if (response && response.isDegraded) {
        res.setHeader("X-Search-Degraded", "true");
        delete response.isDegraded;
    }
}
//# sourceMappingURL=meiliSearchHelper.js.map