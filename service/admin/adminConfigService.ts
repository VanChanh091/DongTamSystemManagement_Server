import { Op } from "sequelize";
import { AppError } from "../../utils/appError";
import { runInTransaction } from "../../utils/helper/transactionHelper";
import { DeliveryLeadTime, DeliveryLeadTimeCategory } from "../../models/admin/deliveryLeadTime";

const VALID_CATEGORIES: DeliveryLeadTimeCategory[] = ["PAPER", "BOX", "ROLL_PAPER"];

const getDuplicateCategoryMessage = (
  category: DeliveryLeadTimeCategory,
  layerCount: number | null,
) => {
  if (category === "BOX") return "Đã tồn tại cấu hình thời gian cho Thùng/Hộp";
  if (category === "ROLL_PAPER") return "Đã tồn tại cấu hình thời gian cho Giấy Quấn Cuồn";
  return `Đã tồn tại cấu hình định mức cho giấy ${layerCount} lớp`;
};

export const adminConfigService = {
  // ======================= DELIVERY LEAD TIME =======================
  getDeliveryLeadTimes: async () => {
    try {
      const rows = await DeliveryLeadTime.findAll({
        order: [
          ["category", "ASC"],
          ["layerCount", "ASC"],
          ["leadTimeId", "ASC"],
        ],
      });

      const plain = rows.map((r) => r.toJSON());
      return { message: "Get delivery lead times successfully", data: plain };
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
      if (!VALID_CATEGORIES.includes(category)) {
        throw AppError.BadRequest(
          "Loại định mức phải là PAPER, BOX hoặc ROLL_PAPER",
          "INVALID_CATEGORY",
        );
      }

      const parsedMinDays = Number(minDays);
      if (!Number.isInteger(parsedMinDays) || parsedMinDays < 0) {
        throw AppError.BadRequest("Số ngày tối thiểu phải là số nguyên >= 0", "INVALID_MIN_DAYS");
      }

      let normalizedLayerCount: number | null = null;
      if (category === "PAPER") {
        const parsedLayer = Number(layerCount);
        if (!Number.isInteger(parsedLayer) || parsedLayer <= 0) {
          throw AppError.BadRequest(
            "Số lớp giấy phải là số nguyên lớn hơn 0",
            "INVALID_LAYER_COUNT",
          );
        }
        normalizedLayerCount = parsedLayer;
      } else if (category === "ROLL_PAPER") {
        normalizedLayerCount = 2;
      }

      const created = await runInTransaction(async (transaction) => {
        const existed = await DeliveryLeadTime.findOne({
          where:
            category === "PAPER"
              ? { category: "PAPER", layerCount: normalizedLayerCount }
              : { category },
          transaction,
        });

        if (existed) {
          throw AppError.Conflict(
            getDuplicateCategoryMessage(category, normalizedLayerCount),
            "LEAD_TIME_DUPLICATE",
          );
        }

        return await DeliveryLeadTime.create(
          {
            category,
            layerCount: normalizedLayerCount,
            minDays: parsedMinDays,
            isActive: Boolean(isActive),
          },
          { transaction },
        );
      });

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

      const updated = await runInTransaction(async (transaction) => {
        const record = await DeliveryLeadTime.findByPk(leadTimeId, { transaction });
        if (!record) {
          throw AppError.NotFound("Không tìm thấy định mức ngày giao hàng", "LEAD_TIME_NOT_FOUND");
        }

        const nextCategory = category ?? record.category;
        if (!VALID_CATEGORIES.includes(nextCategory)) {
          throw AppError.BadRequest(
            "Loại định mức phải là PAPER, BOX hoặc ROLL_PAPER",
            "INVALID_CATEGORY",
          );
        }

        const nextMinDays = minDays !== undefined ? Number(minDays) : record.minDays;
        if (!Number.isInteger(nextMinDays) || nextMinDays < 0) {
          throw AppError.BadRequest("Số ngày tối thiểu phải là số nguyên >= 0", "INVALID_MIN_DAYS");
        }

        let nextLayerCount: number | null = null;
        if (nextCategory === "PAPER") {
          const parsedLayer = layerCount !== undefined ? Number(layerCount) : record.layerCount;
          if (!parsedLayer || !Number.isInteger(parsedLayer) || parsedLayer <= 0) {
            throw AppError.BadRequest(
              "Số lớp giấy phải là số nguyên lớn hơn 0",
              "INVALID_LAYER_COUNT",
            );
          }
          nextLayerCount = parsedLayer;
        } else if (nextCategory === "ROLL_PAPER") {
          nextLayerCount = 2;
        }

        const duplicated = await DeliveryLeadTime.findOne({
          where:
            nextCategory === "PAPER"
              ? {
                  category: "PAPER",
                  layerCount: nextLayerCount,
                  leadTimeId: { [Op.ne]: leadTimeId },
                }
              : { category: nextCategory, leadTimeId: { [Op.ne]: leadTimeId } },
          transaction,
        });

        if (duplicated) {
          throw AppError.Conflict(
            getDuplicateCategoryMessage(nextCategory, nextLayerCount),
            "LEAD_TIME_DUPLICATE",
          );
        }

        await record.update(
          {
            category: nextCategory,
            layerCount: nextLayerCount,
            minDays: nextMinDays,
            isActive: isActive !== undefined ? Boolean(isActive) : record.isActive,
          },
          { transaction },
        );

        return record;
      });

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

      const record = await DeliveryLeadTime.findByPk(leadTimeId);
      if (!record) {
        throw AppError.NotFound("Không tìm thấy định mức ngày giao hàng", "LEAD_TIME_NOT_FOUND");
      }

      await record.destroy();
      return { message: "Xóa định mức ngày giao hàng thành công" };
    } catch (error) {
      console.error("Error deleteDeliveryLeadTime:", error);
      if (error instanceof AppError) throw error;
      throw AppError.ServerError(error);
    }
  },
};
