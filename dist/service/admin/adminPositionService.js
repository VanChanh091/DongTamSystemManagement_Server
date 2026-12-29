"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.adminPositionService = exports.buildPositionCode = void 0;
const appError_1 = require("../../utils/appError");
const masterDictionaryRegistry_1 = require("../../utils/config/masterDictionaryRegistry");
const masterDictionaryService_1 = require("./masterDictionaryService");
const buildPositionCode = (positionName) => String(positionName ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 100);
exports.buildPositionCode = buildPositionCode;
const mapPosition = (item) => ({
    positionId: item.dictionaryId,
    positionName: item.itemName,
    department: item.scope,
    isMachineLeader: item.extraData?.isMachineLeader === true,
    isActive: item.isActive !== false,
});
exports.adminPositionService = {
    getPositions: async () => {
        try {
            const items = await masterDictionaryService_1.masterDictionaryService.getItems({
                category: masterDictionaryRegistry_1.DICTIONARY_CATEGORIES.COMPANY_POSITION,
            });
            const mapped = items.map(mapPosition);
            const deptFirstOrder = new Map();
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
                if (deptOrderDiff !== 0)
                    return deptOrderDiff;
                return a.positionId - b.positionId;
            });
            return { message: "Get company positions successfully", data: mapped };
        }
        catch (error) {
            console.error("Error getPositions:", error);
            if (error instanceof appError_1.AppError)
                throw error;
            throw appError_1.AppError.ServerError(error);
        }
    },
    createPosition: async ({ positionName, department, isMachineLeader = false, updatedBy, }) => {
        try {
            const cleanName = String(positionName ?? "").trim();
            const cleanDepartment = String(department ?? "").trim();
            if (!cleanName || !cleanDepartment) {
                throw appError_1.AppError.BadRequest("Tên chức vụ và Bộ phận không được để trống", "INVALID_POSITION_INPUT");
            }
            const itemCode = (0, exports.buildPositionCode)(cleanName);
            if (!itemCode) {
                throw appError_1.AppError.BadRequest("Tên chức vụ không hợp lệ", "INVALID_POSITION_NAME");
            }
            const created = await masterDictionaryService_1.masterDictionaryService.createSingleItem({
                category: masterDictionaryRegistry_1.DICTIONARY_CATEGORIES.COMPANY_POSITION,
                itemCode,
                itemName: cleanName,
                scope: cleanDepartment,
                extraData: { isMachineLeader: Boolean(isMachineLeader) },
                updatedBy,
            });
            return { message: "Tạo chức vụ thành công", data: mapPosition(created) };
        }
        catch (error) {
            console.error("Error createPosition:", error);
            if (error instanceof appError_1.AppError)
                throw error;
            throw appError_1.AppError.ServerError(error);
        }
    },
    updatePosition: async ({ positionId, positionName, department, isMachineLeader, isActive, updatedBy, }) => {
        try {
            if (!Number.isInteger(positionId) || positionId <= 0) {
                throw appError_1.AppError.BadRequest("positionId không hợp lệ", "INVALID_POSITION_ID");
            }
            let nextName;
            let nextCode;
            if (positionName !== undefined) {
                nextName = String(positionName).trim();
                if (!nextName) {
                    throw appError_1.AppError.BadRequest("Tên chức vụ không được để trống", "INVALID_POSITION_INPUT");
                }
                nextCode = (0, exports.buildPositionCode)(nextName);
                if (!nextCode) {
                    throw appError_1.AppError.BadRequest("Tên chức vụ không hợp lệ", "INVALID_POSITION_NAME");
                }
            }
            let nextDepartment;
            if (department !== undefined) {
                nextDepartment = String(department).trim();
                if (!nextDepartment) {
                    throw appError_1.AppError.BadRequest("Bộ phận không được để trống", "INVALID_POSITION_INPUT");
                }
            }
            const updated = await masterDictionaryService_1.masterDictionaryService.updateSingleItem({
                dictionaryId: positionId,
                itemCode: nextCode,
                itemName: nextName,
                scope: nextDepartment,
                extraData: isMachineLeader !== undefined ? { isMachineLeader: Boolean(isMachineLeader) } : undefined,
                isActive,
                updatedBy,
                expectedCategory: masterDictionaryRegistry_1.DICTIONARY_CATEGORIES.COMPANY_POSITION,
            });
            return { message: "Cập nhật chức vụ thành công", data: mapPosition(updated) };
        }
        catch (error) {
            console.error("Error updatePosition:", error);
            if (error instanceof appError_1.AppError)
                throw error;
            throw appError_1.AppError.ServerError(error);
        }
    },
    deletePositions: async ({ positionId, positionIds, }) => {
        try {
            const rawList = Array.isArray(positionIds)
                ? positionIds
                : positionId !== undefined
                    ? [positionId]
                    : [];
            const validIds = Array.from(new Set(rawList.map(Number).filter((n) => Number.isInteger(n) && n > 0)));
            if (validIds.length === 0) {
                throw appError_1.AppError.BadRequest("Danh sách positionId không hợp lệ", "INVALID_POSITION_IDS");
            }
            return await masterDictionaryService_1.masterDictionaryService.deleteBatchItems(validIds, masterDictionaryRegistry_1.DICTIONARY_CATEGORIES.COMPANY_POSITION);
        }
        catch (error) {
            console.error("Error deletePositions:", error);
            if (error instanceof appError_1.AppError)
                throw error;
            throw appError_1.AppError.ServerError(error);
        }
    },
};
//# sourceMappingURL=adminPositionService.js.map