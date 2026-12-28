import { NextFunction, Request, Response } from "express";
import { inventoryService } from "../../../service/inventory/inventoryService";
import { AppError } from "../../../utils/appError";
import { setDegradedHeaderIfNeeded } from "../../../utils/helper/meiliSearchHelper";
import { liquidationInvService } from "../../../service/inventory/liquidationInvService";
import { inventoryLogService } from "../../../service/inventory/inventoryLogService";
import { invWipSheetService } from "../../../service/inventory/inventoryWipSheetService";

//====================================INVENTORY========================================
export const getAllInventory = async (req: Request, res: Response, next: NextFunction) => {
  const { field, keyword, page, pageSize, filter } = req.query as {
    field: string;
    keyword: string;
    page: string;
    pageSize: string;
    filter: "gtZero" | "ltZero";
  };

  try {
    let response;

    if (field && keyword) {
      response = await inventoryService.getInventoryByField({
        field,
        keyword,
        page: Number(page),
        pageSize: Number(pageSize),
        filter,
      });
    } else {
      response = await inventoryService.getAllInventory(Number(page), Number(pageSize), filter);
    }

    if (res.headersSent || req.abortSignal?.aborted) return;
    setDegradedHeaderIfNeeded(res, response);
    return res.status(200).json(response);
  } catch (error) {
    next(error);
  }
};

export const createNewInventory = async (req: Request, res: Response, next: NextFunction) => {
  const { orderId } = req.query as { orderId: string };
  const { action, sourceOrderId, targetOrderId, qtyTransfer, inventoryId, reason } = req.body as {
    action: string;
    sourceOrderId?: string;
    targetOrderId?: string;
    qtyTransfer?: number;
    inventoryId?: number | number[];
    reason?: string;
  };

  try {
    let response;

    switch (action) {
      case "CREATE":
        if (!orderId) throw AppError.BadRequest("Thiếu orderId cho hành động tạo mới");
        response = await inventoryService.createNewInventory(orderId);
        break;
      case "TRANSFER_QTY":
        if (!sourceOrderId || !targetOrderId || !qtyTransfer) {
          throw AppError.BadRequest("Thiếu thông tin để thực hiện chuyển giao");
        }
        response = await inventoryService.transferOrderQty(req, {
          sourceOrderId,
          targetOrderId,
          qtyTransfer,
          reason,
        });
        break;
      case "TRANSFER_TO_LIQUIDATION":
        if (!inventoryId || !qtyTransfer || !reason) {
          throw AppError.BadRequest("Thiếu thông tin để thực hiện chuyển giao đến kho thanh lý");
        }

        response = await inventoryService.transferQtyToLiquidationInv({
          inventoryId: Array.isArray(inventoryId) ? inventoryId[0] : inventoryId,
          qtyTransfer,
          reason,
        });
        break;
      case "TRANSFER_TO_VARIANCE":
        if (!inventoryId) {
          throw AppError.BadRequest("Thiếu thông tin để thực hiện chuyển giao đến kho thanh lý");
        }

        const inventoryIds = Array.isArray(inventoryId) ? inventoryId : [inventoryId];
        response = await inventoryService.transferToQtyVariance({ inventoryIds: inventoryIds });
        break;
    }

    return res.status(200).json(response);
  } catch (error) {
    next(error);
  }
};

export const deleteFeeOrder = async (req: Request, res: Response, next: NextFunction) => {
  const { orderId } = req.query as { orderId?: string };

  try {
    const response = await inventoryService.deleteFeeOrder(orderId ?? "");
    return res.status(200).json(response);
  } catch (error) {
    next(error);
  }
};

//================================INVENTORY LOGS=======================================
//migrate inventory log
export const migrateInitialInventoryLogs = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  try {
    const response = await inventoryLogService.migrateInitialInventoryLogs();
    return res.status(200).json(response);
  } catch (error) {
    next(error);
  }
};

//export excel
export const exportInventoryByDate = async (req: Request, res: Response, next: NextFunction) => {
  const { targetDate } = req.body;

  try {
    await inventoryLogService.exportInventoryByDate(res, req.user.email, targetDate);
  } catch (error) {
    next(error);
  }
};

// =============================INVENTORY WIP SHEETS===================================
export const getInventoryWipSheets = async (req: Request, res: Response, next: NextFunction) => {
  const { field, keyword, page, pageSize } = req.query as {
    field: string;
    keyword: string;
    page: string;
    pageSize: string;
  };

  try {
    let response;

    if (field && keyword) {
      response = await invWipSheetService.getInvWipSheetByFields({
        field,
        keyword,
        page: Number(page),
        pageSize: Number(pageSize),
      });
    } else {
      response = await invWipSheetService.getAllInventoryWipSheets({
        page: Number(page),
        pageSize: Number(pageSize),
      });
    }

    return res.status(200).json(response);
  } catch (error) {
    next(error);
  }
};

export const exportInvWipSheets = async (req: Request, res: Response, next: NextFunction) => {
  const { targetDate, toDate } = (req.body ?? {}) as {
    targetDate?: string | Date;
    toDate?: string | Date;
  };

  try {
    const hasTargetDate = targetDate !== undefined && targetDate !== null && targetDate !== "";
    const hasToDate = toDate !== undefined && toDate !== null && toDate !== "";
    const isLegacyToDate = !hasTargetDate && hasToDate;

    await invWipSheetService.exportInventoryWipSheets({
      res,
      userName: req.user.email,
      targetDate: hasTargetDate ? targetDate : toDate,
      isLegacyToDate,
    });
  } catch (error) {
    next(error);
  }
};

//=============================LIQUIDATION INVENTORY===================================
export const getAllLiquidationInventory = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  const { field, keyword, page, pageSize } = req.query as {
    field: string;
    keyword: string;
    page: string;
    pageSize: string;
  };

  try {
    let response;

    if (field && keyword) {
      // response = await inventoryService.getInventoryByField({
      //   field,
      //   keyword,
      //   page: Number(page),
      //   pageSize: Number(pageSize),
      // });
    } else {
      response = await liquidationInvService.getAllLiquidationInv(Number(page), Number(pageSize));
    }

    return res.status(200).json(response);
  } catch (error) {
    next(error);
  }
};
