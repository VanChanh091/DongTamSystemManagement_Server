import { Op, Transaction } from "sequelize";
import {
  ScrapPalletReport,
  ScrapPalletReportCreationAttributes,
  ScrapPalletStatus,
} from "../../models/scrap/scrapPalletReport";
import {
  ScrapPalletAllocation,
  ScrapPalletAllocationCreationAttributes,
} from "../../models/scrap/scrapPalletAllocation";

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
      distinct: true,
      include: [{ model: ScrapPalletAllocation, as: "allocations", required: false }],
      order: [
        ["dayCompleted", "DESC"],
        ["palletScrapId", "DESC"],
        [{ model: ScrapPalletAllocation, as: "allocations" }, "machine", "ASC"],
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
      includeAllocations?: boolean;
    },
  ) => {
    return await ScrapPalletReport.findByPk(palletScrapId, {
      transaction: options?.transaction,
      lock: options?.lock,
      include: options?.includeAllocations
        ? [{ model: ScrapPalletAllocation, as: "allocations", required: false }]
        : undefined,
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

  /**
   * Thay thế toàn bộ dòng phân bổ của 1 phiếu trong transaction:
   * xóa bản ghi cũ (nếu re-allocate) và bulkCreate 1 lần để tránh N+1.
   */
  replaceAllocations: async (
    palletScrapId: number,
    rows: ScrapPalletAllocationCreationAttributes[],
    transaction: Transaction,
  ) => {
    await ScrapPalletAllocation.destroy({
      where: { palletScrapId },
      transaction,
    });

    if (rows.length === 0) return [];
    return await ScrapPalletAllocation.bulkCreate(rows, { transaction });
  },
};
