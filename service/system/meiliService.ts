import { Transaction } from "sequelize";
import { meiliClient } from "../../assets/configs/connect/meilisearch.connect";
import { addMeiliSyncJob } from "../../assets/configs/queue/meiliSync.queue";

const DIRECT_TIMEOUT_MS = 1500;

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

    const performSyncOrUpdate = async () => {
      // 1. Ưu tiên đẩy vào BullMQ Queue (có retry tự động nếu Meilisearch rớt mạng)
      const queued = await addMeiliSyncJob({
        action: isUpdate ? "update" : "add",
        indexKey,
        documents,
      });
      if (queued) return;

      // 2. Nếu Redis đang down -> gọi trực tiếp Meilisearch có timeout 1.5s, không throw lỗi
      try {
        const index = meiliClient.index(indexKey);
        const op = isUpdate ? index.updateDocuments(documents) : index.addDocuments(documents);
        await Promise.race([
          op,
          new Promise<never>((_, reject) =>
            setTimeout(() => reject(new Error("Meili direct sync timeout")), DIRECT_TIMEOUT_MS),
          ),
        ]);
      } catch (error: any) {
        console.warn(`[Meili] Direct sync failed for ${indexKey}:`, error?.message || error);
      }
    };

    if (transaction) {
      transaction.afterCommit(() => {
        void performSyncOrUpdate();
      });
      return;
    }

    await performSyncOrUpdate();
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
    const performDelete = async () => {
      const queued = await addMeiliSyncJob({
        action: "delete",
        indexKey,
        idOrIds,
      });
      if (queued) return;

      try {
        const index = meiliClient.index(indexKey);
        const op = Array.isArray(idOrIds)
          ? index.deleteDocuments(idOrIds.map((id) => String(id)))
          : index.deleteDocument(idOrIds);
        await Promise.race([
          op,
          new Promise<never>((_, reject) =>
            setTimeout(() => reject(new Error("Meili direct delete timeout")), DIRECT_TIMEOUT_MS),
          ),
        ]);
      } catch (error: any) {
        console.warn(`[Meili] Direct delete failed for ${indexKey}:`, error?.message || error);
      }
    };

    if (transaction) {
      transaction.afterCommit(() => {
        void performDelete();
      });
      return;
    }

    await performDelete();
  },
};
