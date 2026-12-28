"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const authMiddleware_1 = __importDefault(require("../../middlewares/authMiddleware"));
const inboundHistoryController_1 = require("../../controller/user/warehouse/inboundHistoryController");
const outboundHistoryController_1 = require("../../controller/user/warehouse/outboundHistoryController");
const inventoryController_1 = require("../../controller/user/warehouse/inventoryController");
const permissionMiddleware_1 = require("../../middlewares/permissionMiddleware");
const router = (0, express_1.Router)();
const authorizeWarehouse = ({ departments = [], permissions = [], requireDept = true, } = {}) => (0, permissionMiddleware_1.authorizeAccess)({
    departments: [...new Set(["Accountant", ...departments])],
    permissions: [...new Set(["accountant", ...permissions])],
    requireDept,
});
//=====================CHECK AND INBOUND QTY========================
router.get("/waiting-check", authMiddleware_1.default, inboundHistoryController_1.getPlanningWaitingCheck);
//========================INBOUND HISTORY===========================
router.get("/inbound", authMiddleware_1.default, inboundHistoryController_1.getInboundHistory);
router.post("/inbound/export", authMiddleware_1.default, inboundHistoryController_1.exportExcelInbounds);
//========================OUTBOUND HISTORY===========================
router.get("/outbound", authMiddleware_1.default, outboundHistoryController_1.getOutboundHistory);
router.get("/outbound/detail", authMiddleware_1.default, outboundHistoryController_1.getOutboundDetail);
router.post("/outbound", authMiddleware_1.default, authorizeWarehouse({ departments: ["Delivery"], permissions: ["delivery"] }), outboundHistoryController_1.handleAddOrUpdateOutbound);
router.put("/outbound", authMiddleware_1.default, authorizeWarehouse({ departments: ["Delivery"], permissions: ["delivery"] }), outboundHistoryController_1.handleAddOrUpdateOutbound);
router.delete("/outbound", authMiddleware_1.default, authorizeWarehouse({ departments: ["Delivery"], permissions: ["delivery"] }), outboundHistoryController_1.deleteOutbound);
//auto complete dialog
router.get("/outbound/get-search", authMiddleware_1.default, outboundHistoryController_1.outboundAutoComplete);
//export file
router.post("/outbound/export", authMiddleware_1.default, outboundHistoryController_1.exportFilePDFOutbound);
router.post("/outbound/export-detail", authMiddleware_1.default, authorizeWarehouse(), outboundHistoryController_1.exportOutboundDetail);
//=====================INVENTORY & LOGS=========================
router.get("/inventory", authMiddleware_1.default, inventoryController_1.getAllInventory);
router.post("/inventory", authMiddleware_1.default, inventoryController_1.createNewInventory);
router.delete("/inventory/fee-order", authMiddleware_1.default, authorizeWarehouse(), inventoryController_1.deleteFeeOrder);
//inventory logs
router.post("/inventory-logs/migrate", authMiddleware_1.default, inventoryController_1.migrateInitialInventoryLogs);
router.post("/inventory-logs/export", authMiddleware_1.default, (0, permissionMiddleware_1.authorizeAccess)({
    departments: ["Operation", "Accountant"],
    permissions: ["plan"],
    requireDept: true,
}), inventoryController_1.exportInventoryByDate);
//=====================INVENTORY WIP SHEETS=========================
router.get("/inventory-wip-sheets", authMiddleware_1.default, inventoryController_1.getInventoryWipSheets);
router.post("/inventory-wip-sheets/export", authMiddleware_1.default, (0, permissionMiddleware_1.authorizeAccess)({
    departments: ["Accountant", "Operation"],
    permissions: ["accountant", "plan"],
    requireDept: false,
}), inventoryController_1.exportInvWipSheets);
//========================LIQUIDATION===========================
router.get("/liquidation", authMiddleware_1.default, inventoryController_1.getAllLiquidationInventory);
//========================TEST CRASH===========================
router.get("/test-crash", (req, res) => {
    throw new Error("Test lỗi 500 để bắn Telegram nè! 💣");
});
exports.default = router;
//# sourceMappingURL=warehouseRoutes.js.map