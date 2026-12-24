import { NextFunction, Request, Response } from "express";
import { systemConfigService } from "../../service/admin/systemConfigService";
import {
  SYSTEM_CONFIG_KEYS,
  WasteNormBoxItem,
  WasteNormPaperItem,
} from "../../utils/config/systemConfigRegistry";

//===============================WASTE PAPER=====================================

export const getWastePapers = async (req: Request, res: Response, next: NextFunction) => {
  const { wasteNormId } = req.query as { wasteNormId: string };

  try {
    if (wasteNormId) {
      const data = await systemConfigService.getTableItemById<WasteNormPaperItem>(
        SYSTEM_CONFIG_KEYS.PAPER_WASTE_NORMS,
        "wasteNormId",
        Number(wasteNormId),
      );
      return res.status(200).json({ message: "Get item successfully", data });
    }

    const data = await systemConfigService.getTableItems<WasteNormPaperItem>(
      SYSTEM_CONFIG_KEYS.PAPER_WASTE_NORMS,
      "wasteNormId",
    );
    return res.status(200).json({ message: "Get all items successfully", data });
  } catch (error) {
    next(error);
  }
};

//add waste norm paper
export const createWastePaper = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const created = await systemConfigService.createTableItem<WasteNormPaperItem>(
      SYSTEM_CONFIG_KEYS.PAPER_WASTE_NORMS,
      "wasteNormId",
      req.body,
      req.user?.userId,
    );

    return res.status(200).json({ message: "Create item successfully", data: created });
  } catch (error) {
    next(error);
  }
};

//update waste norm
export const updateWastePaper = async (req: Request, res: Response, next: NextFunction) => {
  const { wasteNormId } = req.query as { wasteNormId: string };

  try {
    const updated = await systemConfigService.updateTableItem<WasteNormPaperItem>(
      SYSTEM_CONFIG_KEYS.PAPER_WASTE_NORMS,
      "wasteNormId",
      Number(wasteNormId),
      req.body,
      req.user?.userId,
    );

    return res.status(200).json({ message: "Update item successfully", data: updated });
  } catch (error) {
    next(error);
  }
};

//delete waste norm
export const deleteWastePaper = async (req: Request, res: Response, next: NextFunction) => {
  const { wasteNormId } = req.query as { wasteNormId: string };

  try {
    await systemConfigService.deleteTableItem(
      SYSTEM_CONFIG_KEYS.PAPER_WASTE_NORMS,
      "wasteNormId",
      Number(wasteNormId),
      req.user?.userId,
    );

    return res.status(200).json({ message: "Delete item successfully" });
  } catch (error) {
    next(error);
  }
};

//===============================WASTE BOX=====================================

export const getWasteBoxes = async (req: Request, res: Response, next: NextFunction) => {
  const { wasteNormId } = req.query as { wasteNormId: string };

  try {
    if (wasteNormId) {
      const data = await systemConfigService.getTableItemById<WasteNormBoxItem>(
        SYSTEM_CONFIG_KEYS.BOX_WASTE_NORMS,
        "wasteBoxId",
        Number(wasteNormId),
      );
      return res.status(200).json({ message: "Get item successfully", data });
    }

    const data = await systemConfigService.getTableItems<WasteNormBoxItem>(
      SYSTEM_CONFIG_KEYS.BOX_WASTE_NORMS,
      "wasteBoxId",
    );
    return res.status(200).json({ message: "Get all items successfully", data });
  } catch (error) {
    next(error);
  }
};

//add waste box
export const createWasteBox = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const created = await systemConfigService.createTableItem<WasteNormBoxItem>(
      SYSTEM_CONFIG_KEYS.BOX_WASTE_NORMS,
      "wasteBoxId",
      req.body,
      req.user?.userId,
    );

    return res.status(200).json({ message: "Create item successfully", data: created });
  } catch (error) {
    next(error);
  }
};

//update waste box
export const updateWasteBox = async (req: Request, res: Response, next: NextFunction) => {
  const { wasteNormId } = req.query as { wasteNormId: string };

  try {
    const updated = await systemConfigService.updateTableItem<WasteNormBoxItem>(
      SYSTEM_CONFIG_KEYS.BOX_WASTE_NORMS,
      "wasteBoxId",
      Number(wasteNormId),
      req.body,
      req.user?.userId,
    );

    return res.status(200).json({ message: "Update item successfully", data: updated });
  } catch (error) {
    next(error);
  }
};

//delete waste box
export const deleteWasteBox = async (req: Request, res: Response, next: NextFunction) => {
  const { wasteNormId } = req.query as { wasteNormId: string };

  try {
    await systemConfigService.deleteTableItem(
      SYSTEM_CONFIG_KEYS.BOX_WASTE_NORMS,
      "wasteBoxId",
      Number(wasteNormId),
      req.user?.userId,
    );

    return res.status(200).json({ message: "Delete item successfully" });
  } catch (error) {
    next(error);
  }
};
