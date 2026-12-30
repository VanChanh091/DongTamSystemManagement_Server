import { NextFunction, Request, Response } from "express";
import { scrapPalletService } from "../../../service/manufacture/scrapPalletService";

const getActorName = (req: Request): string => req.user?.fullName || req.user?.email || "Unknown";

export const listScrapPalletReports = async (req: Request, res: Response, next: NextFunction) => {
  const { startDate, endDate, status, page, pageSize } = req.query as {
    startDate?: string;
    endDate?: string;
    status?: string;
    page?: string;
    pageSize?: string;
  };

  try {
    const response = await scrapPalletService.list({
      startDate,
      endDate,
      status,
      page: page ? Number(page) : 1,
      pageSize: pageSize ? Number(pageSize) : 35,
    });
    return res.status(200).json(response);
  } catch (error) {
    next(error);
  }
};

export const createScrapPalletReport = async (req: Request, res: Response, next: NextFunction) => {
  const { dayCompleted, qtyPalletScrap, note } = req.body as {
    dayCompleted: string;
    qtyPalletScrap: number;
    note?: string;
  };

  try {
    const response = await scrapPalletService.create({
      dayCompleted,
      qtyPalletScrap,
      note,
      actorName: getActorName(req),
    });
    return res.status(201).json(response);
  } catch (error) {
    next(error);
  }
};

export const updateScrapPalletReport = async (req: Request, res: Response, next: NextFunction) => {
  const { palletScrapId } = req.query as { palletScrapId: string };
  const { dayCompleted, qtyPalletScrap, note } = req.body as {
    dayCompleted: string;
    qtyPalletScrap: number;
    note?: string;
  };

  try {
    const response = await scrapPalletService.update({
      palletScrapId: Number(palletScrapId),
      dayCompleted,
      qtyPalletScrap,
      note,
    });
    return res.status(200).json(response);
  } catch (error) {
    next(error);
  }
};

export const deleteScrapPalletReport = async (req: Request, res: Response, next: NextFunction) => {
  const { palletScrapId } = req.query as { palletScrapId: string };

  try {
    const response = await scrapPalletService.delete({
      palletScrapId: Number(palletScrapId),
    });
    return res.status(200).json(response);
  } catch (error) {
    next(error);
  }
};

// ================== QC Scrap Pallet ======================
export const previewAllocateScrapPallet = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  const { palletScrapId } = req.query as { palletScrapId: string };

  try {
    const response = await scrapPalletService.previewAllocate({
      palletScrapId: Number(palletScrapId),
    });
    return res.status(200).json(response);
  } catch (error) {
    next(error);
  }
};

export const rejectScrapPalletReport = async (req: Request, res: Response, next: NextFunction) => {
  const { palletScrapId, rejectReason } = req.body as {
    palletScrapId: number;
    rejectReason: string;
  };

  try {
    const response = await scrapPalletService.reject({
      palletScrapId,
      rejectReason,
    });
    return res.status(200).json(response);
  } catch (error) {
    next(error);
  }
};

export const allocateScrapPalletReport = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  const { palletScrapId } = req.body as { palletScrapId: number };

  try {
    const response = await scrapPalletService.allocate({
      palletScrapId,
      actorName: getActorName(req),
    });
    return res.status(200).json(response);
  } catch (error) {
    next(error);
  }
};
