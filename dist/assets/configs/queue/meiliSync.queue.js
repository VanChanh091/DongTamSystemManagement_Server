"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.meiliSyncQueue = void 0;
exports.dispatchMeiliSyncJob = dispatchMeiliSyncJob;
exports.addMeiliSyncJob = addMeiliSyncJob;
exports.closeMeiliSyncQueue = closeMeiliSyncQueue;
const bullmq_1 = require("bullmq");
const redis_connect_1 = require("../connect/redis.connect");
const dayjs_config_1 = require("../dayjs/dayjs.config");
const REDIS_CONN_ERROR_CODES = new Set([
    "ECONNREFUSED",
    "ECONNRESET",
    "ETIMEDOUT",
    "EPIPE",
    "EHOSTUNREACH",
    "ENOTFOUND",
    "EAI_AGAIN",
]);
function isRedisTransientError(err) {
    const code = err?.code || err?.cause?.code;
    if (typeof code === "string" && REDIS_CONN_ERROR_CODES.has(code)) {
        return true;
    }
    const msg = String(err?.message || "");
    return (msg.includes("Command timed out") ||
        msg.includes("Connection is closed") ||
        msg.includes("Stream isn't writeable") ||
        msg.includes("enableOfflineQueue") ||
        msg.includes("MaxRetriesPerRequestError"));
}
exports.meiliSyncQueue = new bullmq_1.Queue("MEILI_SYNC_QUEUE", {
    connection: redis_connect_1.bullmqQueueConfig,
});
let isQueueErrorLogged = false;
exports.meiliSyncQueue.on("error", (err) => {
    redis_connect_1.bullmqQueueBreaker.onFailure(err);
    if (!isQueueErrorLogged) {
        isQueueErrorLogged = true;
        const time = dayjs_config_1.dayjsUtc.tz(new Date(), dayjs_config_1.VN_TZ).format("YYYY-MM-DD HH:mm:ss");
        console.warn(`[${time}] ⚠️ [MeiliSync Queue] Mất kết nối Redis: ${err?.code || err?.message}. Đang tự động thử lại...`);
        setTimeout(() => {
            isQueueErrorLogged = false;
        }, 5000);
    }
});
/**
 * Đẩy job đồng bộ Meilisearch vào BullMQ (tách rõ 'deferred' do Redis down vs lỗi thật):
 * - Trả 'queued' nếu đẩy thành công
 * - Trả 'deferred' nếu Redis/Circuit đang gián đoạn (để Outbox hoãn lại sau 5s)
 * - Ném exception nếu gặp lỗi thật (ví dụ payload hỏng) để Outbox tăng retryCount & chuyển FAILED
 */
async function dispatchMeiliSyncJob(data, jobId) {
    const permit = redis_connect_1.bullmqQueueBreaker.beginRequest();
    if (!permit.allowed) {
        return "deferred";
    }
    try {
        await exports.meiliSyncQueue.add(`meili_${data.action}_${data.indexKey}`, data, {
            ...(jobId ? { jobId } : {}),
            attempts: 5,
            backoff: { type: "exponential", delay: 2000 }, // 2s -> 4s -> 8s -> 16s -> 32s
            removeOnComplete: { age: 3600, count: 1000 },
            removeOnFail: 200,
        });
        redis_connect_1.bullmqQueueBreaker.onSuccess(permit.isProbe);
        return "queued";
    }
    catch (err) {
        if (isRedisTransientError(err)) {
            redis_connect_1.bullmqQueueBreaker.onFailure(err, permit.isProbe);
            console.warn(`[MeiliSync Queue] Tạm hoãn job (${data.action} ${data.indexKey}) do lỗi Redis:`, err?.code || err?.message || err);
            return "deferred";
        }
        // Lỗi thật (không phải lỗi mạng Redis) -> nhả cờ probe và ném ra ngoài cho Outbox ghi nhận retryCount
        redis_connect_1.bullmqQueueBreaker.onSuccess(permit.isProbe);
        throw err;
    }
}
// Wrapper trả boolean (tương thích cho fast-path và các chỗ gọi ngoài Outbox)
async function addMeiliSyncJob(data, jobId) {
    try {
        const res = await dispatchMeiliSyncJob(data, jobId);
        return res === "queued";
    }
    catch (err) {
        console.warn(`[MeiliSync Queue] Không thể thêm job (${data.action} ${data.indexKey}):`, err?.code || err?.message || err);
        return false;
    }
}
async function closeMeiliSyncQueue() {
    try {
        await exports.meiliSyncQueue.close();
    }
    catch (err) {
        console.warn("⚠️ [MeiliSync Queue] Lỗi khi đóng meiliSyncQueue:", err);
    }
}
//# sourceMappingURL=meiliSync.queue.js.map