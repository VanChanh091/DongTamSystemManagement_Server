"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.scrapPalletRepository = void 0;
const sequelize_1 = require("sequelize");
const scrapPalletReport_1 = require("../../models/scrap/scrapPalletReport");
const scrapPalletAllocation_1 = require("../../models/scrap/scrapPalletAllocation");
exports.scrapPalletRepository = {
    findAndCountReports: async ({ startDate, endDate, status, page, pageSize, }) => {
        const whereClause = {};
        if (startDate && endDate) {
            whereClause.dayCompleted = { [sequelize_1.Op.between]: [startDate, endDate] };
        }
        else if (startDate) {
            whereClause.dayCompleted = { [sequelize_1.Op.gte]: startDate };
        }
        else if (endDate) {
            whereClause.dayCompleted = { [sequelize_1.Op.lte]: endDate };
        }
        if (status) {
            whereClause.status = Array.isArray(status) ? { [sequelize_1.Op.in]: status } : status;
        }
        return await scrapPalletReport_1.ScrapPalletReport.findAndCountAll({
            where: whereClause,
            distinct: true,
            include: [{ model: scrapPalletAllocation_1.ScrapPalletAllocation, as: "allocations", required: false }],
            order: [
                ["dayCompleted", "DESC"],
                ["palletScrapId", "DESC"],
                [{ model: scrapPalletAllocation_1.ScrapPalletAllocation, as: "allocations" }, "machine", "ASC"],
            ],
            offset: (page - 1) * pageSize,
            limit: pageSize,
        });
    },
    findById: async (palletScrapId, options) => {
        return await scrapPalletReport_1.ScrapPalletReport.findByPk(palletScrapId, {
            transaction: options?.transaction,
            lock: options?.lock,
            include: options?.includeAllocations
                ? [{ model: scrapPalletAllocation_1.ScrapPalletAllocation, as: "allocations", required: false }]
                : undefined,
        });
    },
    createReport: async (data, transaction) => {
        return await scrapPalletReport_1.ScrapPalletReport.create(data, { transaction });
    },
    updateReport: async (report, data, transaction) => {
        return await report.update(data, { transaction });
    },
    deleteReport: async (report, transaction) => {
        await report.destroy({ transaction });
    },
    /**
     * Thay thế toàn bộ dòng phân bổ của 1 phiếu trong transaction:
     * xóa bản ghi cũ (nếu re-allocate) và bulkCreate 1 lần để tránh N+1.
     */
    replaceAllocations: async (palletScrapId, rows, transaction) => {
        await scrapPalletAllocation_1.ScrapPalletAllocation.destroy({
            where: { palletScrapId },
            transaction,
        });
        if (rows.length === 0)
            return [];
        return await scrapPalletAllocation_1.ScrapPalletAllocation.bulkCreate(rows, { transaction });
    },
};
//# sourceMappingURL=scrapPalletRepository.js.map