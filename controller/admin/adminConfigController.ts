import { NextFunction, Request, Response } from "express";
import { adminConfigService } from "../../service/admin/adminConfigService";
import { adminPositionService } from "../../service/admin/adminPositionService";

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

// ======================= COMPANY POSITION =======================
export const getCompanyPositions = async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const response = await adminPositionService.getPositions();
    return res.status(200).json(response);
  } catch (error) {
    next(error);
  }
};

export const createCompanyPosition = async (req: Request, res: Response, next: NextFunction) => {
  const { positionName, department, isMachineLeader } = req.body as {
    positionName: string;
    department: string;
    isMachineLeader?: boolean;
  };

  try {
    const response = await adminPositionService.createPosition({
      positionName,
      department,
      isMachineLeader,
      updatedBy: req.user?.userId,
    });
    return res.status(201).json(response);
  } catch (error) {
    next(error);
  }
};

export const updateCompanyPosition = async (req: Request, res: Response, next: NextFunction) => {
  const { positionId } = req.query as { positionId: string };
  const { positionName, department, isMachineLeader, isActive } = req.body as {
    positionName?: string;
    department?: string;
    isMachineLeader?: boolean;
    isActive?: boolean;
  };

  try {
    const response = await adminPositionService.updatePosition({
      positionId: Number(positionId),
      positionName,
      department,
      isMachineLeader,
      isActive,
      updatedBy: req.user?.userId,
    });
    return res.status(200).json(response);
  } catch (error) {
    next(error);
  }
};

export const deleteCompanyPosition = async (req: Request, res: Response, next: NextFunction) => {
  const { positionId } = req.query as { positionId?: string };
  const { positionIds } = (req.body ?? {}) as { positionIds?: number[] };

  try {
    const response = await adminPositionService.deletePositions({
      positionId: positionId !== undefined ? Number(positionId) : undefined,
      positionIds,
    });
    return res.status(200).json(response);
  } catch (error) {
    next(error);
  }
};
