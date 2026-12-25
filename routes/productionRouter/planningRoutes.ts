import { Router, Request, Response, NextFunction } from "express";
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
export const authorizePlanConfirmAccess = (req: Request, res: Response, next: NextFunction) => {
  if (!req.user) {
    return res.status(401).json({ message: "Unauthorized: No user info" });
  }
  const role = (req.user.role ?? "").toLowerCase();
  const dept = (req.user.department ?? "").toLowerCase();
  const permissions = Array.isArray(req.user.permissions) ? req.user.permissions : [];

  if (role === "admin") return next();
  if (role === "auditor") {
    if (req.method.toUpperCase() === "GET") return next();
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

router.get(
  "/delivery-confirmations",
  authenticate,
  authorizePlanConfirmAccess,
  getOrdersWaitingPlanConfirm,
);
router.put(
  "/delivery-confirmations",
  authenticate,
  authorizePlanConfirmAccess,
  handlePlanDeliveryConfirmation,
);

// Socket notification
router.post("/notify-planning", authenticate, authorizePlanAccess(), notifyUpdatePlanning);

export default router;
