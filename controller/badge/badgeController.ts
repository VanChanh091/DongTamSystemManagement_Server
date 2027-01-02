import { AppError } from "../../utils/appError";
import { Order } from "../../models/order/order";
import { NextFunction, Request, Response } from "express";
import { ScrapReport } from "../../models/scrap/scrapReport";
import { scrapPalletService } from "../../service/manufacture/scrapPalletService";
import { DeliveryItem } from "../../models/delivery/deliveryItem";
import { PlanningPaper } from "../../models/planning/planningPaper";
import { DeliveryRequest } from "../../models/delivery/deliveryRequest";
import { warehouseRepository } from "../../repository/warehouse/warehouseRepository";
import { DebtDeductionRequest } from "../../models/debt/debtDeductionRequest";
import { CustomerCreditRequest } from "../../models/debt/customerCreditRequest";
import { ScrapPalletReport } from "../../models/scrap/scrapPalletReport";

//pending order
export const countOrderPending = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const response = await Order.count({ where: { status: "pending" } });
    return res.status(201).json({ message: "Count order pending successfully", data: response });
  } catch (error) {
    next(error);
  }
};

//order waiting plan confirm delivery date
export const countPlanDeliveryConfirm = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const response = await Order.count({ where: { status: "waiting_plan_confirm" } });
    return res
      .status(200)
      .json({ message: "Count plan delivery confirm successfully", data: response });
  } catch (error) {
    next(error);
  }
};

//order pending planning
export const countOrderPendingPlanning = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  try {
    const response = await Order.count({ where: { status: "accept" } });
    return res
      .status(201)
      .json({ message: "Count order pending planning successfully", data: response });
  } catch (error) {
    next(error);
  }
};

//planning stop
export const countPlanningStop = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const response = await PlanningPaper.count({ where: { status: "stop" } });
    return res.status(201).json({ message: "Count planning stop successfully", data: response });
  } catch (error) {
    next(error);
  }
};

//waiting check paper & box
export const countWaitingCheck = async (req: Request, res: Response, next: NextFunction) => {
  const { type } = req.query as { type: "paper" | "box" };

  try {
    let response;

    if (type === "paper") {
      response = await warehouseRepository.countPaperWaitingChecked();
    } else if (type === "box") {
      response = await warehouseRepository.countBoxWaitingChecked();
    } else {
      throw AppError.BadRequest("Invalid type query parameter. Must be 'paper' or 'box'.");
    }

    return res
      .status(201)
      .json({ message: `Count waiting check ${type} successfully`, data: response });
  } catch (error) {
    next(error);
  }
};

//scrap report pending waiting for production manager approval
export const countScrapPending = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const [shiftPendingCount, palletPendingCount] = await Promise.all([
      ScrapReport.count({ where: { status: "pending" } }),
      ScrapPalletReport.count({ where: { status: "pending" } }),
    ]);

    const response = shiftPendingCount + palletPendingCount;
    return res.status(200).json({ message: "Count scrap pending successfully", data: response });
  } catch (error) {
    next(error);
  }
};

//scrap report rejected (shift + pallet) waiting for production re-submit
export const countScrapRejected = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const [shiftRejectedCount, palletRejectedCount] = await Promise.all([
      ScrapReport.count({ where: { status: "rejected" } }),
      ScrapPalletReport.count({ where: { status: "rejected" } }),
    ]);

    const response = shiftRejectedCount + palletRejectedCount;
    return res.status(200).json({ message: "Count scrap rejected successfully", data: response });
  } catch (error) {
    next(error);
  }
};

//delivery request
export const countDeliveryRequest = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const response = await DeliveryRequest.count({ where: { status: "requested" } });
    return res.status(201).json({ message: "Count delivery request successfully", data: response });
  } catch (error) {
    next(error);
  }
};

//prepare goods
export const countRequestPrepareGoods = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const response = await DeliveryItem.count({ where: { status: "requested" } });
    return res.status(201).json({ message: "Count prepare goods successfully", data: response });
  } catch (error) {
    next(error);
  }
};

export const countDebtDeduction = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const response = await DebtDeductionRequest.count({ where: { status: "pending" } });
    return res.status(201).json({ message: "Count debt deduction successfully", data: response });
  } catch (error) {
    next(error);
  }
};

export const countCreditRequest = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { type } = req.query as { type?: "admin" | "manager" };
    const role = req.user?.role;
    const dept = (req.user?.department ?? "").toLowerCase();
    const isAdmin = role === "admin" || role === "auditor";
    const isSaleManager = role === "manager" && dept === "sale";

    let response = 0;
    if (type === "admin") {
      if (isAdmin) {
        response = await CustomerCreditRequest.count({ where: { status: "pending_admin" } });
      }
    } else if (type === "manager") {
      if (isAdmin || isSaleManager) {
        response = await CustomerCreditRequest.count({ where: { status: "pending" } });
      }
    } else if (isAdmin) {
      response = await CustomerCreditRequest.count({ where: { status: "pending_admin" } });
    } else if (isSaleManager) {
      response = await CustomerCreditRequest.count({ where: { status: "pending" } });
    }

    return res.status(201).json({ message: "Count credit request successfully", data: response });
  } catch (error) {
    next(error);
  }
};
