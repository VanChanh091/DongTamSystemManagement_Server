"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.scrapPalletRepository = void 0;
const sequelize_1 = require("sequelize");
const scrapPalletReport_1 = require("../../models/scrap/scrapPalletReport");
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
            order: [
                ["dayCompleted", "DESC"],
                ["palletScrapId", "DESC"],
            ],
            offset: (page - 1) * pageSize,
            limit: pageSize,
        });
    },
    findById: async (palletScrapId, options) => {
        return await scrapPalletReport_1.ScrapPalletReport.findByPk(palletScrapId, {
            transaction: options?.transaction,
            lock: options?.lock,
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
};
//# sourceMappingURL=scrapPalletRepository.js.map