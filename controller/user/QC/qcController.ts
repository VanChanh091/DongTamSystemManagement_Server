import { NextFunction, Request, Response } from "express";
import { qcShiftService } from "../../../service/qualityControl/qcShiftService";
import { qcSubmitService } from "../../../service/qualityControl/orchestratorService";

//===============================QC SUBMIT=================================
export const submitQC = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const response = await qcSubmitService.submitQC({
      ...req.body,
      user: req.user,
    });
    return res.status(200).json(response);
  } catch (error) {
    next(error);
  }
};

//===============================QC SHIFT=================================
export const getCurrentShiftActive = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const response = await qcShiftService.getCurrentShiftActive(req.user.userId);
    return res.status(200).json(response);
  } catch (error) {
    next(error);
  }
};

export const startShift = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const response = await qcShiftService.startShift(req.user);
    return res.status(200).json(response);
  } catch (error) {
    next(error);
  }
};
export const endShift = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const response = await qcShiftService.endShift(req.user.userId);
    return res.status(200).json(response);
  } catch (error) {
    next(error);
  }
};
