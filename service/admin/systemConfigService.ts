import { Transaction } from "sequelize";
import { SystemConfig } from "../../models/admin/systemConfig";
import { AppError } from "../../utils/appError";
import { runInTransaction } from "../../utils/helper/transactionHelper";
import {
  SYSTEM_CONFIG_REGISTRY,
  SystemConfigKey,
} from "../../utils/config/systemConfigRegistry";

export const systemConfigService = {
  /**
   * Đọc giá trị cấu hình typed cho các module nghiệp vụ (admin_system_configs -> defaultValue).
   */
  getValue: async <T>(configKey: SystemConfigKey, transaction?: Transaction): Promise<T> => {
    const def = SYSTEM_CONFIG_REGISTRY[configKey];
    if (!def) {
      throw AppError.BadRequest(`Unknown configKey: ${configKey}`, "UNKNOWN_CONFIG_KEY");
    }

    const row = await SystemConfig.findByPk(configKey, { transaction });
    const resolvedValue = row && row.isActive ? row.configValue : def.defaultValue;
    return resolvedValue as T;
  },

  /**
   * Lưu cấu hình theo validation trong Registry.
   */
  saveConfig: async ({
    configKey,
    configValue,
    isActive = true,
    updatedBy,
  }: {
    configKey: string;
    configValue: unknown;
    isActive?: boolean;
    updatedBy?: number;
  }) => {
    try {
      const def = SYSTEM_CONFIG_REGISTRY[configKey as SystemConfigKey];
      if (!def) {
        throw AppError.BadRequest(`configKey không hợp lệ: ${configKey}`, "UNKNOWN_CONFIG_KEY");
      }

      const validatedValue = def.normalizeAndValidate(configValue);

      const saved = await runInTransaction(async (transaction) => {
        await SystemConfig.upsert(
          {
            configKey: def.configKey,
            groupCode: def.groupCode,
            valueType: def.valueType,
            configValue: validatedValue,
            description: def.description,
            isActive: Boolean(isActive),
            updatedBy: updatedBy ?? null,
          },
          { transaction },
        );

        return await SystemConfig.findByPk(def.configKey, { transaction });
      });

      return {
        message: `Cập nhật cấu hình "${def.label}" thành công`,
        data: saved,
      };
    } catch (error) {
      console.error("Error saveConfig:", error);
      if (error instanceof AppError) throw error;
      throw AppError.ServerError(error);
    }
  },

  /**
   * Đọc danh sách dòng của 1 cấu hình dạng TABLE, đảm bảo mỗi dòng có idField số nguyên ổn định.
   */
  getTableItems: async <T extends Record<string, any>>(
    configKey: SystemConfigKey,
    idField: string,
  ): Promise<T[]> => {
    const rawList = await systemConfigService.getValue<T[]>(configKey);
    const list = Array.isArray(rawList) ? rawList : [];
    let maxId = 0;
    for (const item of list) {
      const id = Number(item?.[idField]);
      if (Number.isInteger(id) && id > maxId) maxId = id;
    }
    return list.map((item) => {
      const id = Number(item?.[idField]);
      if (Number.isInteger(id) && id > 0) return { ...item, [idField]: id };
      maxId += 1;
      return { ...item, [idField]: maxId };
    });
  },

  getTableItemById: async <T extends Record<string, any>>(
    configKey: SystemConfigKey,
    idField: string,
    itemId: number,
  ): Promise<T> => {
    const items = await systemConfigService.getTableItems<T>(configKey, idField);
    const found = items.find((item) => Number(item[idField]) === Number(itemId));
    if (!found) {
      throw AppError.NotFound(`Không tìm thấy bản ghi với ${idField}=${itemId}`, "ITEM_NOT_FOUND");
    }
    return found;
  },

  createTableItem: async <T extends Record<string, any>>(
    configKey: SystemConfigKey,
    idField: string,
    data: Record<string, any>,
    updatedBy?: number,
  ): Promise<T> => {
    const items = await systemConfigService.getTableItems<T>(configKey, idField);
    const nextId = items.reduce((max, item) => Math.max(max, Number(item[idField]) || 0), 0) + 1;
    const nextItems = [...items, { ...data, [idField]: nextId }];

    await systemConfigService.saveConfig({
      configKey,
      configValue: nextItems,
      updatedBy,
    });

    const refreshed = await systemConfigService.getTableItems<T>(configKey, idField);
    return (
      refreshed.find((i) => Number(i[idField]) === nextId) ??
      ({ ...data, [idField]: nextId } as T)
    );
  },

  updateTableItem: async <T extends Record<string, any>>(
    configKey: SystemConfigKey,
    idField: string,
    itemId: number,
    patch: Record<string, any>,
    updatedBy?: number,
  ): Promise<T> => {
    const items = await systemConfigService.getTableItems<T>(configKey, idField);
    const idx = items.findIndex((item) => Number(item[idField]) === Number(itemId));
    if (idx === -1) {
      throw AppError.NotFound(`Không tìm thấy bản ghi với ${idField}=${itemId}`, "ITEM_NOT_FOUND");
    }

    const updatedItem = { ...items[idx], ...patch, [idField]: Number(itemId) };
    const nextItems = [...items];
    nextItems[idx] = updatedItem;

    await systemConfigService.saveConfig({
      configKey,
      configValue: nextItems,
      updatedBy,
    });

    const refreshed = await systemConfigService.getTableItems<T>(configKey, idField);
    return refreshed.find((i) => Number(i[idField]) === Number(itemId)) ?? (updatedItem as T);
  },

  deleteTableItem: async (
    configKey: SystemConfigKey,
    idField: string,
    itemId: number,
    updatedBy?: number,
  ): Promise<void> => {
    const items = await systemConfigService.getTableItems<Record<string, any>>(configKey, idField);
    const nextItems = items.filter((item) => Number(item[idField]) !== Number(itemId));
    if (nextItems.length === items.length) {
      throw AppError.NotFound(`Không tìm thấy bản ghi với ${idField}=${itemId}`, "ITEM_NOT_FOUND");
    }

    await systemConfigService.saveConfig({
      configKey,
      configValue: nextItems,
      updatedBy,
    });
  },
};
