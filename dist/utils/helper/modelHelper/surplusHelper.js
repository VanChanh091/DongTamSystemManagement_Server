"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.revokeApprovedOrderDepositSurplus = exports.restoreSurplusAllocations = exports.applyCustomerSurplusToOutbound = exports.getFinishedOrderGroupSet = exports.saveCustomerSurplus = void 0;
const sequelize_1 = require("sequelize");
const customerPayment_1 = require("../../../models/customer/customerPayment");
const core_debt_helper_1 = require("../core_debt_helper");
const customerSurplus_1 = require("../../../models/customer/customerSurplus");
const customerSurplusRepository_1 = require("../../../repository/debt/customerSurplusRepository");
const paymentAllocation_1 = require("../../../models/warehouse/payment/paymentAllocation");
const order_1 = require("../../../models/order/order");
const inventory_1 = require("../../../models/warehouse/inventory/inventory");
const orderHelpers_1 = require("./order/orderHelpers");
const appError_1 = require("../../appError");
const TERMINAL_ORDER_STATUSES = ["completed", "reject", "stop"];
const SURPLUS_EPSILON = 1; // Ngưỡng < 1 VNĐ coi như đã dùng hết
const lockCustomerPaymentRow = async ({ customerId, createIfMissing = false, transaction, }) => {
    if (createIfMissing) {
        await customerPayment_1.CustomerPayment.findOrCreate({
            where: { customerId },
            defaults: {
                customerId,
                paymentType: "daily",
                paymentTermDays: 0,
                hasCredit: false,
                surplusBalance: 0,
            },
            transaction,
        });
    }
    return await customerPayment_1.CustomerPayment.findOne({
        where: { customerId },
        transaction,
        lock: transaction.LOCK.UPDATE,
    });
};
const applySurplusBalanceDelta = async ({ lockedPayment, delta, transaction, }) => {
    if (!lockedPayment || delta === 0)
        return;
    const rawNext = (0, core_debt_helper_1.round2)(Number(lockedPayment.surplusBalance || 0) + delta);
    const nextBalance = rawNext < SURPLUS_EPSILON ? 0 : rawNext;
    await lockedPayment.update({ surplusBalance: nextBalance }, { transaction });
};
/** Lưu khoản tiền dư mới của khách hàng và đồng bộ CustomerPayment.surplusBalance. */
const saveCustomerSurplus = async ({ customerId, amount, sourceType, requestId, orderGroupCode, paymentMethod = "MANUAL", note, transaction, }) => {
    const roundedAmount = (0, core_debt_helper_1.round2)(amount);
    if (roundedAmount < SURPLUS_EPSILON)
        return null;
    // Khóa CustomerPayment trước để giữ đúng thứ tự lock
    const lockedPayment = await lockCustomerPaymentRow({
        customerId,
        createIfMissing: true,
        transaction,
    });
    // Tạo bản ghi sổ chi tiết tiền dư
    const surplus = await customerSurplus_1.CustomerSurplus.create({
        customerId,
        sourceType,
        requestId: requestId ?? null,
        orderGroupCode: orderGroupCode ?? null,
        paymentMethod: paymentMethod || "MANUAL",
        initialAmount: roundedAmount,
        usedAmount: 0,
        remainingAmount: roundedAmount,
        status: "available",
        note: note ?? null,
    }, { transaction });
    // Cộng số dư tổng
    await applySurplusBalanceDelta({
        lockedPayment,
        delta: roundedAmount,
        transaction,
    });
    return surplus;
};
exports.saveCustomerSurplus = saveCustomerSurplus;
/**
 * Xác định các nhóm đơn hàng đã hoàn tất (mọi đơn đã terminal hoặc đã xuất đủ SL khách đặt).
 * Chỉ khi nhóm đơn A đã xong thì phần cọc ORDER_DEPOSIT còn dư của A mới được phép trừ cho đơn khác.
 */
const getFinishedOrderGroupSet = async ({ groupCodes, pendingOutboundQtyByOrder, transaction, }) => {
    const uniquePrefixes = [...new Set(groupCodes.map(orderHelpers_1.extractOrderGroupPrefix).filter(Boolean))];
    const finishedSet = new Set();
    if (uniquePrefixes.length === 0)
        return finishedSet;
    const prefixSet = new Set(uniquePrefixes);
    const orders = await order_1.Order.findAll({
        where: {
            [sequelize_1.Op.or]: uniquePrefixes.map((prefix) => ({ orderId: { [sequelize_1.Op.like]: `${prefix}%` } })),
        },
        attributes: ["orderId", "status", "quantityCustomer"],
        raw: true,
        transaction,
        lock: transaction.LOCK.UPDATE,
    });
    const activeOrderIds = orders
        .filter((o) => {
        const prefix = (0, orderHelpers_1.extractOrderGroupPrefix)(o.orderId);
        return prefix && prefixSet.has(prefix) && !TERMINAL_ORDER_STATUSES.includes(o.status);
    })
        .map((o) => o.orderId);
    const inventoryMap = new Map();
    if (activeOrderIds.length > 0) {
        const inventories = await inventory_1.Inventory.findAll({
            where: { orderId: { [sequelize_1.Op.in]: activeOrderIds } },
            attributes: ["orderId", "totalQtyOutbound"],
            raw: true,
            transaction,
            lock: transaction.LOCK.UPDATE,
        });
        for (const inv of inventories) {
            inventoryMap.set(inv.orderId, Number(inv.totalQtyOutbound || 0));
        }
    }
    const ordersByGroup = new Map();
    for (const order of orders) {
        const prefix = (0, orderHelpers_1.extractOrderGroupPrefix)(order.orderId);
        if (!prefix || !prefixSet.has(prefix))
            continue;
        const list = ordersByGroup.get(prefix) || [];
        list.push(order);
        ordersByGroup.set(prefix, list);
    }
    for (const prefix of uniquePrefixes) {
        const groupOrders = ordersByGroup.get(prefix) || [];
        if (groupOrders.length === 0)
            continue;
        const allFinished = groupOrders.every((order) => {
            if (TERMINAL_ORDER_STATUSES.includes(order.status))
                return true;
            const requiredQty = Number(order.quantityCustomer || 0);
            if (requiredQty <= 0)
                return true;
            const exportedInDb = inventoryMap.get(order.orderId) ?? 0;
            const pendingQty = Number(pendingOutboundQtyByOrder?.get(order.orderId) || 0);
            return exportedInDb + pendingQty >= requiredQty;
        });
        if (allFinished)
            finishedSet.add(prefix);
    }
    return finishedSet;
};
exports.getFinishedOrderGroupSet = getFinishedOrderGroupSet;
/**
 * Tự động cấn trừ tiền dư vào PXK mới hoặc PXK đang cập nhật (Cách A):
 * - Lượt 1: ưu tiên dùng cọc ORDER_DEPOSIT khớp đúng orderGroupCode trong PXK.
 * - Lượt 2: dùng tiền dư tự do (DEBT_DEDUCTION, DIRECT_PAYMENT, EXCEL_IMPORT)
 *           và tiền cọc ORDER_DEPOSIT của các nhóm đơn ĐÃ XONG theo thứ tự FIFO.
 */
const applyCustomerSurplusToOutbound = async ({ outbound, customerId, groupAmountMap, pendingOutboundQtyByOrder, transaction, preservedAllocatedAtMap, }) => {
    let outboundRemaining = (0, core_debt_helper_1.round2)(Number(outbound.remainingAmount || 0));
    if (outboundRemaining < SURPLUS_EPSILON)
        return 0;
    // Khóa CustomerPayment trước khi khóa danh sách CustomerSurplus
    const lockedPayment = await lockCustomerPaymentRow({
        customerId,
        createIfMissing: false,
        transaction,
    });
    const availableSurpluses = await customerSurplusRepository_1.customerSurplusRepo.getAvailableByCustomer({
        customerId,
        transaction,
        lock: transaction.LOCK.UPDATE,
    });
    if (availableSurpluses.length === 0)
        return 0;
    let outboundPaid = Number(outbound.paidAmount || 0);
    let totalSurplusUsed = 0;
    const allocationBySurplusId = new Map();
    const consumeSurplus = async (surplus, maxAllowed) => {
        if (maxAllowed < SURPLUS_EPSILON)
            return 0;
        const currentRemaining = (0, core_debt_helper_1.round2)(Number(surplus.remainingAmount || 0));
        if (currentRemaining < SURPLUS_EPSILON)
            return 0;
        const applyAmount = (0, core_debt_helper_1.round2)(Math.min(currentRemaining, maxAllowed, outboundRemaining));
        if (applyAmount <= 0)
            return 0;
        const rawNextRemaining = (0, core_debt_helper_1.round2)(currentRemaining - applyAmount);
        const isExhausted = rawNextRemaining < SURPLUS_EPSILON;
        const nextRemaining = isExhausted ? 0 : rawNextRemaining;
        const nextUsed = isExhausted
            ? (0, core_debt_helper_1.round2)(Number(surplus.initialAmount || 0))
            : (0, core_debt_helper_1.round2)(Number(surplus.usedAmount || 0) + applyAmount);
        await surplus.update({
            usedAmount: nextUsed,
            remainingAmount: nextRemaining,
            status: isExhausted ? "exhausted" : "available",
        }, { transaction });
        // Đồng bộ trực tiếp lên instance trong bộ nhớ để Lượt 2 đọc lại remainingAmount chính xác
        surplus.usedAmount = nextUsed;
        surplus.remainingAmount = nextRemaining;
        surplus.status = isExhausted ? "exhausted" : "available";
        outboundPaid = (0, core_debt_helper_1.round2)(outboundPaid + applyAmount);
        outboundRemaining = Math.max(0, (0, core_debt_helper_1.round2)(outboundRemaining - applyAmount));
        totalSurplusUsed = (0, core_debt_helper_1.round2)(totalSurplusUsed + applyAmount);
        const existing = allocationBySurplusId.get(surplus.surplusId);
        if (existing) {
            existing.amount = (0, core_debt_helper_1.round2)(existing.amount + applyAmount);
        }
        else {
            allocationBySurplusId.set(surplus.surplusId, { surplus, amount: applyAmount });
        }
        return applyAmount;
    };
    // Lượt 1: Trừ đúng cọc ORDER_DEPOSIT khớp với từng nhóm đơn hàng trong PXK
    const remainingGroupBudget = new Map(Array.from(groupAmountMap?.entries() ?? []).map(([k, v]) => [k, (0, core_debt_helper_1.round2)(v)]));
    if (remainingGroupBudget.size > 0) {
        for (const surplus of availableSurpluses) {
            if (outboundRemaining < SURPLUS_EPSILON)
                break;
            if (surplus.sourceType !== "ORDER_DEPOSIT" || !surplus.orderGroupCode)
                continue;
            const groupCode = surplus.orderGroupCode;
            const groupBudget = remainingGroupBudget.get(groupCode) ?? 0;
            if (groupBudget < SURPLUS_EPSILON)
                continue;
            const applied = await consumeSurplus(surplus, groupBudget);
            if (applied > 0) {
                remainingGroupBudget.set(groupCode, (0, core_debt_helper_1.round2)(groupBudget - applied));
            }
        }
    }
    // Lượt 2: Nếu PXK vẫn còn phải thu, dùng tiền dư tự do + cọc của các nhóm đơn ĐÃ XONG
    if (outboundRemaining >= SURPLUS_EPSILON) {
        const depositGroupCodes = [
            ...new Set(availableSurpluses
                .filter((s) => s.sourceType === "ORDER_DEPOSIT" &&
                Boolean(s.orderGroupCode) &&
                (0, core_debt_helper_1.round2)(Number(s.remainingAmount || 0)) >= SURPLUS_EPSILON)
                .map((s) => s.orderGroupCode)),
        ];
        const finishedGroupSet = depositGroupCodes.length > 0
            ? await (0, exports.getFinishedOrderGroupSet)({
                groupCodes: depositGroupCodes,
                pendingOutboundQtyByOrder,
                transaction,
            })
            : new Set();
        for (const surplus of availableSurpluses) {
            if (outboundRemaining < SURPLUS_EPSILON)
                break;
            if (surplus.sourceType === "ORDER_DEPOSIT" && surplus.orderGroupCode) {
                if (!finishedGroupSet.has(surplus.orderGroupCode))
                    continue;
            }
            await consumeSurplus(surplus, outboundRemaining);
        }
    }
    if (allocationBySurplusId.size > 0) {
        const allocationsToCreate = Array.from(allocationBySurplusId.values()).map(({ surplus, amount }) => ({
            outboundId: outbound.outboundId,
            requestId: surplus.requestId ?? undefined,
            surplusId: surplus.surplusId,
            customerId,
            amountAllocation: amount,
            paymentMethod: (surplus.paymentMethod || "MANUAL"),
            allocatedAt: preservedAllocatedAtMap?.get(surplus.surplusId) ?? new Date(),
        }));
        await paymentAllocation_1.PaymentAllocation.bulkCreate(allocationsToCreate, { transaction });
        await outbound.update({
            paidAmount: outboundPaid,
            remainingAmount: outboundRemaining,
            status: outboundRemaining === 0 ? "paid" : outboundPaid > 0 ? "partial" : "unpaid",
        }, { transaction });
        await applySurplusBalanceDelta({
            lockedPayment,
            delta: -totalSurplusUsed,
            transaction,
        });
    }
    return totalSurplusUsed;
};
exports.applyCustomerSurplusToOutbound = applyCustomerSurplusToOutbound;
/** Hoàn trả các khoản tiền dư đã phân bổ vào một PXK khi PXK đó được tính toán lại. */
const restoreSurplusAllocations = async ({ surplusAllocations, customerId, transaction, }) => {
    if (surplusAllocations.length === 0)
        return;
    const restoreBySurplusId = new Map();
    let totalRestored = 0;
    for (const alloc of surplusAllocations) {
        if (!alloc.surplusId)
            continue;
        const amount = (0, core_debt_helper_1.round2)(Number(alloc.amountAllocation || 0));
        if (amount <= 0)
            continue;
        restoreBySurplusId.set(alloc.surplusId, (0, core_debt_helper_1.round2)((restoreBySurplusId.get(alloc.surplusId) || 0) + amount));
        totalRestored = (0, core_debt_helper_1.round2)(totalRestored + amount);
    }
    if (restoreBySurplusId.size === 0)
        return;
    // Khóa CustomerPayment trước khi khóa CustomerSurplus
    const lockedPayment = await lockCustomerPaymentRow({
        customerId,
        createIfMissing: false,
        transaction,
    });
    const surplusRecords = await customerSurplusRepository_1.customerSurplusRepo.getSurplusByIds({
        surplusIds: Array.from(restoreBySurplusId.keys()),
        transaction,
        lock: transaction.LOCK.UPDATE,
    });
    for (const surplus of surplusRecords) {
        const restoreAmount = restoreBySurplusId.get(surplus.surplusId) || 0;
        if (restoreAmount <= 0)
            continue;
        const nextUsed = Math.max(0, (0, core_debt_helper_1.round2)(Number(surplus.usedAmount || 0) - restoreAmount));
        const nextRemaining = Math.min((0, core_debt_helper_1.round2)(Number(surplus.initialAmount || 0)), (0, core_debt_helper_1.round2)(Number(surplus.remainingAmount || 0) + restoreAmount));
        await surplus.update({
            usedAmount: nextUsed,
            remainingAmount: nextRemaining,
            status: nextRemaining >= SURPLUS_EPSILON ? "available" : "exhausted",
        }, { transaction });
    }
    if (totalRestored > 0) {
        await applySurplusBalanceDelta({
            lockedPayment,
            delta: totalRestored,
            transaction,
        });
    }
};
exports.restoreSurplusAllocations = restoreSurplusAllocations;
/**
 * Thu hồi khoản tiền dư gắn với phiếu cọc ORDER_DEPOSIT khi hủy phiếu đã duyệt.
 * Chặn hủy nếu khoản tiền cọc này đã bị sử dụng (dù chỉ 1 phần) vào PXK.
 */
const revokeApprovedOrderDepositSurplus = async ({ requestId, customerId, transaction, }) => {
    const lockedPayment = await lockCustomerPaymentRow({
        customerId,
        createIfMissing: false,
        transaction,
    });
    const surplusRecords = await customerSurplus_1.CustomerSurplus.findAll({
        where: { requestId, sourceType: "ORDER_DEPOSIT" },
        transaction,
        lock: transaction.LOCK.UPDATE,
    });
    const surplusIds = surplusRecords.map((s) => s.surplusId);
    const [allocCountByRequest, allocCountBySurplus] = await Promise.all([
        paymentAllocation_1.PaymentAllocation.count({ where: { requestId }, transaction }),
        surplusIds.length > 0
            ? paymentAllocation_1.PaymentAllocation.count({ where: { surplusId: { [sequelize_1.Op.in]: surplusIds } }, transaction })
            : Promise.resolve(0),
    ]);
    const hasUsedSurplus = surplusRecords.some((s) => (0, core_debt_helper_1.round2)(Number(s.usedAmount || 0)) > 0 ||
        (0, core_debt_helper_1.round2)(Number(s.remainingAmount || 0)) < (0, core_debt_helper_1.round2)(Number(s.initialAmount || 0)) ||
        s.status === "exhausted");
    if (allocCountByRequest > 0 || allocCountBySurplus > 0 || hasUsedSurplus) {
        throw appError_1.AppError.BadRequest("Khoản cọc này đã được sử dụng vào phiếu xuất kho, không thể hủy!", "DEPOSIT_ALREADY_ALLOCATED");
    }
    if (surplusIds.length > 0) {
        const totalToRevoke = (0, core_debt_helper_1.round2)(surplusRecords.reduce((sum, s) => sum + Number(s.remainingAmount || 0), 0));
        await customerSurplus_1.CustomerSurplus.destroy({
            where: { surplusId: { [sequelize_1.Op.in]: surplusIds } },
            transaction,
        });
        await applySurplusBalanceDelta({
            lockedPayment,
            delta: -totalToRevoke,
            transaction,
        });
    }
};
exports.revokeApprovedOrderDepositSurplus = revokeApprovedOrderDepositSurplus;
//# sourceMappingURL=surplusHelper.js.map