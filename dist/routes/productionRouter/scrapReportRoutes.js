"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const authMiddleware_1 = __importDefault(require("../../middlewares/authMiddleware"));
const permissionMiddleware_1 = require("../../middlewares/permissionMiddleware");
const scrapReportController_1 = require("../../controller/user/scrap/scrapReportController");
const scrapPalletController_1 = require("../../controller/user/scrap/scrapPalletController");
const router = (0, express_1.Router)();
const authorizeStorekeeperAccess = () => (0, permissionMiddleware_1.authorizeAccess)({
    departments: ["Delivery"],
    permissions: ["storekeeper"],
    requireDept: true,
});
const authorizeProductionManagerAccess = () => (0, permissionMiddleware_1.authorizeAccess)({
    departments: ["Production"],
    roles: ["manager"],
    requireDept: true,
});
// Cả Thủ kho và Quản lý Sản xuất đều đọc được danh sách phiếu phế liệu
const authorizeScrapReadAccess = () => (0, permissionMiddleware_1.authorizeAccess)({
    departments: ["Delivery", "Production"],
    permissions: ["storekeeper"],
    requireDept: true,
});
// ==================== SCRAP REPORT ====================
router.get("/", authMiddleware_1.default, authorizeScrapReadAccess(), scrapReportController_1.getAllScrapReports);
router.post("/", authMiddleware_1.default, authorizeStorekeeperAccess(), scrapReportController_1.createScrapReport);
router.put("/", authMiddleware_1.default, authorizeStorekeeperAccess(), scrapReportController_1.updateScrapReport);
router.delete("/", authMiddleware_1.default, authorizeStorekeeperAccess(), scrapReportController_1.deleteScrapReport);
router.post("/export", authMiddleware_1.default, authorizeStorekeeperAccess(), scrapReportController_1.exportExcelScrapReports);
router.put("/review", authMiddleware_1.default, authorizeProductionManagerAccess(), scrapReportController_1.handleUpdateScrapReport);
// ==================== SCRAP PALLET ====================
router.get("/pallet", authMiddleware_1.default, authorizeScrapReadAccess(), scrapPalletController_1.listScrapPalletReports);
router.post("/pallet", authMiddleware_1.default, authorizeStorekeeperAccess(), scrapPalletController_1.createScrapPalletReport);
router.put("/pallet", authMiddleware_1.default, authorizeStorekeeperAccess(), scrapPalletController_1.updateScrapPalletReport);
router.delete("/pallet", authMiddleware_1.default, authorizeStorekeeperAccess(), scrapPalletController_1.deleteScrapPalletReport);
router.post("/pallet/reject", authMiddleware_1.default, authorizeProductionManagerAccess(), scrapPalletController_1.rejectScrapPalletReport);
router.post("/pallet/allocate", authMiddleware_1.default, authorizeProductionManagerAccess(), scrapPalletController_1.allocateScrapPalletReport);
exports.default = router;
//# sourceMappingURL=scrapReportRoutes.js.map