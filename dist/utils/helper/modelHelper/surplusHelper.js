"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.payOutboundsFromFreeSurplus = exports.revokeApprovedOrderDepositSurplus = exports.restoreSurplusAllocations = exports.applyCustomerSurplusToOutbound = exports.convertFreeSurplusToOrderDeposit = exports.getAvailableSurplusSummaryForDeposit = exports.getFreeAvailableSurplusesForCustomer = exports.getFinishedOrderGroupSet = exports.saveCustomerSurpluses = exports.saveCustomerSurplus = void 0;
const sequelize_1 = require("sequelize");
const customerPayment_1 = require("../../../models/customer/customerPayment");
const core_debt_helper_1 = require("../core_debt_helper");
const customerSurplus_1 = require("../../../models/customer/customerSurplus");
const debtDeductionRequest_1 = require("../../../models/debt/debtDeductionRequest");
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
/** Lưu theo lô nhiều khoản tiền dư của cùng 1 khách hàng và đồng bộ CustomerPayment.surplusBalance 1 lần duy nhất. */
const saveCustomerSurpluses = async ({ customerId, items, transaction, }) => {
    const validItems = items
        .map((item) => ({ ...item, amount: (0, core_debt_helper_1.round2)(item.amount) }))
        .filter((item) => item.amount >= SURPLUS_EPSILON);
    if (validItems.length === 0)
        return [];
    // Khóa CustomerPayment trước để giữ đúng thứ tự lock (CustomerPayment -> CustomerSurplus)
    const lockedPayment = await lockCustomerPaymentRow({
        customerId,
        createIfMissing: true,
        transaction,
    });
    const created = await customerSurplus_1.CustomerSurplus.bulkCreate(validItems.map((item) => ({
        customerId,
        sourceType: item.sourceType,
        requestId: item.requestId ?? null,
        orderGroupCode: item.orderGroupCode ?? null,
        paymentMethod: item.paymentMethod || "MANUAL",
        initialAmount: item.amount,
        usedAmount: 0,
        remainingAmount: item.amount,
        status: "available",
        note: item.note ?? null,
    })), { transaction });
    const totalDelta = (0, core_debt_helper_1.round2)(validItems.reduce((sum, item) => sum + item.amount, 0));
    await applySurplusBalanceDelta({
        lockedPayment,
        delta: totalDelta,
        transaction,
    });
    return created;
};
exports.saveCustomerSurpluses = saveCustomerSurpluses;
/**
 * Xác định các nhóm đơn hàng đã hoàn tất (mọi đơn đã terminal hoặc đã xuất đủ SL khách đặt).
 * Chỉ khi nhóm đơn A đã xong thì phần cọc ORDER_DEPOSIT còn dư của A mới được phép trừ cho đơn khác.
 */
const getFinishedOrderGroupSet = async ({ groupCodes, pendingOutboundQtyByOrder, transaction, lock, }) => {
    const uniquePrefixes = [...new Set(groupCodes.map(orderHelpers_1.extractOrderGroupPrefix).filter(Boolean))];
    const finishedSet = new Set();
    if (uniquePrefixes.length === 0)
        return finishedSet;
    const effectiveLock = lock ?? transaction?.LOCK.UPDATE;
    const prefixSet = new Set(uniquePrefixes);
    const orders = await order_1.Order.findAll({
        where: {
            [sequelize_1.Op.or]: uniquePrefixes.map((prefix) => ({ orderId: { [sequelize_1.Op.like]: `${prefix}%` } })),
        },
        attributes: ["orderId", "status", "quantityCustomer"],
        raw: true,
        transaction,
        lock: effectiveLock,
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
            lock: effectiveLock,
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
 * Lọc danh sách khoản tiền dư TỰ DO có thể dùng để cọc cho đơn mới:
 * - Tiền dư tự do (DEBT_DEDUCTION, DIRECT_PAYMENT, EXCEL_IMPORT)
 * - Phần cọc ORDER_DEPOSIT còn thừa của các nhóm đơn ĐÃ HOÀN TẤT (không đụng vào cọc đơn đang chạy)
 */
const getFreeAvailableSurplusesForCustomer = async ({ customerId, transaction, lock, }) => {
    const allAvailableSurpluses = await customerSurplusRepository_1.customerSurplusRepo.getAvailableByCustomer({
        customerId,
        transaction,
        lock,
    });
    const depositGroupCodes = [
        ...new Set(allAvailableSurpluses
            .filter((s) => s.sourceType === "ORDER_DEPOSIT" && Boolean(s.orderGroupCode))
            .map((s) => s.orderGroupCode)),
    ];
    const finishedGroupSet = depositGroupCodes.length > 0
        ? await (0, exports.getFinishedOrderGroupSet)({
            groupCodes: depositGroupCodes,
            transaction,
        })
        : new Set();
    const freeSurpluses = allAvailableSurpluses.filter((s) => {
        if (s.sourceType !== "ORDER_DEPOSIT" || !s.orderGroupCode)
            return true;
        return finishedGroupSet.has(s.orderGroupCode);
    });
    const totalSurplusBalance = (0, core_debt_helper_1.round2)(allAvailableSurpluses.reduce((sum, s) => sum + Number(s.remainingAmount || 0), 0));
    const freeSurplusBalance = (0, core_debt_helper_1.round2)(freeSurpluses.reduce((sum, s) => sum + Number(s.remainingAmount || 0), 0));
    const lockedDepositBalance = Math.max(0, (0, core_debt_helper_1.round2)(totalSurplusBalance - freeSurplusBalance));
    return {
        allAvailableSurpluses,
        freeSurpluses,
        totalSurplusBalance,
        freeSurplusBalance,
        lockedDepositBalance,
    };
};
exports.getFreeAvailableSurplusesForCustomer = getFreeAvailableSurplusesForCustomer;
/**
 * Tính tổng hợp tiền dư khả dụng cho cọc đơn hàng:
 * - Loại trừ cọc ORDER_DEPOSIT đang khóa cho đơn khác chưa hoàn tất
 * - Trừ các phiếu cọc từ tiền dư đang ở trạng thái pending (tránh tạo trùng vượt số dư)
 */
const getAvailableSurplusSummaryForDeposit = async ({ customerId, excludeRequestId, transaction, lock, }) => {
    const { totalSurplusBalance, lockedDepositBalance, freeSurplusBalance } = await (0, exports.getFreeAvailableSurplusesForCustomer)({
        customerId,
        transaction,
        lock,
    });
    const pendingWhere = {
        customerId,
        requestType: "ORDER_DEPOSIT",
        paymentMethod: "surplus",
        status: "pending",
    };
    if (excludeRequestId) {
        pendingWhere.requestId = { [sequelize_1.Op.ne]: excludeRequestId };
    }
    const rawPending = await debtDeductionRequest_1.DebtDeductionRequest.sum("amountRequested", {
        where: pendingWhere,
        transaction,
    });
    const pendingSurplusDeposit = (0, core_debt_helper_1.round2)(Number(rawPending || 0));
    const usableSurplusForDeposit = Math.max(0, (0, core_debt_helper_1.round2)(freeSurplusBalance - pendingSurplusDeposit));
    return {
        customerId,
        totalSurplusBalance,
        lockedDepositBalance,
        freeSurplusBalance,
        pendingSurplusDeposit,
        usableSurplusForDeposit,
    };
};
exports.getAvailableSurplusSummaryForDeposit = getAvailableSurplusSummaryForDeposit;
/**
 * Chuyển đổi một phần tiền dư tự do (theo thứ tự FIFO) thành khoản cọc ORDER_DEPOSIT
 * gắn riêng cho orderGroupCode. Tổng CustomerPayment.surplusBalance giữ nguyên (chỉ trừ lẻ < 1đ nếu có).
 */
const convertFreeSurplusToOrderDeposit = async ({ customerId, amount, requestId, orderGroupCode, minRequiredAmount, note, transaction, }) => {
    const roundedAmount = (0, core_debt_helper_1.round2)(amount);
    if (roundedAmount < SURPLUS_EPSILON) {
        throw appError_1.AppError.BadRequest("Số tiền cọc từ tiền dư không hợp lệ", "INVALID_AMOUNT");
    }
    // Khóa CustomerPayment trước để giữ đúng thứ tự lock (CustomerPayment -> CustomerSurplus -> Order -> Inventory)
    const lockedPayment = await lockCustomerPaymentRow({
        customerId,
        createIfMissing: false,
        transaction,
    });
    const { freeSurpluses, freeSurplusBalance } = await (0, exports.getFreeAvailableSurplusesForCustomer)({
        customerId,
        transaction,
        lock: transaction.LOCK.UPDATE,
    });
    if (minRequiredAmount !== undefined && minRequiredAmount > 0) {
        if (freeSurplusBalance < minRequiredAmount) {
            throw appError_1.AppError.BadRequest(`Tiền dư khả dụng (${Math.round(freeSurplusBalance).toLocaleString()}đ) chưa đủ tối thiểu (${Math.round(minRequiredAmount).toLocaleString()}đ) để cọc!`, "INSUFFICIENT_SURPLUS_FOR_DEPOSIT");
        }
        if (roundedAmount < minRequiredAmount) {
            throw appError_1.AppError.BadRequest(`Số tiền cọc từ tiền dư phải tối thiểu ${Math.round(minRequiredAmount).toLocaleString()}đ!`, "SURPLUS_DEPOSIT_BELOW_MINIMUM");
        }
    }
    if (freeSurplusBalance < roundedAmount) {
        throw appError_1.AppError.BadRequest(`Số dư tiền thừa khả dụng (${Math.round(freeSurplusBalance).toLocaleString()}đ) không đủ để trích cọc ${Math.round(roundedAmount).toLocaleString()}đ!`, "INSUFFICIENT_SURPLUS");
    }
    let remainingToConvert = roundedAmount;
    let actualConverted = 0;
    let totalRemovedFromFree = 0;
    const surplusUpdates = [];
    for (const surplus of freeSurpluses) {
        if (remainingToConvert < SURPLUS_EPSILON)
            break;
        const currentRemaining = (0, core_debt_helper_1.round2)(Number(surplus.remainingAmount || 0));
        if (currentRemaining < SURPLUS_EPSILON)
            continue;
        const takeAmount = (0, core_debt_helper_1.round2)(Math.min(currentRemaining, remainingToConvert));
        if (takeAmount <= 0)
            continue;
        const rawNextRemaining = (0, core_debt_helper_1.round2)(currentRemaining - takeAmount);
        const isExhausted = rawNextRemaining < SURPLUS_EPSILON;
        const nextRemaining = isExhausted ? 0 : rawNextRemaining;
        const nextUsed = isExhausted
            ? (0, core_debt_helper_1.round2)(Number(surplus.initialAmount || 0))
            : (0, core_debt_helper_1.round2)(Number(surplus.usedAmount || 0) + takeAmount);
        const nextStatus = isExhausted ? "exhausted" : "available";
        surplusUpdates.push({
            surplusId: surplus.surplusId,
            customerId: surplus.customerId,
            sourceType: surplus.sourceType,
            paymentMethod: surplus.paymentMethod || "MANUAL",
            initialAmount: Number(surplus.initialAmount || 0),
            usedAmount: nextUsed,
            remainingAmount: nextRemaining,
            status: nextStatus,
        });
        surplus.usedAmount = nextUsed;
        surplus.remainingAmount = nextRemaining;
        surplus.status = nextStatus;
        totalRemovedFromFree = (0, core_debt_helper_1.round2)(totalRemovedFromFree + (currentRemaining - nextRemaining));
        actualConverted = (0, core_debt_helper_1.round2)(actualConverted + takeAmount);
        remainingToConvert = Math.max(0, (0, core_debt_helper_1.round2)(remainingToConvert - takeAmount));
    }
    if (actualConverted < roundedAmount) {
        throw appError_1.AppError.BadRequest("Số dư tiền thừa khả dụng không đủ để trích cọc cho đơn hàng này!", "INSUFFICIENT_SURPLUS");
    }
    if (surplusUpdates.length > 0) {
        await customerSurplus_1.CustomerSurplus.bulkCreate(surplusUpdates, {
            updateOnDuplicate: ["usedAmount", "remainingAmount", "status"],
            transaction,
        });
    }
    const depositSurplus = await customerSurplus_1.CustomerSurplus.create({
        customerId,
        sourceType: "ORDER_DEPOSIT",
        requestId,
        orderGroupCode,
        paymentMethod: "surplus",
        initialAmount: actualConverted,
        usedAmount: 0,
        remainingAmount: actualConverted,
        status: "available",
        note: note?.trim() || `Tiền cọc đơn hàng #${orderGroupCode} (trích từ tiền dư)`,
    }, { transaction });
    // Tổng surplusBalance không thay đổi vì chỉ chuyển từ tiền dư tự do sang cọc đơn hàng
    // (chỉ đồng bộ chênh lệch làm tròn < 1đ nếu có bản ghi exhausted)
    const balanceDelta = (0, core_debt_helper_1.round2)(actualConverted - totalRemovedFromFree);
    if (balanceDelta !== 0) {
        await applySurplusBalanceDelta({
            lockedPayment,
            delta: balanceDelta,
            transaction,
        });
    }
    return depositSurplus;
};
exports.convertFreeSurplusToOrderDeposit = convertFreeSurplusToOrderDeposit;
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
        const surplusFundedRecords = surplusRecords.filter((s) => s.paymentMethod === "surplus");
        const externalFundedRecords = surplusRecords.filter((s) => s.paymentMethod !== "surplus");
        // Khoản cọc trích từ tiền dư -> hoàn về lại tiền dư tự do (không trừ surplusBalance)
        if (surplusFundedRecords.length > 0) {
            const surplusFundedIds = surplusFundedRecords.map((s) => s.surplusId);
            const firstGroupCode = surplusFundedRecords.find((s) => s.orderGroupCode)?.orderGroupCode;
            await customerSurplus_1.CustomerSurplus.update({
                sourceType: "DEBT_DEDUCTION",
                orderGroupCode: null,
                requestId: null,
                paymentMethod: "MANUAL",
                note: `Hoàn tiền dư từ hủy phiếu cọc #${requestId}${firstGroupCode ? ` (đơn ${firstGroupCode})` : ""}`,
            }, {
                where: { surplusId: { [sequelize_1.Op.in]: surplusFundedIds } },
                transaction,
            });
        }
        // Khoản cọc tiền mặt/chuyển khoản -> thu hồi và trừ khỏi surplusBalance như cũ
        if (externalFundedRecords.length > 0) {
            const externalIds = externalFundedRecords.map((s) => s.surplusId);
            const totalToRevoke = (0, core_debt_helper_1.round2)(externalFundedRecords.reduce((sum, s) => sum + Number(s.remainingAmount || 0), 0));
            await customerSurplus_1.CustomerSurplus.destroy({
                where: { surplusId: { [sequelize_1.Op.in]: externalIds } },
                transaction,
            });
            await applySurplusBalanceDelta({
                lockedPayment,
                delta: -totalToRevoke,
                transaction,
            });
        }
    }
};
exports.revokeApprovedOrderDepositSurplus = revokeApprovedOrderDepositSurplus;
/**
 * Thanh toán công nợ cho các PXK từ tiền dư TỰ DO khả dụng của khách hàng:
 * - Chỉ sử dụng tiền dư tự do (DEBT_DEDUCTION, DIRECT_PAYMENT, EXCEL_IMPORT)
 *   và phần dư cọc ORDER_DEPOSIT của các nhóm đơn ĐÃ HOÀN TẤT (đã trừ phiếu cọc surplus đang pending).
 * - Khi chỉ định outboundSlipCodes: chỉ cấn trừ tối đa đúng tổng nợ của các PXK đã chọn
 *   (nếu không truyền amount thì tự động bốc đủ số tiền cần thanh toán của các PXK đó).
 * - Không tạo ngược lại bản ghi CustomerSurplus mới từ phần dư chưa dùng.
 */
const payOutboundsFromFreeSurplus = async ({ customerId, amount, outboundSlipCodes, outbounds, transaction, }) => {
    const normalizedSlipCodes = Array.from(new Set((outboundSlipCodes ?? []).map((code) => String(code || "").trim()).filter(Boolean)));
    const hasExplicitAmount = amount !== undefined && amount !== null;
    if (hasExplicitAmount && (!Number.isFinite(amount) || amount <= 0)) {
        throw appError_1.AppError.BadRequest("Số tiền phải lớn hơn 0", "INVALID_AMOUNT");
    }
    if (!hasExplicitAmount && normalizedSlipCodes.length === 0) {
        throw appError_1.AppError.BadRequest("Vui lòng nhập số tiền thanh toán hoặc mã phiếu xuất kho", "INVALID_AMOUNT");
    }
    // 1. Xác định danh sách PXK mục tiêu
    let targetOutbounds = [];
    if (normalizedSlipCodes.length > 0) {
        const outboundByCode = new Map();
        for (const ob of outbounds) {
            if (ob.outboundSlipCode) {
                outboundByCode.set(String(ob.outboundSlipCode).trim().toUpperCase(), ob);
            }
        }
        for (const slipCode of normalizedSlipCodes) {
            const matched = outboundByCode.get(slipCode.toUpperCase());
            if (!matched) {
                throw appError_1.AppError.BadRequest(`Không tìm thấy PXK: ${slipCode}`, "OUTBOUND_NOT_FOUND");
            }
            if ((0, core_debt_helper_1.round2)(Number(matched.remainingAmount || 0)) < SURPLUS_EPSILON) {
                throw appError_1.AppError.BadRequest(`PXK: ${slipCode} đã được thanh toán hết`, "OUTBOUND_ALREADY_PAID");
            }
            targetOutbounds.push(matched);
        }
    }
    else {
        targetOutbounds = outbounds.filter((ob) => (0, core_debt_helper_1.round2)(Number(ob.remainingAmount || 0)) >= SURPLUS_EPSILON);
        if (targetOutbounds.length === 0) {
            throw appError_1.AppError.BadRequest("Khách hàng không có phiếu xuất kho nào cần thanh toán", "NO_UNPAID_OUTBOUND");
        }
    }
    const targetTotalRemaining = (0, core_debt_helper_1.round2)(targetOutbounds.reduce((sum, ob) => sum + Number(ob.remainingAmount || 0), 0));
    const requestedAmount = hasExplicitAmount ? (0, core_debt_helper_1.round2)(amount) : targetTotalRemaining;
    const amountToAllocate = (0, core_debt_helper_1.round2)(Math.min(requestedAmount, targetTotalRemaining));
    if (amountToAllocate < SURPLUS_EPSILON) {
        throw appError_1.AppError.BadRequest("Không có khoản công nợ hợp lệ để thanh toán", "NO_UNPAID_OUTBOUND");
    }
    // 2. Khóa CustomerPayment -> CustomerSurplus (giữ đúng thứ tự lock)
    const lockedPayment = await lockCustomerPaymentRow({
        customerId,
        createIfMissing: false,
        transaction,
    });
    const { freeSurpluses, freeSurplusBalance, lockedDepositBalance } = await (0, exports.getFreeAvailableSurplusesForCustomer)({
        customerId,
        transaction,
        lock: transaction.LOCK.UPDATE,
    });
    const rawPending = await debtDeductionRequest_1.DebtDeductionRequest.sum("amountRequested", {
        where: {
            customerId,
            requestType: "ORDER_DEPOSIT",
            paymentMethod: "surplus",
            status: "pending",
        },
        transaction,
    });
    const pendingSurplusDeposit = (0, core_debt_helper_1.round2)(Number(rawPending || 0));
    const usableFreeSurplus = Math.max(0, (0, core_debt_helper_1.round2)(freeSurplusBalance - pendingSurplusDeposit));
    if (usableFreeSurplus < SURPLUS_EPSILON) {
        const lockedHint = lockedDepositBalance > 0
            ? ` (hiện còn ${Math.round(lockedDepositBalance).toLocaleString()}đ đang khóa cọc cho đơn chưa hoàn tất)`
            : "";
        throw appError_1.AppError.BadRequest(`Khách hàng không có tiền dư tự do khả dụng để thanh toán${lockedHint}!`, "INSUFFICIENT_SURPLUS");
    }
    if (usableFreeSurplus < amountToAllocate) {
        throw appError_1.AppError.BadRequest(`Tiền dư tự do khả dụng (${Math.round(usableFreeSurplus).toLocaleString()}đ) không đủ để thanh toán ${Math.round(amountToAllocate).toLocaleString()}đ!`, "INSUFFICIENT_SURPLUS");
    }
    // 3. Phân bổ FIFO từ freeSurpluses vào targetOutbounds (tính toán trong RAM, không query trong vòng lặp)
    let remainingToPay = amountToAllocate;
    let surplusIdx = 0;
    let currentSurplusRem = freeSurpluses.length > 0 ? (0, core_debt_helper_1.round2)(Number(freeSurpluses[0].remainingAmount || 0)) : 0;
    const surplusStateMap = new Map();
    const updatedOutboundData = [];
    const allocationsToCreate = [];
    const allocatedAt = new Date();
    let actualAllocated = 0;
    let totalRemovedFromBalance = 0;
    for (const outbound of targetOutbounds) {
        if (remainingToPay < SURPLUS_EPSILON)
            break;
        const obRemaining = (0, core_debt_helper_1.round2)(Number(outbound.remainingAmount || 0));
        if (obRemaining < SURPLUS_EPSILON)
            continue;
        let obNeed = (0, core_debt_helper_1.round2)(Math.min(obRemaining, remainingToPay));
        let obPaidAdded = 0;
        while (obNeed >= SURPLUS_EPSILON && surplusIdx < freeSurpluses.length) {
            const surplus = freeSurpluses[surplusIdx];
            if (currentSurplusRem < SURPLUS_EPSILON) {
                surplusIdx++;
                currentSurplusRem =
                    surplusIdx < freeSurpluses.length
                        ? (0, core_debt_helper_1.round2)(Number(freeSurpluses[surplusIdx].remainingAmount || 0))
                        : 0;
                continue;
            }
            const take = (0, core_debt_helper_1.round2)(Math.min(obNeed, currentSurplusRem));
            if (take <= 0)
                break;
            const rawNextRem = (0, core_debt_helper_1.round2)(currentSurplusRem - take);
            const isExhausted = rawNextRem < SURPLUS_EPSILON;
            const nextRem = isExhausted ? 0 : rawNextRem;
            const prevState = surplusStateMap.get(surplus.surplusId);
            const baseUsed = prevState ? prevState.usedAmount : Number(surplus.usedAmount || 0);
            const nextUsed = isExhausted
                ? (0, core_debt_helper_1.round2)(Number(surplus.initialAmount || 0))
                : (0, core_debt_helper_1.round2)(baseUsed + take);
            const removedDelta = (0, core_debt_helper_1.round2)(currentSurplusRem - nextRem);
            surplusStateMap.set(surplus.surplusId, {
                surplus,
                usedAmount: nextUsed,
                remainingAmount: nextRem,
                status: isExhausted ? "exhausted" : "available",
            });
            allocationsToCreate.push({
                outboundId: outbound.outboundId,
                requestId: surplus.requestId ?? undefined,
                surplusId: surplus.surplusId,
                customerId,
                amountAllocation: take,
                paymentMethod: "surplus",
                allocatedAt,
            });
            currentSurplusRem = nextRem;
            obNeed = Math.max(0, (0, core_debt_helper_1.round2)(obNeed - take));
            obPaidAdded = (0, core_debt_helper_1.round2)(obPaidAdded + take);
            actualAllocated = (0, core_debt_helper_1.round2)(actualAllocated + take);
            totalRemovedFromBalance = (0, core_debt_helper_1.round2)(totalRemovedFromBalance + removedDelta);
            remainingToPay = Math.max(0, (0, core_debt_helper_1.round2)(remainingToPay - take));
            if (isExhausted) {
                surplusIdx++;
                currentSurplusRem =
                    surplusIdx < freeSurpluses.length
                        ? (0, core_debt_helper_1.round2)(Number(freeSurpluses[surplusIdx].remainingAmount || 0))
                        : 0;
            }
        }
        if (obPaidAdded > 0) {
            const newPaid = (0, core_debt_helper_1.round2)(Number(outbound.paidAmount || 0) + obPaidAdded);
            const rawObNextRem = (0, core_debt_helper_1.round2)(obRemaining - obPaidAdded);
            const newRemaining = rawObNextRem < SURPLUS_EPSILON ? 0 : rawObNextRem;
            updatedOutboundData.push({
                ...outbound,
                paidAmount: newPaid,
                remainingAmount: newRemaining,
                status: newRemaining === 0 ? "paid" : "partial",
            });
        }
    }
    // 4. Bulk update CustomerSurplus & đồng bộ CustomerPayment.surplusBalance
    if (surplusStateMap.size > 0) {
        const surplusUpdates = Array.from(surplusStateMap.values()).map(({ surplus, usedAmount, remainingAmount, status }) => {
            surplus.usedAmount = usedAmount;
            surplus.remainingAmount = remainingAmount;
            surplus.status = status;
            return {
                surplusId: surplus.surplusId,
                customerId: surplus.customerId,
                sourceType: surplus.sourceType,
                paymentMethod: surplus.paymentMethod || "MANUAL",
                initialAmount: Number(surplus.initialAmount || 0),
                usedAmount,
                remainingAmount,
                status,
            };
        });
        await customerSurplus_1.CustomerSurplus.bulkCreate(surplusUpdates, {
            updateOnDuplicate: ["usedAmount", "remainingAmount", "status"],
            transaction,
        });
    }
    if (totalRemovedFromBalance > 0) {
        await applySurplusBalanceDelta({
            lockedPayment,
            delta: -totalRemovedFromBalance,
            transaction,
        });
    }
    return {
        allocatedTotal: actualAllocated,
        remainingFreeSurplus: Math.max(0, (0, core_debt_helper_1.round2)(usableFreeSurplus - totalRemovedFromBalance)),
        updatedOutboundData,
        allocationsToCreate,
    };
};
exports.payOutboundsFromFreeSurplus = payOutboundsFromFreeSurplus;
//# sourceMappingURL=surplusHelper.js.map