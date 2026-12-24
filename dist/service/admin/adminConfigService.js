"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.adminConfigService = void 0;
const appError_1 = require("../../utils/appError");
const systemConfigService_1 = require("./systemConfigService");
const systemConfigRegistry_1 = require("../../utils/config/systemConfigRegistry");
const CONFIG_KEY = systemConfigRegistry_1.SYSTEM_CONFIG_KEYS.ORDER_DELIVERY_LEAD_TIMES;
const ID_FIELD = "leadTimeId";
exports.adminConfigService = {
    // ======================= DELIVERY LEAD TIME =======================
    getDeliveryLeadTimes: async () => {
        try {
            const items = await systemConfigService_1.systemConfigService.getTableItems(CONFIG_KEY, ID_FIELD);
            items.sort((a, b) => {
                const catCmp = a.category.localeCompare(b.category);
                if (catCmp !== 0)
                    return catCmp;
                const layerCmp = (a.layerCount ?? 0) - (b.layerCount ?? 0);
                if (layerCmp !== 0)
                    return layerCmp;
                return (a.leadTimeId ?? 0) - (b.leadTimeId ?? 0);
            });
            return { message: "Get delivery lead times successfully", data: items };
        }
        catch (error) {
            console.error("Error getDeliveryLeadTimes:", error);
            if (error instanceof appError_1.AppError)
                throw error;
            throw appError_1.AppError.ServerError(error);
        }
    },
    createDeliveryLeadTime: async ({ category, layerCount, minDays, isActive = true, }) => {
        try {
            const created = await systemConfigService_1.systemConfigService.createTableItem(CONFIG_KEY, ID_FIELD, { category, layerCount, minDays, isActive });
            return { message: "Tạo định mức ngày giao hàng thành công", data: created };
        }
        catch (error) {
            console.error("Error createDeliveryLeadTime:", error);
            if (error instanceof appError_1.AppError)
                throw error;
            throw appError_1.AppError.ServerError(error);
        }
    },
    updateDeliveryLeadTime: async ({ leadTimeId, category, layerCount, minDays, isActive, }) => {
        try {
            if (!Number.isInteger(leadTimeId) || leadTimeId <= 0) {
                throw appError_1.AppError.BadRequest("leadTimeId không hợp lệ", "INVALID_LEAD_TIME_ID");
            }
            const patch = {};
            if (category !== undefined)
                patch.category = category;
            if (layerCount !== undefined)
                patch.layerCount = layerCount;
            if (minDays !== undefined)
                patch.minDays = minDays;
            if (isActive !== undefined)
                patch.isActive = Boolean(isActive);
            const updated = await systemConfigService_1.systemConfigService.updateTableItem(CONFIG_KEY, ID_FIELD, leadTimeId, patch);
            return { message: "Cập nhật định mức ngày giao hàng thành công", data: updated };
        }
        catch (error) {
            console.error("Error updateDeliveryLeadTime:", error);
            if (error instanceof appError_1.AppError)
                throw error;
            throw appError_1.AppError.ServerError(error);
        }
    },
    deleteDeliveryLeadTime: async (leadTimeId) => {
        try {
            if (!Number.isInteger(leadTimeId) || leadTimeId <= 0) {
                throw appError_1.AppError.BadRequest("leadTimeId không hợp lệ", "INVALID_LEAD_TIME_ID");
            }
            await systemConfigService_1.systemConfigService.deleteTableItem(CONFIG_KEY, ID_FIELD, leadTimeId);
            return { message: "Xóa định mức ngày giao hàng thành công" };
        }
        catch (error) {
            console.error("Error deleteDeliveryLeadTime:", error);
            if (error instanceof appError_1.AppError)
                throw error;
            throw appError_1.AppError.ServerError(error);
        }
    },
};
//# sourceMappingURL=adminConfigService.js.map