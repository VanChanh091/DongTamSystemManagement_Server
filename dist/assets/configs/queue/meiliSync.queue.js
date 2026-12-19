"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.meiliSyncQueue = void 0;
exports.addMeiliSyncJob = addMeiliSyncJob;
exports.closeMeiliSyncQueue = closeMeiliSyncQueue;
const bullmq_1 = require("bullmq");
const redis_connect_1 = require("../connect/redis.connect");
const dayjs_config_1 = require("../dayjs/dayjs.config");
exports.meiliSyncQueue = new bullmq_1.Queue("MEILI_SYNC_QUEUE", {
    connection: redis_connect_1.bullmqQueueConfig,
});
let isQueueErrorLogged = false;
exports.meiliSyncQueue.on("error", (err) => {
    if (!isQueueErrorLogged) {
        isQueueErrorLogged = true;
        const time = dayjs_config_1.dayjsUtc.tz(new Date(), dayjs_config_1.VN_TZ).format("YYYY-MM-DD HH:mm:ss");
        console.warn(`[${time}] ⚠️ [MeiliSync Queue] Mất kết nối Redis: ${err?.code || err?.message}. Đang tự động thử lại...`);
        setTimeout(() => {
            isQueueErrorLogged = false;
        }, 5000);
    }
});
// Đẩy job đồng bộ Meilisearch vào BullMQ (tự retry 5 lần nếu Meilisearch rớt mạng)
async function addMeiliSyncJob(data, jobId) {
    if (!(0, redis_connect_1.isRedisCacheReady)() || redis_connect_1.redisCacheBreaker.getState() === "OPEN") {
        return false;
    }
    try {
        await exports.meiliSyncQueue.add(`meili_${data.action}_${data.indexKey}`, data, {
            ...(jobId ? { jobId } : {}),
            attempts: 5,
            backoff: { type: "exponential", delay: 2000 }, // 2s -> 4s -> 8s -> 16s -> 32s
            removeOnComplete: 100,
            removeOnFail: 200,
        });
        return true;
    }
    catch (err) {
        console.warn(`[MeiliSync Queue] Không thể thêm job (${data.action} ${data.indexKey}) do lỗi Redis:`, err?.code || err?.message || err);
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