"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.meiliSyncWorker = void 0;
exports.closeMeiliSyncWorker = closeMeiliSyncWorker;
const bullmq_1 = require("bullmq");
const dayjs_config_1 = require("../dayjs/dayjs.config");
const redis_connect_1 = require("../connect/redis.connect");
const meilisearch_connect_1 = require("../connect/meilisearch.connect");
const devEnvironment = process.env.NODE_ENV !== "production";
const isPrimaryWorkerInstance = process.env.NODE_APP_INSTANCE === undefined || process.env.NODE_APP_INSTANCE === "0";
const SYNC_TIMEOUT_MS = 3000;
exports.meiliSyncWorker = isPrimaryWorkerInstance
    ? new bullmq_1.Worker("MEILI_SYNC_QUEUE", async (job) => {
        const { action, indexKey, documents, idOrIds } = job.data;
        const index = meilisearch_connect_1.meiliClient.index(indexKey);
        // Bọc timeout 3s để worker không bị treo nếu Meilisearch mất gói LAN
        const runSync = async () => {
            if (action === "delete") {
                if (Array.isArray(idOrIds)) {
                    await index.deleteDocuments(idOrIds.map((id) => String(id)));
                }
                else if (idOrIds !== undefined) {
                    await index.deleteDocument(idOrIds);
                }
                return;
            }
            if (!documents || documents.length === 0)
                return;
            if (action === "update") {
                await index.updateDocuments(documents);
            }
            else {
                await index.addDocuments(documents);
            }
        };
        await Promise.race([
            runSync(),
            new Promise((_, reject) => setTimeout(() => reject(new Error(`MeiliSync timeout (${SYNC_TIMEOUT_MS}ms) on ${indexKey}`)), SYNC_TIMEOUT_MS)),
        ]);
    }, {
        connection: redis_connect_1.bullmqWorkerConfig,
        concurrency: 3, // Chạy duy nhất trên PM2 instance 0
    })
    : null;
let isWorkerErrorLogged = false;
if (exports.meiliSyncWorker) {
    exports.meiliSyncWorker.on("error", (err) => {
        if (!isWorkerErrorLogged) {
            isWorkerErrorLogged = true;
            const time = dayjs_config_1.dayjsUtc.tz(new Date(), dayjs_config_1.VN_TZ).format("YYYY-MM-DD HH:mm:ss");
            console.warn(`[${time}] ⚠️ [MeiliSync Worker] Mất kết nối Redis: ${err?.code || err?.message}. Đang tự động thử lại...`);
            setTimeout(() => {
                isWorkerErrorLogged = false;
            }, 5000);
        }
    });
    exports.meiliSyncWorker.on("failed", (job, err) => {
        if (devEnvironment) {
            console.warn(`[MeiliSyncWorker] ⚠️ Job ${job?.id} (${job?.data?.action} ${job?.data?.indexKey}) thất bại:`, err.message);
        }
    });
}
async function closeMeiliSyncWorker() {
    if (!exports.meiliSyncWorker)
        return;
    try {
        await exports.meiliSyncWorker.close();
    }
    catch (err) {
        console.warn("⚠️ [MeiliSync Worker] Lỗi khi đóng meiliSyncWorker:", err);
    }
}
//# sourceMappingURL=meiliSync.worker.js.map