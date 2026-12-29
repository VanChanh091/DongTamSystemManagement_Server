"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.paymentAllocationRepository = void 0;
const customer_1 = require("../../models/customer/customer");
const customerSurplus_1 = require("../../models/customer/customerSurplus");
const dayjs_config_1 = require("../../assets/configs/dayjs/dayjs.config");
const debtDeductionRequest_1 = require("../../models/debt/debtDeductionRequest");
const outboundHistory_1 = require("../../models/warehouse/outbound/outboundHistory");
const sequelize_1 = require("sequelize");
const paymentAllocation_1 = require("../../models/warehouse/payment/paymentAllocation");
exports.paymentAllocationRepository = {
    getOutboundAllocationHistory: async (outboundId) => {
        return await paymentAllocation_1.PaymentAllocation.findAll({
            where: { outboundId },
            attributes: ["allocationId", "surplusId", "amountAllocation", "paymentMethod", "createdAt"],
            include: [
                {
                    model: customerSurplus_1.CustomerSurplus,
                    as: "surplus",
                    attributes: ["note"],
                    required: false,
                },
            ],
            raw: true,
            nest: true,
            order: [
                ["createdAt", "ASC"],
                ["allocationId", "ASC"],
            ],
        });
    },
    buildAllocationQuery: ({ fromDate, toDate, customerId, search, isExport = false, }) => {
        const where = {};
        if (fromDate && toDate) {
            const start = dayjs_config_1.dayjsUtc.tz(fromDate, dayjs_config_1.VN_TZ).startOf("day").toDate();
            const end = dayjs_config_1.dayjsUtc.tz(toDate, dayjs_config_1.VN_TZ).endOf("day").toDate();
            where.createdAt = { [sequelize_1.Op.between]: [start, end] };
        }
        if (customerId)
            where.customerId = customerId;
        const outboundWhere = {};
        if (search && search.trim() !== "") {
            outboundWhere.outboundSlipCode = { [sequelize_1.Op.like]: `%${search.trim()}%` };
        }
        const queryOptions = {
            where,
            include: [
                {
                    model: outboundHistory_1.OutboundHistory,
                    as: "outbound",
                    attributes: [
                        "outboundId",
                        "outboundSlipCode",
                        "dateOutbound",
                        "totalPricePayment",
                        "status",
                    ],
                    where: Object.keys(outboundWhere).length > 0 ? outboundWhere : undefined,
                    required: Object.keys(outboundWhere).length > 0,
                },
                {
                    model: customer_1.Customer,
                    attributes: ["customerId", "customerName", "companyName"],
                },
                {
                    model: debtDeductionRequest_1.DebtDeductionRequest,
                    as: "debtDeduction",
                    required: false,
                    attributes: ["requestId", "requestedBy", "approvedBy"],
                },
            ],
            order: [["createdAt", "DESC"]],
        };
        if (isExport) {
            queryOptions.raw = true;
            queryOptions.nest = true;
        }
        return queryOptions;
    },
    getPaymentAllocationById: async ({ requestIds, transaction, }) => {
        return await paymentAllocation_1.PaymentAllocation.findAll({
            attributes: [
                "requestId",
                [sequelize_1.Sequelize.fn("SUM", sequelize_1.Sequelize.col("amountAllocation")), "totalAllocated"],
            ],
            where: { requestId: { [sequelize_1.Op.in]: requestIds } },
            group: ["requestId"],
            raw: true,
            transaction,
        });
    },
    getAllocationsByOutboundId: async ({ outboundId, transaction, lock, }) => {
        return await paymentAllocation_1.PaymentAllocation.findAll({
            where: { outboundId },
            attributes: [
                "allocationId",
                "requestId",
                "surplusId",
                "amountAllocation",
                "paymentMethod",
                "allocatedAt",
                "createdAt",
            ],
            order: [["allocationId", "ASC"]],
            transaction,
            lock,
        });
    },
    findOutboundByPkForUpdate: async ({ outboundId, transaction, }) => {
        return await outboundHistory_1.OutboundHistory.findByPk(outboundId, {
            transaction,
            lock: transaction.LOCK.UPDATE,
        });
    },
    deleteAllocationsByIds: async ({ allocationIds, transaction, }) => {
        if (allocationIds.length === 0)
            return 0;
        return await paymentAllocation_1.PaymentAllocation.destroy({
            where: { allocationId: { [sequelize_1.Op.in]: allocationIds } },
            transaction,
        });
    },
    deleteAllocationsByOutboundId: async ({ outboundId, transaction, }) => {
        return await paymentAllocation_1.PaymentAllocation.destroy({
            where: { outboundId },
            transaction,
        });
    },
};
//# sourceMappingURL=paymentAllocationRepository.js.map