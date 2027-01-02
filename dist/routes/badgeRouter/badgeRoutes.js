"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = __importDefault(require("express"));
const authMiddleware_1 = __importDefault(require("../../middlewares/authMiddleware"));
const permissionMiddleware_1 = require("../../middlewares/permissionMiddleware");
const badgeController_1 = require("../../controller/badge/badgeController");
const router = (0, express_1.default)();
const authorizePlanningAccess = ({ departments = [], permissions = [], requireDept = true, roles = [], } = {}) => (0, permissionMiddleware_1.authorizeAccess)({
    departments: [...new Set(["Operation", ...departments])],
    permissions: [...new Set(["plan", ...permissions])],
    roles,
    requireDept,
});
const canAccessManagerSale = authorizePlanningAccess({
    departments: ["Sale"],
    permissions: ["sale"],
    // roles: ["manager"],
    requireDept: false,
});
//pending order
router.get("/count-order-pending", authMiddleware_1.default, (0, permissionMiddleware_1.authorizeAccess)({ departments: ["Sale"], roles: ["manager"], requireDept: true }), badgeController_1.countOrderPending);
//order pending planning
router.get("/count-pending-planning", authMiddleware_1.default, canAccessManagerSale, badgeController_1.countOrderPendingPlanning);
//order waiting plan confirm delivery date
router.get("/count-plan-delivery-confirm", authMiddleware_1.default, authorizePlanningAccess(), badgeController_1.countPlanDeliveryConfirm);
//planning stop
router.get("/count-planning-stop", authMiddleware_1.default, authorizePlanningAccess({ departments: ["QC", "Sale"], permissions: ["QC", "sale"] }), badgeController_1.countPlanningStop);
//waiting check paper & box
router.get("/count-waiting-check", authMiddleware_1.default, (0, permissionMiddleware_1.authorizeAccess)({
    departments: ["QC", "Sale", "Operation", "Delivery"],
    requireDept: true,
}), badgeController_1.countWaitingCheck);
//scrap report pending (shift + pallet) waiting for production manager
router.get("/count-scrap-pending", authMiddleware_1.default, (0, permissionMiddleware_1.authorizeAccess)({
    departments: ["Production"],
    roles: ["manager"],
    requireDept: true,
}), badgeController_1.countScrapPending);
//scrap report rejected (shift + pallet)
router.get("/count-scrap-rejected", authMiddleware_1.default, (0, permissionMiddleware_1.authorizeAccess)({
    departments: ["Delivery"],
    permissions: ["storekeeper"],
    requireDept: true,
}), badgeController_1.countScrapRejected);
//delivery request
router.get("/count-delivery-request", authMiddleware_1.default, authorizePlanningAccess(), badgeController_1.countDeliveryRequest);
//prepare goods
router.get("/count-prepare-goods", authMiddleware_1.default, (0, permissionMiddleware_1.authorizeAccess)({ departments: ["Delivery"], permissions: ["delivery"], requireDept: true }), badgeController_1.countRequestPrepareGoods);
//debt deduction
router.get("/count-debt-deduction", authMiddleware_1.default, (0, permissionMiddleware_1.authorizeAccess)({ departments: ["Accountant"], roles: ["manager"], requireDept: true }), badgeController_1.countDebtDeduction);
//customer credit request
router.get("/count-credit-request", authMiddleware_1.default, (0, permissionMiddleware_1.authorizeAccess)({ departments: ["Sale"], roles: ["manager"], requireDept: true }), badgeController_1.countCreditRequest);
exports.default = router;
//# sourceMappingURL=badgeRoutes.js.map