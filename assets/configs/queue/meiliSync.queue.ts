import { Queue } from "bullmq";
import { bullmqQueueBreaker, bullmqQueueConfig } from "../connect/redis.connect";
import { dayjsUtc, VN_TZ } from "../dayjs/dayjs.config";

export interface MeiliSyncJobData {
  action: "add" | "update" | "delete";
  indexKey: string;
  documents?: any[];
  idOrIds?: number | string | (number | string)[];
}

export type DispatchMeiliJobResult = "queued" | "deferred";

const REDIS_CONN_ERROR_CODES = new Set([
  "ECONNREFUSED",
  "ECONNRESET",
  "ETIMEDOUT",
  "EPIPE",
  "EHOSTUNREACH",
  "ENOTFOUND",
  "EAI_AGAIN",
]);

function isRedisTransientError(err: any): boolean {
  const code = err?.code || err?.cause?.code;
  if (typeof code === "string" && REDIS_CONN_ERROR_CODES.has(code)) {
    return true;
  }
  const msg = String(err?.message || "");
  return (
    msg.includes("Command timed out") ||
    msg.includes("Connection is closed") ||
    msg.includes("Stream isn't writeable") ||
    msg.includes("enableOfflineQueue") ||
    msg.includes("MaxRetriesPerRequestError")
  );
}

export const meiliSyncQueue = new Queue<MeiliSyncJobData>("MEILI_SYNC_QUEUE", {
  connection: bullmqQueueConfig,
});

let isQueueErrorLogged = false;
meiliSyncQueue.on("error", (err: any) => {
  bullmqQueueBreaker.onFailure(err);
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

/**
 * Đẩy job đồng bộ Meilisearch vào BullMQ (tách rõ 'deferred' do Redis down vs lỗi thật):
 * - Trả 'queued' nếu đẩy thành công
 * - Trả 'deferred' nếu Redis/Circuit đang gián đoạn (để Outbox hoãn lại sau 5s)
 * - Ném exception nếu gặp lỗi thật (ví dụ payload hỏng) để Outbox tăng retryCount & chuyển FAILED
 */
export async function dispatchMeiliSyncJob(
  data: MeiliSyncJobData,
  jobId?: string,
): Promise<DispatchMeiliJobResult> {
  const permit = bullmqQueueBreaker.beginRequest();
  if (!permit.allowed) {
    return "deferred";
  }

  try {
    await meiliSyncQueue.add(`meili_${data.action}_${data.indexKey}`, data, {
      ...(jobId ? { jobId } : {}),
      attempts: 5,
      backoff: { type: "exponential", delay: 2000 }, // 2s -> 4s -> 8s -> 16s -> 32s
      removeOnComplete: { age: 3600, count: 1000 },
      removeOnFail: 200,
    });
    bullmqQueueBreaker.onSuccess(permit.isProbe);
    return "queued";
  } catch (err: any) {
    if (isRedisTransientError(err)) {
      bullmqQueueBreaker.onFailure(err, permit.isProbe);
      console.warn(
        `[MeiliSync Queue] Tạm hoãn job (${data.action} ${data.indexKey}) do lỗi Redis:`,
        err?.code || err?.message || err,
      );
      return "deferred";
    }

    // Lỗi thật (không phải lỗi mạng Redis) -> nhả cờ probe và ném ra ngoài cho Outbox ghi nhận retryCount
    bullmqQueueBreaker.onSuccess(permit.isProbe);
    throw err;
  }
}

// Wrapper trả boolean (tương thích cho fast-path và các chỗ gọi ngoài Outbox)
export async function addMeiliSyncJob(data: MeiliSyncJobData, jobId?: string): Promise<boolean> {
  try {
    const res = await dispatchMeiliSyncJob(data, jobId);
    return res === "queued";
  } catch (err: any) {
    console.warn(
      `[MeiliSync Queue] Không thể thêm job (${data.action} ${data.indexKey}):`,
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
