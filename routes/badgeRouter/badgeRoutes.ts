import Router from "express";
import authenticate from "../../middlewares/authMiddleware";
import { authorizeAccess } from "../../middlewares/permissionMiddleware";
import {
  countCreditRequest,
  countDebtDeduction,
  countDeliveryRequest,
  countOrderPending,
  countOrderPendingPlanning,
  countPlanDeliveryConfirm,
  countPlanningStop,
  countRequestPrepareGoods,
  countScrapPending,
  countScrapRejected,
  countWaitingCheck,
} from "../../controller/badge/badgeController";
import { AuthorizeAccessParams } from "../../interface/types";

const router = Router();

const authorizePlanningAccess = ({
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

const canAccessManagerSale = authorizePlanningAccess({
  departments: ["Sale"],
  permissions: ["sale"],
  // roles: ["manager"],
  requireDept: false,
});

//pending order
router.get(
  "/count-order-pending",
  authenticate,
  authorizeAccess({ departments: ["Sale"], roles: ["manager"], requireDept: true }),
  countOrderPending,
);

//order pending planning
router.get(
  "/count-pending-planning",
  authenticate,
  canAccessManagerSale,
  countOrderPendingPlanning,
);

//order waiting plan confirm delivery date
router.get(
  "/count-plan-delivery-confirm",
  authenticate,
  authorizePlanningAccess(),
  countPlanDeliveryConfirm,
);

//planning stop
router.get(
  "/count-planning-stop",
  authenticate,
  authorizePlanningAccess({ departments: ["QC", "Sale"], permissions: ["QC", "sale"] }),
  countPlanningStop,
);

//waiting check paper & box
router.get(
  "/count-waiting-check",
  authenticate,
  authorizeAccess({
    departments: ["QC", "Sale", "Operation", "Delivery"],
    requireDept: true,
  }),
  countWaitingCheck,
);

//scrap report pending (shift + pallet) waiting for production manager
router.get(
  "/count-scrap-pending",
  authenticate,
  authorizeAccess({
    departments: ["Production"],
    roles: ["manager"],
    requireDept: true,
  }),
  countScrapPending,
);

//scrap report rejected (shift + pallet)
router.get(
  "/count-scrap-rejected",
  authenticate,
  authorizeAccess({
    departments: ["Delivery"],
    permissions: ["storekeeper"],
    requireDept: true,
  }),
  countScrapRejected,
);

//delivery request
router.get(
  "/count-delivery-request",
  authenticate,
  authorizePlanningAccess(),
  countDeliveryRequest,
);

//prepare goods
router.get(
  "/count-prepare-goods",
  authenticate,
  authorizeAccess({ departments: ["Delivery"], permissions: ["delivery"], requireDept: true }),
  countRequestPrepareGoods,
);

//debt deduction
router.get(
  "/count-debt-deduction",
  authenticate,
  authorizeAccess({ departments: ["Accountant"], roles: ["manager"], requireDept: true }),
  countDebtDeduction,
);

//customer credit request
router.get(
  "/count-credit-request",
  authenticate,
  authorizeAccess({ departments: ["Sale"], roles: ["manager"], requireDept: true }),
  countCreditRequest,
);

export default router;
