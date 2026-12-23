import { NextFunction, Request, Response } from "express";
import { planDeliveryConfirmService } from "../../../service/planning/planDeliveryConfirmService";

export const getOrdersWaitingPlanConfirm = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  try {
    const response = await planDeliveryConfirmService.getOrdersWaitingPlanConfirm();
    return res.status(200).json(response);
  } catch (error) {
    next(error);
  }
};

export const handlePlanDeliveryConfirmation = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  const { orderId } = req.query as { orderId: string };
  const { action, rejectReason } = req.body as {
    action: "confirm" | "reject";
    rejectReason?: string;
  };

  try {
    const response = await planDeliveryConfirmService.handlePlanDeliveryConfirmation({
      req,
      orderId,
      action,
      rejectReason,
    });
    return res.status(200).json(response);
  } catch (error) {
    next(error);
  }
};
