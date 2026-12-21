"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.syncOrDeleteAllDataToMeili = void 0;
const syncMeili_1 = require("./syncMeili");
const syncFunctions = [
    syncMeili_1.syncCustomerToMeili,
    syncMeili_1.syncProductToMeili,
    syncMeili_1.syncEmployeeToMeili,
    syncMeili_1.syncOrderToMeili,
    syncMeili_1.syncPlanningPaperToMeili,
    syncMeili_1.syncPlanningBoxToMeili,
    syncMeili_1.syncInboundToMeili,
    syncMeili_1.syncOutboundToMeili,
    syncMeili_1.syncInventoryToMeili,
    syncMeili_1.syncReportPaperToMeili,
    syncMeili_1.syncReportBoxToMeili,
    syncMeili_1.syncDeliveryRequestToMeili,
    syncMeili_1.syncDashboardToMeili,
    syncMeili_1.syncScrapReportToMeili,
    syncMeili_1.syncInspectionPaperToMeili,
    syncMeili_1.syncInspectionBoxToMeili,
    syncMeili_1.syncInvWipSheetToMeili,
    syncMeili_1.syncDebtDeductionToMeili,
];
/**
 * Đồng bộ, reset hoặc xóa toàn bộ dữ liệu của tất cả các Index
 * @param options - boolean/string (tương thích cũ) hoặc { isDeleteAll, isResync }
 */
const syncOrDeleteAllDataToMeili = async (options) => {
    const normalizedOptions = typeof options === "string"
        ? { isDeleteAll: options === "true", isResync: false }
        : (0, syncMeili_1.parseSyncOptions)(options);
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
    }
    catch (error) {
        console.error(`--- ❌ Lỗi khi ${action} toàn bộ dữ liệu:`, error);
        throw error;
    }
};
exports.syncOrDeleteAllDataToMeili = syncOrDeleteAllDataToMeili;
//# sourceMappingURL=syncAllMeili.js.map