import { Op } from "sequelize";
import { OutboxEvent } from "../../models/system/outboxEvent";
import { runInTransaction } from "./transactionHelper";
import { bullmqQueueBreaker } from "../../assets/configs/connect/redis.connect";
import { dispatchMeiliSyncJob, MeiliSyncJobData } from "../../assets/configs/queue/meiliSync.queue";

const isPrimaryRelayInstance =
  process.env.NODE_APP_INSTANCE === undefined || process.env.NODE_APP_INSTANCE === "0";

const IDLE_POLL_INTERVAL_MS = 3000;
const FAST_POLL_INTERVAL_MS = 300; // Khi xả tồn đọng đầy batch -> chạy tiếp nhanh sau 300ms
const DEFER_RETRY_DELAY_MS = 5000; // Hoãn 5s khi Redis tạm rớt để không quét lặp ngay
const CLEANUP_INTERVAL_MS = 6 * 60 * 60 * 1000; // 6 giờ dọn 1 lần
const CLEANUP_BATCH_LIMIT = 500;
const BATCH_SIZE = 20;
const LEASE_MS = 30_000; // Thuê bản ghi tối đa 30s
const MAX_RETRIES = 10;

let pollTimer: NodeJS.Timeout | null = null;
let cleanupTimer: NodeJS.Timeout | null = null;
let isRunningCycle = false;
let isStopping = false;

export interface OutboxBatchResult {
  claimed: number;
  dispatched: number;
  deferred: boolean;
}

/**
 * Đẩy 1 vòng Outbox:
 * - Pha 1: Claim batch trong transaction cực ngắn (LOCK.UPDATE + skipLocked)
 * - Pha 2: Dispatch sang BullMQ ngoài transaction
 */
export async function processOutboxBatch(): Promise<OutboxBatchResult> {
  // Nếu BullMQQueue Circuit đang OPEN -> bỏ qua, đợi chu kỳ sau
  if (bullmqQueueBreaker.getState() === "OPEN") {
    return { claimed: 0, dispatched: 0, deferred: true };
  }

  const now = new Date();
  const leaseUntil = new Date(now.getTime() + LEASE_MS);

  // Pha 1: Claim batch trong transaction ngắn
  const claimedEvents = await runInTransaction(async (transaction) => {
    const rows = await OutboxEvent.findAll({
      where: {
        [Op.or]: [
          {
            status: "PENDING",
            nextRetryAt: { [Op.lte]: now },
          },
          {
            // Thu hồi bản ghi bị kẹt PROCESSING nếu server bị restart giữa chừng
            status: "PROCESSING",
            lockedUntil: { [Op.lte]: now },
          },
        ],
      },
      order: [["eventId", "ASC"]],
      limit: BATCH_SIZE,
      lock: transaction.LOCK.UPDATE,
      skipLocked: true,
      transaction,
    });

    if (rows.length === 0) return [];

    const eventIds = rows.map((r) => r.eventId);
    await OutboxEvent.update(
      { status: "PROCESSING", lockedUntil: leaseUntil },
      { where: { eventId: { [Op.in]: eventIds } }, transaction },
    );

    return rows;
  });

  if (claimedEvents.length === 0) {
    return { claimed: 0, dispatched: 0, deferred: false };
  }

  let dispatchedCount = 0;
  let wasDeferred = false;

  // Pha 2: Dispatch BullMQ NGOÀI transaction MySQL
  for (let i = 0; i < claimedEvents.length; i++) {
    const event = claimedEvents[i];

    // Nếu BullMQQueue Circuit mở giữa chừng -> dừng vòng lặp, trả các bản ghi còn lại về PENDING (+5s)
    if (bullmqQueueBreaker.getState() === "OPEN") {
      const remainingIds = claimedEvents.slice(i).map((e) => e.eventId);
      await OutboxEvent.update(
        {
          status: "PENDING",
          lockedUntil: null,
          nextRetryAt: new Date(Date.now() + DEFER_RETRY_DELAY_MS),
        },
        { where: { eventId: { [Op.in]: remainingIds } } },
      );
      wasDeferred = true;
      break;
    }

    // Xử lý riêng eventType chưa hỗ trợ -> đánh dấu FAILED ngay, không chặn các event đứng sau
    if (event.eventType !== "MEILI_SYNC") {
      await OutboxEvent.update(
        {
          status: "FAILED",
          lockedUntil: null,
          lastError: `Unsupported eventType: ${event.eventType}`,
        },
        { where: { eventId: event.eventId } },
      );
      continue;
    }

    try {
      const jobId = `outbox-${event.eventId}`;
      const dispatchResult = await dispatchMeiliSyncJob(event.payload as MeiliSyncJobData, jobId);

      if (dispatchResult === "queued") {
        await OutboxEvent.update(
          { status: "DISPATCHED", lockedUntil: null, lastError: null },
          { where: { eventId: event.eventId } },
        );
        dispatchedCount += 1;
      } else {
        // Redis vừa rớt ngay lúc gọi dispatchMeiliSyncJob -> hoãn phần còn lại 5s
        const remainingIds = claimedEvents.slice(i).map((e) => e.eventId);
        await OutboxEvent.update(
          {
            status: "PENDING",
            lockedUntil: null,
            nextRetryAt: new Date(Date.now() + DEFER_RETRY_DELAY_MS),
          },
          { where: { eventId: { [Op.in]: remainingIds } } },
        );
        wasDeferred = true;
        break;
      }
    } catch (err: any) {
      const nextRetryCount = (event.retryCount || 0) + 1;
      const isExhausted = nextRetryCount >= MAX_RETRIES;
      const backoffMs = Math.min(2000 * Math.pow(2, Math.min(nextRetryCount - 1, 5)), 60_000);

      await OutboxEvent.update(
        {
          status: isExhausted ? "FAILED" : "PENDING",
          retryCount: nextRetryCount,
          nextRetryAt: new Date(Date.now() + backoffMs),
          lockedUntil: null,
          lastError: err?.message || String(err),
        },
        { where: { eventId: event.eventId } },
      );
    }
  }

  return {
    claimed: claimedEvents.length,
    dispatched: dispatchedCount,
    deferred: wasDeferred,
  };
}

// Dọn bản ghi DISPATCHED cũ hơn 7 ngày theo từng lô nhỏ (limit 500) để không gây lock bảng lớn
async function cleanupOldDispatchedEvents(): Promise<void> {
  try {
    const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
    while (!isStopping) {
      const oldRows = await OutboxEvent.findAll({
        attributes: ["eventId"],
        where: {
          status: "DISPATCHED",
          updatedAt: { [Op.lte]: sevenDaysAgo },
        },
        limit: CLEANUP_BATCH_LIMIT,
      });

      if (oldRows.length === 0) break;

      const ids = oldRows.map((r) => r.eventId);
      await OutboxEvent.destroy({
        where: { eventId: { [Op.in]: ids } },
      });

      if (oldRows.length < CLEANUP_BATCH_LIMIT) break;
    }
  } catch (err: any) {
    console.warn("⚠️ [OutboxRelay] Lỗi dọn dẹp outbox_events cũ:", err?.message || err);
  }
}

function scheduleNextPoll(delayMs: number): void {
  if (isStopping) return;
  pollTimer = setTimeout(async () => {
    if (isStopping) return;
    isRunningCycle = true;
    let nextDelay = IDLE_POLL_INTERVAL_MS;
    try {
      const res = await processOutboxBatch();
      if (!res.deferred && res.claimed >= BATCH_SIZE) {
        nextDelay = FAST_POLL_INTERVAL_MS;
      }
    } catch (err: any) {
      console.warn("⚠️ [OutboxRelay] Lỗi khi xử lý batch:", err?.message || err);
    } finally {
      isRunningCycle = false;
      scheduleNextPoll(nextDelay);
    }
  }, delayMs);
  pollTimer.unref();
}

export function startOutboxRelay(): void {
  if (!isPrimaryRelayInstance || pollTimer) return;
  isStopping = false;

  scheduleNextPoll(IDLE_POLL_INTERVAL_MS);

  cleanupTimer = setInterval(() => {
    void cleanupOldDispatchedEvents();
  }, CLEANUP_INTERVAL_MS);
  cleanupTimer.unref();
}

export async function stopOutboxRelay(maxWaitMs = 2000): Promise<void> {
  isStopping = true;
  if (pollTimer) {
    clearTimeout(pollTimer);
    pollTimer = null;
  }
  if (cleanupTimer) {
    clearInterval(cleanupTimer);
    cleanupTimer = null;
  }

  // Chờ chu kỳ đang chạy hoàn tất gọn trước khi đóng kết nối DB/Redis
  const start = Date.now();
  while (isRunningCycle && Date.now() - start < maxWaitMs) {
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}
