import { Op } from "sequelize";
import { OutboxEvent } from "../../models/system/outboxEvent";
import { runInTransaction } from "./transactionHelper";
import { isRedisCacheReady, redisCacheBreaker } from "../../assets/configs/connect/redis.connect";
import { addMeiliSyncJob, MeiliSyncJobData } from "../../assets/configs/queue/meiliSync.queue";

const isPrimaryRelayInstance =
  process.env.NODE_APP_INSTANCE === undefined || process.env.NODE_APP_INSTANCE === "0";

const POLL_INTERVAL_MS = 3000;
const CLEANUP_INTERVAL_MS = 6 * 60 * 60 * 1000; // 6 giờ dọn 1 lần
const BATCH_SIZE = 20;
const LEASE_MS = 30_000; // Thuê bản ghi tối đa 30s
const MAX_RETRIES = 10;

let pollTimer: NodeJS.Timeout | null = null;
let cleanupTimer: NodeJS.Timeout | null = null;
let isRunningCycle = false;

/**
 * Đẩy 1 vòng Outbox:
 * - Pha 1: Claim batch trong transaction cực ngắn (LOCK.UPDATE + skipLocked)
 * - Pha 2: Dispatch sang BullMQ ngoài transaction
 */
export async function processOutboxBatch(): Promise<number> {
  // Nếu Redis đang mất kết nối hoặc Circuit OPEN -> bỏ qua, đợi chu kỳ sau
  if (!isRedisCacheReady() || redisCacheBreaker.getState() === "OPEN") {
    return 0;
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

  if (claimedEvents.length === 0) return 0;

  let dispatchedCount = 0;

  // Pha 2: Dispatch BullMQ NGOÀI transaction MySQL
  for (let i = 0; i < claimedEvents.length; i++) {
    const event = claimedEvents[i];

    // Nếu Redis/Circuit Breaker mở giữa chừng -> dừng vòng lặp, trả các bản ghi còn lại về PENDING
    if (!isRedisCacheReady() || redisCacheBreaker.getState() === "OPEN") {
      const remainingIds = claimedEvents.slice(i).map((e) => e.eventId);
      await OutboxEvent.update(
        { status: "PENDING", lockedUntil: null },
        { where: { eventId: { [Op.in]: remainingIds } } },
      );
      break;
    }

    try {
      const jobId = `outbox-${event.eventId}`;
      let ok = false;

      if (event.eventType === "MEILI_SYNC") {
        ok = await addMeiliSyncJob(event.payload as MeiliSyncJobData, jobId);
      }

      if (ok) {
        await OutboxEvent.update(
          { status: "DISPATCHED", lockedUntil: null, lastError: null },
          { where: { eventId: event.eventId } },
        );
        dispatchedCount += 1;
      } else {
        // Redis vừa rớt ngay lúc gọi addMeiliSyncJob -> trả phần còn lại về PENDING
        const remainingIds = claimedEvents.slice(i).map((e) => e.eventId);
        await OutboxEvent.update(
          { status: "PENDING", lockedUntil: null },
          { where: { eventId: { [Op.in]: remainingIds } } },
        );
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

  return dispatchedCount;
}

async function cleanupOldDispatchedEvents(): Promise<void> {
  try {
    const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
    await OutboxEvent.destroy({
      where: {
        status: "DISPATCHED",
        updatedAt: { [Op.lte]: sevenDaysAgo },
      },
    });
  } catch (err: any) {
    console.warn("⚠️ [OutboxRelay] Lỗi dọn dẹp outbox_events cũ:", err?.message || err);
  }
}

export function startOutboxRelay(): void {
  if (!isPrimaryRelayInstance || pollTimer) return;

  pollTimer = setInterval(async () => {
    if (isRunningCycle) return;
    isRunningCycle = true;
    try {
      await processOutboxBatch();
    } catch (err: any) {
      console.warn("⚠️ [OutboxRelay] Lỗi khi xử lý batch:", err?.message || err);
    } finally {
      isRunningCycle = false;
    }
  }, POLL_INTERVAL_MS);
  pollTimer.unref();

  cleanupTimer = setInterval(() => {
    void cleanupOldDispatchedEvents();
  }, CLEANUP_INTERVAL_MS);
  cleanupTimer.unref();
}

export function stopOutboxRelay(): void {
  if (pollTimer) {
    clearInterval(pollTimer);
    pollTimer = null;
  }
  if (cleanupTimer) {
    clearInterval(cleanupTimer);
    cleanupTimer = null;
  }
}
