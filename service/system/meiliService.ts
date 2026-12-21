import { Transaction } from "sequelize";
import { OutboxEvent } from "../../models/system/outboxEvent";
import { addMeiliSyncJob, MeiliSyncJobData } from "../../assets/configs/queue/meiliSync.queue";

// Chạy fast-path đẩy ngay vào BullMQ sau khi DB commit; nếu Redis đang down thì giữ PENDING cho OutboxRelay xử lý bù
async function fastPathDispatch(eventId: number, payload: MeiliSyncJobData) {
  try {
    const queued = await addMeiliSyncJob(payload, `outbox-${eventId}`);
    if (queued) {
      await OutboxEvent.update(
        { status: "DISPATCHED", lockedUntil: null, lastError: null },
        { where: { eventId, status: "PENDING" } },
      );
    }
  } catch (err: any) {
    // Giữ nguyên PENDING trong bảng outbox_events để Relay tự đẩy bù khi LAN hồi phục
    console.warn(`[MeiliOutbox] Fast-path tạm bỏ qua cho event #${eventId}:`, err?.message || err);
  }
}

async function saveAndDispatchMeiliEvent(payload: MeiliSyncJobData, transaction?: Transaction) {
  try {
    // 1. Ghi sự kiện vào bảng outbox_events (cùng transaction nghiệp vụ nếu có)
    const outboxEvent = await OutboxEvent.create(
      {
        eventType: "MEILI_SYNC",
        payload,
        status: "PENDING",
        nextRetryAt: new Date(),
      },
      transaction ? { transaction } : undefined,
    );

    // 2. Đăng ký fast-path đẩy ngay BullMQ sau khi DB commit
    if (transaction) {
      transaction.afterCommit(() => {
        void fastPathDispatch(outboxEvent.eventId, payload);
      });
      return;
    }

    // Không cần await để tránh chặn HTTP response khi Redis lag nhẹ
    void fastPathDispatch(outboxEvent.eventId, payload);
  } catch (err: any) {
    if (transaction) {
      // Nếu ghi Outbox thất bại trong transaction nghiệp vụ -> throw để rollback, tuyệt đối không đẩy dữ liệu chưa commit
      throw err;
    }
    console.warn(
      "[MeiliOutbox] Không thể ghi outbox_events, fallback đẩy trực tiếp queue:",
      err?.message || err,
    );
    await addMeiliSyncJob(payload);
  }
}

export const meiliService = {
  syncOrUpdateMeiliData: async ({
    indexKey,
    data,
    transaction,
    isUpdate = false,
  }: {
    indexKey: string;
    data: any | any[];
    transaction?: Transaction;
    isUpdate?: boolean;
  }) => {
    const documents = Array.isArray(data) ? data : [data];
    if (documents.length === 0) return;

    await saveAndDispatchMeiliEvent(
      {
        action: isUpdate ? "update" : "add",
        indexKey,
        documents,
      },
      transaction,
    );
  },

  deleteMeiliData: async ({
    indexKey,
    idOrIds,
    transaction,
  }: {
    indexKey: string;
    idOrIds: number | string | (number | string)[];
    transaction?: Transaction;
  }) => {
    await saveAndDispatchMeiliEvent(
      {
        action: "delete",
        indexKey,
        idOrIds,
      },
      transaction,
    );
  },
};
