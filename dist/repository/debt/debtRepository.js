"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.debtRepository = void 0;
const sequelize_1 = require("sequelize");
const customerPayment_1 = require("../../models/customer/customerPayment");
const outboundHistory_1 = require("../../models/warehouse/outbound/outboundHistory");
const customer_1 = require("../../models/customer/customer");
const paymentAllocation_1 = require("../../models/warehouse/payment/paymentAllocation");
const debtDeductionRequest_1 = require("../../models/debt/debtDeductionRequest");
const dayjs_config_1 = require("../../assets/configs/dayjs/dayjs.config");
exports.debtRepository = {
    findOneCustomerPayment: async (customerId, transaction) => {
        return await customerPayment_1.CustomerPayment.findOne({
            where: { customerId },
            attributes: ["paymentTermDays"],
            raw: true,
            transaction,
        });
    },
    findAllRawCustomerPayment: async () => {
        return await customerPayment_1.CustomerPayment.findAll({
            attributes: ["customerId", "paymentType", "closingDays", "paymentTermDays"],
            raw: true,
        });
    },
    findOutboundUnpaid: async ({ customerId, userId, targetDate, search, lock, transaction, includeCustomer = true, }) => {
        const whereCondition = {
            status: { [sequelize_1.Op.in]: ["unpaid", "partial"] },
            remainingAmount: { [sequelize_1.Op.gt]: 0 },
        };
        if (targetDate) {
            const endOfDayStr = dayjs_config_1.dayjsUtc.tz(targetDate, dayjs_config_1.VN_TZ).endOf("day").format("YYYY-MM-DD HH:mm:ss");
            whereCondition.dateOutbound = { [sequelize_1.Op.lte]: endOfDayStr };
        }
        if (customerId) {
            whereCondition.customerId = Array.isArray(customerId) ? { [sequelize_1.Op.in]: customerId } : customerId;
        }
        // Điều kiện lọc cho bảng Customer
        const customerWhere = {};
        if (userId) {
            customerWhere.userId = userId;
        }
        if (search && search.trim()) {
            const keyword = `%${search.trim()}%`;
            customerWhere.customerName = { [sequelize_1.Op.like]: keyword };
        }
        return await outboundHistory_1.OutboundHistory.findAll({
            attributes: { exclude: ["createdAt", "updatedAt"] },
            where: whereCondition,
            include: includeCustomer
                ? [
                    {
                        model: customer_1.Customer,
                        required: true,
                        where: customerWhere,
                        attributes: ["customerId", "customerName", "companyName"],
                    },
                ]
                : [],
            order: [["dateOutbound", "ASC"]],
            raw: true,
            nest: true, // cần có để lấy được thông tin customer
            lock,
            transaction,
        });
    },
    findOutboundById: async ({ outboundSlipCode, options, }) => {
        return await outboundHistory_1.OutboundHistory.findOne({
            where: {
                status: { [sequelize_1.Op.in]: ["unpaid", "partial"] },
                remainingAmount: { [sequelize_1.Op.gt]: 0 },
                outboundSlipCode,
            },
            ...options,
        });
    },
    updateDueDateForOutbound: async ({ dueDate, customerId, closingDate, transaction, }) => {
        const customerIds = Array.isArray(customerId) ? customerId : [customerId];
        return await outboundHistory_1.OutboundHistory.update({ dueDate }, {
            where: {
                customerId: { [sequelize_1.Op.in]: customerIds },
                dueDate: null,
                status: { [sequelize_1.Op.in]: ["unpaid", "partial"] },
                dateOutbound: { [sequelize_1.Op.lte]: closingDate },
                remainingAmount: { [sequelize_1.Op.gt]: 0 },
            },
            transaction,
        });
    },
    bulkUpdateOutboundStatus: async (updateData, transaction) => {
        return await outboundHistory_1.OutboundHistory.bulkCreate(updateData, {
            updateOnDuplicate: ["paidAmount", "remainingAmount", "status"],
            transaction,
        });
    },
    bulkCreatePaymentAllocation: async (allocationsToCreate, transaction) => {
        return await paymentAllocation_1.PaymentAllocation.bulkCreate(allocationsToCreate, { transaction });
    },
    getCustomerCurrentDebt: async (customerId, transaction) => {
        const total = await outboundHistory_1.OutboundHistory.sum("remainingAmount", {
            where: {
                customerId,
                status: { [sequelize_1.Op.in]: ["unpaid", "partial"] },
                remainingAmount: { [sequelize_1.Op.gt]: 0 },
            },
            transaction,
        });
        return Number(total || 0);
    },
    getCustomersCurrentDebt: async (customerIds) => {
        const records = await outboundHistory_1.OutboundHistory.findAll({
            attributes: [
                "customerId",
                [sequelize_1.Sequelize.fn("SUM", sequelize_1.Sequelize.col("remainingAmount")), "totalDebt"],
            ],
            where: {
                customerId: { [sequelize_1.Op.in]: customerIds },
                status: { [sequelize_1.Op.in]: ["unpaid", "partial"] },
                remainingAmount: { [sequelize_1.Op.gt]: 0 },
            },
            group: ["customerId"],
            raw: true,
        });
        const map = new Map();
        for (const record of records) {
            map.set(record.customerId, Number(record.totalDebt || 0));
        }
        return map;
    },
    hasOverdueOutbound: async (customerId, transaction) => {
        const startOfToday = dayjs_config_1.dayjsUtc.tz(new Date(), dayjs_config_1.VN_TZ).startOf("day").toDate();
        const overdueRecord = await outboundHistory_1.OutboundHistory.findOne({
            where: {
                customerId,
                status: { [sequelize_1.Op.in]: ["unpaid", "partial"] },
                remainingAmount: { [sequelize_1.Op.gt]: 0 },
                dueDate: { [sequelize_1.Op.ne]: null, [sequelize_1.Op.lt]: startOfToday },
            },
            attributes: ["outboundId"],
            transaction,
        });
        return !!overdueRecord;
    },
    getOverdueCustomerIds: async (customerIds) => {
        if (customerIds.length === 0)
            return new Set();
        const startOfToday = dayjs_config_1.dayjsUtc.tz(new Date(), dayjs_config_1.VN_TZ).startOf("day").toDate();
        const rows = await outboundHistory_1.OutboundHistory.findAll({
            attributes: [[sequelize_1.Sequelize.fn("DISTINCT", sequelize_1.Sequelize.col("customerId")), "customerId"]],
            where: {
                customerId: { [sequelize_1.Op.in]: customerIds },
                status: { [sequelize_1.Op.in]: ["unpaid", "partial"] },
                remainingAmount: { [sequelize_1.Op.gt]: 0 },
                dueDate: { [sequelize_1.Op.ne]: null, [sequelize_1.Op.lt]: startOfToday },
            },
            raw: true,
        });
        return new Set(rows.map((r) => r.customerId));
    },
    getApprovedDepositByOrderId: async (orderId, transaction) => {
        const total = await debtDeductionRequest_1.DebtDeductionRequest.sum("amountRequested", {
            where: {
                orderId,
                requestType: "ORDER_DEPOSIT",
                status: "approved",
            },
            transaction,
        });
        return Math.round(Number(total || 0));
    },
    getApprovedDepositsByOrderIds: async (orderIds) => {
        const map = new Map();
        if (orderIds.length === 0)
            return map;
        const rows = await debtDeductionRequest_1.DebtDeductionRequest.findAll({
            attributes: [
                "orderId",
                [sequelize_1.Sequelize.fn("SUM", sequelize_1.Sequelize.col("amountRequested")), "totalDeposit"],
            ],
            where: {
                orderId: { [sequelize_1.Op.in]: orderIds },
                requestType: "ORDER_DEPOSIT",
                status: "approved",
            },
            group: ["orderId"],
            raw: true,
        });
        for (const r of rows) {
            if (r.orderId)
                map.set(r.orderId, Math.round(Number(r.totalDeposit || 0)));
        }
        return map;
    },
};
//# sourceMappingURL=debtRepository.js.map