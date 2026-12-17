"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.customerSurplusRepo = void 0;
const customer_1 = require("../../models/customer/customer");
const customerSurplus_1 = require("../../models/customer/customerSurplus");
const debtDeductionRequest_1 = require("../../models/debt/debtDeductionRequest");
const sequelize_1 = require("sequelize");
exports.customerSurplusRepo = {
    buldSurplusOptions: ({ page, pageSize, customerId, status, sourceType, }) => {
        const whereCondition = {};
        if (customerId)
            whereCondition.customerId = customerId;
        if (status)
            whereCondition.status = status;
        if (sourceType)
            whereCondition.sourceType = sourceType;
        const queryOptions = {
            where: whereCondition,
            include: [
                { model: customer_1.Customer, attributes: ["customerId", "customerName", "companyName"] },
                {
                    model: debtDeductionRequest_1.DebtDeductionRequest,
                    as: "request",
                    required: false,
                    attributes: ["requestId", "requestType", "amountRequested", "requestedBy", "approvedBy"],
                },
            ],
            order: [
                ["createdAt", "ASC"],
                ["surplusId", "ASC"],
            ],
        };
        if (page && pageSize) {
            queryOptions.offset = (page - 1) * pageSize;
            queryOptions.limit = pageSize;
        }
        return queryOptions;
    },
    //get amount avaiable for customer (amount >= 1)
    getAvailableByCustomer: async ({ customerId, transaction, lock, }) => {
        return await customerSurplus_1.CustomerSurplus.findAll({
            where: {
                customerId,
                status: "available",
                remainingAmount: { [sequelize_1.Op.gte]: 1 },
            },
            order: [
                ["createdAt", "ASC"],
                ["surplusId", "ASC"],
            ],
            transaction,
            lock,
        });
    },
    getSurplusByIds: async ({ surplusIds, transaction, lock, }) => {
        if (surplusIds.length === 0)
            return [];
        return await customerSurplus_1.CustomerSurplus.findAll({
            where: { surplusId: { [sequelize_1.Op.in]: surplusIds } },
            transaction,
            lock,
        });
    },
    getSurplusBalancesByCustomers: async ({ customerIds, transaction, }) => {
        const map = new Map();
        if (customerIds.length === 0)
            return map;
        const rows = await customerSurplus_1.CustomerSurplus.findAll({
            where: {
                customerId: { [sequelize_1.Op.in]: customerIds },
                status: "available",
                remainingAmount: { [sequelize_1.Op.gte]: 1 },
            },
            attributes: [
                "customerId",
                [sequelize_1.Sequelize.fn("SUM", sequelize_1.Sequelize.col("remainingAmount")), "totalSurplus"],
            ],
            group: ["customerId"],
            raw: true,
            transaction,
        });
        // Convert the result to a Map for easier access
        for (const row of rows) {
            map.set(row.customerId, Number(row.totalSurplus || 0));
        }
        return map;
    },
};
//# sourceMappingURL=customerSurplusRepository.js.map