"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.debtRepository = exports.EMPTY_OVERDUE_SUMMARY = void 0;
const order_1 = require("../../models/order/order");
const customer_1 = require("../../models/customer/customer");
const core_debt_helper_1 = require("../../utils/helper/core_debt_helper");
const inventory_1 = require("../../models/warehouse/inventory/inventory");
const customerPayment_1 = require("../../models/customer/customerPayment");
const customerSurplus_1 = require("../../models/customer/customerSurplus");
const dayjs_config_1 = require("../../assets/configs/dayjs/dayjs.config");
const debtDeductionRequest_1 = require("../../models/debt/debtDeductionRequest");
const outboundDetail_1 = require("../../models/warehouse/outbound/outboundDetail");
const outboundHistory_1 = require("../../models/warehouse/outbound/outboundHistory");
const paymentAllocation_1 = require("../../models/warehouse/payment/paymentAllocation");
const sequelize_1 = require("sequelize");
const orderHelpers_1 = require("../../utils/helper/modelHelper/order/orderHelpers");
exports.EMPTY_OVERDUE_SUMMARY = {
    hasOverdueDebt: false,
    maxOverdueDays: 0,
    totalOverdueAmount: 0,
    overdueOutboundCount: 0,
};
const parseVnDayjs = (val) => val instanceof Date || (typeof val === "string" && /(?:Z|[+-]\d{2}:?\d{2})$/i.test(val))
    ? (0, dayjs_config_1.dayjsUtc)(val).tz(dayjs_config_1.VN_TZ)
    : dayjs_config_1.dayjsUtc.tz(val, dayjs_config_1.VN_TZ);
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
        const customerFilter = customerId
            ? Array.isArray(customerId)
                ? { [sequelize_1.Op.in]: customerId }
                : customerId
            : undefined;
        const todayEndStr = dayjs_config_1.dayjsUtc.tz(new Date(), dayjs_config_1.VN_TZ).endOf("day").format("YYYY-MM-DD HH:mm:ss");
        const targetEndStr = targetDate
            ? dayjs_config_1.dayjsUtc.tz(targetDate, dayjs_config_1.VN_TZ).endOf("day").format("YYYY-MM-DD HH:mm:ss")
            : null;
        const isHistoricalQuery = Boolean(targetEndStr && targetEndStr < todayEndStr);
        // Điều kiện lọc cho bảng Customer
        const customerWhere = {};
        if (userId) {
            customerWhere.userId = userId;
        }
        if (search && search.trim()) {
            const keyword = `%${search.trim()}%`;
            customerWhere.customerName = { [sequelize_1.Op.like]: keyword };
        }
        const customerInclude = includeCustomer
            ? [
                {
                    model: customer_1.Customer,
                    required: true,
                    where: customerWhere,
                    attributes: ["customerId", "customerName", "companyName"],
                },
            ]
            : [];
        if (!isHistoricalQuery) {
            const whereCondition = {
                status: { [sequelize_1.Op.in]: ["unpaid", "partial"] },
                remainingAmount: { [sequelize_1.Op.gt]: 0 },
            };
            if (targetEndStr) {
                whereCondition.dateOutbound = { [sequelize_1.Op.lte]: targetEndStr };
            }
            if (customerFilter !== undefined) {
                whereCondition.customerId = customerFilter;
            }
            return await outboundHistory_1.OutboundHistory.findAll({
                attributes: { exclude: ["createdAt", "updatedAt"] },
                where: whereCondition,
                include: customerInclude,
                order: [["dateOutbound", "ASC"]],
                raw: true,
                nest: true, // cần có để lấy được thông tin customer
                lock,
                transaction,
            });
        }
        // Truy xuất công nợ quá khứ: cộng ngược các khoản phân bổ phát sinh sau cuối ngày targetDate
        const futureAllocations = await paymentAllocation_1.PaymentAllocation.findAll({
            attributes: [
                "outboundId",
                [sequelize_1.Sequelize.fn("SUM", sequelize_1.Sequelize.col("amountAllocation")), "totalAfterTarget"],
            ],
            where: {
                allocatedAt: { [sequelize_1.Op.gt]: targetEndStr },
                ...(customerFilter !== undefined ? { customerId: customerFilter } : {}),
            },
            group: ["outboundId"],
            raw: true,
            transaction,
        });
        const futureAllocationMap = new Map();
        for (const row of futureAllocations) {
            const sumAfter = (0, core_debt_helper_1.round2)(Number(row.totalAfterTarget || 0));
            if (sumAfter !== 0) {
                futureAllocationMap.set(Number(row.outboundId), sumAfter);
            }
        }
        const futureOutboundIds = Array.from(futureAllocationMap.keys());
        const historicalWhere = {
            dateOutbound: { [sequelize_1.Op.lte]: targetEndStr },
            [sequelize_1.Op.or]: [
                { remainingAmount: { [sequelize_1.Op.gt]: 0 } },
                ...(futureOutboundIds.length > 0 ? [{ outboundId: { [sequelize_1.Op.in]: futureOutboundIds } }] : []),
            ],
        };
        if (customerFilter !== undefined) {
            historicalWhere.customerId = customerFilter;
        }
        const outbounds = await outboundHistory_1.OutboundHistory.findAll({
            attributes: { exclude: ["createdAt", "updatedAt"] },
            where: historicalWhere,
            include: customerInclude,
            order: [["dateOutbound", "ASC"]],
            raw: true,
            nest: true,
            lock,
            transaction,
        });
        return outbounds
            .map((ob) => {
            const paidAfterTarget = futureAllocationMap.get(Number(ob.outboundId)) || 0;
            const reconstructedRemaining = Math.max(0, (0, core_debt_helper_1.round2)(Number(ob.remainingAmount || 0) + paidAfterTarget));
            const reconstructedPaid = Math.max(0, (0, core_debt_helper_1.round2)(Number(ob.paidAmount || 0) - paidAfterTarget));
            return {
                ...ob,
                remainingAmount: reconstructedRemaining,
                paidAmount: reconstructedPaid,
            };
        })
            .filter((ob) => ob.remainingAmount > 0);
    },
    sumOutboundUnpaidByCustomer: async ({ userId, }) => {
        return (await outboundHistory_1.OutboundHistory.findAll({
            attributes: [
                [(0, sequelize_1.col)("OutboundHistory.customerId"), "customerId"],
                [
                    (0, sequelize_1.fn)("COALESCE", (0, sequelize_1.fn)("SUM", (0, sequelize_1.fn)("ROUND", (0, sequelize_1.col)("OutboundHistory.remainingAmount"))), 0),
                    "totalDebt",
                ],
            ],
            where: {
                status: { [sequelize_1.Op.in]: ["unpaid", "partial"] },
                remainingAmount: { [sequelize_1.Op.gt]: 0 },
            },
            include: userId
                ? [{ model: customer_1.Customer, required: true, attributes: [], where: { userId } }]
                : [],
            group: [(0, sequelize_1.col)("OutboundHistory.customerId")],
            raw: true,
        }));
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
        return await outboundHistory_1.OutboundHistory.update({ dueDate, closedAt: closingDate }, {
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
    getCustomersOverdueSummary: async (customerIds, transaction) => {
        const map = new Map();
        if (customerIds.length === 0)
            return map;
        const todayStartDayjs = dayjs_config_1.dayjsUtc.tz(new Date(), dayjs_config_1.VN_TZ).startOf("day");
        const startOfToday = todayStartDayjs.toDate();
        const rows = await outboundHistory_1.OutboundHistory.findAll({
            attributes: [
                "customerId",
                [sequelize_1.Sequelize.fn("MIN", sequelize_1.Sequelize.col("dueDate")), "oldestDueDate"],
                [sequelize_1.Sequelize.fn("SUM", sequelize_1.Sequelize.col("remainingAmount")), "totalOverdueAmount"],
                [sequelize_1.Sequelize.fn("COUNT", sequelize_1.Sequelize.col("outboundId")), "overdueOutboundCount"],
            ],
            where: {
                customerId: { [sequelize_1.Op.in]: customerIds },
                status: { [sequelize_1.Op.in]: ["unpaid", "partial"] },
                remainingAmount: { [sequelize_1.Op.gt]: 0 },
                dueDate: { [sequelize_1.Op.ne]: null, [sequelize_1.Op.lt]: startOfToday },
            },
            group: ["customerId"],
            raw: true,
            transaction,
        });
        for (const row of rows) {
            const totalOverdueAmount = (0, core_debt_helper_1.round2)(Number(row.totalOverdueAmount || 0));
            const overdueOutboundCount = Number(row.overdueOutboundCount || 0);
            if (totalOverdueAmount <= 0 || !row.oldestDueDate)
                continue;
            const oldestDueStart = parseVnDayjs(row.oldestDueDate).startOf("day");
            const maxOverdueDays = Math.max(1, todayStartDayjs.diff(oldestDueStart, "day"));
            map.set(row.customerId, {
                hasOverdueDebt: true,
                maxOverdueDays,
                totalOverdueAmount,
                overdueOutboundCount,
            });
        }
        return map;
    },
    getCustomerOverdueSummary: async (customerId, transaction) => {
        if (!customerId)
            return { ...exports.EMPTY_OVERDUE_SUMMARY };
        const map = await exports.debtRepository.getCustomersOverdueSummary([customerId], transaction);
        return map.get(customerId) ?? { ...exports.EMPTY_OVERDUE_SUMMARY };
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
    getAvailableOrderDepositsByGroups: async (items, transaction) => {
        const map = new Map();
        const normalizedPairs = items
            .map((item) => ({
            customerId: item.customerId,
            groupPrefix: (0, orderHelpers_1.extractOrderGroupPrefix)(item.groupPrefix),
        }))
            .filter((item) => Boolean(item.customerId && item.groupPrefix));
        if (normalizedPairs.length === 0)
            return map;
        const customerIds = [...new Set(normalizedPairs.map((p) => p.customerId))];
        const groupCodes = [...new Set(normalizedPairs.map((p) => p.groupPrefix))];
        const allowedKeys = new Set(normalizedPairs.map((p) => `${p.customerId}::${p.groupPrefix}`));
        const rows = await customerSurplus_1.CustomerSurplus.findAll({
            attributes: [
                "customerId",
                "orderGroupCode",
                [sequelize_1.Sequelize.fn("SUM", sequelize_1.Sequelize.col("remainingAmount")), "totalRemaining"],
            ],
            where: {
                customerId: { [sequelize_1.Op.in]: customerIds },
                orderGroupCode: { [sequelize_1.Op.in]: groupCodes },
                sourceType: "ORDER_DEPOSIT",
                status: "available",
                remainingAmount: { [sequelize_1.Op.gte]: 1 },
            },
            group: ["customerId", "orderGroupCode"],
            raw: true,
            transaction,
        });
        for (const r of rows) {
            if (!r.customerId || !r.orderGroupCode)
                continue;
            const key = `${r.customerId}::${(0, orderHelpers_1.extractOrderGroupPrefix)(r.orderGroupCode)}`;
            if (!allowedKeys.has(key))
                continue;
            map.set(key, Math.round(Number(r.totalRemaining || 0)));
        }
        return map;
    },
    getCustomersPendingOutboundBreakdown: async (customerIds, transaction) => {
        const pendingDebtByCustomer = new Map();
        const unexportedByGroup = new Map();
        if (customerIds.length === 0)
            return { pendingDebtByCustomer, unexportedByGroup };
        const approvedOrders = await order_1.Order.findAll({
            where: {
                customerId: { [sequelize_1.Op.in]: customerIds },
                status: { [sequelize_1.Op.in]: ["accept", "planning"] },
            },
            attributes: ["orderId", "customerId", "quantityCustomer", "vat", "totalPriceVAT"],
            include: [
                {
                    model: inventory_1.Inventory,
                    attributes: ["totalQtyInbound", "totalQtyOutbound", "qtyInventory", "valueInventory"],
                    required: false,
                },
            ],
            transaction,
        });
        const orderIds = approvedOrders.map((o) => o.orderId).filter(Boolean);
        const outboundDetailSums = orderIds.length
            ? await outboundDetail_1.OutboundDetail.findAll({
                attributes: [
                    "orderId",
                    [sequelize_1.Sequelize.fn("SUM", sequelize_1.Sequelize.col("outboundQty")), "totalOutbound"],
                ],
                where: { orderId: { [sequelize_1.Op.in]: orderIds } },
                group: ["orderId"],
                raw: true,
                transaction,
            })
            : [];
        const detailExportedMap = new Map(outboundDetailSums.map((r) => [r.orderId, Number(r.totalOutbound || 0)]));
        const groupPairs = [];
        for (const order of approvedOrders) {
            const qtyCustomer = Number(order.quantityCustomer || 0);
            const totalPriceVAT = Number(order.totalPriceVAT || 0);
            const totalQtyInbound = Number(order.Inventory?.totalQtyInbound || 0);
            const qtyInventory = Number(order.Inventory?.qtyInventory || 0);
            const valueInventory = Number(order.Inventory?.valueInventory || 0);
            const vatRate = Number(order.vat || 0) / 100;
            const exportedQty = Math.max(Number(order.Inventory?.totalQtyOutbound || 0), detailExportedMap.get(order.orderId) || 0);
            let unexportedValue = 0;
            if (qtyCustomer > 0) {
                if (totalQtyInbound >= qtyCustomer) {
                    unexportedValue = qtyInventory > 0 ? Math.max(0, valueInventory) * (1 + vatRate) : 0;
                }
                else {
                    const remainingRatio = Math.max(0, (qtyCustomer - exportedQty) / qtyCustomer);
                    unexportedValue = totalPriceVAT * remainingRatio;
                }
            }
            else if (exportedQty <= 0) {
                unexportedValue = totalPriceVAT;
            }
            if (unexportedValue > 0) {
                const groupPrefix = (0, orderHelpers_1.extractOrderGroupPrefix)(order.orderId);
                const groupKey = `${order.customerId}::${groupPrefix}`;
                if (!unexportedByGroup.has(groupKey)) {
                    groupPairs.push({ customerId: order.customerId, groupPrefix });
                }
                unexportedByGroup.set(groupKey, (unexportedByGroup.get(groupKey) || 0) + unexportedValue);
            }
        }
        const remainingDepositByGroup = groupPairs.length > 0
            ? await exports.debtRepository.getAvailableOrderDepositsByGroups(groupPairs, transaction)
            : new Map();
        for (const [groupKey, groupUnexported] of unexportedByGroup.entries()) {
            const customerId = groupKey.split("::")[0];
            const remainingDeposit = remainingDepositByGroup.get(groupKey) || 0;
            const netGroupPending = Math.max(0, groupUnexported - remainingDeposit);
            if (netGroupPending > 0) {
                pendingDebtByCustomer.set(customerId, (pendingDebtByCustomer.get(customerId) || 0) + netGroupPending);
            }
        }
        for (const [custId, val] of pendingDebtByCustomer.entries()) {
            pendingDebtByCustomer.set(custId, Math.round(val));
        }
        for (const [groupKey, val] of unexportedByGroup.entries()) {
            unexportedByGroup.set(groupKey, Math.round(val));
        }
        return { pendingDebtByCustomer, unexportedByGroup };
    },
    getCustomersPendingOutboundDebt: async (customerIds, transaction) => {
        const { pendingDebtByCustomer } = await exports.debtRepository.getCustomersPendingOutboundBreakdown(customerIds, transaction);
        return pendingDebtByCustomer;
    },
    getCustomerPendingOutboundDebt: async (customerId, transaction) => {
        const map = await exports.debtRepository.getCustomersPendingOutboundDebt([customerId], transaction);
        return map.get(customerId) || 0;
    },
    getGroupTotalsByOrderGroups: async (groupPrefixes, transaction) => {
        const map = new Map();
        const uniquePrefixes = [...new Set(groupPrefixes.map(orderHelpers_1.extractOrderGroupPrefix).filter(Boolean))];
        if (uniquePrefixes.length === 0)
            return map;
        const orders = await order_1.Order.findAll({
            where: {
                [sequelize_1.Op.or]: uniquePrefixes.map((prefix) => ({ orderId: { [sequelize_1.Op.like]: `${prefix}%` } })),
                status: { [sequelize_1.Op.notIn]: ["reject", "stop"] },
            },
            attributes: ["orderId", "totalPriceVAT"],
            raw: true,
            transaction,
        });
        const prefixSet = new Set(uniquePrefixes);
        for (const row of orders) {
            const prefix = (0, orderHelpers_1.extractOrderGroupPrefix)(row.orderId);
            if (!prefixSet.has(prefix))
                continue;
            const current = map.get(prefix) ?? { totalPriceVAT: 0, itemCount: 0 };
            current.totalPriceVAT += Number(row.totalPriceVAT || 0);
            current.itemCount += 1;
            map.set(prefix, current);
        }
        for (const [prefix, group] of map.entries()) {
            map.set(prefix, {
                totalPriceVAT: Math.round(group.totalPriceVAT),
                itemCount: group.itemCount,
            });
        }
        return map;
    },
    getGroupTotalByOrderGroup: async (groupPrefix, transaction) => {
        const normalized = (0, orderHelpers_1.extractOrderGroupPrefix)(groupPrefix);
        const map = await exports.debtRepository.getGroupTotalsByOrderGroups([normalized], transaction);
        return map.get(normalized) ?? { totalPriceVAT: 0, itemCount: 0 };
    },
    getApprovedDepositsByOrderGroups: async (groupPrefixes, transaction) => {
        const map = new Map();
        const uniquePrefixes = [...new Set(groupPrefixes.map(orderHelpers_1.extractOrderGroupPrefix).filter(Boolean))];
        if (uniquePrefixes.length === 0)
            return map;
        const rows = await debtDeductionRequest_1.DebtDeductionRequest.findAll({
            attributes: [
                "orderGroupCode",
                [sequelize_1.Sequelize.fn("SUM", sequelize_1.Sequelize.col("amountRequested")), "totalDeposit"],
            ],
            where: {
                orderGroupCode: { [sequelize_1.Op.in]: uniquePrefixes },
                requestType: "ORDER_DEPOSIT",
                status: "approved",
            },
            group: ["orderGroupCode"],
            raw: true,
            transaction,
        });
        for (const r of rows) {
            if (r.orderGroupCode) {
                map.set(r.orderGroupCode, Math.round(Number(r.totalDeposit || 0)));
            }
        }
        return map;
    },
    getApprovedDepositByOrderGroup: async (groupPrefix, transaction) => {
        const normalized = (0, orderHelpers_1.extractOrderGroupPrefix)(groupPrefix);
        const map = await exports.debtRepository.getApprovedDepositsByOrderGroups([normalized], transaction);
        return map.get(normalized) || 0;
    },
};
//# sourceMappingURL=debtRepository.js.map