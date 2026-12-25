"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.authorizePlanConfirmAccess = void 0;
const express_1 = require("express");
const authMiddleware_1 = __importDefault(require("../../middlewares/authMiddleware"));
const permissionMiddleware_1 = require("../../middlewares/permissionMiddleware");
const planningPaperController_1 = require("../../controller/user/planning/planningPaperController");
const planningBoxController_1 = require("../../controller/user/planning/planningBoxController");
const planningStatusController_1 = require("../../controller/user/planning/planningStatusController");
const paperRequirementController_1 = require("../../controller/user/planning/paperRequirementController");
const planDeliveryConfirmController_1 = require("../../controller/user/planning/planDeliveryConfirmController");
const router = (0, express_1.Router)();
const authorizePlanAccess = ({ departments = [], permissions = [], requireDept = true, roles = [], } = {}) => (0, permissionMiddleware_1.authorizeAccess)({
    departments: [...new Set(["Operation", ...departments])],
    permissions: [...new Set(["plan", ...permissions])],
    roles,
    requireDept,
});
// ========================= PLANNING STATUS =========================
router.get("/planning-orders", authMiddleware_1.default, authorizePlanAccess({ departments: ["Sale"], permissions: ["sale"] }), planningStatusController_1.getOrderAccept);
router.post("/planning-orders", authMiddleware_1.default, authorizePlanAccess(), planningStatusController_1.planningOrder);
router.put("/planning-orders", authMiddleware_1.default, authorizePlanAccess(), planningStatusController_1.backOrderToReject);
// Planning stop
router.get("/planning-stops", authMiddleware_1.default, authorizePlanAccess({ departments: ["Sale", "QC"], permissions: ["sale", "QC"] }), planningStatusController_1.getPlanningStop);
router.put("/planning-stops", authMiddleware_1.default, authorizePlanAccess(), planningStatusController_1.cancelOrContinuePlannning);
// ========================= PLANNING PAPER =========================
router.get("/planning-papers", authMiddleware_1.default, planningPaperController_1.getPlanningPapers);
router.post("/planning-papers", authMiddleware_1.default, authorizePlanAccess(), planningPaperController_1.updateIndex_TimeRunning);
router.put("/planning-papers", authMiddleware_1.default, authorizePlanAccess(), planningPaperController_1.handleUpdatePlanningPapers);
router.post("/export", authMiddleware_1.default, authorizePlanAccess(), planningPaperController_1.exportExcelPlanningPaper);
// ========================= PLANNING BOX =========================
router.get("/planning-boxes", authMiddleware_1.default, planningBoxController_1.getPlanningBoxes);
router.post("/planning-boxes", authMiddleware_1.default, authorizePlanAccess(), planningBoxController_1.updateIndex_TimeRunningBox);
router.put("/planning-boxes", authMiddleware_1.default, authorizePlanAccess(), planningBoxController_1.updatePlanningBoxes);
// ========================= PAPER REQUIREMENTS =========================
router.get("/paper-requirements", authMiddleware_1.default, (0, permissionMiddleware_1.authorizeAccess)({ departments: ["Operation"], requireDept: true }), paperRequirementController_1.getPaperRequirements);
router.get("/paper-requirements/summary", authMiddleware_1.default, (0, permissionMiddleware_1.authorizeAccess)({ departments: ["Operation"] }), paperRequirementController_1.calculateSummaryByGhepKho);
// ========================= PLAN DELIVERY CONFIRM =========================
const authorizePlanConfirmAccess = (req, res, next) => {
    if (!req.user) {
        return res.status(401).json({ message: "Unauthorized: No user info" });
    }
    const role = (req.user.role ?? "").toLowerCase();
    const dept = (req.user.department ?? "").toLowerCase();
    const permissions = Array.isArray(req.user.permissions) ? req.user.permissions : [];
    if (role === "admin")
        return next();
    if (role === "auditor") {
        if (req.method.toUpperCase() === "GET")
            return next();
        return res.status(403).json({
            message: "Access denied: Tài khoản kiểm tra chỉ có quyền xem dữ liệu",
            errorCode: "READ_ONLY_ROLE",
        });
    }
    if (dept !== "operation") {
        return res.status(403).json({
            message: "Access denied: Chức năng này chỉ dành cho nhân sự thuộc phòng ban quản lý",
            errorCode: "DEPARTMENT_RESTRICTED",
        });
    }
    if (!permissions.includes("plan")) {
        return res.status(403).json({
            message: "Access denied: Bạn không có quyền xác nhận ngày giao hàng",
            errorCode: "ACCESS_DENIED",
        });
    }
    return next();
};
exports.authorizePlanConfirmAccess = authorizePlanConfirmAccess;
router.get("/delivery-confirmations", authMiddleware_1.default, exports.authorizePlanConfirmAccess, planDeliveryConfirmController_1.getOrdersWaitingPlanConfirm);
router.put("/delivery-confirmations", authMiddleware_1.default, exports.authorizePlanConfirmAccess, planDeliveryConfirmController_1.handlePlanDeliveryConfirmation);
// Socket notification
router.post("/notify-planning", authMiddleware_1.default, authorizePlanAccess(), planningPaperController_1.notifyUpdatePlanning);
exports.default = router;
//# sourceMappingURL=planningRoutes.js.map