import { Router } from "express";
import authenticate from "../../middlewares/authMiddleware";
import {
  resetMeiliIndex,
  syncCustomerToMeili,
  syncDashboardToMeili,
  syncDebtDeductionToMeili,
  syncDeliveryRequestToMeili,
  syncEmployeeToMeili,
  syncInboundToMeili,
  syncInspectionBoxToMeili,
  syncInspectionPaperToMeili,
  syncInventoryToMeili,
  syncInvWipSheetToMeili,
  syncOrderToMeili,
  syncOutboundToMeili,
  syncPlanningBoxToMeili,
  syncPlanningPaperToMeili,
  syncProductToMeili,
  syncReportBoxToMeili,
  syncReportPaperToMeili,
  syncScrapReportToMeili,
} from "../../assets/configs/meilisearch/sync/syncMeili";
import { AppError } from "../../utils/appError";
import { syncOrDeleteAllDataToMeili } from "../../assets/configs/meilisearch/sync/syncAllMeili";

const router = Router();

const syncFunctions: Record<string, (options?: any) => Promise<any>> = {
  customers: syncCustomerToMeili,
  products: syncProductToMeili,
  orders: syncOrderToMeili,
  employees: syncEmployeeToMeili,
  papers: syncPlanningPaperToMeili,
  boxes: syncPlanningBoxToMeili,
  scrapReports: syncScrapReportToMeili,
  inbound: syncInboundToMeili,
  inventory: syncInventoryToMeili,
  invWipSheets: syncInvWipSheetToMeili,
  outbounds: syncOutboundToMeili,
  reportPapers: syncReportPaperToMeili,
  reportBoxes: syncReportBoxToMeili,
  deliveryRequest: syncDeliveryRequestToMeili,
  inspectionPaper: syncInspectionPaperToMeili,
  inspectionBox: syncInspectionBoxToMeili,
  dashboard: syncDashboardToMeili,
  debtDeductions: syncDebtDeductionToMeili,
};

const parseSyncQuery = (query: Record<string, any>) => {
  const { isDeleteAll, isResync, mode } = query;
  return {
    isDeleteAll: isDeleteAll === "true" || mode === "delete",
    isResync: isResync === "true" || mode === "resync",
  };
};

router.get("/:entity", authenticate, async (req, res, next) => {
  try {
    const { entity } = req.params;
    const { isDeleteAll: shouldDeleteOnly, isResync: shouldResync } = parseSyncQuery(
      req.query as Record<string, any>,
    );

    const syncFn = syncFunctions[entity as string];
    if (!syncFn) {
      throw AppError.BadRequest(
        `Thực thể '${entity}' không được hỗ trợ đồng bộ`,
        "INVALID_SYNC_ENTITY",
      );
    }

    // Thực hiện gọi hàm sync tương ứng
    await syncFn({
      isDeleteAll: shouldDeleteOnly,
      isResync: shouldResync,
    });

    const actionMessage = shouldDeleteOnly
      ? `Delete all data of ${entity} from Meilisearch successfully`
      : shouldResync
        ? `Reset and re-sync ${entity} to Meilisearch successfully`
        : `Sync ${entity} to Meilisearch successfully`;

    return res.status(200).json({ message: actionMessage });
  } catch (error) {
    next(error);
  }
});

router.delete("/", authenticate, async (req, res, next) => {
  try {
    const { indexName } = req.query;
    await resetMeiliIndex(indexName as string);

    return res.status(200).json({ message: `Delete ${indexName} from Meilisearch successfully` });
  } catch (error) {
    next(error);
  }
});

router.delete("/all", authenticate, async (req, res, next) => {
  try {
    const { isDeleteAll, isResync } = parseSyncQuery(req.query as Record<string, any>);
    await syncOrDeleteAllDataToMeili({ isDeleteAll, isResync });

    const actionMessage = isDeleteAll
      ? "Delete all data from Meilisearch successfully"
      : isResync
        ? "Reset and re-sync all data to Meilisearch successfully"
        : "Sync all data to Meilisearch successfully";

    return res.status(200).json({ message: actionMessage });
  } catch (error) {
    next(error);
  }
});

export default router;
