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

const syncFunctions = [
  syncCustomerToMeili,
  syncProductToMeili,
  syncEmployeeToMeili,
  syncOrderToMeili,
  syncPlanningPaperToMeili,
  syncPlanningBoxToMeili,
  syncInboundToMeili,
  syncOutboundToMeili,
  syncInventoryToMeili,
  syncReportPaperToMeili,
  syncReportBoxToMeili,
  syncDeliveryRequestToMeili,
  syncDashboardToMeili,
  syncScrapReportToMeili,
  syncInspectionPaperToMeili,
  syncInspectionBoxToMeili,
  syncInvWipSheetToMeili,
  syncDebtDeductionToMeili,
];

/**
 * Đồng bộ, reset hoặc xóa toàn bộ dữ liệu của tất cả các Index
 * @param options - boolean/string (tương thích cũ) hoặc { isDeleteAll, isResync }
 */
export const syncOrDeleteAllDataToMeili = async (options?: SyncOptions | string) => {
  const normalizedOptions =
    typeof options === "string"
      ? { isDeleteAll: options === "true", isResync: false }
      : parseSyncOptions(options);

  const action = normalizedOptions.isDeleteAll
    ? "Xóa"
    : normalizedOptions.isResync
      ? "Reset & Đồng bộ lại"
      : "Đồng bộ";
  console.log(`--- 🔄 Bắt đầu ${action} toàn bộ Meilisearch ---`);

  try {
    const tasks = syncFunctions.map((fn) => fn(normalizedOptions));
    const results = await Promise.all(tasks);

    console.log(`--- ✅ Hoàn tất ${action} tất cả. Số tác vụ: ${results.length} ---`);
    return results;
  } catch (error) {
    console.error(`--- ❌ Lỗi khi ${action} toàn bộ dữ liệu:`, error);
    throw error;
  }
};
