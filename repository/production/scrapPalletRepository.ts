import { Op, Transaction } from "sequelize";
import {
  ScrapPalletReport,
  ScrapPalletReportCreationAttributes,
  ScrapPalletStatus,
} from "../../models/scrap/scrapPalletReport";

export const scrapPalletRepository = {
  findAndCountReports: async ({
    startDate,
    endDate,
    status,
    page,
    pageSize,
  }: {
    startDate?: string;
    endDate?: string;
    status?: ScrapPalletStatus | ScrapPalletStatus[];
    page: number;
    pageSize: number;
  }) => {
    const whereClause: any = {};

    if (startDate && endDate) {
      whereClause.dayCompleted = { [Op.between]: [startDate, endDate] };
    } else if (startDate) {
      whereClause.dayCompleted = { [Op.gte]: startDate };
    } else if (endDate) {
      whereClause.dayCompleted = { [Op.lte]: endDate };
    }

    if (status) {
      whereClause.status = Array.isArray(status) ? { [Op.in]: status } : status;
    }

    return await ScrapPalletReport.findAndCountAll({
      where: whereClause,
      order: [
        ["dayCompleted", "DESC"],
        ["palletScrapId", "DESC"],
      ],
      offset: (page - 1) * pageSize,
      limit: pageSize,
    });
  },

  findById: async (
    palletScrapId: number,
    options?: {
      transaction?: Transaction;
      lock?: Transaction["LOCK"][keyof Transaction["LOCK"]];
    },
  ) => {
    return await ScrapPalletReport.findByPk(palletScrapId, {
      transaction: options?.transaction,
      lock: options?.lock,
    });
  },

  createReport: async (data: ScrapPalletReportCreationAttributes, transaction?: Transaction) => {
    return await ScrapPalletReport.create(data, { transaction });
  },

  updateReport: async (
    report: ScrapPalletReport,
    data: Partial<ScrapPalletReportCreationAttributes>,
    transaction?: Transaction,
  ) => {
    return await report.update(data, { transaction });
  },

  deleteReport: async (report: ScrapPalletReport, transaction?: Transaction) => {
    await report.destroy({ transaction });
  },
};
