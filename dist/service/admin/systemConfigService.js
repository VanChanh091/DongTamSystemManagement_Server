"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.systemConfigService = void 0;
const systemConfig_1 = require("../../models/admin/systemConfig");
const appError_1 = require("../../utils/appError");
const transactionHelper_1 = require("../../utils/helper/transactionHelper");
const systemConfigRegistry_1 = require("../../utils/config/systemConfigRegistry");
exports.systemConfigService = {
    /**
     * Đọc giá trị cấu hình typed cho các module nghiệp vụ (admin_system_configs -> defaultValue).
     */
    getValue: async (configKey, transaction) => {
        const def = systemConfigRegistry_1.SYSTEM_CONFIG_REGISTRY[configKey];
        if (!def) {
            throw appError_1.AppError.BadRequest(`Unknown configKey: ${configKey}`, "UNKNOWN_CONFIG_KEY");
        }
        const row = await systemConfig_1.SystemConfig.findByPk(configKey, { transaction });
        const resolvedValue = row && row.isActive ? row.configValue : def.defaultValue;
        return resolvedValue;
    },
    /**
     * Lưu cấu hình theo validation trong Registry.
     */
    saveConfig: async ({ configKey, configValue, isActive = true, updatedBy, }) => {
        try {
            const def = systemConfigRegistry_1.SYSTEM_CONFIG_REGISTRY[configKey];
            if (!def) {
                throw appError_1.AppError.BadRequest(`configKey không hợp lệ: ${configKey}`, "UNKNOWN_CONFIG_KEY");
            }
            const validatedValue = def.normalizeAndValidate(configValue);
            const saved = await (0, transactionHelper_1.runInTransaction)(async (transaction) => {
                await systemConfig_1.SystemConfig.upsert({
                    configKey: def.configKey,
                    groupCode: def.groupCode,
                    valueType: def.valueType,
                    configValue: validatedValue,
                    description: def.description,
                    isActive: Boolean(isActive),
                    updatedBy: updatedBy ?? null,
                }, { transaction });
                return await systemConfig_1.SystemConfig.findByPk(def.configKey, { transaction });
            });
            return {
                message: `Cập nhật cấu hình "${def.label}" thành công`,
                data: saved,
            };
        }
        catch (error) {
            console.error("Error saveConfig:", error);
            if (error instanceof appError_1.AppError)
                throw error;
            throw appError_1.AppError.ServerError(error);
        }
    },
    /**
     * Đọc danh sách dòng của 1 cấu hình dạng TABLE, đảm bảo mỗi dòng có idField số nguyên ổn định.
     */
    getTableItems: async (configKey, idField) => {
        const rawList = await exports.systemConfigService.getValue(configKey);
        const list = Array.isArray(rawList) ? rawList : [];
        let maxId = 0;
        for (const item of list) {
            const id = Number(item?.[idField]);
            if (Number.isInteger(id) && id > maxId)
                maxId = id;
        }
        return list.map((item) => {
            const id = Number(item?.[idField]);
            if (Number.isInteger(id) && id > 0)
                return { ...item, [idField]: id };
            maxId += 1;
            return { ...item, [idField]: maxId };
        });
    },
    getTableItemById: async (configKey, idField, itemId) => {
        const items = await exports.systemConfigService.getTableItems(configKey, idField);
        const found = items.find((item) => Number(item[idField]) === Number(itemId));
        if (!found) {
            throw appError_1.AppError.NotFound(`Không tìm thấy bản ghi với ${idField}=${itemId}`, "ITEM_NOT_FOUND");
        }
        return found;
    },
    createTableItem: async (configKey, idField, data, updatedBy) => {
        const items = await exports.systemConfigService.getTableItems(configKey, idField);
        const nextId = items.reduce((max, item) => Math.max(max, Number(item[idField]) || 0), 0) + 1;
        const nextItems = [...items, { ...data, [idField]: nextId }];
        await exports.systemConfigService.saveConfig({
            configKey,
            configValue: nextItems,
            updatedBy,
        });
        const refreshed = await exports.systemConfigService.getTableItems(configKey, idField);
        return (refreshed.find((i) => Number(i[idField]) === nextId) ??
            { ...data, [idField]: nextId });
    },
    updateTableItem: async (configKey, idField, itemId, patch, updatedBy) => {
        const items = await exports.systemConfigService.getTableItems(configKey, idField);
        const idx = items.findIndex((item) => Number(item[idField]) === Number(itemId));
        if (idx === -1) {
            throw appError_1.AppError.NotFound(`Không tìm thấy bản ghi với ${idField}=${itemId}`, "ITEM_NOT_FOUND");
        }
        const updatedItem = { ...items[idx], ...patch, [idField]: Number(itemId) };
        const nextItems = [...items];
        nextItems[idx] = updatedItem;
        await exports.systemConfigService.saveConfig({
            configKey,
            configValue: nextItems,
            updatedBy,
        });
        const refreshed = await exports.systemConfigService.getTableItems(configKey, idField);
        return refreshed.find((i) => Number(i[idField]) === Number(itemId)) ?? updatedItem;
    },
    deleteTableItem: async (configKey, idField, itemId, updatedBy) => {
        const items = await exports.systemConfigService.getTableItems(configKey, idField);
        const nextItems = items.filter((item) => Number(item[idField]) !== Number(itemId));
        if (nextItems.length === items.length) {
            throw appError_1.AppError.NotFound(`Không tìm thấy bản ghi với ${idField}=${itemId}`, "ITEM_NOT_FOUND");
        }
        await exports.systemConfigService.saveConfig({
            configKey,
            configValue: nextItems,
            updatedBy,
        });
    },
};
//# sourceMappingURL=systemConfigService.js.map