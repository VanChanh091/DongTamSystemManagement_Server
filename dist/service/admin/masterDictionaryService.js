"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.masterDictionaryService = void 0;
const sequelize_1 = require("sequelize");
const masterDictionary_1 = require("../../models/admin/masterDictionary");
const appError_1 = require("../../utils/appError");
const transactionHelper_1 = require("../../utils/helper/transactionHelper");
const systemConfigRegistry_1 = require("../../utils/config/systemConfigRegistry");
const masterDictionaryRegistry_1 = require("../../utils/config/masterDictionaryRegistry");
exports.masterDictionaryService = {
    /**
     * Lấy danh sách item theo category (và scope tùy chọn) từ admin_master_dictionaries.
     */
    getItems: async ({ category, scope, includeInactive = false, transaction, }) => {
        const def = masterDictionaryRegistry_1.MASTER_DICTIONARY_REGISTRY[category];
        if (!def) {
            throw appError_1.AppError.BadRequest(`Danh mục không hợp lệ: ${category}`, "INVALID_DICTIONARY_CATEGORY");
        }
        const normalizedScope = scope?.trim() || "";
        const rows = await masterDictionary_1.MasterDictionary.findAll({
            where: { category },
            order: [
                ["sortOrder", "ASC"],
                ["dictionaryId", "ASC"],
            ],
            transaction,
        });
        let plain = rows.map((r) => (typeof r.toJSON === "function" ? r.toJSON() : r));
        if (!includeInactive) {
            plain = plain.filter((r) => r.isActive !== false);
        }
        if (normalizedScope) {
            const target = (0, systemConfigRegistry_1.normalizeMatchKey)(normalizedScope);
            plain = plain.filter((r) => (0, systemConfigRegistry_1.normalizeMatchKey)(r.scope) === target);
        }
        return plain;
    },
    /** Tạo mới 1 mục danh mục */
    createSingleItem: async ({ category, itemCode, itemName, scope = "", extraData, updatedBy, }) => {
        const def = masterDictionaryRegistry_1.MASTER_DICTIONARY_REGISTRY[category];
        if (!def) {
            throw appError_1.AppError.BadRequest(`Danh mục không hợp lệ: ${category}`, "INVALID_DICTIONARY_CATEGORY");
        }
        const cleanCode = String(itemCode ?? "").trim();
        const cleanName = String(itemName ?? "").trim();
        const cleanScope = def.hasScope ? String(scope ?? "").trim() : "";
        if (!cleanCode || !cleanName) {
            throw appError_1.AppError.BadRequest("Mã và Tên danh mục không được để trống", "INVALID_DICTIONARY_ITEM");
        }
        if (def.hasScope && !cleanScope) {
            throw appError_1.AppError.BadRequest(`Vui lòng chọn ${def.scopeLabel ?? "phạm vi"}`, "MISSING_SCOPE");
        }
        const created = await (0, transactionHelper_1.runInTransaction)(async (transaction) => {
            const existed = await masterDictionary_1.MasterDictionary.findOne({
                where: { category, itemCode: cleanCode, scope: cleanScope },
                transaction,
            });
            if (existed) {
                throw appError_1.AppError.Conflict(`Đã tồn tại mã "${cleanCode}"${cleanScope ? ` tại "${cleanScope}"` : ""}`, "DUPLICATE_DICTIONARY_ITEM");
            }
            return await masterDictionary_1.MasterDictionary.create({
                category,
                itemCode: cleanCode,
                itemName: cleanName,
                scope: cleanScope,
                extraData: extraData ?? null,
                isActive: true,
                updatedBy: updatedBy ?? null,
            }, { transaction });
        });
        return typeof created.toJSON === "function" ? created.toJSON() : created;
    },
    /** Cập nhật 1 mục danh mục theo dictionaryId */
    updateSingleItem: async ({ dictionaryId, category, itemCode, itemName, scope, extraData, isActive, updatedBy, expectedCategory, }) => {
        const updated = await (0, transactionHelper_1.runInTransaction)(async (transaction) => {
            const record = await masterDictionary_1.MasterDictionary.findByPk(dictionaryId, { transaction });
            if (!record || (expectedCategory && record.category !== expectedCategory)) {
                throw expectedCategory
                    ? appError_1.AppError.NotFound("Không tìm thấy mục danh mục", "DICTIONARY_NOT_FOUND")
                    : appError_1.AppError.NotFound("QcCriteria not found", "CRITERIA_NOT_FOUND");
            }
            const nextCategory = (category ?? record.category);
            const def = masterDictionaryRegistry_1.MASTER_DICTIONARY_REGISTRY[nextCategory];
            const nextCode = itemCode !== undefined ? String(itemCode).trim() : record.itemCode;
            const nextName = itemName !== undefined ? String(itemName).trim() : record.itemName;
            const nextScope = def?.hasScope === false
                ? ""
                : scope !== undefined
                    ? String(scope).trim()
                    : record.scope;
            if (!nextCode || !nextName) {
                throw appError_1.AppError.BadRequest("Mã và Tên danh mục không được để trống", "INVALID_DICTIONARY_ITEM");
            }
            const duplicated = await masterDictionary_1.MasterDictionary.findOne({
                where: {
                    category: nextCategory,
                    itemCode: nextCode,
                    scope: nextScope,
                    dictionaryId: { [sequelize_1.Op.ne]: dictionaryId },
                },
                transaction,
            });
            if (duplicated) {
                throw appError_1.AppError.Conflict(`Đã tồn tại mã "${nextCode}"`, "DUPLICATE_DICTIONARY_ITEM");
            }
            await record.update({
                category: nextCategory,
                itemCode: nextCode,
                itemName: nextName,
                scope: nextScope,
                extraData: extraData !== undefined
                    ? { ...(record.extraData ?? {}), ...extraData }
                    : record.extraData,
                isActive: isActive !== undefined ? Boolean(isActive) : record.isActive,
                updatedBy: updatedBy ?? record.updatedBy ?? null,
            }, { transaction });
            return record;
        });
        return typeof updated.toJSON === "function" ? updated.toJSON() : updated;
    },
    /** Xóa theo danh sách dictionaryIds bằng 1 lệnh DELETE ... WHERE dictionaryId IN (...) */
    deleteBatchItems: async (dictionaryIds, expectedCategory) => {
        try {
            const validIds = (Array.isArray(dictionaryIds) ? dictionaryIds : [])
                .map(Number)
                .filter((n) => Number.isInteger(n) && n > 0);
            if (validIds.length === 0) {
                throw appError_1.AppError.BadRequest("Danh sách dictionaryIds không hợp lệ", "INVALID_DICTIONARY_IDS");
            }
            const deletedCount = await (0, transactionHelper_1.runInTransaction)(async (transaction) => {
                return await masterDictionary_1.MasterDictionary.destroy({
                    where: {
                        dictionaryId: { [sequelize_1.Op.in]: validIds },
                        ...(expectedCategory ? { category: expectedCategory } : {}),
                    },
                    transaction,
                });
            });
            if (deletedCount === 0) {
                throw appError_1.AppError.NotFound("Không tìm thấy mục danh mục cần xóa", "DICTIONARY_NOT_FOUND");
            }
            return { message: `Đã xóa ${deletedCount} mục danh mục thành công` };
        }
        catch (error) {
            if (error instanceof appError_1.AppError)
                throw error;
            console.error("Error deleteBatchItems:", error);
            throw appError_1.AppError.ServerError(error);
        }
    },
};
//# sourceMappingURL=masterDictionaryService.js.map