import { qcRepository } from "../../repository/production/qcRepository";
import { AppError } from "../../utils/appError";
import {
  DICTIONARY_CATEGORIES,
  processTypeQC,
  QcCriteriaInput,
} from "../../utils/config/masterDictionaryRegistry";
import { masterDictionaryService } from "./masterDictionaryService";

const toCategory = (processType: processTypeQC) =>
  processType === "paper"
    ? DICTIONARY_CATEGORIES.QC_CRITERIA_PAPER
    : DICTIONARY_CATEGORIES.QC_CRITERIA_BOX;

export const adminCriteriaService = {
  getAllQcCriteria: async (type: processTypeQC) => {
    try {
      const allCriteria = await qcRepository.getAllQcCriteria(type);

      return { message: `get Qc allCriteria successfully`, data: allCriteria };
    } catch (error) {
      console.error("get all Qc Criteria failed:", error);
      throw AppError.ServerError(error);
    }
  },

  createNewCriteria: async (data: QcCriteriaInput) => {
    try {
      const created = await masterDictionaryService.createSingleItem({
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
    } catch (error) {
      console.error("create Qc Criteria failed:", error);
      if (error instanceof AppError) throw error;
      throw AppError.ServerError(error);
    }
  },

  updateCriteria: async (qcCriteriaId: number, data: QcCriteriaInput) => {
    try {
      await masterDictionaryService.updateSingleItem({
        dictionaryId: qcCriteriaId,
        category: data.processType ? toCategory(data.processType) : undefined,
        itemCode: data.criteriaCode,
        itemName: data.criteriaName,
        extraData: data.isRequired !== undefined ? { isRequired: Boolean(data.isRequired) } : undefined,
      });

      return { message: "update Qc Criteria successfully" };
    } catch (error) {
      console.error("update Qc Criteria failed:", error);
      if (error instanceof AppError) throw error;
      throw AppError.ServerError(error);
    }
  },

  deleteCriteria: async (qcCriteriaId: number) => {
    try {
      await masterDictionaryService.deleteBatchItems([qcCriteriaId]);
      return { message: "delete Qc Criteria successfully" };
    } catch (error) {
      console.error("delete Qc Criteria failed:", error);
      if (error instanceof AppError) throw error;
      throw AppError.ServerError(error);
    }
  },
};
