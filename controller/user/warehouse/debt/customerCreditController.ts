import { NextFunction, Request, Response } from "express";
import { customerCreditService } from "../../../../service/debt/customerCreditService";

export const getCustomerCreditRequests = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  const { page, pageSize, status, customerId, userId } = req.query as {
    page: string;
    pageSize: string;
    status: string | string[];
    customerId?: string;
    userId?: string;
  };

  try {
    const arrayStatus = Array.isArray(status) ? status : status ? [status] : [];

    const result = await customerCreditService.getCreditRequests({
      page: Number(page),
      pageSize: Number(pageSize),
      status: arrayStatus,
      currentUser: req.user,
      targetUserId: userId ? Number(userId) : undefined,
      customerId: customerId || undefined,
    });

    return res.status(200).json(result);
  } catch (error) {
    next(error);
  }
};

export const createCustomerCreditRequest = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  const { customerId, debtLimit, paymentType, closingDays, paymentTermDays, reason, images } =
    req.body as {
      customerId: string;
      debtLimit: number;
      paymentType: string;
      closingDays?: number[];
      paymentTermDays: number;
      reason: string;
      images?: { imageUrl: string; publicId: string }[];
    };

  try {
    const result = await customerCreditService.createCreditRequest({
      currentUser: req.user,
      customerId,
      debtLimit: Number(debtLimit ?? 0),
      paymentType,
      closingDays,
      paymentTermDays: Number(paymentTermDays ?? 0),
      reason,
      images,
    });

    return res.status(201).json(result);
  } catch (error) {
    next(error);
  }
};

export const updateCustomerCreditRequest = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  const { requestId } = req.query as { requestId: string };
  const { debtLimit, paymentType, closingDays, paymentTermDays, reason, images, deleteImageIds } =
    req.body as {
      debtLimit?: number;
      paymentType?: string;
      closingDays?: number[];
      paymentTermDays?: number;
      reason?: string;
      images?: { imageUrl: string; publicId: string }[];
      deleteImageIds?: number[];
    };

  try {
    const result = await customerCreditService.updateCreditRequest({
      currentUser: req.user,
      requestId: Number(requestId),
      debtLimit: debtLimit !== undefined ? Number(debtLimit) : undefined,
      paymentType,
      closingDays,
      paymentTermDays: paymentTermDays !== undefined ? Number(paymentTermDays) : undefined,
      reason,
      images,
      deleteImageIds,
    });

    return res.status(200).json(result);
  } catch (error) {
    next(error);
  }
};

export const updateCustomerCreditRequestStatus = async (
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
    const result = await customerCreditService.updateCreditRequestStatus({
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

export const deleteCustomerCreditRequest = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  const { requestId } = req.query as { requestId: string };

  try {
    const result = await customerCreditService.deleteCreditRequest({
      currentUser: req.user,
      requestId: Number(requestId),
    });

    return res.status(200).json(result);
  } catch (error) {
    next(error);
  }
};
