import { Op, Transaction } from "sequelize";
import {
  MasterDictionary,
  MasterDictionaryAttributes,
} from "../../models/admin/masterDictionary";
import { AppError } from "../../utils/appError";
import { runInTransaction } from "../../utils/helper/transactionHelper";
import { normalizeMatchKey } from "../../utils/config/systemConfigRegistry";
import {
  DictionaryCategory,
  MASTER_DICTIONARY_REGISTRY,
} from "../../utils/config/masterDictionaryRegistry";

export const masterDictionaryService = {
  /**
   * Lấy danh sách item theo category (và scope tùy chọn) từ admin_master_dictionaries.
   */
  getItems: async ({
    category,
    scope,
    includeInactive = false,
    transaction,
  }: {
    category: DictionaryCategory;
    scope?: string;
    includeInactive?: boolean;
    transaction?: Transaction;
  }): Promise<MasterDictionaryAttributes[]> => {
    const def = MASTER_DICTIONARY_REGISTRY[category];
    if (!def) {
      throw AppError.BadRequest(
        `Danh mục không hợp lệ: ${category}`,
        "INVALID_DICTIONARY_CATEGORY",
      );
    }

    const normalizedScope = scope?.trim() || "";

    const rows = await MasterDictionary.findAll({
      where: { category },
      order: [
        ["sortOrder", "ASC"],
        ["dictionaryId", "ASC"],
      ],
      transaction,
    });

    let plain = rows.map((r) => (typeof r.toJSON === "function" ? r.toJSON() : (r as any)));
    if (!includeInactive) {
      plain = plain.filter((r) => r.isActive !== false);
    }
    if (normalizedScope) {
      const target = normalizeMatchKey(normalizedScope);
      plain = plain.filter((r) => normalizeMatchKey(r.scope) === target);
    }

    return plain;
  },

  /** Tạo mới 1 mục danh mục */
  createSingleItem: async ({
    category,
    itemCode,
    itemName,
    scope = "",
    extraData,
    updatedBy,
  }: {
    category: DictionaryCategory;
    itemCode: string;
    itemName: string;
    scope?: string;
    extraData?: Record<string, unknown> | null;
    updatedBy?: number;
  }): Promise<MasterDictionaryAttributes> => {
    const def = MASTER_DICTIONARY_REGISTRY[category];
    if (!def) {
      throw AppError.BadRequest(
        `Danh mục không hợp lệ: ${category}`,
        "INVALID_DICTIONARY_CATEGORY",
      );
    }

    const cleanCode = String(itemCode ?? "").trim();
    const cleanName = String(itemName ?? "").trim();
    const cleanScope = def.hasScope ? String(scope ?? "").trim() : "";

    if (!cleanCode || !cleanName) {
      throw AppError.BadRequest(
        "Mã và Tên danh mục không được để trống",
        "INVALID_DICTIONARY_ITEM",
      );
    }
    if (def.hasScope && !cleanScope) {
      throw AppError.BadRequest(`Vui lòng chọn ${def.scopeLabel ?? "phạm vi"}`, "MISSING_SCOPE");
    }

    const created = await runInTransaction(async (transaction) => {
      const existed = await MasterDictionary.findOne({
        where: { category, itemCode: cleanCode, scope: cleanScope },
        transaction,
      });
      if (existed) {
        throw AppError.Conflict(
          `Đã tồn tại mã "${cleanCode}"${cleanScope ? ` tại "${cleanScope}"` : ""}`,
          "DUPLICATE_DICTIONARY_ITEM",
        );
      }

      return await MasterDictionary.create(
        {
          category,
          itemCode: cleanCode,
          itemName: cleanName,
          scope: cleanScope,
          extraData: extraData ?? null,
          isActive: true,
          updatedBy: updatedBy ?? null,
        },
        { transaction },
      );
    });

    return typeof created.toJSON === "function" ? created.toJSON() : (created as any);
  },

  /** Cập nhật 1 mục danh mục theo dictionaryId */
  updateSingleItem: async ({
    dictionaryId,
    category,
    itemCode,
    itemName,
    scope,
    extraData,
    isActive,
    updatedBy,
    expectedCategory,
  }: {
    dictionaryId: number;
    category?: DictionaryCategory;
    itemCode?: string;
    itemName?: string;
    scope?: string;
    extraData?: Record<string, unknown> | null;
    isActive?: boolean;
    updatedBy?: number;
    expectedCategory?: DictionaryCategory;
  }): Promise<MasterDictionaryAttributes> => {
    const updated = await runInTransaction(async (transaction) => {
      const record = await MasterDictionary.findByPk(dictionaryId, { transaction });
      if (!record || (expectedCategory && record.category !== expectedCategory)) {
        throw expectedCategory
          ? AppError.NotFound("Không tìm thấy mục danh mục", "DICTIONARY_NOT_FOUND")
          : AppError.NotFound("QcCriteria not found", "CRITERIA_NOT_FOUND");
      }

      const nextCategory = (category ?? record.category) as DictionaryCategory;
      const def = MASTER_DICTIONARY_REGISTRY[nextCategory];
      const nextCode = itemCode !== undefined ? String(itemCode).trim() : record.itemCode;
      const nextName = itemName !== undefined ? String(itemName).trim() : record.itemName;
      const nextScope =
        def?.hasScope === false
          ? ""
          : scope !== undefined
            ? String(scope).trim()
            : record.scope;

      if (!nextCode || !nextName) {
        throw AppError.BadRequest(
          "Mã và Tên danh mục không được để trống",
          "INVALID_DICTIONARY_ITEM",
        );
      }

      const duplicated = await MasterDictionary.findOne({
        where: {
          category: nextCategory,
          itemCode: nextCode,
          scope: nextScope,
          dictionaryId: { [Op.ne]: dictionaryId },
        },
        transaction,
      });
      if (duplicated) {
        throw AppError.Conflict(`Đã tồn tại mã "${nextCode}"`, "DUPLICATE_DICTIONARY_ITEM");
      }

      await record.update(
        {
          category: nextCategory,
          itemCode: nextCode,
          itemName: nextName,
          scope: nextScope,
          extraData:
            extraData !== undefined
              ? { ...(record.extraData ?? {}), ...extraData }
              : record.extraData,
          isActive: isActive !== undefined ? Boolean(isActive) : record.isActive,
          updatedBy: updatedBy ?? record.updatedBy ?? null,
        },
        { transaction },
      );

      return record;
    });

    return typeof updated.toJSON === "function" ? updated.toJSON() : (updated as any);
  },

  /** Xóa theo danh sách dictionaryIds bằng 1 lệnh DELETE ... WHERE dictionaryId IN (...) */
  deleteBatchItems: async (
    dictionaryIds: number[],
    expectedCategory?: DictionaryCategory,
  ) => {
    try {
      const validIds = (Array.isArray(dictionaryIds) ? dictionaryIds : [])
        .map(Number)
        .filter((n) => Number.isInteger(n) && n > 0);

      if (validIds.length === 0) {
        throw AppError.BadRequest("Danh sách dictionaryIds không hợp lệ", "INVALID_DICTIONARY_IDS");
      }

      const deletedCount = await runInTransaction(async (transaction) => {
        return await MasterDictionary.destroy({
          where: {
            dictionaryId: { [Op.in]: validIds },
            ...(expectedCategory ? { category: expectedCategory } : {}),
          },
          transaction,
        });
      });

      if (deletedCount === 0) {
        throw AppError.NotFound("Không tìm thấy mục danh mục cần xóa", "DICTIONARY_NOT_FOUND");
      }

      return { message: `Đã xóa ${deletedCount} mục danh mục thành công` };
    } catch (error) {
      console.error("Error deleteBatchItems:", error);
      if (error instanceof AppError) throw error;
      throw AppError.ServerError(error);
    }
  },
};
