"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.meiliSearchBreaker = void 0;
exports.isMeiliUnavailableError = isMeiliUnavailableError;
exports.safeMeiliSearch = safeMeiliSearch;
exports.setDegradedHeaderIfNeeded = setDegradedHeaderIfNeeded;
const meilisearch_connect_1 = require("../../assets/configs/connect/meilisearch.connect");
const circuitBreaker_1 = require("./resilience/circuitBreaker");
const appError_1 = require("../appError");
const SEARCH_TIMEOUT_MS = 850;
const SOCKET_ERROR_CODES = ["ECONNRESET", "EPIPE", "UND_ERR_SOCKET"];
// Circuit Breaker riêng cho Meilisearch (mỗi PM2 worker tự quản lý trong RAM)
exports.meiliSearchBreaker = new circuitBreaker_1.LocalCircuitBreaker({
    name: "Meilisearch",
    failureThreshold: 3,
    cooldownMs: 10000,
    cooldownJitterMs: 2000,
});
// Chỉ retry khi rớt socket đột ngột, tuyệt đối KHÔNG retry khi bị timeout
function isTransientSocketError(err) {
    if (!err || err.name === "AbortError" || err.name === "TimeoutError") {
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
 * - Circuit Breaker: đang OPEN thì ngắt ngay trong 0ms
 * - Hard timeout: 850ms bằng AbortController (không để treo request)
 * - Retry tối đa 1 lần (80-150ms) nếu gặp lỗi socket tức thời
 */
async function safeMeiliSearch(indexName, keyword, options = {}, timeoutMs = SEARCH_TIMEOUT_MS) {
    // 1. Hỏi Circuit Breaker xem có được phép gọi không
    const permit = exports.meiliSearchBreaker.beginRequest();
    if (!permit.allowed) {
        throw appError_1.AppError.ServiceUnavailable("Dịch vụ tìm kiếm đang tạm gián đoạn, vui lòng thử lại sau ít giây.", "SEARCH_UNAVAILABLE");
    }
    // 2. Gọi Meilisearch (thử tối đa 2 lần nếu lỗi socket tức thời)
    for (let attempt = 1; attempt <= 2; attempt++) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), timeoutMs);
        try {
            const index = meilisearch_connect_1.meiliClient.index(indexName);
            const result = await index.search(keyword, options, { signal: controller.signal });
            clearTimeout(timer);
            exports.meiliSearchBreaker.onSuccess(permit.isProbe);
            return result;
        }
        catch (err) {
            clearTimeout(timer);
            // Lần 1 gặp lỗi socket tức thời -> nghỉ 80-150ms rồi thử lại 1 lần
            if (attempt === 1 && isTransientSocketError(err)) {
                const waitMs = 80 + Math.floor(Math.random() * 70);
                await delay(waitMs);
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