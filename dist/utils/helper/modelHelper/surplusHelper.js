"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.releaseOrderDepositSurplusForGroups = exports.restoreSurplusAllocations = exports.applyCustomerSurplusToOutbound = exports.saveCustomerSurplus = void 0;
const sequelize_1 = require("sequelize");
const customerPayment_1 = require("../../../models/customer/customerPayment");
const core_debt_helper_1 = require("../core_debt_helper");
const customerSurplus_1 = require("../../../models/customer/customerSurplus");
const customerSurplusRepository_1 = require("../../../repository/debt/customerSurplusRepository");
const paymentAllocation_1 = require("../../../models/warehouse/payment/paymentAllocation");
const paymentAllocationRepository_1 = require("../../../repository/debt/paymentAllocationRepository");
const order_1 = require("../../../models/order/order");
const debtDeductionRequest_1 = require("../../../models/debt/debtDeductionRequest");
const orderHelpers_1 = require("./order/orderHelpers");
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
/** Tự động cấn trừ tiền dư (FIFO) vào PXK mới hoặc PXK đang cập nhật. */
const applyCustomerSurplusToOutbound = async ({ outbound, customerId, transaction, preservedAllocatedAtMap, }) => {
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
    const allocationsToCreate = [];
    for (const surplus of availableSurpluses) {
        if (outboundRemaining < SURPLUS_EPSILON)
            break;
        const currentRemaining = (0, core_debt_helper_1.round2)(Number(surplus.remainingAmount || 0));
        if (currentRemaining < SURPLUS_EPSILON)
            continue;
        const applyAmount = (0, core_debt_helper_1.round2)(Math.min(currentRemaining, outboundRemaining));
        if (applyAmount <= 0)
            continue;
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
        outboundPaid = (0, core_debt_helper_1.round2)(outboundPaid + applyAmount);
        outboundRemaining = Math.max(0, (0, core_debt_helper_1.round2)(outboundRemaining - applyAmount));
        totalSurplusUsed = (0, core_debt_helper_1.round2)(totalSurplusUsed + applyAmount);
        allocationsToCreate.push({
            outboundId: outbound.outboundId,
            requestId: surplus.requestId ?? undefined,
            surplusId: surplus.surplusId,
            customerId,
            amountAllocation: applyAmount,
            paymentMethod: (surplus.paymentMethod || "MANUAL"),
            allocatedAt: preservedAllocatedAtMap?.get(surplus.surplusId) ?? new Date(),
        });
    }
    if (allocationsToCreate.length > 0) {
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
 * Chuyển phần tiền cọc ORDER_DEPOSIT còn thừa của nhóm đơn sang tiền dư khách hàng.
 * - Tự động gọi lúc hoàn thành đơn (force = false): chỉ xả khi tất cả đơn trong nhóm đã kết thúc.
 * - Kế toán/Sale bấm giải phóng thủ công (force = true): giải phóng đúng các phiếu được chỉ định (hoặc theo groupCodes).
 */
const releaseOrderDepositSurplusForGroups = async ({ orderIds = [], groupCodes = [], requestIds, force = false, transaction, }) => {
    const uniquePrefixes = [
        ...new Set([
            ...orderIds.map((id) => (0, orderHelpers_1.extractOrderGroupPrefix)(id)),
            ...groupCodes.map((code) => (0, orderHelpers_1.extractOrderGroupPrefix)(code)),
        ].filter(Boolean)),
    ];
    if (uniquePrefixes.length === 0 && (!requestIds || requestIds.length === 0))
        return [];
    const whereClause = {
        requestType: "ORDER_DEPOSIT",
        status: "approved",
    };
    if (requestIds && requestIds.length > 0) {
        whereClause.requestId = { [sequelize_1.Op.in]: requestIds };
    }
    else {
        whereClause.orderGroupCode = { [sequelize_1.Op.in]: uniquePrefixes };
    }
    const approvedDeposits = await debtDeductionRequest_1.DebtDeductionRequest.findAll({
        where: whereClause,
        transaction,
        lock: transaction.LOCK.UPDATE,
    });
    if (approvedDeposits.length === 0)
        return [];
    const depositGroupCodes = [
        ...new Set(approvedDeposits.map((d) => d.orderGroupCode).filter(Boolean)),
    ];
    const depositGroupCodeSet = new Set(depositGroupCodes);
    let targetDeposits = approvedDeposits;
    if (!force) {
        // Khóa các dòng Order của nhóm để tránh race condition dưới REPEATABLE READ
        const groupOrders = await order_1.Order.findAll({
            where: {
                [sequelize_1.Op.or]: depositGroupCodes.map((prefix) => ({ orderId: { [sequelize_1.Op.like]: `${prefix}%` } })),
            },
            attributes: ["orderId", "status"],
            raw: true,
            transaction,
            lock: transaction.LOCK.UPDATE,
        });
        const activeGroupSet = new Set();
        for (const order of groupOrders) {
            const prefix = (0, orderHelpers_1.extractOrderGroupPrefix)(order.orderId);
            // Khớp chính xác prefix để tránh LIKE '100/26/11/D%' dính nhầm '100/26/11/DB'
            if (prefix &&
                depositGroupCodeSet.has(prefix) &&
                !TERMINAL_ORDER_STATUSES.includes(order.status)) {
                activeGroupSet.add(prefix);
            }
        }
        targetDeposits = approvedDeposits.filter((d) => d.orderGroupCode && !activeGroupSet.has(d.orderGroupCode));
    }
    if (targetDeposits.length === 0)
        return [];
    const depositIds = targetDeposits.map((d) => d.requestId);
    const [allocations, releasedMap] = await Promise.all([
        paymentAllocationRepository_1.paymentAllocationRepository.getPaymentAllocationById({ requestIds: depositIds, transaction }),
        customerSurplusRepository_1.customerSurplusRepo.sumReleasedByRequestIds({ requestIds: depositIds, transaction }),
    ]);
    const allocatedMap = new Map();
    for (const row of allocations) {
        allocatedMap.set(Number(row.requestId), Number(row.totalAllocated || 0));
    }
    const createdSurpluses = [];
    for (const deposit of targetDeposits) {
        const alreadyAllocated = allocatedMap.get(deposit.requestId) || 0;
        const alreadyReleased = releasedMap.get(deposit.requestId) || 0;
        const remainingDeposit = (0, core_debt_helper_1.round2)(Number(deposit.amountRequested || 0) - alreadyAllocated - alreadyReleased);
        if (remainingDeposit >= SURPLUS_EPSILON) {
            const saved = await (0, exports.saveCustomerSurplus)({
                customerId: deposit.customerId,
                amount: remainingDeposit,
                sourceType: "ORDER_DEPOSIT",
                requestId: deposit.requestId,
                orderGroupCode: deposit.orderGroupCode,
                paymentMethod: deposit.paymentMethod || "MANUAL",
                note: `Tiền cọc dư từ nhóm đơn ${deposit.orderGroupCode}`,
                transaction,
            });
            if (saved)
                createdSurpluses.push(saved);
        }
    }
    return createdSurpluses;
};
exports.releaseOrderDepositSurplusForGroups = releaseOrderDepositSurplusForGroups;
//# sourceMappingURL=surplusHelper.js.map