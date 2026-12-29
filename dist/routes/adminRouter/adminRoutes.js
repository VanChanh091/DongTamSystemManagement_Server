"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const authMiddleware_1 = __importDefault(require("../../middlewares/authMiddleware"));
const permissionMiddleware_1 = require("../../middlewares/permissionMiddleware");
const adminMachineController_1 = require("../../controller/admin/adminMachineController");
const adminWasteNormController_1 = require("../../controller/admin/adminWasteNormController");
const adminController_1 = require("../../controller/admin/adminController");
const adminPaperCodeController_1 = require("../../controller/admin/adminPaperCodeController");
const actionPlanController_1 = require("../../controller/actionPlan/actionPlanController");
const adminConfigController_1 = require("../../controller/admin/adminConfigController");
const router = (0, express_1.Router)();
const authorizeAdmin = () => (0, permissionMiddleware_1.authorizeAccess)({});
const authorizeManagerSale = () => (0, permissionMiddleware_1.authorizeAccess)({ departments: ["Sale"], roles: ["manager"], requireDept: true });
// Admin routes for managing orders authorizeAdmin(),
//===============================ORDERS=====================================
router.get("/orders", authMiddleware_1.default, authorizeManagerSale(), adminController_1.getOrderPending);
router.post("/orders/send-otp", authMiddleware_1.default, authorizeManagerSale(), adminController_1.requestOtpCode);
router.post("/orders/escalate", authMiddleware_1.default, authorizeManagerSale(), adminController_1.escalateOrderToAdmin);
router.put("/orders", authMiddleware_1.default, authorizeManagerSale(), adminController_1.updateStatusAdmin);
//===============================USERS=====================================
router.get("/users", authMiddleware_1.default, authorizeAdmin(), adminController_1.getUsersExcludeAdmin);
router.put("/users", authMiddleware_1.default, authorizeAdmin(), adminController_1.updateInfoUser);
router.delete("/users", authMiddleware_1.default, authorizeAdmin(), adminController_1.deleteUser);
//===============================MACHINE PAPER=====================================
router.get("/machine-papers", authMiddleware_1.default, authorizeAdmin(), adminMachineController_1.getMachinePapers);
router.post("/machine-papers", authMiddleware_1.default, authorizeAdmin(), adminMachineController_1.createMachinePaper);
router.put("/machine-papers", authMiddleware_1.default, authorizeAdmin(), adminMachineController_1.updateMachinePaper);
router.delete("/machine-papers", authMiddleware_1.default, authorizeAdmin(), adminMachineController_1.deleteMachinePaper);
//using to get machine for FE
router.get("/machine-papers/machine-name", authMiddleware_1.default, adminMachineController_1.getRawMachinePapers);
//===============================MACHINE BOX=====================================
router.get("/machine-boxes", authMiddleware_1.default, authorizeAdmin(), adminMachineController_1.getMachineBoxes);
router.post("/machine-boxes", authMiddleware_1.default, authorizeAdmin(), adminMachineController_1.createMachineBox);
router.put("/machine-boxes", authMiddleware_1.default, authorizeAdmin(), adminMachineController_1.updateMachineBox);
router.delete("/machine-boxes", authMiddleware_1.default, authorizeAdmin(), adminMachineController_1.deleteMachineBox);
//===============================WASTE NORM PAPER=====================================
router.get("/waste-norms/papers", authMiddleware_1.default, authorizeAdmin(), adminWasteNormController_1.getWastePapers);
router.post("/waste-norms/papers", authMiddleware_1.default, authorizeAdmin(), adminWasteNormController_1.createWastePaper);
router.put("/waste-norms/papers", authMiddleware_1.default, authorizeAdmin(), adminWasteNormController_1.updateWastePaper);
router.delete("/waste-norms/papers", authMiddleware_1.default, authorizeAdmin(), adminWasteNormController_1.deleteWastePaper);
//===============================WASTE NORM BOX=====================================
router.get("/waste-norms/boxes", authMiddleware_1.default, authorizeAdmin(), adminWasteNormController_1.getWasteBoxes);
router.post("/waste-norms/boxes", authMiddleware_1.default, authorizeAdmin(), adminWasteNormController_1.createWasteBox);
router.put("/waste-norms/boxes", authMiddleware_1.default, authorizeAdmin(), adminWasteNormController_1.updateWasteBox);
router.delete("/waste-norms/boxes", authMiddleware_1.default, authorizeAdmin(), adminWasteNormController_1.deleteWasteBox);
//===============================WAVE CREST COEFFICIENT=====================================
router.get("/wave-crest-coeff", authMiddleware_1.default, authorizeAdmin(), adminController_1.getWaveCrestCoefficient);
router.post("/wave-crest-coeff", authMiddleware_1.default, authorizeAdmin(), adminController_1.createWaveCrest);
router.put("/wave-crest-coeff", authMiddleware_1.default, authorizeAdmin(), adminController_1.updateWaveCrest);
router.delete("/wave-crest-coeff", authMiddleware_1.default, authorizeAdmin(), adminController_1.deleteWaveCrest);
//===============================CRITERIA=====================================
router.get("/criterias", authMiddleware_1.default, (0, permissionMiddleware_1.authorizeAccess)({ departments: ["QC"], permissions: ["QC"], requireDept: true }), adminController_1.getAllQcCriteria);
router.post("/criterias", authMiddleware_1.default, authorizeAdmin(), adminController_1.createNewCriteria);
router.put("/criterias", authMiddleware_1.default, authorizeAdmin(), adminController_1.updateCriteria);
router.delete("/criterias", authMiddleware_1.default, authorizeAdmin(), adminController_1.deleteCriteria);
//===============================CRITERIA CHECK=====================================
router.get("/criteria-check", authMiddleware_1.default, adminController_1.getAllCriteriaCheck);
router.post("/criteria-check", authMiddleware_1.default, authorizeAdmin(), adminController_1.createNewCriteriaCheck);
router.put("/criteria-check", authMiddleware_1.default, authorizeAdmin(), adminController_1.updateCriteriaCheck);
router.delete("/criteria-check", authMiddleware_1.default, authorizeAdmin(), adminController_1.deleteCriteriaCheck);
//===============================FLUTE RATIO=====================================
router.get("/flute-ratios", authMiddleware_1.default, authorizeAdmin(), adminController_1.getAllFluteRatio);
router.post("/flute-ratios", authMiddleware_1.default, authorizeAdmin(), adminController_1.createFluteRatio);
router.put("/flute-ratios", authMiddleware_1.default, authorizeAdmin(), adminController_1.updateFluteRatio);
router.delete("/flute-ratios", authMiddleware_1.default, authorizeAdmin(), adminController_1.deleteFluteRatio);
//===============================VEHICLE=====================================
router.get("/vehicles", authMiddleware_1.default, adminController_1.getAllVehicle);
router.post("/vehicles", authMiddleware_1.default, authorizeAdmin(), adminController_1.createNewVehicle);
router.put("/vehicles", authMiddleware_1.default, authorizeAdmin(), adminController_1.updateVehicle);
router.delete("/vehicles", authMiddleware_1.default, authorizeAdmin(), adminController_1.deleteVehicle);
// =========================== SUPPLIERS =================================
router.get("/suppliers", authMiddleware_1.default, adminPaperCodeController_1.getAllSuppliers);
router.post("/suppliers", authMiddleware_1.default, authorizeAdmin(), adminPaperCodeController_1.createSupplier);
router.put("/suppliers", authMiddleware_1.default, authorizeAdmin(), adminPaperCodeController_1.handleUpdateSupplier);
// ========================== PAPER TYPES ================================
router.get("/paper-types", authMiddleware_1.default, adminPaperCodeController_1.getAllPaperTypes);
router.post("/paper-types", authMiddleware_1.default, authorizeAdmin(), adminPaperCodeController_1.createPaperType);
router.put("/paper-types", authMiddleware_1.default, authorizeAdmin(), adminPaperCodeController_1.updatePaperType);
// ====================== PAPER BASIS WEIGHTS ============================
router.get("/paper-basis-weights", authMiddleware_1.default, adminPaperCodeController_1.getAllBasisWeights);
router.post("/paper-basis-weights", authMiddleware_1.default, authorizeAdmin(), adminPaperCodeController_1.createBasisWeight);
router.put("/paper-basis-weights", authMiddleware_1.default, authorizeAdmin(), adminPaperCodeController_1.updateBasisWeight);
// ====================== SUPPLIER PAPER CODES ===========================
router.get("/supplier-paper-codes", authMiddleware_1.default, authorizeAdmin(), adminPaperCodeController_1.getAllSupplierPaperCodes);
router.post("/supplier-paper-codes", authMiddleware_1.default, authorizeAdmin(), adminPaperCodeController_1.createSupplierPaperCode);
router.put("/supplier-paper-codes", authMiddleware_1.default, authorizeAdmin(), adminPaperCodeController_1.updateSupplierPaperCode);
// ====================== PAPER CLASSIFICATIONS ==========================
router.get("/paper-classifications", authMiddleware_1.default, authorizeAdmin(), adminPaperCodeController_1.getAllPaperClassifications);
router.post("/paper-classifications", authMiddleware_1.default, authorizeAdmin(), adminPaperCodeController_1.createPaperClassification);
router.put("/paper-classifications", authMiddleware_1.default, authorizeAdmin(), adminPaperCodeController_1.updatePaperClassification);
// ====================== ACTION PLAN ==========================
router.get("/action-plan", authMiddleware_1.default, actionPlanController_1.getYearlyActionPlan);
router.post("/action-plan/targets", authMiddleware_1.default, authorizeAdmin(), actionPlanController_1.saveYearlyTargets);
router.post("/action-plan/debt-snapshot", authMiddleware_1.default, authorizeAdmin(), actionPlanController_1.triggerDebtSnapshot);
// ====================== DELIVERY LEAD TIME ==========================
router.get("/delivery-lead-times", authMiddleware_1.default, adminConfigController_1.getDeliveryLeadTimes);
router.post("/delivery-lead-times", authMiddleware_1.default, authorizeAdmin(), adminConfigController_1.handleDeliveryLeadTime);
router.put("/delivery-lead-times", authMiddleware_1.default, authorizeAdmin(), adminConfigController_1.handleDeliveryLeadTime);
router.delete("/delivery-lead-times", authMiddleware_1.default, authorizeAdmin(), adminConfigController_1.deleteDeliveryLeadTime);
// ====================== COMPANY POSITION ==========================
router.get("/positions", authMiddleware_1.default, (0, permissionMiddleware_1.authorizeAccess)({ departments: ["HR"], permissions: ["HR"], requireDept: true }), adminConfigController_1.getCompanyPositions);
router.post("/positions", authMiddleware_1.default, authorizeAdmin(), adminConfigController_1.createCompanyPosition);
router.put("/positions", authMiddleware_1.default, authorizeAdmin(), adminConfigController_1.updateCompanyPosition);
router.delete("/positions", authMiddleware_1.default, authorizeAdmin(), adminConfigController_1.deleteCompanyPosition);
exports.default = router;
//# sourceMappingURL=adminRoutes.js.map