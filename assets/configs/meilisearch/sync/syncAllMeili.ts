import { AppError } from "../../../../utils/appError";
import {
  parseSyncOptions,
  SyncOptions,
  syncCustomerToMeili,
  syncDashboardToMeili,
  syncDeliveryRequestToMeili,
  syncEmployeeToMeili,
  syncInboundToMeili,
  syncInventoryToMeili,
  syncOrderToMeili,
  syncOutboundToMeili,
  syncPlanningBoxToMeili,
  syncPlanningPaperToMeili,
  syncProductToMeili,
  syncReportBoxToMeili,
  syncReportPaperToMeili,
  syncScrapReportToMeili,
  syncInspectionPaperToMeili,
  syncInspectionBoxToMeili,
  syncInvWipSheetToMeili,
  syncDebtDeductionToMeili,
} from "./syncMeili";

export interface MeiliSyncEntry {
  key: string;
  indexName: string;
  fn: (options?: SyncOptions) => Promise<any>;
}

export const MEILI_SYNC_ENTRIES: MeiliSyncEntry[] = [
  { key: "customers", indexName: "customers", fn: syncCustomerToMeili },
  { key: "products", indexName: "products", fn: syncProductToMeili },
  { key: "employees", indexName: "employees", fn: syncEmployeeToMeili },
  { key: "orders", indexName: "orders", fn: syncOrderToMeili },
  { key: "papers", indexName: "planningPapers", fn: syncPlanningPaperToMeili },
  { key: "boxes", indexName: "planningBoxes", fn: syncPlanningBoxToMeili },
  { key: "scrapReports", indexName: "scrapReports", fn: syncScrapReportToMeili },
  { key: "inbound", indexName: "inboundHistories", fn: syncInboundToMeili },
  { key: "outbounds", indexName: "outbounds", fn: syncOutboundToMeili },
  { key: "inventory", indexName: "inventories", fn: syncInventoryToMeili },
  { key: "invWipSheets", indexName: "invWipSheets", fn: syncInvWipSheetToMeili },
  { key: "reportPapers", indexName: "reportPapers", fn: syncReportPaperToMeili },
  { key: "reportBoxes", indexName: "reportBoxes", fn: syncReportBoxToMeili },
  { key: "inspectionPaper", indexName: "inspection_papers", fn: syncInspectionPaperToMeili },
  { key: "inspectionBox", indexName: "inspection_boxes", fn: syncInspectionBoxToMeili },
  { key: "deliveryRequest", indexName: "deliveryRequest", fn: syncDeliveryRequestToMeili },
  { key: "dashboard", indexName: "dashboard", fn: syncDashboardToMeili },
  { key: "debtDeductions", indexName: "debtDeductions", fn: syncDebtDeductionToMeili },
];

const syncEntryLookup = new Map<string, MeiliSyncEntry>();
for (const entry of MEILI_SYNC_ENTRIES) {
  syncEntryLookup.set(entry.key.toLowerCase(), entry);
  syncEntryLookup.set(entry.indexName.toLowerCase(), entry);
}

export const MEILI_SYNC_FUNCTIONS: Record<string, (options?: SyncOptions) => Promise<any>> =
  Object.fromEntries(MEILI_SYNC_ENTRIES.map((entry) => [entry.key, entry.fn]));

export type AllSyncOptions =
  | string
  | boolean
  | {
      isDeleteAll?: boolean;
      isResync?: boolean;
      exclude?: string[];
    };

/**
 * Đồng bộ, reset hoặc xóa toàn bộ dữ liệu của tất cả các Index
 * @param options - boolean/string (tương thích cũ) hoặc { isDeleteAll, isResync, exclude }
 */
export const syncOrDeleteAllDataToMeili = async (options?: AllSyncOptions) => {
  const normalizedOptions =
    typeof options === "string"
      ? { isDeleteAll: options === "true", isResync: false }
      : parseSyncOptions(options);

  const rawExclude = typeof options === "object" && options !== null ? (options.exclude ?? []) : [];
  const excludedKeys = new Set<string>();
  const invalidExcludes: string[] = [];

  for (const rawName of rawExclude) {
    const trimmed = rawName.trim();
    if (!trimmed) continue;
    const entry = syncEntryLookup.get(trimmed.toLowerCase());
    if (!entry) {
      invalidExcludes.push(trimmed);
    } else {
      excludedKeys.add(entry.key);
    }
  }

  if (invalidExcludes.length > 0) {
    const supportedKeys = MEILI_SYNC_ENTRIES.map((e) => e.key).join(", ");
    throw AppError.BadRequest(
      `Các bảng exclude không hợp lệ: ${invalidExcludes.join(", ")}. Danh sách hợp lệ: ${supportedKeys}`,
      "INVALID_EXCLUDE_ENTITY",
    );
  }

  const targetEntries = MEILI_SYNC_ENTRIES.filter((entry) => !excludedKeys.has(entry.key));
  const excluded = Array.from(excludedKeys);
  const synced = targetEntries.map((entry) => entry.key);

  const action = normalizedOptions.isDeleteAll
    ? "Xóa"
    : normalizedOptions.isResync
      ? "Reset & Đồng bộ lại"
      : "Đồng bộ";
  const excludeNote = excluded.length > 0 ? ` (bỏ qua: ${excluded.join(", ")})` : "";
  console.log(`--- 🔄 Bắt đầu ${action} Meilisearch${excludeNote} ---`);

  if (targetEntries.length === 0) {
    console.log(`--- ℹ️ Không có bảng nào cần ${action} (đã exclude toàn bộ) ---`);
    return { synced, excluded, results: [] };
  }

  try {
    const tasks = targetEntries.map((entry) => entry.fn(normalizedOptions));
    const results = await Promise.all(tasks);

    console.log(`--- ✅ Hoàn tất ${action}. Số tác vụ: ${results.length}${excludeNote} ---`);
    return { synced, excluded, results };
  } catch (error) {
    console.error(`--- ❌ Lỗi khi ${action} toàn bộ dữ liệu:`, error);
    throw error;
  }
};
