import { Queue } from "bullmq";
import { bullmqQueueConfig, isRedisCacheReady, redisCacheBreaker } from "../connect/redis.connect";
import { dayjsUtc, VN_TZ } from "../dayjs/dayjs.config";

export interface MeiliSyncJobData {
  action: "add" | "update" | "delete";
  indexKey: string;
  documents?: any[];
  idOrIds?: number | string | (number | string)[];
}

export const meiliSyncQueue = new Queue<MeiliSyncJobData>("MEILI_SYNC_QUEUE", {
  connection: bullmqQueueConfig,
});

let isQueueErrorLogged = false;
meiliSyncQueue.on("error", (err: any) => {
  if (!isQueueErrorLogged) {
    isQueueErrorLogged = true;
    const time = dayjsUtc.tz(new Date(), VN_TZ).format("YYYY-MM-DD HH:mm:ss");
    console.warn(
      `[${time}] ⚠️ [MeiliSync Queue] Mất kết nối Redis: ${err?.code || err?.message}. Đang tự động thử lại...`,
    );
    setTimeout(() => {
      isQueueErrorLogged = false;
    }, 5000);
  }
});

// Đẩy job đồng bộ Meilisearch vào BullMQ (tự retry 5 lần nếu Meilisearch rớt mạng)
export async function addMeiliSyncJob(data: MeiliSyncJobData, jobId?: string): Promise<boolean> {
  if (!isRedisCacheReady() || redisCacheBreaker.getState() === "OPEN") {
    return false;
  }

  try {
    await meiliSyncQueue.add(`meili_${data.action}_${data.indexKey}`, data, {
      ...(jobId ? { jobId } : {}),
      attempts: 5,
      backoff: { type: "exponential", delay: 2000 }, // 2s -> 4s -> 8s -> 16s -> 32s
      removeOnComplete: 100,
      removeOnFail: 200,
    });
    return true;
  } catch (err: any) {
    console.warn(
      `[MeiliSync Queue] Không thể thêm job (${data.action} ${data.indexKey}) do lỗi Redis:`,
      err?.code || err?.message || err,
    );
    return false;
  }
}

export async function closeMeiliSyncQueue(): Promise<void> {
  try {
    await meiliSyncQueue.close();
  } catch (err) {
    console.warn("⚠️ [MeiliSync Queue] Lỗi khi đóng meiliSyncQueue:", err);
  }
}
