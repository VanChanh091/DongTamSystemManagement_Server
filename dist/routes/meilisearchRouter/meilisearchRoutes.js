"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const authMiddleware_1 = __importDefault(require("../../middlewares/authMiddleware"));
const syncMeili_1 = require("../../assets/configs/meilisearch/sync/syncMeili");
const appError_1 = require("../../utils/appError");
const syncAllMeili_1 = require("../../assets/configs/meilisearch/sync/syncAllMeili");
const router = (0, express_1.Router)();
const syncFunctions = {
    customers: syncMeili_1.syncCustomerToMeili,
    products: syncMeili_1.syncProductToMeili,
    orders: syncMeili_1.syncOrderToMeili,
    employees: syncMeili_1.syncEmployeeToMeili,
    papers: syncMeili_1.syncPlanningPaperToMeili,
    boxes: syncMeili_1.syncPlanningBoxToMeili,
    scrapReports: syncMeili_1.syncScrapReportToMeili,
    inbound: syncMeili_1.syncInboundToMeili,
    inventory: syncMeili_1.syncInventoryToMeili,
    invWipSheets: syncMeili_1.syncInvWipSheetToMeili,
    outbounds: syncMeili_1.syncOutboundToMeili,
    reportPapers: syncMeili_1.syncReportPaperToMeili,
    reportBoxes: syncMeili_1.syncReportBoxToMeili,
    deliveryRequest: syncMeili_1.syncDeliveryRequestToMeili,
    inspectionPaper: syncMeili_1.syncInspectionPaperToMeili,
    inspectionBox: syncMeili_1.syncInspectionBoxToMeili,
    dashboard: syncMeili_1.syncDashboardToMeili,
    debtDeductions: syncMeili_1.syncDebtDeductionToMeili,
};
const parseSyncQuery = (query) => {
    const { isDeleteAll, isResync, mode } = query;
    return {
        isDeleteAll: isDeleteAll === "true" || mode === "delete",
        isResync: isResync === "true" || mode === "resync",
    };
};
router.get("/:entity", authMiddleware_1.default, async (req, res, next) => {
    try {
        const { entity } = req.params;
        const { isDeleteAll: shouldDeleteOnly, isResync: shouldResync } = parseSyncQuery(req.query);
        const syncFn = syncFunctions[entity];
        if (!syncFn) {
            throw appError_1.AppError.BadRequest(`Thực thể '${entity}' không được hỗ trợ đồng bộ`, "INVALID_SYNC_ENTITY");
        }
        // Thực hiện gọi hàm sync tương ứng
        await syncFn({
            isDeleteAll: shouldDeleteOnly,
            isResync: shouldResync,
        });
        const actionMessage = shouldDeleteOnly
            ? `Delete all data of ${entity} from Meilisearch successfully`
            : shouldResync
                ? `Reset and re-sync ${entity} to Meilisearch successfully`
                : `Sync ${entity} to Meilisearch successfully`;
        return res.status(200).json({ message: actionMessage });
    }
    catch (error) {
        next(error);
    }
});
router.delete("/", authMiddleware_1.default, async (req, res, next) => {
    try {
        const { indexName } = req.query;
        await (0, syncMeili_1.resetMeiliIndex)(indexName);
        return res.status(200).json({ message: `Delete ${indexName} from Meilisearch successfully` });
    }
    catch (error) {
        next(error);
    }
});
router.delete("/all", authMiddleware_1.default, async (req, res, next) => {
    try {
        const { isDeleteAll, isResync } = parseSyncQuery(req.query);
        await (0, syncAllMeili_1.syncOrDeleteAllDataToMeili)({ isDeleteAll, isResync });
        const actionMessage = isDeleteAll
            ? "Delete all data from Meilisearch successfully"
            : isResync
                ? "Reset and re-sync all data to Meilisearch successfully"
                : "Sync all data to Meilisearch successfully";
        return res.status(200).json({ message: actionMessage });
    }
    catch (error) {
        next(error);
    }
});
exports.default = router;
//# sourceMappingURL=meilisearchRoutes.js.map