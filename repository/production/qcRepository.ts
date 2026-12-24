import { FindOptions, Transaction } from "sequelize";
import { masterDictionaryService } from "../../service/admin/masterDictionaryService";
import { DICTIONARY_CATEGORIES } from "../../utils/config/masterDictionaryRegistry";
import { QcSession } from "../../models/qualityControl/qcSession";
import { QcSampleResult } from "../../models/qualityControl/qcSampleResult";
import { PlanningPaper } from "../../models/planning/planningPaper";
import { Customer } from "../../models/customer/customer";
import { Product } from "../../models/product/product";
import { Order } from "../../models/order/order";
import { QcInspectionPaper } from "../../models/qualityControl/inspection/qcInspectionPaper";
import { PlanningBoxTime } from "../../models/planning/planningBoxMachineTime";
import { PlanningBox } from "../../models/planning/planningBox";
import { QcInspectionBox } from "../../models/qualityControl/inspection/qcInspectionBox";

export const qcRepository = {
  //===============================CRITERIA=================================
  getAllQcCriteria: async (type: string) => {
    const category =
      type === "paper"
        ? DICTIONARY_CATEGORIES.QC_CRITERIA_PAPER
        : DICTIONARY_CATEGORIES.QC_CRITERIA_BOX;
    const items = await masterDictionaryService.getItems({ category });
    return items.map((item) => ({
      qcCriteriaId: item.dictionaryId,
      processType: type,
      criteriaCode: item.itemCode,
      criteriaName: item.itemName,
      isRequired: Boolean(item.extraData?.isRequired),
    }));
  },

  findByPk: async (model: any, id: number, transaction: Transaction) => {
    return await model.findByPk(id, { transaction });
  },

  //===============================SESSION=================================

  getAllQcSession: async () => {
    return await QcSession.findAll({ order: [["createdAt", "DESC"]] });
  },

  findOneSession: async (whereCondition: any) => {
    return await QcSession.findOne({
      where: whereCondition,
      attributes: { exclude: ["createdAt", "updatedAt"] },
      include: [
        {
          model: QcSampleResult,
          as: "samples",
          attributes: { exclude: ["createdAt", "updatedAt"] },
        },
      ],
    });
  },

  createNewSession: async (data: any, transaction: Transaction) => {
    return await QcSession.create(data, { transaction });
  },

  //===============================SAMPLE=================================
  getAllQcResult: async (qcSessionId: number) => {
    return await QcSampleResult.findAll({
      where: { qcSessionId },
      attributes: { exclude: ["createdAt", "updatedAt"] },
      order: [["sampleIndex", "ASC"]],
    });
  },

  getAllSample: async (qcSessionId: number, transaction: Transaction) => {
    return await QcSampleResult.findAll({
      where: { qcSessionId },
      attributes: ["hasFail"],
      transaction,
    });
  },

  getRequiredQcCriteria: async (processType: string, transaction: Transaction) => {
    const category =
      processType === "paper"
        ? DICTIONARY_CATEGORIES.QC_CRITERIA_PAPER
        : DICTIONARY_CATEGORIES.QC_CRITERIA_BOX;
    const items = await masterDictionaryService.getItems({ category, transaction });
    return items
      .filter((item) => Boolean(item.extraData?.isRequired))
      .map((item) => ({ criteriaCode: item.itemCode }));
  },

  //========================INSPECTION PAPER============================
  buildInspectionPaperOptions: ({
    page,
    pageSize,
    machine,
    whereCondition,
    transaction,
    isExport = false,
  }: {
    page?: number;
    pageSize?: number;
    machine?: string | null;
    whereCondition?: any;
    transaction?: Transaction;
    isExport?: boolean;
  }): FindOptions => {
    const queryOptions: FindOptions = {
      where: whereCondition,
      attributes: { exclude: ["createdAt", "updatedAt"] },
      include: [
        {
          model: PlanningPaper,
          ...(machine ? { where: { chooseMachine: machine } } : {}),
          attributes: [
            "orderId",
            "planningId",
            "lengthPaperPlanning",
            "sizePaperPLaning",
            "dayReplace",
            "matEReplace",
            "matBReplace",
            "matCReplace",
            "matAReplace",
            "matE2Replace",
            "songEReplace",
            "songBReplace",
            "songCReplace",
            "songAReplace",
            "songE2Replace",
            "chooseMachine",
            "runningPlan",
          ],
          required: true,
          include: [
            {
              model: Order,
              attributes: ["flute", "canLan", "dayReceiveOrder", "isFSC"],
              include: [
                { model: Customer, attributes: ["customerName"] },
                { model: Product, attributes: ["productName"] },
              ],
            },
          ],
        },
      ],
      transaction,
    };

    if (page && pageSize) {
      queryOptions.offset = (page - 1) * pageSize;
      queryOptions.limit = pageSize;
      queryOptions.order = [["inspecPaperId", "DESC"]];
    }

    if (isExport) {
      queryOptions.order = [
        ["timeInspection", "DESC"],
        ["inspecPaperId", "DESC"],
      ];
      queryOptions.raw = true;
      queryOptions.nest = true;
    }

    return queryOptions;
  },

  syncInspecPaperForMeili: async (inspecPaperId: number, transaction: Transaction) => {
    return await QcInspectionPaper.findOne(
      qcRepository.buildInspectionPaperOptions({
        whereCondition: { inspecPaperId },
        transaction,
      }),
    );
  },

  syncAllInspecPaperForMeili: async () => {
    return await QcInspectionPaper.findAll(qcRepository.buildInspectionPaperOptions({}));
  },

  getChecklistInspectionPaper: async ({
    whereConditions,
    machine,
  }: {
    whereConditions: any;
    machine: string;
  }) => {
    return await QcInspectionPaper.findAll({
      attributes: ["checkList"],
      where: whereConditions,
      include: [
        {
          model: PlanningPaper,
          attributes: ["planningId", "chooseMachine"],
          where: { chooseMachine: machine },
        },
      ],
    });
  },

  //=========================INSPECTION BOX============================
  buildInspectionBoxOptions: ({
    page,
    pageSize,
    machine,
    whereCondition,
    transaction,
    isExport = false,
  }: {
    page?: number;
    pageSize?: number;
    machine?: string | null;
    whereCondition?: any;
    transaction?: Transaction;
    isExport?: boolean;
  }): FindOptions => {
    const queryOptions: FindOptions = {
      where: whereCondition,
      attributes: { exclude: ["createdAt", "updatedAt"] },
      include: [
        {
          model: PlanningBoxTime,
          ...(machine ? { where: { machine } } : {}),
          attributes: ["dayStart", "runningPlan", "machine"],
          include: [
            {
              model: PlanningBox,
              attributes: [
                "planningBoxId",
                "orderId",
                "length",
                "size",
                "day",
                "matE",
                "matB",
                "matC",
                "matA",
                "matE2",
                "songE",
                "songB",
                "songC",
                "songA",
                "songE2",
              ],
              include: [
                {
                  model: Order,
                  attributes: ["QC_box", "canLan", "dayReceiveOrder", "isFSC"],
                  include: [
                    { model: Customer, attributes: ["customerName"] },
                    { model: Product, attributes: ["productName"] },
                  ],
                },
              ],
            },
          ],
        },
      ],
      transaction,
    };

    if (page && pageSize) {
      queryOptions.offset = (page - 1) * pageSize;
      queryOptions.limit = pageSize;
      queryOptions.order = [["inspecBoxId", "DESC"]];
    }

    if (isExport) {
      queryOptions.order = [
        ["timeInspection", "DESC"],
        ["inspecBoxId", "DESC"],
      ];
      queryOptions.raw = true;
      queryOptions.nest = true;
    }

    return queryOptions;
  },

  getChecklistInspectionBox: async ({
    whereConditions,
    machine,
  }: {
    whereConditions: any;
    machine: string;
  }) => {
    return await QcInspectionBox.findAll({
      attributes: ["checkList"],
      where: whereConditions,
      include: [{ model: PlanningBoxTime, where: { machine }, attributes: [] }],
    });
  },

  syncInspecBoxForMeili: async (inspecBoxId: number, transaction: Transaction) => {
    return await QcInspectionBox.findAll(
      qcRepository.buildInspectionBoxOptions({ whereCondition: { inspecBoxId }, transaction }),
    );
  },

  syncAllInspecBoxForMeili: async () => {
    return await QcInspectionBox.findAll(qcRepository.buildInspectionBoxOptions({}));
  },
};
