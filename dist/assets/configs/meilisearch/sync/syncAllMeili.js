"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.syncOrDeleteAllDataToMeili = exports.MEILI_SYNC_FUNCTIONS = exports.MEILI_SYNC_ENTRIES = void 0;
const appError_1 = require("../../../../utils/appError");
const syncMeili_1 = require("./syncMeili");
exports.MEILI_SYNC_ENTRIES = [
    { key: "customers", indexName: "customers", fn: syncMeili_1.syncCustomerToMeili },
    { key: "products", indexName: "products", fn: syncMeili_1.syncProductToMeili },
    { key: "employees", indexName: "employees", fn: syncMeili_1.syncEmployeeToMeili },
    { key: "orders", indexName: "orders", fn: syncMeili_1.syncOrderToMeili },
    { key: "papers", indexName: "planningPapers", fn: syncMeili_1.syncPlanningPaperToMeili },
    { key: "boxes", indexName: "planningBoxes", fn: syncMeili_1.syncPlanningBoxToMeili },
    { key: "scrapReports", indexName: "scrapReports", fn: syncMeili_1.syncScrapReportToMeili },
    { key: "inbound", indexName: "inboundHistories", fn: syncMeili_1.syncInboundToMeili },
    { key: "outbounds", indexName: "outbounds", fn: syncMeili_1.syncOutboundToMeili },
    { key: "inventory", indexName: "inventories", fn: syncMeili_1.syncInventoryToMeili },
    { key: "invWipSheets", indexName: "invWipSheets", fn: syncMeili_1.syncInvWipSheetToMeili },
    { key: "reportPapers", indexName: "reportPapers", fn: syncMeili_1.syncReportPaperToMeili },
    { key: "reportBoxes", indexName: "reportBoxes", fn: syncMeili_1.syncReportBoxToMeili },
    { key: "inspectionPaper", indexName: "inspection_papers", fn: syncMeili_1.syncInspectionPaperToMeili },
    { key: "inspectionBox", indexName: "inspection_boxes", fn: syncMeili_1.syncInspectionBoxToMeili },
    { key: "deliveryRequest", indexName: "deliveryRequest", fn: syncMeili_1.syncDeliveryRequestToMeili },
    { key: "dashboard", indexName: "dashboard", fn: syncMeili_1.syncDashboardToMeili },
    { key: "debtDeductions", indexName: "debtDeductions", fn: syncMeili_1.syncDebtDeductionToMeili },
];
const syncEntryLookup = new Map();
for (const entry of exports.MEILI_SYNC_ENTRIES) {
    syncEntryLookup.set(entry.key.toLowerCase(), entry);
    syncEntryLookup.set(entry.indexName.toLowerCase(), entry);
}
exports.MEILI_SYNC_FUNCTIONS = Object.fromEntries(exports.MEILI_SYNC_ENTRIES.map((entry) => [entry.key, entry.fn]));
/**
 * Đồng bộ, reset hoặc xóa toàn bộ dữ liệu của tất cả các Index
 * @param options - boolean/string (tương thích cũ) hoặc { isDeleteAll, isResync, exclude }
 */
const syncOrDeleteAllDataToMeili = async (options) => {
    const normalizedOptions = typeof options === "string"
        ? { isDeleteAll: options === "true", isResync: false }
        : (0, syncMeili_1.parseSyncOptions)(options);
    const rawExclude = typeof options === "object" && options !== null ? (options.exclude ?? []) : [];
    const excludedKeys = new Set();
    const invalidExcludes = [];
    for (const rawName of rawExclude) {
        const trimmed = rawName.trim();
        if (!trimmed)
            continue;
        const entry = syncEntryLookup.get(trimmed.toLowerCase());
        if (!entry) {
            invalidExcludes.push(trimmed);
        }
        else {
            excludedKeys.add(entry.key);
        }
    }
    if (invalidExcludes.length > 0) {
        const supportedKeys = exports.MEILI_SYNC_ENTRIES.map((e) => e.key).join(", ");
        throw appError_1.AppError.BadRequest(`Các bảng exclude không hợp lệ: ${invalidExcludes.join(", ")}. Danh sách hợp lệ: ${supportedKeys}`, "INVALID_EXCLUDE_ENTITY");
    }
    const targetEntries = exports.MEILI_SYNC_ENTRIES.filter((entry) => !excludedKeys.has(entry.key));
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
    }
    catch (error) {
        console.error(`--- ❌ Lỗi khi ${action} toàn bộ dữ liệu:`, error);
        throw error;
    }
};
exports.syncOrDeleteAllDataToMeili = syncOrDeleteAllDataToMeili;
//# sourceMappingURL=syncAllMeili.js.map