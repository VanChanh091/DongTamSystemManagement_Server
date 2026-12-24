import { AppError } from "../../utils/appError";
import { systemConfigService } from "./systemConfigService";
import {
  DeliveryLeadTimeCategory,
  DeliveryLeadTimeRule,
  SYSTEM_CONFIG_KEYS,
} from "../../utils/config/systemConfigRegistry";

const CONFIG_KEY = SYSTEM_CONFIG_KEYS.ORDER_DELIVERY_LEAD_TIMES;
const ID_FIELD = "leadTimeId";

export const adminConfigService = {
  // ======================= DELIVERY LEAD TIME =======================
  getDeliveryLeadTimes: async () => {
    try {
      const items = await systemConfigService.getTableItems<DeliveryLeadTimeRule>(
        CONFIG_KEY,
        ID_FIELD,
      );

      items.sort((a, b) => {
        const catCmp = a.category.localeCompare(b.category);
        if (catCmp !== 0) return catCmp;
        const layerCmp = (a.layerCount ?? 0) - (b.layerCount ?? 0);
        if (layerCmp !== 0) return layerCmp;
        return (a.leadTimeId ?? 0) - (b.leadTimeId ?? 0);
      });

      return { message: "Get delivery lead times successfully", data: items };
    } catch (error) {
      console.error("Error getDeliveryLeadTimes:", error);
      if (error instanceof AppError) throw error;
      throw AppError.ServerError(error);
    }
  },

  createDeliveryLeadTime: async ({
    category,
    layerCount,
    minDays,
    isActive = true,
  }: {
    category: DeliveryLeadTimeCategory;
    layerCount?: number | null;
    minDays: number;
    isActive?: boolean;
  }) => {
    try {
      const created = await systemConfigService.createTableItem<DeliveryLeadTimeRule>(
        CONFIG_KEY,
        ID_FIELD,
        { category, layerCount, minDays, isActive },
      );

      return { message: "Tạo định mức ngày giao hàng thành công", data: created };
    } catch (error) {
      console.error("Error createDeliveryLeadTime:", error);
      if (error instanceof AppError) throw error;
      throw AppError.ServerError(error);
    }
  },

  updateDeliveryLeadTime: async ({
    leadTimeId,
    category,
    layerCount,
    minDays,
    isActive,
  }: {
    leadTimeId: number;
    category?: DeliveryLeadTimeCategory;
    layerCount?: number | null;
    minDays?: number;
    isActive?: boolean;
  }) => {
    try {
      if (!Number.isInteger(leadTimeId) || leadTimeId <= 0) {
        throw AppError.BadRequest("leadTimeId không hợp lệ", "INVALID_LEAD_TIME_ID");
      }

      const patch: Record<string, any> = {};
      if (category !== undefined) patch.category = category;
      if (layerCount !== undefined) patch.layerCount = layerCount;
      if (minDays !== undefined) patch.minDays = minDays;
      if (isActive !== undefined) patch.isActive = Boolean(isActive);

      const updated = await systemConfigService.updateTableItem<DeliveryLeadTimeRule>(
        CONFIG_KEY,
        ID_FIELD,
        leadTimeId,
        patch,
      );

      return { message: "Cập nhật định mức ngày giao hàng thành công", data: updated };
    } catch (error) {
      console.error("Error updateDeliveryLeadTime:", error);
      if (error instanceof AppError) throw error;
      throw AppError.ServerError(error);
    }
  },

  deleteDeliveryLeadTime: async (leadTimeId: number) => {
    try {
      if (!Number.isInteger(leadTimeId) || leadTimeId <= 0) {
        throw AppError.BadRequest("leadTimeId không hợp lệ", "INVALID_LEAD_TIME_ID");
      }

      await systemConfigService.deleteTableItem(CONFIG_KEY, ID_FIELD, leadTimeId);
      return { message: "Xóa định mức ngày giao hàng thành công" };
    } catch (error) {
      console.error("Error deleteDeliveryLeadTime:", error);
      if (error instanceof AppError) throw error;
      throw AppError.ServerError(error);
    }
  },
};
