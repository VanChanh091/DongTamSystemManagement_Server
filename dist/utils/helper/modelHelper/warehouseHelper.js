"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.recalculateOutboundDeposits = exports.accumulateGroupAmount = exports.syncDataOutbound = exports.calculateGrandTotal = exports.calculateTotalPriceByDate = exports.buildSearchWhereCondition = void 0;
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
const debtDeductionRepository_1 = require("../../../repository/debt/debtDeductionRepository");
const paymentAllocationRepository_1 = require("../../../repository/debt/paymentAllocationRepository");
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
const accumulateGroupAmount = (groupAmountMap, orderId, lineTotalWithVat) => {
    const groupPrefix = (0, orderHelpers_1.extractOrderGroupPrefix)(orderId);
    if (!groupPrefix)
        return;
    groupAmountMap.set(groupPrefix, (groupAmountMap.get(groupPrefix) || 0) + lineTotalWithVat);
};
exports.accumulateGroupAmount = accumulateGroupAmount;
/**
 * Tính lại phần cấn trừ tiền dư (bao gồm cọc ORDER_DEPOSIT) khi cập nhật PXK:
 * giữ nguyên phần thanh toán công nợ ngoài tiền dư/cọc, thu hồi allocation cũ và áp lại theo giá trị mới.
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
        }
    }
    const roundedDepositAllocated = Math.round(totalDepositAllocated * 100) / 100;
    const roundedSurplusAllocated = Math.round(totalSurplusAllocated * 100) / 100;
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
    // Áp lại tiền dư khách hàng (bao gồm cọc ORDER_DEPOSIT khớp nhóm trước + tiền dư tự do/cọc đơn đã xong)
    if (customerId && baseRemaining >= 1) {
        await (0, surplusHelper_1.applyCustomerSurplusToOutbound)({
            outbound,
            customerId,
            groupAmountMap,
            transaction,
            preservedAllocatedAtMap: preservedSurplusAllocatedAtMap,
        });
    }
};
exports.recalculateOutboundDeposits = recalculateOutboundDeposits;
//# sourceMappingURL=warehouseHelper.js.map