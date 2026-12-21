import { NextFunction, Request, Response } from "express";
import { AppError } from "../../../../utils/appError";
import { DebtRequestType } from "../../../../models/debt/debtDeductionRequest";
import { debtDeductionService } from "../../../../service/debt/debtDeductionService";
import { setDegradedHeaderIfNeeded } from "../../../../utils/helper/meiliSearchHelper";

export const getDebtDeductionRequests = async (req: Request, res: Response, next: NextFunction) => {
  const { page, pageSize, status, requestType, field, keyword, startDate, endDate } = req.query as {
    page: string;
    pageSize: string;
    status: string[];
    requestType?: string;
    field?: string;
    keyword?: string;
    startDate?: string;
    endDate?: string;
  };

  try {
    if (!page || !pageSize) {
      return res
        .status(400)
        .json({ message: "Missing required query parameters: page and pageSize" });
    }

    const arrayStatus = Array.isArray(status) ? status : status ? [status] : [];

    const result =
      field && keyword
        ? await debtDeductionService.getDebtDeductionByFields({
            field,
            keyword,
            page: Number(page),
            pageSize: Number(pageSize),
            requestType: requestType || undefined,
            startDate,
            endDate,
            currentUser: req.user,
          })
        : await debtDeductionService.getDebtDeductionRequests({
            page: Number(page),
            pageSize: Number(pageSize),
            status: arrayStatus,
            requestType: requestType || undefined,
            currentUser: req.user,
          });

    if (res.headersSent || req.abortSignal?.aborted) return;
    setDegradedHeaderIfNeeded(res, result);
    return res.status(200).json(result);
  } catch (error) {
    next(error);
  }
};

export const createDebtDeduction = async (req: Request, res: Response, next: NextFunction) => {
  const { customerId, amountRequested, paymentMethod, requestType, orderGroupCode, orderId, note } =
    req.body as {
      customerId: string;
      amountRequested: number;
      paymentMethod: string;
      requestType?: DebtRequestType;
      orderGroupCode?: string;
      orderId?: string;
      note?: string;
    };

  try {
    const result = await debtDeductionService.createRequest({
      currentUser: req.user,
      customerId,
      amountRequested: Number(amountRequested),
      paymentMethod,
      requestType,
      orderGroupCode: orderGroupCode || orderId,
      note,
    });

    return res.status(201).json(result);
  } catch (error) {
    next(error);
  }
};

export const updateDebtDeduction = async (req: Request, res: Response, next: NextFunction) => {
  const { requestId } = req.query as { requestId: string };
  const { amountRequested, paymentMethod, note } = req.body as {
    amountRequested: number;
    paymentMethod: string;
    note?: string;
  };

  try {
    const result = await debtDeductionService.updateRequest({
      currentUser: req.user,
      requestId: Number(requestId),
      amountRequested,
      paymentMethod,
      note,
    });

    return res.status(200).json(result);
  } catch (error) {
    next(error);
  }
};

export const deleteDebtDeduction = async (req: Request, res: Response, next: NextFunction) => {
  const { requestId } = req.query as { requestId: string };

  try {
    const result = await debtDeductionService.deleteRequest({
      currentUser: req.user,
      requestId: Number(requestId),
    });

    return res.status(200).json(result);
  } catch (error) {
    next(error);
  }
};

export const requestOrVerifyUrgentOtp = async (req: Request, res: Response, next: NextFunction) => {
  const { requestId, otp } = req.query as { requestId: string; otp?: string };

  try {
    let result;

    if (otp) {
      result = await debtDeductionService.verifyUrgentOtp({
        username: req.user.fullName,
        requestId: Number(requestId),
        otp: Number(otp),
      });
    } else {
      result = await debtDeductionService.requestUrgentOtp({
        requestId: Number(requestId),
      });
    }
    return res.status(200).json(result);
  } catch (error) {
    next(error);
  }
};

// approve or reject debt deduction request (for admin/manager)
export const updateDebtDeductionStatus = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  const { requestId } = req.query as { requestId: string };
  const { status, rejectReason } = req.body as {
    status: "approved" | "rejected";
    rejectReason?: string;
  };

  try {
    const result = await debtDeductionService.updateRequestStatus({
      currentUser: req.user,
      requestId: Number(requestId),
      newStatus: status,
      rejectReason,
    });

    return res.status(200).json(result);
  } catch (error) {
    next(error);
  }
};

export const cancelOrderDepositRequest = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  const { requestId } = req.query as { requestId: string };
  const { reason } = req.body as { reason?: string };

  try {
    const result = await debtDeductionService.cancelDepositRequest({
      currentUser: req.user,
      requestId: Number(requestId),
      reason,
    });

    return res.status(200).json(result);
  } catch (error) {
    next(error);
  }
};

export const exportExcelReportDebt = async (req: Request, res: Response, next: NextFunction) => {
  const { fromDate, toDate } = req.body as {
    fromDate: string | Date;
    toDate: string | Date;
  };

  try {
    const response = await debtDeductionService.exportExcelReportDebt({
      res,
      fromDate,
      toDate,
      username: req.user.fullName,
    });
    return res.status(200).json(response);
  } catch (error) {
    next(error);
  }
};
