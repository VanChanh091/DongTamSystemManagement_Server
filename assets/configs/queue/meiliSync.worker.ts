import { Worker, Job } from "bullmq";
import { dayjsUtc, VN_TZ } from "../dayjs/dayjs.config";
import { bullmqWorkerConfig } from "../connect/redis.connect";
import { meiliClient } from "../connect/meilisearch.connect";
import { MeiliSyncJobData } from "./meiliSync.queue";

const devEnvironment = process.env.NODE_ENV !== "production";
const isPrimaryWorkerInstance =
  process.env.NODE_APP_INSTANCE === undefined || process.env.NODE_APP_INSTANCE === "0";

const SYNC_TIMEOUT_MS = 3000;

export const meiliSyncWorker: Worker<MeiliSyncJobData> | null = isPrimaryWorkerInstance
  ? new Worker<MeiliSyncJobData>(
      "MEILI_SYNC_QUEUE",
      async (job: Job<MeiliSyncJobData>) => {
        const { action, indexKey, documents, idOrIds } = job.data;
        const index = meiliClient.index(indexKey);

        // Bọc timeout 3s để worker không bị treo nếu Meilisearch mất gói LAN
        const runSync = async () => {
          if (action === "delete") {
            if (Array.isArray(idOrIds)) {
              await index.deleteDocuments(idOrIds.map((id) => String(id)));
            } else if (idOrIds !== undefined) {
              await index.deleteDocument(idOrIds);
            }
            return;
          }

          if (!documents || documents.length === 0) return;

          if (action === "update") {
            await index.updateDocuments(documents);
          } else {
            await index.addDocuments(documents);
          }
        };

        await Promise.race([
          runSync(),
          new Promise<never>((_, reject) =>
            setTimeout(
              () => reject(new Error(`MeiliSync timeout (${SYNC_TIMEOUT_MS}ms) on ${indexKey}`)),
              SYNC_TIMEOUT_MS,
            ),
          ),
        ]);
      },
      {
        connection: bullmqWorkerConfig,
        concurrency: 3, // Chạy duy nhất trên PM2 instance 0
      },
    )
  : null;

let isWorkerErrorLogged = false;
if (meiliSyncWorker) {
  meiliSyncWorker.on("error", (err: any) => {
    if (!isWorkerErrorLogged) {
      isWorkerErrorLogged = true;
      const time = dayjsUtc.tz(new Date(), VN_TZ).format("YYYY-MM-DD HH:mm:ss");
      console.warn(
        `[${time}] ⚠️ [MeiliSync Worker] Mất kết nối Redis: ${err?.code || err?.message}. Đang tự động thử lại...`,
      );
      setTimeout(() => {
        isWorkerErrorLogged = false;
      }, 5000);
    }
  });

  meiliSyncWorker.on("failed", (job: Job<MeiliSyncJobData> | undefined, err: Error) => {
    if (devEnvironment) {
      console.warn(
        `[MeiliSyncWorker] ⚠️ Job ${job?.id} (${job?.data?.action} ${job?.data?.indexKey}) thất bại:`,
        err.message,
      );
    }
  });
}

export async function closeMeiliSyncWorker(): Promise<void> {
  if (!meiliSyncWorker) return;
  try {
    await meiliSyncWorker.close();
  } catch (err) {
    console.warn("⚠️ [MeiliSync Worker] Lỗi khi đóng meiliSyncWorker:", err);
  }
}
