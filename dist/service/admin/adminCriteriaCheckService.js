"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.adminCriteriaCheckService = void 0;
const appError_1 = require("../../utils/appError");
const masterDictionaryRegistry_1 = require("../../utils/config/masterDictionaryRegistry");
const masterDictionaryService_1 = require("./masterDictionaryService");
exports.adminCriteriaCheckService = {
    getAllCriteriaCheck: async (isPaper, machine) => {
        try {
            const isPaperBool = isPaper === "true";
            const category = isPaperBool
                ? masterDictionaryRegistry_1.DICTIONARY_CATEGORIES.CRITERIA_PAPER_CHECK
                : masterDictionaryRegistry_1.DICTIONARY_CATEGORIES.CRITERIA_BOX_CHECK;
            const items = await masterDictionaryService_1.masterDictionaryService.getItems({
                category,
                scope: !isPaperBool && machine ? machine : undefined,
            });
            const mapped = isPaperBool
                ? items.map((item) => ({
                    criteriaPaperId: item.dictionaryId,
                    criteriaPaperCode: item.itemCode,
                    criteriaPaperName: item.itemName,
                    isRequired: Boolean(item.extraData?.isRequired),
                    variance: item.extraData?.variance ?? null,
                }))
                : items.map((item) => ({
                    criteriaBoxId: item.dictionaryId,
                    criteriaBoxCode: item.itemCode,
                    criteriaBoxName: item.itemName,
                    variance: item.extraData?.variance ?? null,
                    machine: item.scope,
                }));
            return {
                message: `get Qc all Criteria ${isPaperBool ? "Paper" : "Box"} check successfully`,
                data: mapped,
            };
        }
        catch (error) {
            console.error("get all Qc Criteria check failed:", error);
            if (error instanceof appError_1.AppError)
                throw error;
            throw appError_1.AppError.ServerError(error);
        }
    },
    createNewCriteriaCheck: async (data, isPaper) => {
        try {
            const isPaperBool = isPaper === "true";
            const created = await masterDictionaryService_1.masterDictionaryService.createSingleItem({
                category: isPaperBool
                    ? masterDictionaryRegistry_1.DICTIONARY_CATEGORIES.CRITERIA_PAPER_CHECK
                    : masterDictionaryRegistry_1.DICTIONARY_CATEGORIES.CRITERIA_BOX_CHECK,
                itemCode: isPaperBool ? data.criteriaPaperCode : data.criteriaBoxCode,
                itemName: isPaperBool ? data.criteriaPaperName : data.criteriaBoxName,
                scope: isPaperBool ? "" : data.machine,
                extraData: isPaperBool
                    ? {
                        isRequired: Boolean(data.isRequired),
                        variance: data.variance != null && data.variance !== "" ? Number(data.variance) : null,
                    }
                    : {
                        variance: data.variance != null && data.variance !== "" ? Number(data.variance) : null,
                    },
            });
            const mapped = isPaperBool
                ? {
                    criteriaPaperId: created.dictionaryId,
                    criteriaPaperCode: created.itemCode,
                    criteriaPaperName: created.itemName,
                    isRequired: Boolean(created.extraData?.isRequired),
                    variance: created.extraData?.variance ?? null,
                }
                : {
                    criteriaBoxId: created.dictionaryId,
                    criteriaBoxCode: created.itemCode,
                    criteriaBoxName: created.itemName,
                    variance: created.extraData?.variance ?? null,
                    machine: created.scope,
                };
            return {
                message: `Create Qc Criteria ${isPaperBool ? "Paper" : "Box"} check successfully`,
                data: mapped,
            };
        }
        catch (error) {
            console.error("create Qc Criteria check failed:", error);
            if (error instanceof appError_1.AppError)
                throw error;
            throw appError_1.AppError.ServerError(error);
        }
    },
    updateCriteriaCheck: async (id, data, isPaper) => {
        try {
            const isPaperBool = isPaper === "true";
            await masterDictionaryService_1.masterDictionaryService.updateSingleItem({
                dictionaryId: id,
                itemCode: isPaperBool ? data.criteriaPaperCode : data.criteriaBoxCode,
                itemName: isPaperBool ? data.criteriaPaperName : data.criteriaBoxName,
                scope: isPaperBool ? undefined : data.machine,
                extraData: isPaperBool
                    ? {
                        ...(data.isRequired !== undefined ? { isRequired: Boolean(data.isRequired) } : {}),
                        ...(data.variance !== undefined
                            ? { variance: data.variance !== null && data.variance !== "" ? Number(data.variance) : null }
                            : {}),
                    }
                    : {
                        ...(data.variance !== undefined
                            ? { variance: data.variance !== null && data.variance !== "" ? Number(data.variance) : null }
                            : {}),
                    },
            });
            return {
                message: `update Qc Criteria ${isPaperBool ? "Paper" : "Box"} successfully`,
            };
        }
        catch (error) {
            console.error("update Qc Criteria failed:", error);
            if (error instanceof appError_1.AppError)
                throw error;
            throw appError_1.AppError.ServerError(error);
        }
    },
    deleteCriteriaCheck: async (id, isPaper) => {
        try {
            await masterDictionaryService_1.masterDictionaryService.deleteBatchItems([id]);
            return {
                message: `delete Qc Criteria ${isPaper === "true" ? "Paper" : "Box"} successfully`,
            };
        }
        catch (error) {
            console.error("delete Qc Criteria failed:", error);
            if (error instanceof appError_1.AppError)
                throw error;
            throw appError_1.AppError.ServerError(error);
        }
    },
};
//# sourceMappingURL=adminCriteriaCheckService.js.map