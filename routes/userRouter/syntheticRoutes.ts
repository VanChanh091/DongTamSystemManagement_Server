import { Router } from "express";
import authenticate from "../../middlewares/authMiddleware";
import {
  exportExcelSyntheticPlanning,
  getSyntheticPlanning,
} from "../../controller/user/synthetic/synthetic.planningController";
import {
  completeOrder,
  exportExcelOrders,
  getAllSyntheticOrders,
} from "../../controller/user/synthetic/synthetic.orderController";
import { authorizeAccess } from "../../middlewares/permissionMiddleware";
import {
  getErrorProductionReport,
  getReportProduction,
  getReportProductionComparison,
  getReportProductionEntityComparison,
  getRevenueReport,
} from "../../controller/user/synthetic/synthetic.statisticController";

const router = Router();

//==========================ORDERS==========================
router.get("/orders", authenticate, getAllSyntheticOrders);
router.post(
  "/orders/export",
  authenticate,
  authorizeAccess({ departments: ["Accountant"], permissions: ["accountant"], requireDept: true }),
  exportExcelOrders,
);
router.put(
  "/orders",
  authenticate,
  authorizeAccess({ departments: ["Operation"], permissions: ["plan"], requireDept: true }),
  completeOrder,
);

//=========================PLANNING=========================
router.get("/planning", authenticate, getSyntheticPlanning);
router.post("/planning/export", authenticate, exportExcelSyntheticPlanning);

//=========================STATISTIC REPORT=========================
router.get("/report-revenue", authenticate, getRevenueReport);

router.get("/report-err-production", authenticate, getErrorProductionReport);

//==================PRODUCTION STAGE 1 REPORT====================
router.get("/report-production/comparison", authenticate, getReportProductionComparison);
router.get(
  "/report-production/entity-comparison",
  authenticate,
  getReportProductionEntityComparison,
);
router.get("/report-production", authenticate, getReportProduction);

export default router;
