import { NextFunction, Request, Response } from "express";
import { adminConfigService } from "../../service/admin/adminConfigService";

// ======================= DELIVERY LEAD TIME =======================
export const getDeliveryLeadTimes = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const response = await adminConfigService.getDeliveryLeadTimes();
    return res.status(200).json(response);
  } catch (error) {
    next(error);
  }
};

export const handleDeliveryLeadTime = async (req: Request, res: Response, next: NextFunction) => {
  const { leadTimeId } = req.query as { leadTimeId: string };
  const { category, layerCount, minDays, isActive } = req.body;

  try {
    let response;
    const data = { category, layerCount, minDays, isActive };

    if (leadTimeId) {
      response = await adminConfigService.updateDeliveryLeadTime({
        leadTimeId: Number(leadTimeId),
        ...data,
      });
    } else {
      response = await adminConfigService.createDeliveryLeadTime({ ...data });
    }

    return res.status(201).json(response);
  } catch (error) {
    next(error);
  }
};

export const deleteDeliveryLeadTime = async (req: Request, res: Response, next: NextFunction) => {
  const { leadTimeId } = req.query as { leadTimeId: string };

  try {
    const response = await adminConfigService.deleteDeliveryLeadTime(Number(leadTimeId));
    return res.status(200).json(response);
  } catch (error) {
    next(error);
  }
};
