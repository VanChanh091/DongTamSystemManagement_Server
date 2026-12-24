"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.adminCriteriaService = void 0;
const qcRepository_1 = require("../../repository/production/qcRepository");
const appError_1 = require("../../utils/appError");
const masterDictionaryRegistry_1 = require("../../utils/config/masterDictionaryRegistry");
const masterDictionaryService_1 = require("./masterDictionaryService");
const toCategory = (processType) => processType === "paper"
    ? masterDictionaryRegistry_1.DICTIONARY_CATEGORIES.QC_CRITERIA_PAPER
    : masterDictionaryRegistry_1.DICTIONARY_CATEGORIES.QC_CRITERIA_BOX;
exports.adminCriteriaService = {
    getAllQcCriteria: async (type) => {
        try {
            const allCriteria = await qcRepository_1.qcRepository.getAllQcCriteria(type);
            return { message: `get Qc allCriteria successfully`, data: allCriteria };
        }
        catch (error) {
            console.error("get all Qc Criteria failed:", error);
            throw appError_1.AppError.ServerError(error);
        }
    },
    createNewCriteria: async (data) => {
        try {
            const created = await masterDictionaryService_1.masterDictionaryService.createSingleItem({
                category: toCategory(data.processType),
                itemCode: data.criteriaCode,
                itemName: data.criteriaName,
                extraData: { isRequired: Boolean(data.isRequired) },
            });
            return {
                message: "Create Qc Criteria successfully",
                data: {
                    qcCriteriaId: created.dictionaryId,
                    processType: data.processType,
                    criteriaCode: created.itemCode,
                    criteriaName: created.itemName,
                    isRequired: Boolean(created.extraData?.isRequired),
                },
            };
        }
        catch (error) {
            console.error("create Qc Criteria failed:", error);
            if (error instanceof appError_1.AppError)
                throw error;
            throw appError_1.AppError.ServerError(error);
        }
    },
    updateCriteria: async (qcCriteriaId, data) => {
        try {
            await masterDictionaryService_1.masterDictionaryService.updateSingleItem({
                dictionaryId: qcCriteriaId,
                category: data.processType ? toCategory(data.processType) : undefined,
                itemCode: data.criteriaCode,
                itemName: data.criteriaName,
                extraData: data.isRequired !== undefined ? { isRequired: Boolean(data.isRequired) } : undefined,
            });
            return { message: "update Qc Criteria successfully" };
        }
        catch (error) {
            console.error("update Qc Criteria failed:", error);
            if (error instanceof appError_1.AppError)
                throw error;
            throw appError_1.AppError.ServerError(error);
        }
    },
    deleteCriteria: async (qcCriteriaId) => {
        try {
            await masterDictionaryService_1.masterDictionaryService.deleteBatchItems([qcCriteriaId]);
            return { message: "delete Qc Criteria successfully" };
        }
        catch (error) {
            console.error("delete Qc Criteria failed:", error);
            if (error instanceof appError_1.AppError)
                throw error;
            throw appError_1.AppError.ServerError(error);
        }
    },
};
//# sourceMappingURL=adminCriteriaService.js.map