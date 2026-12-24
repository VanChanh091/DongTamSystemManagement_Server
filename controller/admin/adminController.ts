import { NextFunction, Request, Response } from "express";
import { adminCriteriaCheckService } from "../../service/admin/adminCriteriaCheckService";
import { adminService } from "../../service/admin/adminService";
import {
  processTypeQC,
  QcCriteriaInput,
} from "../../utils/config/masterDictionaryRegistry";
import { adminCriteriaService } from "../../service/admin/adminCriteriaService";
import { systemConfigService } from "../../service/admin/systemConfigService";
import {
  FluteRatioItem,
  SYSTEM_CONFIG_KEYS,
  WaveCrestItem,
} from "../../utils/config/systemConfigRegistry";
import { userRole } from "../../models/user/user";
import { Vehicle, VehicleCreationAttributes } from "../../models/admin/vehicle";
import { OrderStatus } from "../../models/order/order";

// ================================ ORDER ====================================

//getOrderPending
export const getOrderPending = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const response = await adminService.getOrderPending();
    return res.status(200).json(response);
  } catch (error) {
    next(error);
  }
};

//accept or reject order
export const updateStatusAdmin = async (req: Request, res: Response, next: NextFunction) => {
  const { orderId } = req.query as { orderId: string };
  const { newStatus, rejectReason, confirmOverLimit, confirmationOTP } = req.body as {
    newStatus: OrderStatus;
    rejectReason: string;
    confirmOverLimit?: boolean;
    confirmationOTP?: number;
  };

  try {
    const response = await adminService.updateStatusOrder({
      req,
      orderId,
      newStatus,
      rejectReason,
      senderId: req.user.userId,
      confirmOverLimit,
      confirmationOTP,
    });
    return res.status(200).json(response);
  } catch (error) {
    next(error);
  }
};

//request OTP code for approve order over limit
export const requestOtpCode = async (req: Request, res: Response, next: NextFunction) => {
  const { orderId } = req.query as { orderId: string };

  try {
    const response = await adminService.requestApprovalOTP({
      orderId,
      requesterName: req.user.fullName,
    });
    return res.status(200).json(response);
  } catch (error) {
    next(error);
  }
};

export const escalateOrderToAdmin = async (req: Request, res: Response, next: NextFunction) => {
  const { orderId } = req.query as { orderId: string };

  try {
    const response = await adminService.escalateOrderToAdmin({ req, orderId });
    return res.status(200).json(response);
  } catch (error) {
    next(error);
  }
};

// ============================= CRITERIA CHECK PAPER/BOX =================================

//get all criteria check
export const getAllCriteriaCheck = async (req: Request, res: Response, next: NextFunction) => {
  const { isPaper, machine } = req.query as { isPaper: string; machine?: string };

  try {
    const response = await adminCriteriaCheckService.getAllCriteriaCheck(isPaper, machine);
    return res.status(200).json(response);
  } catch (error) {
    next(error);
  }
};

//create new criteria check
export const createNewCriteriaCheck = async (req: Request, res: Response, next: NextFunction) => {
  const { isPaper } = req.query as { isPaper: string };

  try {
    const response = await adminCriteriaCheckService.createNewCriteriaCheck(req.body, isPaper);
    return res.status(200).json(response);
  } catch (error) {
    next(error);
  }
};

//update criteria check
export const updateCriteriaCheck = async (req: Request, res: Response, next: NextFunction) => {
  const { criteriaId, isPaper } = req.query as { criteriaId: string; isPaper: string };

  try {
    const response = await adminCriteriaCheckService.updateCriteriaCheck(
      Number(criteriaId),
      req.body,
      isPaper,
    );
    return res.status(200).json(response);
  } catch (error) {
    next(error);
  }
};

//delete criteria check
export const deleteCriteriaCheck = async (req: Request, res: Response, next: NextFunction) => {
  const { criteriaId, isPaper } = req.query as { criteriaId: string; isPaper: string };

  try {
    const response = await adminCriteriaCheckService.deleteCriteriaCheck(
      Number(criteriaId),
      isPaper,
    );
    return res.status(200).json(response);
  } catch (error) {
    next(error);
  }
};

// ============================= CRITERIA =================================

//get all qc criteria
export const getAllQcCriteria = async (req: Request, res: Response, next: NextFunction) => {
  const { type } = req.query as { type: processTypeQC };

  try {
    const response = await adminCriteriaService.getAllQcCriteria(type);
    return res.status(200).json(response);
  } catch (error) {
    next(error);
  }
};

//create new qc criteria
export const createNewCriteria = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const response = await adminCriteriaService.createNewCriteria(req.body as QcCriteriaInput);
    return res.status(200).json(response);
  } catch (error) {
    next(error);
  }
};

//update qc criteria
export const updateCriteria = async (req: Request, res: Response, next: NextFunction) => {
  const { qcCriteriaId } = req.query as { qcCriteriaId: string };

  try {
    const response = await adminCriteriaService.updateCriteria(
      Number(qcCriteriaId),
      req.body as QcCriteriaInput,
    );
    return res.status(200).json(response);
  } catch (error) {
    next(error);
  }
};

//delete qc criteria
export const deleteCriteria = async (req: Request, res: Response, next: NextFunction) => {
  const { qcCriteriaId } = req.query as { qcCriteriaId: string };

  try {
    const response = await adminCriteriaService.deleteCriteria(Number(qcCriteriaId));
    return res.status(200).json(response);
  } catch (error) {
    next(error);
  }
};

// ============================= FLUTE RATIO =================================

export const getAllFluteRatio = async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const data = await systemConfigService.getTableItems<FluteRatioItem>(
      SYSTEM_CONFIG_KEYS.PAPER_FLUTE_RATIOS,
      "fluteRatioId",
    );
    const fluteOrder: Record<string, number> = { E: 1, B: 2, C: 3, A: 4 };

    data.sort((a: any, b: any) => {
      const matchA = (a.fluteName || "").trim().match(/^(\d+)(.*)$/);
      const matchB = (b.fluteName || "").trim().match(/^(\d+)(.*)$/);

      const layerA = matchA ? parseInt(matchA[1], 10) : 0;
      const layerB = matchB ? parseInt(matchB[1], 10) : 0;

      // So sánh số lớp (1 -> 7)
      if (layerA !== layerB) return layerA - layerB;

      // So sánh ký tự sóng theo thứ tự E -> B -> C -> A
      const flutesA = matchA ? matchA[2].toUpperCase() : "";
      const flutesB = matchB ? matchB[2].toUpperCase() : "";
      const minLen = Math.min(flutesA.length, flutesB.length);

      for (let i = 0; i < minLen; i++) {
        const rankA = fluteOrder[flutesA[i]] ?? 99;
        const rankB = fluteOrder[flutesB[i]] ?? 99;
        if (rankA !== rankB) return rankA - rankB;
      }

      return flutesA.length - flutesB.length;
    });

    return res.status(200).json({ message: "Get all items successfully", data });
  } catch (error) {
    next(error);
  }
};

export const createFluteRatio = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const created = await systemConfigService.createTableItem<FluteRatioItem>(
      SYSTEM_CONFIG_KEYS.PAPER_FLUTE_RATIOS,
      "fluteRatioId",
      req.body,
      req.user?.userId,
    );

    return res.status(200).json({ message: "Create item successfully", data: created });
  } catch (error) {
    next(error);
  }
};

export const updateFluteRatio = async (req: Request, res: Response, next: NextFunction) => {
  const { fluteRatioId } = req.query as { fluteRatioId: string };

  try {
    const updated = await systemConfigService.updateTableItem<FluteRatioItem>(
      SYSTEM_CONFIG_KEYS.PAPER_FLUTE_RATIOS,
      "fluteRatioId",
      Number(fluteRatioId),
      req.body,
      req.user?.userId,
    );

    return res.status(200).json({ message: "Update item successfully", data: updated });
  } catch (error) {
    next(error);
  }
};

export const deleteFluteRatio = async (req: Request, res: Response, next: NextFunction) => {
  const { fluteRatioId } = req.query as { fluteRatioId: string };

  try {
    await systemConfigService.deleteTableItem(
      SYSTEM_CONFIG_KEYS.PAPER_FLUTE_RATIOS,
      "fluteRatioId",
      Number(fluteRatioId),
      req.user?.userId,
    );

    return res.status(200).json({ message: "Delete item successfully" });
  } catch (error) {
    next(error);
  }
};

// ============================= USER =================================

export const getUsersExcludeAdmin = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const response = await adminService.getAllUsers();
    return res.status(200).json(response);
  } catch (error) {
    next(error);
  }
};

export const updateInfoUser = async (req: Request, res: Response, next: NextFunction) => {
  const { userId, newRole } = req.query as { userId?: string; newRole?: userRole };
  const { permissions, userIds, newPassword, newDepartment } = req.body as {
    permissions?: string | string[];
    userIds?: number | number[];
    newPassword?: string;
    newDepartment?: string;
  };

  try {
    let response;

    if (userId && newRole) {
      response = await adminService.updateUserRole(Number(userId), newRole);
    } else if (userId && permissions) {
      response = await adminService.updatePermissions(Number(userId), permissions);
    } else if (userId && newDepartment) {
      response = await adminService.updateUserDepartment(Number(userId), newDepartment);
    } else if (userIds && newPassword) {
      response = await adminService.resetPassword(userIds, newPassword);
    } else {
      return res.status(400).json({ message: "Invalid update parameters" });
    }

    return res.status(200).json(response);
  } catch (error) {
    next(error);
  }
};

//delete user
export const deleteUser = async (req: Request, res: Response, next: NextFunction) => {
  const { userId } = req.query as { userId: string };

  try {
    const response = await adminService.deleteUserById(Number(userId));
    return res.status(200).json(response);
  } catch (error) {
    next(error);
  }
};

// ============================= VEHICLE =================================

export const getAllVehicle = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const response = await adminService.getAllItems({ model: Vehicle });

    // Kiểm tra xem dữ liệu trả về có phải là mảng không để tránh lỗi crash
    if (response && Array.isArray(response.data)) {
      response.data.sort((a: any, b: any) => {
        // 1. So sánh theo nhà xe (vehicleHouse) trước
        // Dùng || "" để phòng trường hợp dữ liệu trong DB bị null/undefined
        const houseCompare = (b.vehicleHouse || "").localeCompare(a.vehicleHouse || "", "vi", {
          sensitivity: "base",
        });

        // Nếu nhà xe khác nhau thì trả về kết quả luôn
        if (houseCompare !== 0) {
          return houseCompare;
        }

        // 2. Nếu trùng nhà xe, so sánh tiếp đến tên xe (vehicleName)
        // Bật numeric: true để xử lý sắp xếp tự nhiên các số (Tấn 1, Tấn 2, Tấn 10...)
        return (a.vehicleName || "").localeCompare(b.vehicleName || "", "vi", {
          numeric: true,
          sensitivity: "base",
        });
      });
    }

    return res.status(200).json(response);
  } catch (error) {
    next(error);
  }
};

export const createNewVehicle = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const response = await adminService.createNewItem({
      model: Vehicle,
      data: req.body as VehicleCreationAttributes,
    });

    return res.status(200).json(response);
  } catch (error) {
    next(error);
  }
};

export const updateVehicle = async (req: Request, res: Response, next: NextFunction) => {
  const { vehicleId } = req.query as { vehicleId: string };

  try {
    const response = await adminService.updateItem({
      model: Vehicle,
      itemId: Number(vehicleId),
      dataUpdated: req.body as VehicleCreationAttributes,
    });

    return res.status(200).json(response);
  } catch (error) {
    next(error);
  }
};

export const deleteVehicle = async (req: Request, res: Response, next: NextFunction) => {
  const { vehicleId } = req.query as { vehicleId: string };

  try {
    const response = await adminService.deleteItem({
      model: Vehicle,
      itemId: Number(vehicleId),
    });

    return res.status(200).json(response);
  } catch (error) {
    next(error);
  }
};

// ============================= WAVE CREST =================================

export const getWaveCrestCoefficient = async (req: Request, res: Response, next: NextFunction) => {
  const { waveCrestId } = req.query as { waveCrestId: string };

  try {
    if (waveCrestId) {
      const data = await systemConfigService.getTableItemById<WaveCrestItem>(
        SYSTEM_CONFIG_KEYS.PAPER_WAVE_CREST_COEFFICIENTS,
        "waveCrestCoefficientId",
        Number(waveCrestId),
      );
      return res.status(200).json({ message: "Get item successfully", data });
    }

    const data = await systemConfigService.getTableItems<WaveCrestItem>(
      SYSTEM_CONFIG_KEYS.PAPER_WAVE_CREST_COEFFICIENTS,
      "waveCrestCoefficientId",
    );
    return res.status(200).json({ message: "Get all items successfully", data });
  } catch (error) {
    next(error);
  }
};

//add wave crest coefficient
export const createWaveCrest = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const created = await systemConfigService.createTableItem<WaveCrestItem>(
      SYSTEM_CONFIG_KEYS.PAPER_WAVE_CREST_COEFFICIENTS,
      "waveCrestCoefficientId",
      req.body,
      req.user?.userId,
    );

    return res.status(200).json({ message: "Create item successfully", data: created });
  } catch (error) {
    next(error);
  }
};

//update wave crest coefficient
export const updateWaveCrest = async (req: Request, res: Response, next: NextFunction) => {
  const { waveCrestId } = req.query as { waveCrestId: string };

  try {
    const updated = await systemConfigService.updateTableItem<WaveCrestItem>(
      SYSTEM_CONFIG_KEYS.PAPER_WAVE_CREST_COEFFICIENTS,
      "waveCrestCoefficientId",
      Number(waveCrestId),
      req.body,
      req.user?.userId,
    );

    return res.status(200).json({ message: "Update item successfully", data: updated });
  } catch (error) {
    next(error);
  }
};

//delete wave crest coefficient
export const deleteWaveCrest = async (req: Request, res: Response, next: NextFunction) => {
  const { waveCrestId } = req.query as { waveCrestId: string };

  try {
    await systemConfigService.deleteTableItem(
      SYSTEM_CONFIG_KEYS.PAPER_WAVE_CREST_COEFFICIENTS,
      "waveCrestCoefficientId",
      Number(waveCrestId),
      req.user?.userId,
    );

    return res.status(200).json({ message: "Delete item successfully" });
  } catch (error) {
    next(error);
  }
};
