import { AppError } from "../../../../utils/appError";
import { NextFunction, Request, Response } from "express";
import { debtManagementService } from "../../../../service/debt/debtManagementService";

//=================================CLOSING DEBT=======================================
export const getCustomerDebtSummary = async (req: Request, res: Response, next: NextFunction) => {
  const {
    userId,
    page = 1,
    pageSize = 30,
    targetDate,
    search,
  } = req.query as {
    userId?: string;
    page?: string;
    pageSize?: string;
    targetDate: Date | string;
    search?: string;
  };

  try {
    // const isAdminOrManager = req.user.role === "admin" || req.user.role === "manager";
    // const isSale = req.user.permissions?.includes("sale");

    // // Luồng 1: Sale thông thường chỉ được xem công nợ của chính mình
    // // Luồng 2: Admin/Manager được xem tất cả (userId = undefined) hoặc lọc theo từng user cụ thể
    // const rawUserId = !isAdminOrManager && isSale ? req.user.userId : userId;

    // const targetUserId =
    //   rawUserId !== undefined && rawUserId !== "" && rawUserId !== "null"
    //     ? Number(rawUserId)
    //     : undefined;

    const isSale = req.user.permissions.includes("sale");
    const rawUserId = isSale ? req.user.userId : userId;

    const targetUserId =
      rawUserId !== undefined && rawUserId !== "" ? Number(rawUserId) : undefined;

    const response = await debtManagementService.getCustomerDebtSummary({
      page: Number(page),
      pageSize: Number(pageSize),
      userId: targetUserId,
      targetDate: targetDate,
      search,
    });
    return res.status(200).json(response);
  } catch (error) {
    next(error);
  }
};

export const handleClosingDebt = async (req: Request, res: Response, next: NextFunction) => {
  const { customerId, targetDate, isAuto } = req.body as {
    customerId?: string;
    targetDate: Date;
    isAuto: boolean;
  };

  try {
    let response;

    const formatDate = targetDate ? new Date(targetDate) : new Date();

    if (isAuto) {
      response = await debtManagementService.processAutoDebtClosing(formatDate);
    } else {
      if (!customerId) {
        throw AppError.BadRequest(
          "Cần truyền mã khách hàng khi chốt nợ thủ công",
          "MISSING_CUSTOMER_ID",
        );
      }

      response = await debtManagementService.closeDebtForSingleCustomer({
        customerId,
        closingDate: formatDate,
      });
    }

    return res.status(200).json(response);
  } catch (error) {
    next(error);
  }
};

//export excel
export const exportDebtCustomer = async (req: Request, res: Response, next: NextFunction) => {
  const { targetDate } = req.query as { targetDate: Date | string };

  try {
    await debtManagementService.exportCustomerDebtSummaryToExcel(res, targetDate);
  } catch (error) {
    next(error);
  }
};

//=================================PAYMENT=======================================
export const paymentDebtByCustomerId = async (req: Request, res: Response, next: NextFunction) => {
  const { customerId, amount, outboundSlipCodes, paymentMethod } = req.body as {
    customerId: string;
    amount?: number;
    outboundSlipCodes?: string[];
    paymentMethod?: "MANUAL" | "surplus";
  };

  try {
    if (!customerId || !customerId.trim()) {
      throw AppError.BadRequest(
        "Cần truyền mã khách hàng khi thanh toán công nợ",
        "MISSING_CUSTOMER_ID",
      );
    }

    const normalizedMethod = paymentMethod ?? "MANUAL";
    if (!["MANUAL", "surplus"].includes(normalizedMethod)) {
      throw AppError.BadRequest("Phương thức thanh toán không hợp lệ", "INVALID_PAYMENT_METHOD");
    }

    const parsedAmount =
      amount !== undefined && amount !== null && String(amount).trim() !== ""
        ? Number(amount)
        : undefined;

    const response = await debtManagementService.paymentDebtByCustomerId({
      customerId: customerId.trim(),
      amount: parsedAmount,
      paymentMethod: normalizedMethod,
      outboundSlipCodes,
    });

    return res.status(200).json(response);
  } catch (error) {
    next(error);
  }
};

export const importAmountPayment = async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (!req.file) {
      throw AppError.BadRequest("Vui lòng tải lên file Excel (.xlsx, .xls)", "FILE_REQUIRED");
    }

    const response = await debtManagementService.importAmountPaymentFromExcel(req.file.buffer);
    return res.status(200).json(response);
  } catch (error) {
    next(error);
  }
};

export const writeOffDebt = async (req: Request, res: Response, next: NextFunction) => {
  const { outboundSlipCode } = req.query as { outboundSlipCode: string };
  try {
    const response = await debtManagementService.writeOffDebt(outboundSlipCode);
    return res.status(200).json(response);
  } catch (error) {
    next(error);
  }
};

//=================================SURPLUS=======================================
export const getCustomerSurpluses = async (req: Request, res: Response, next: NextFunction) => {
  const { page, pageSize, customerId, status, sourceType } = req.query as {
    page?: string;
    pageSize?: string;
    customerId?: string;
    status?: string;
    sourceType?: string;
  };

  try {
    const response = await debtManagementService.getCustomerSurpluses({
      page: page ? Number(page) : undefined,
      pageSize: pageSize ? Number(pageSize) : undefined,
      customerId: customerId || undefined,
      status: status || undefined,
      sourceType: sourceType || undefined,
    });
    return res.status(200).json(response);
  } catch (error) {
    next(error);
  }
};

export const getAvailableSurplusForDeposit = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  const { customerId, excludeRequestId } = req.query as {
    customerId: string;
    excludeRequestId?: string;
  };

  try {
    if (!customerId || !customerId.trim()) {
      throw AppError.BadRequest("Cần truyền mã khách hàng", "MISSING_CUSTOMER_ID");
    }

    const parsedExcludeId =
      excludeRequestId !== undefined && excludeRequestId !== ""
        ? Number(excludeRequestId)
        : undefined;

    const response = await debtManagementService.getAvailableSurplusForDeposit({
      customerId: customerId.trim(),
      excludeRequestId:
        parsedExcludeId && Number.isFinite(parsedExcludeId) ? parsedExcludeId : undefined,
    });
    return res.status(200).json(response);
  } catch (error) {
    next(error);
  }
};
