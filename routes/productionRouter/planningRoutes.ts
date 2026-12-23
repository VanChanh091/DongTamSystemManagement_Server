import { Router } from "express";
import authenticate from "../../middlewares/authMiddleware";
import { authorizeAccess } from "../../middlewares/permissionMiddleware";
import {
  exportExcelPlanningPaper,
  getPlanningPapers,
  notifyUpdatePlanning,
  updateIndex_TimeRunning,
  handleUpdatePlanningPapers,
} from "../../controller/user/planning/planningPaperController";
import {
  getPlanningBoxes,
  updateIndex_TimeRunningBox,
  updatePlanningBoxes,
} from "../../controller/user/planning/planningBoxController";
import {
  getOrderAccept,
  getPlanningStop,
  planningOrder,
  cancelOrContinuePlannning,
  backOrderToReject,
} from "../../controller/user/planning/planningStatusController";
import {
  calculateSummaryByGhepKho,
  getPaperRequirements,
} from "../../controller/user/planning/paperRequirementController";
import {
  getOrdersWaitingPlanConfirm,
  handlePlanDeliveryConfirmation,
} from "../../controller/user/planning/planDeliveryConfirmController";
import { AuthorizeAccessParams } from "../../interface/types";

const router = Router();

const authorizePlanAccess = ({
  departments = [],
  permissions = [],
  requireDept = true,
  roles = [],
}: AuthorizeAccessParams = {}) =>
  authorizeAccess({
    departments: [...new Set(["Operation", ...departments])],
    permissions: [...new Set(["plan", ...permissions])],
    roles,
    requireDept,
  });

// ========================= PLANNING STATUS =========================
router.get(
  "/planning-orders",
  authenticate,
  authorizePlanAccess({ departments: ["Sale"], permissions: ["sale"] }),
  getOrderAccept,
);
router.post("/planning-orders", authenticate, authorizePlanAccess(), planningOrder);
router.put("/planning-orders", authenticate, authorizePlanAccess(), backOrderToReject);

// Planning stop
router.get(
  "/planning-stops",
  authenticate,
  authorizePlanAccess({ departments: ["Sale", "QC"], permissions: ["sale", "QC"] }),
  getPlanningStop,
);
router.put("/planning-stops", authenticate, authorizePlanAccess(), cancelOrContinuePlannning);

// ========================= PLANNING PAPER =========================
router.get("/planning-papers", authenticate, getPlanningPapers);
router.post("/planning-papers", authenticate, authorizePlanAccess(), updateIndex_TimeRunning);
router.put("/planning-papers", authenticate, authorizePlanAccess(), handleUpdatePlanningPapers);
router.post("/export", authenticate, authorizePlanAccess(), exportExcelPlanningPaper);

// ========================= PLANNING BOX =========================
router.get("/planning-boxes", authenticate, getPlanningBoxes);
router.post("/planning-boxes", authenticate, authorizePlanAccess(), updateIndex_TimeRunningBox);
router.put("/planning-boxes", authenticate, authorizePlanAccess(), updatePlanningBoxes);

// ========================= PAPER REQUIREMENTS =========================
router.get(
  "/paper-requirements",
  authenticate,
  authorizeAccess({ departments: ["Operation"], requireDept: true }),
  getPaperRequirements,
);
router.get(
  "/paper-requirements/summary",
  authenticate,
  authorizeAccess({ departments: ["Operation"] }),
  calculateSummaryByGhepKho,
);

// ========================= PLAN DELIVERY CONFIRM =========================
router.get(
  "/delivery-confirmations",
  authenticate,
  authorizePlanAccess(),
  getOrdersWaitingPlanConfirm,
);
router.put(
  "/delivery-confirmations",
  authenticate,
  authorizePlanAccess(),
  handlePlanDeliveryConfirmation,
);

// Socket notification
router.post("/notify-planning", authenticate, authorizePlanAccess(), notifyUpdatePlanning);

export default router;
