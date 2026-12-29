import { MasterDictionaryAttributes } from "../../models/admin/masterDictionary";
import { AppError } from "../../utils/appError";
import { DICTIONARY_CATEGORIES } from "../../utils/config/masterDictionaryRegistry";
import { masterDictionaryService } from "./masterDictionaryService";

export interface CompanyPositionDTO {
  positionId: number;
  positionName: string;
  department: string;
  isMachineLeader: boolean;
  isActive: boolean;
}

export const buildPositionCode = (positionName: string): string =>
  String(positionName ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 100);

const mapPosition = (item: MasterDictionaryAttributes): CompanyPositionDTO => ({
  positionId: item.dictionaryId,
  positionName: item.itemName,
  department: item.scope,
  isMachineLeader: item.extraData?.isMachineLeader === true,
  isActive: item.isActive !== false,
});

export const adminPositionService = {
  getPositions: async () => {
    try {
      const items = await masterDictionaryService.getItems({
        category: DICTIONARY_CATEGORIES.COMPANY_POSITION,
      });

      const mapped = items.map(mapPosition);
      const deptFirstOrder = new Map<string, number>();
      mapped.forEach((pos, idx) => {
        const key = pos.department.trim().toLowerCase();
        if (!deptFirstOrder.has(key)) {
          deptFirstOrder.set(key, idx);
        }
      });

      mapped.sort((a, b) => {
        const keyA = a.department.trim().toLowerCase();
        const keyB = b.department.trim().toLowerCase();
        const deptOrderDiff = (deptFirstOrder.get(keyA) ?? 0) - (deptFirstOrder.get(keyB) ?? 0);
        if (deptOrderDiff !== 0) return deptOrderDiff;
        return a.positionId - b.positionId;
      });

      return { message: "Get company positions successfully", data: mapped };
    } catch (error) {
      console.error("Error getPositions:", error);
      if (error instanceof AppError) throw error;
      throw AppError.ServerError(error);
    }
  },

  createPosition: async ({
    positionName,
    department,
    isMachineLeader = false,
    updatedBy,
  }: {
    positionName: string;
    department: string;
    isMachineLeader?: boolean;
    updatedBy?: number;
  }) => {
    try {
      const cleanName = String(positionName ?? "").trim();
      const cleanDepartment = String(department ?? "").trim();

      if (!cleanName || !cleanDepartment) {
        throw AppError.BadRequest(
          "Tên chức vụ và Bộ phận không được để trống",
          "INVALID_POSITION_INPUT",
        );
      }

      const itemCode = buildPositionCode(cleanName);
      if (!itemCode) {
        throw AppError.BadRequest("Tên chức vụ không hợp lệ", "INVALID_POSITION_NAME");
      }

      const created = await masterDictionaryService.createSingleItem({
        category: DICTIONARY_CATEGORIES.COMPANY_POSITION,
        itemCode,
        itemName: cleanName,
        scope: cleanDepartment,
        extraData: { isMachineLeader: Boolean(isMachineLeader) },
        updatedBy,
      });

      return { message: "Tạo chức vụ thành công", data: mapPosition(created) };
    } catch (error) {
      console.error("Error createPosition:", error);
      if (error instanceof AppError) throw error;
      throw AppError.ServerError(error);
    }
  },

  updatePosition: async ({
    positionId,
    positionName,
    department,
    isMachineLeader,
    isActive,
    updatedBy,
  }: {
    positionId: number;
    positionName?: string;
    department?: string;
    isMachineLeader?: boolean;
    isActive?: boolean;
    updatedBy?: number;
  }) => {
    try {
      if (!Number.isInteger(positionId) || positionId <= 0) {
        throw AppError.BadRequest("positionId không hợp lệ", "INVALID_POSITION_ID");
      }

      let nextName: string | undefined;
      let nextCode: string | undefined;
      if (positionName !== undefined) {
        nextName = String(positionName).trim();
        if (!nextName) {
          throw AppError.BadRequest("Tên chức vụ không được để trống", "INVALID_POSITION_INPUT");
        }
        nextCode = buildPositionCode(nextName);
        if (!nextCode) {
          throw AppError.BadRequest("Tên chức vụ không hợp lệ", "INVALID_POSITION_NAME");
        }
      }

      let nextDepartment: string | undefined;
      if (department !== undefined) {
        nextDepartment = String(department).trim();
        if (!nextDepartment) {
          throw AppError.BadRequest("Bộ phận không được để trống", "INVALID_POSITION_INPUT");
        }
      }

      const updated = await masterDictionaryService.updateSingleItem({
        dictionaryId: positionId,
        itemCode: nextCode,
        itemName: nextName,
        scope: nextDepartment,
        extraData:
          isMachineLeader !== undefined ? { isMachineLeader: Boolean(isMachineLeader) } : undefined,
        isActive,
        updatedBy,
        expectedCategory: DICTIONARY_CATEGORIES.COMPANY_POSITION,
      });

      return { message: "Cập nhật chức vụ thành công", data: mapPosition(updated) };
    } catch (error) {
      console.error("Error updatePosition:", error);
      if (error instanceof AppError) throw error;
      throw AppError.ServerError(error);
    }
  },

  deletePositions: async ({
    positionId,
    positionIds,
  }: {
    positionId?: number;
    positionIds?: number[];
  }) => {
    try {
      const rawList = Array.isArray(positionIds)
        ? positionIds
        : positionId !== undefined
          ? [positionId]
          : [];

      const validIds = Array.from(
        new Set(rawList.map(Number).filter((n) => Number.isInteger(n) && n > 0)),
      );

      if (validIds.length === 0) {
        throw AppError.BadRequest("Danh sách positionId không hợp lệ", "INVALID_POSITION_IDS");
      }

      return await masterDictionaryService.deleteBatchItems(
        validIds,
        DICTIONARY_CATEGORIES.COMPANY_POSITION,
      );
    } catch (error) {
      console.error("Error deletePositions:", error);
      if (error instanceof AppError) throw error;
      throw AppError.ServerError(error);
    }
  },
};
