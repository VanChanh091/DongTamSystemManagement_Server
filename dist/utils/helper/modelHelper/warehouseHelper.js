"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.recalculateOutboundDeposits = exports.accumulateGroupAmount = exports.applyOrderDepositsToOutbound = exports.syncDataOutbound = exports.calculateGrandTotal = exports.calculateTotalPriceByDate = exports.buildSearchWhereCondition = void 0;
const sequelize_1 = require("sequelize");
const order_1 = require("../../../models/order/order");
const customer_1 = require("../../../models/customer/customer");
const dayjs_config_1 = require("../../../assets/configs/dayjs/dayjs.config");
const outboundDetail_1 = require("../../../models/warehouse/outbound/outboundDetail");
const outboundHistory_1 = require("../../../models/warehouse/outbound/outboundHistory");
const warehouseRepository_1 = require("../../../repository/warehouse/warehouseRepository");
const inventoryRepository_1 = require("../../../repository/warehouse/inventoryRepository");
const meiliTransformer_1 = require("../../../assets/configs/meilisearch/meiliTransformer");
const meiliService_1 = require("../../../service/system/meiliService");
const labelFields_1 = require("../../../assets/labelFields");
const appError_1 = require("../../appError");
const paymentAllocation_1 = require("../../../models/warehouse/payment/paymentAllocation");
const core_debt_helper_1 = require("../core_debt_helper");
const debtDeductionRepository_1 = require("../../../repository/debt/debtDeductionRepository");
const paymentAllocationRepository_1 = require("../../../repository/debt/paymentAllocationRepository");
const customerSurplusRepository_1 = require("../../../repository/debt/customerSurplusRepository");
const orderHelpers_1 = require("./order/orderHelpers");
const surplusHelper_1 = require("./surplusHelper");
const buildSearchWhereCondition = async (field, keyword, startDate, endDate) => {
    let searchWhereCondition = {};
    if (field === "dateOutbound") {
        // Hàm phụ check xem chuỗi ngày từ FE
        const isValidDateString = (dateStr) => {
            if (!dateStr ||
                dateStr === "" ||
                dateStr === "Invalid date" ||
                dateStr === "null" ||
                dateStr === "undefined") {
                return false;
            }
            return (0, dayjs_config_1.dayjsUtc)(dateStr).isValid();
        };
        if (isValidDateString(startDate) && isValidDateString(endDate)) {
            // Ép format về chuẩn YYYY-MM-DD của DB cho an toàn sạch sẽ
            const formattedStart = dayjs_config_1.dayjsUtc.tz(startDate, dayjs_config_1.VN_TZ).format("YYYY-MM-DD");
            const formattedEnd = dayjs_config_1.dayjsUtc.tz(endDate, dayjs_config_1.VN_TZ).format("YYYY-MM-DD");
            searchWhereCondition.dateOutbound = {
                [sequelize_1.Op.between]: [`${formattedStart} 00:00:00`, `${formattedEnd} 23:59:59`],
            };
        }
    }
    else if (field === "customerName" && keyword) {
        const matchedRecords = await outboundHistory_1.OutboundHistory.findAll({
            attributes: ["outboundId"],
            include: [
                {
                    model: outboundDetail_1.OutboundDetail,
                    as: "detail",
                    required: true,
                    attributes: [],
                    include: [
                        {
                            model: order_1.Order,
                            required: true,
                            attributes: [],
                            include: [
                                {
                                    model: customer_1.Customer,
                                    required: true,
                                    attributes: [],
                                    where: { customerName: { [sequelize_1.Op.like]: `%${keyword}%` } },
                                },
                            ],
                        },
                    ],
                },
            ],
            raw: true,
        });
        const allCustomerOutboundIds = Array.from(new Set(matchedRecords.map((item) => item.outboundId)));
        searchWhereCondition = { outboundId: { [sequelize_1.Op.in]: allCustomerOutboundIds } };
    }
    return searchWhereCondition;
};
exports.buildSearchWhereCondition = buildSearchWhereCondition;
const calculateTotalPriceByDate = async (dataList, searchWhereCondition = {}) => {
    if (!dataList || dataList.length === 0)
        return {};
    const uniqueDates = Array.from(new Set(dataList.map((item) => dayjs_config_1.dayjsUtc.tz(item.dateOutbound, dayjs_config_1.VN_TZ).format("YYYY-MM-DD"))));
    const dateConditions = uniqueDates.map((date) => ({
        dateOutbound: { [sequelize_1.Op.between]: [`${date} 00:00:00`, `${date} 23:59:59`] },
    }));
    const dbTotals = await warehouseRepository_1.warehouseRepository.getTotalPriceByDateRanges({
        whereCondition: {
            [sequelize_1.Op.or]: dateConditions,
            ...searchWhereCondition,
        },
    });
    return dbTotals.reduce((acc, curr) => {
        acc[curr.dateStr] = Math.round(Number(curr.total));
        return acc;
    }, {});
};
exports.calculateTotalPriceByDate = calculateTotalPriceByDate;
const calculateGrandTotal = async (whereCondition) => {
    const result = await warehouseRepository_1.warehouseRepository.getTotalPriceGrandTotal(whereCondition);
    return {
        totalPriceOrder: Math.round(result?.totalPriceOrder || 0),
        totalPriceVAT: Math.round(result?.totalPriceVAT || 0),
        totalPricePayment: Math.round(result?.totalPricePayment || 0),
    };
};
exports.calculateGrandTotal = calculateGrandTotal;
const syncDataOutbound = async (outboundId, orderIds, transaction) => {
    try {
        const listOrderIds = Array.isArray(orderIds) ? orderIds : [orderIds];
        const [outbound, inventories] = await Promise.all([
            warehouseRepository_1.warehouseRepository.syncOutboundForMeili(outboundId, transaction),
            inventoryRepository_1.inventoryRepository.syncAllInventoryToMeili(listOrderIds, transaction),
        ]);
        if (outbound) {
            const meiliFormatted = meiliTransformer_1.meiliTransformer.outbound(outbound);
            await meiliService_1.meiliService.syncOrUpdateMeiliData({
                indexKey: labelFields_1.MEILI_INDEX.OUTBOUNDS,
                data: meiliFormatted,
                transaction,
            });
        }
        // Phân loại: Khác 0 thì giữ/cập nhật, Bằng 0 thì xóa
        const validInventories = [];
        const deleteInventoryIds = [];
        for (const inv of inventories) {
            if (inv.qtyInventory !== 0) {
                validInventories.push(inv);
            }
            else {
                deleteInventoryIds.push(inv.inventoryId);
            }
        }
        // Upsert các đơn còn tồn kho
        if (validInventories.length > 0) {
            const flattenInventory = validInventories.map(meiliTransformer_1.meiliTransformer.inventory);
            await meiliService_1.meiliService.syncOrUpdateMeiliData({
                indexKey: labelFields_1.MEILI_INDEX.INVENTORIES,
                data: flattenInventory,
                transaction,
            });
        }
        // Delete khỏi Meilisearch các đơn đã hết tồn kho
        if (deleteInventoryIds.length > 0) {
            await meiliService_1.meiliService.deleteMeiliData({
                indexKey: labelFields_1.MEILI_INDEX.INVENTORIES,
                idOrIds: deleteInventoryIds,
                transaction,
            });
        }
    }
    catch (error) {
        console.log("err to sync data outbound: ", error);
        throw appError_1.AppError.ServerError(error);
    }
};
exports.syncDataOutbound = syncDataOutbound;
const applyOrderDepositsToOutbound = async ({ outbound, groupAmountMap, customerId, transaction, preservedAllocatedAtMap, }) => {
    const groupCodes = Array.from(groupAmountMap.keys());
    if (groupCodes.length === 0)
        return;
    const approvedDeposits = await debtDeductionRepository_1.debtDeductionRepository.getDebtDeductionByOrderGroup({
        customerId,
        groupCodes,
        transaction,
    });
    if (approvedDeposits.length === 0)
        return;
    const requestIds = approvedDeposits.map((d) => d.requestId);
    const [existingAllocations, releasedSurplusMap] = await Promise.all([
        paymentAllocationRepository_1.paymentAllocationRepository.getPaymentAllocationById({
            requestIds,
            transaction,
        }),
        customerSurplusRepository_1.customerSurplusRepo.sumReleasedByRequestIds({
            requestIds,
            transaction,
        }),
    ]);
    const allocatedMap = new Map();
    for (const row of existingAllocations) {
        allocatedMap.set(Number(row.requestId), Number(row.totalAllocated || 0));
    }
    // Giới hạn số tiền cọc của nhóm chỉ trừ tối đa bằng tổng tiền hàng của đúng nhóm đó trong PXK
    const remainingGroupBudget = new Map(Array.from(groupAmountMap.entries()).map(([k, v]) => [k, (0, core_debt_helper_1.round2)(v)]));
    let outboundPaid = Number(outbound.paidAmount || 0);
    let outboundRemaining = Number(outbound.remainingAmount || 0);
    const allocationsToCreate = [];
    for (const deposit of approvedDeposits) {
        if (outboundRemaining <= 0)
            break;
        const groupCode = deposit.orderGroupCode || "";
        const groupBudget = remainingGroupBudget.get(groupCode) ?? 0;
        if (groupBudget <= 0)
            continue;
        const alreadyAllocated = allocatedMap.get(deposit.requestId) || 0;
        const alreadyReleased = releasedSurplusMap.get(deposit.requestId) || 0;
        const remainingDeposit = (0, core_debt_helper_1.round2)(Number(deposit.amountRequested || 0) - alreadyAllocated - alreadyReleased);
        if (remainingDeposit <= 0)
            continue;
        const applyAmount = (0, core_debt_helper_1.round2)(Math.min(remainingDeposit, groupBudget, outboundRemaining));
        if (applyAmount <= 0)
            continue;
        remainingGroupBudget.set(groupCode, (0, core_debt_helper_1.round2)(groupBudget - applyAmount));
        outboundPaid = (0, core_debt_helper_1.round2)(outboundPaid + applyAmount);
        outboundRemaining = Math.max(0, (0, core_debt_helper_1.round2)(outboundRemaining - applyAmount));
        allocationsToCreate.push({
            outboundId: outbound.outboundId,
            requestId: deposit.requestId,
            customerId,
            amountAllocation: applyAmount,
            paymentMethod: "MANUAL",
            allocatedAt: preservedAllocatedAtMap?.get(deposit.requestId) ?? new Date(),
        });
    }
    if (allocationsToCreate.length > 0) {
        await paymentAllocation_1.PaymentAllocation.bulkCreate(allocationsToCreate, { transaction });
        await outbound.update({
            paidAmount: outboundPaid,
            remainingAmount: outboundRemaining,
            status: outboundRemaining === 0 ? "paid" : outboundPaid > 0 ? "partial" : "unpaid",
        }, { transaction });
    }
};
exports.applyOrderDepositsToOutbound = applyOrderDepositsToOutbound;
/**
 * Cộng dồn tiền hàng (đã gồm VAT) vào map theo prefix nhóm đơn hàng.
 */
const accumulateGroupAmount = (groupAmountMap, orderId, lineTotalWithVat) => {
    const groupPrefix = (0, orderHelpers_1.extractOrderGroupPrefix)(orderId);
    if (!groupPrefix)
        return;
    groupAmountMap.set(groupPrefix, (groupAmountMap.get(groupPrefix) || 0) + lineTotalWithVat);
};
exports.accumulateGroupAmount = accumulateGroupAmount;
/**
 * Tính lại phần cấn trừ cọc (ORDER_DEPOSIT) khi cập nhật PXK:
 * giữ nguyên phần thanh toán công nợ ngoài cọc, thu hồi allocation cọc cũ và áp lại theo giá trị mới.
 */
const recalculateOutboundDeposits = async ({ outbound, groupAmountMap, customerId, totalPriceOrder, totalPriceVAT, totalPricePayment, totalOutboundQty, updatedBy, transaction, }) => {
    const existingAllocations = await paymentAllocationRepository_1.paymentAllocationRepository.getAllocationsByOutboundId({
        outboundId: outbound.outboundId,
        transaction,
        lock: transaction.LOCK.UPDATE,
    });
    const requestIds = [
        ...new Set(existingAllocations
            .map((a) => a.requestId)
            .filter((id) => typeof id === "number" && id > 0)),
    ];
    const depositRequestIds = await debtDeductionRepository_1.debtDeductionRepository.getDepositRequestIdsByIds({
        requestIds,
        transaction,
    });
    const depositRequestIdSet = new Set(depositRequestIds);
    const depositAllocationIds = [];
    const surplusAllocations = [];
    const surplusAllocationIds = [];
    const preservedAllocatedAtMap = new Map();
    const preservedSurplusAllocatedAtMap = new Map();
    let totalDepositAllocated = 0;
    let totalSurplusAllocated = 0;
    for (const alloc of existingAllocations) {
        if (alloc.surplusId) {
            surplusAllocations.push(alloc);
            surplusAllocationIds.push(alloc.allocationId);
            totalSurplusAllocated += Number(alloc.amountAllocation || 0);
            const allocDate = alloc.allocatedAt || alloc.createdAt;
            if (allocDate && !preservedSurplusAllocatedAtMap.has(alloc.surplusId)) {
                preservedSurplusAllocatedAtMap.set(alloc.surplusId, new Date(allocDate));
            }
        }
        else if (alloc.requestId && depositRequestIdSet.has(alloc.requestId)) {
            depositAllocationIds.push(alloc.allocationId);
            totalDepositAllocated += Number(alloc.amountAllocation || 0);
            const allocDate = alloc.allocatedAt || alloc.createdAt;
            if (allocDate && !preservedAllocatedAtMap.has(alloc.requestId)) {
                preservedAllocatedAtMap.set(alloc.requestId, new Date(allocDate));
            }
        }
    }
    const roundedDepositAllocated = (0, core_debt_helper_1.round2)(totalDepositAllocated);
    const roundedSurplusAllocated = (0, core_debt_helper_1.round2)(totalSurplusAllocated);
    const nonDepositPaid = Math.max(0, Math.round(Number(outbound.paidAmount ?? 0) - roundedDepositAllocated - roundedSurplusAllocated));
    const writeOffAmount = Math.round(Number(outbound.writeOffAmount ?? 0));
    if (totalPricePayment < nonDepositPaid + writeOffAmount) {
        throw appError_1.AppError.BadRequest("Tổng tiền phiếu xuất kho sau chỉnh sửa không được nhỏ hơn số tiền đã thanh toán!", "OUTBOUND_PAYMENT_EXCEEDED");
    }
    const allocationIdsToDelete = [...depositAllocationIds, ...surplusAllocationIds];
    if (allocationIdsToDelete.length > 0) {
        await paymentAllocationRepository_1.paymentAllocationRepository.deleteAllocationsByIds({
            allocationIds: allocationIdsToDelete,
            transaction,
        });
    }
    if (surplusAllocations.length > 0) {
        await (0, surplusHelper_1.restoreSurplusAllocations)({
            surplusAllocations,
            customerId: customerId || outbound.customerId,
            transaction,
        });
    }
    const baseRemaining = Math.max(0, totalPricePayment - nonDepositPaid - writeOffAmount);
    const baseStatus = baseRemaining === 0 ? "paid" : nonDepositPaid > 0 ? "partial" : "unpaid";
    await outbound.update({
        customerId,
        totalPriceOrder,
        totalPriceVAT,
        totalPricePayment,
        paidAmount: nonDepositPaid,
        remainingAmount: baseRemaining,
        status: baseStatus,
        totalOutboundQty,
        updatedBy,
    }, { transaction });
    // Tầng 1: Áp lại cọc đơn hàng theo nhóm
    if (customerId && baseRemaining > 0 && groupAmountMap.size > 0) {
        await (0, exports.applyOrderDepositsToOutbound)({
            outbound,
            groupAmountMap,
            customerId,
            transaction,
            preservedAllocatedAtMap,
        });
    }
    // Tầng 2: Áp lại tiền dư khách hàng (nếu PXK vẫn còn phải thu)
    if (customerId && Number(outbound.remainingAmount || 0) >= 1) {
        await (0, surplusHelper_1.applyCustomerSurplusToOutbound)({
            outbound,
            customerId,
            transaction,
            preservedAllocatedAtMap: preservedSurplusAllocatedAtMap,
        });
    }
};
exports.recalculateOutboundDeposits = recalculateOutboundDeposits;
//# sourceMappingURL=warehouseHelper.js.map