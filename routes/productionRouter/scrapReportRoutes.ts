import { Router } from "express";
import authenticate from "../../middlewares/authMiddleware";
import { authorizeAccess } from "../../middlewares/permissionMiddleware";
import {
  createScrapReport,
  deleteScrapReport,
  exportExcelScrapReports,
  getAllScrapReports,
  handleUpdateScrapReport,
  updateScrapReport,
} from "../../controller/user/scrap/scrapReportController";
import {
  allocateScrapPalletReport,
  createScrapPalletReport,
  deleteScrapPalletReport,
  listScrapPalletReports,
  rejectScrapPalletReport,
  updateScrapPalletReport,
} from "../../controller/user/scrap/scrapPalletController";

const router = Router();

const authorizeStorekeeperAccess = () =>
  authorizeAccess({
    departments: ["Delivery"],
    permissions: ["storekeeper"],
    requireDept: true,
  });

const authorizeProductionManagerAccess = () =>
  authorizeAccess({
    departments: ["Production"],
    roles: ["manager"],
    requireDept: true,
  });

// Cả Thủ kho và Quản lý Sản xuất đều đọc được danh sách phiếu phế liệu
const authorizeScrapReadAccess = () =>
  authorizeAccess({
    departments: ["Delivery", "Production"],
    permissions: ["storekeeper"],
    requireDept: true,
  });

// ==================== SCRAP REPORT ====================
router.get("/", authenticate, authorizeScrapReadAccess(), getAllScrapReports);
router.post("/", authenticate, authorizeStorekeeperAccess(), createScrapReport);
router.put("/", authenticate, authorizeStorekeeperAccess(), updateScrapReport);
router.delete("/", authenticate, authorizeStorekeeperAccess(), deleteScrapReport);
router.post("/export", authenticate, authorizeStorekeeperAccess(), exportExcelScrapReports);
router.put("/review", authenticate, authorizeProductionManagerAccess(), handleUpdateScrapReport);

// ==================== SCRAP PALLET ====================
router.get("/pallet", authenticate, authorizeScrapReadAccess(), listScrapPalletReports);
router.post("/pallet", authenticate, authorizeStorekeeperAccess(), createScrapPalletReport);
router.put("/pallet", authenticate, authorizeStorekeeperAccess(), updateScrapPalletReport);
router.delete("/pallet", authenticate, authorizeStorekeeperAccess(), deleteScrapPalletReport);
router.post(
  "/pallet/reject",
  authenticate,
  authorizeProductionManagerAccess(),
  rejectScrapPalletReport,
);
router.post(
  "/pallet/allocate",
  authenticate,
  authorizeProductionManagerAccess(),
  allocateScrapPalletReport,
);

export default router;
