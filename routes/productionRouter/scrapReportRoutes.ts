import { Router } from "express";
import authenticate from "../../middlewares/authMiddleware";
import {
  createScrapReport,
  deleteScrapReport,
  exportExcelScrapReports,
  getAllScrapReports,
  updateScrapReport,
} from "../../controller/user/scrap/scrapReportController";
import {
  createScrapPalletReport,
  deleteScrapPalletReport,
  listScrapPalletReports,
  updateScrapPalletReport,
} from "../../controller/user/scrap/scrapPalletController";

const router = Router();

// ==================== SCRAP REPORT ====================
router.get("/", authenticate, getAllScrapReports);
router.post("/", authenticate, createScrapReport);
router.put("/", authenticate, updateScrapReport);
router.delete("/", authenticate, deleteScrapReport);
router.post("/export", authenticate, exportExcelScrapReports);

// ==================== SCRAP PALLET ====================
router.get("/pallet", authenticate, listScrapPalletReports);
router.post("/pallet", authenticate, createScrapPalletReport);
router.put("/pallet", authenticate, updateScrapPalletReport);
router.delete("/pallet", authenticate, deleteScrapPalletReport);

export default router;
