import { Router } from "express";
import authenticate from "../../middlewares/authMiddleware";
import {
  endShift,
  getCurrentShiftActive,
  startShift,
  submitQC,
} from "../../controller/user/QC/qcController";
import { authorizeAccess } from "../../middlewares/permissionMiddleware";
import { handleUpdateScrapReport } from "../../controller/user/scrap/scrapReportController";
import {
  checkingInspection,
  getQcInspectionErr,
} from "../../controller/user/QC/qcInspectionController";
import {
  createInspectionRequest,
  getInspectionRequest,
  getPendingInspectionRequests,
  qcReceivedRequest,
  updateInspectionRequest,
} from "../../controller/user/QC/inspectionRequestController";
import { AuthorizeAccessParams } from "../../interface/types";
import {
  allocateScrapPalletReport,
  previewAllocateScrapPallet,
  rejectScrapPalletReport,
} from "../../controller/user/scrap/scrapPalletController";

const router = Router();

const authorizeQcAccess = ({
  departments = [],
  permissions = [],
  requireDept = true,
}: AuthorizeAccessParams = {}) =>
  authorizeAccess({
    departments: [...new Set(["QC", ...departments])],
    permissions: [...new Set(["QC", ...permissions])],
    requireDept,
  });

//==================ORCHESTRATOR=======================
router.post("/submit", authenticate, authorizeQcAccess(), submitQC);

//====================QC SHIFT======================
router.get("/shift", authenticate, getCurrentShiftActive);
router.post("/shift/start", authenticate, authorizeQcAccess(), startShift);
router.put("/shift/end", authenticate, authorizeQcAccess(), endShift);

//==================INSPECTION REQUEST====================
router.get("/inspection-request/pending", authenticate, getPendingInspectionRequests);
router.get("/inspection-request/planning", authenticate, getInspectionRequest);
router.post("/inspection-request", authenticate, createInspectionRequest);
router.put("/inspection-request/receive", authenticate, authorizeQcAccess(), qcReceivedRequest);
router.put("/inspection-request", authenticate, authorizeQcAccess(), updateInspectionRequest);

//==================INSPECTION CHECK====================
router.post("/inspection", authenticate, authorizeQcAccess(), checkingInspection);

//using to check for producing
router.get("/inspection/check", authenticate, getQcInspectionErr);

//====================SCRAP REPORT======================
router.put("/scrap-report", authenticate, authorizeQcAccess(), handleUpdateScrapReport);

// ===================SCRAP PALLET======================
router.get(
  "/scrap-pallet/preview-allocate",
  authenticate,
  authorizeQcAccess(),
  previewAllocateScrapPallet,
);
router.post(
  "/scrap-pallet/reject",
  authenticate,
  authorizeQcAccess(),
  rejectScrapPalletReport,
);
router.post("/scrap-pallet/allocate", authenticate, authorizeQcAccess(), allocateScrapPalletReport);

export default router;
