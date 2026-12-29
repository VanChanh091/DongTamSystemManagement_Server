"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.paymentAllocationService = void 0;
const appError_1 = require("../../utils/appError");
const dayjs_config_1 = require("../../assets/configs/dayjs/dayjs.config");
const paymentAllocationRepository_1 = require("../../repository/debt/paymentAllocationRepository");
const excelExporter_1 = require("../../utils/helper/export/excelExporter");
const paymentAllocation_1 = require("../../models/warehouse/payment/paymentAllocation");
const reportPaymentAllocationRowAndColumn_1 = require("../../utils/mapping/report/reportPaymentAllocationRowAndColumn");
const transactionHelper_1 = require("../../utils/helper/transactionHelper");
const core_debt_helper_1 = require("../../utils/helper/core_debt_helper");
const customerSurplusRepository_1 = require("../../repository/debt/customerSurplusRepository");
const debtDeductionRepository_1 = require("../../repository/debt/debtDeductionRepository");
const debtRepository_1 = require("../../repository/debt/debtRepository");
const surplusHelper_1 = require("../../utils/helper/modelHelper/surplusHelper");
const warehouseRepository_1 = require("../../repository/warehouse/warehouseRepository");
const meiliService_1 = require("../system/meiliService");
const labelFields_1 = require("../../assets/labelFields");
const meiliTransformer_1 = require("../../assets/configs/meilisearch/meiliTransformer");
const cacheManager_1 = require("../../utils/helper/cache/cacheManager");
const redis_connect_1 = require("../../assets/configs/connect/redis.connect");
exports.paymentAllocationService = {
    getPaymentAlocationHistory: async ({ outboundId }) => {
        try {
            if (!outboundId) {
                throw appError_1.AppError.BadRequest("Thiếu mã phiếu xuất kho", "MISSING_OUTBOUND_ID");
            }
            const result = await paymentAllocationRepository_1.paymentAllocationRepository.getOutboundAllocationHistory(outboundId);
            if (!result) {
                throw appError_1.AppError.NotFound("Không tìm thấy thông tin phiếu xuất kho", "OUTBOUND_NOT_FOUND");
            }
            const formattedData = result.map((item) => {
                const { surplus, ...rest } = item;
                return {
                    ...rest,
                    note: item.paymentMethod === "reversal" ? (surplus?.note ?? null) : null,
                    createdAt: item.createdAt
                        ? (0, dayjs_config_1.dayjsUtc)(item.createdAt).tz(dayjs_config_1.VN_TZ).format("YYYY-MM-DDTHH:mm:ss")
                        : null,
                };
            });
            return { message: "Lấy lịch sử cấn trừ của phiếu thành công", data: formattedData };
        }
        catch (error) {
            console.error("get outbound allocation history failed", error);
            if (error instanceof appError_1.AppError)
                throw error;
            throw appError_1.AppError.ServerError(error);
        }
    },
    reverseOutboundPayments: async ({ outboundId, reason, currentUser, }) => {
        try {
            const isAdmin = currentUser.role === "admin";
            const isChiefAccountant = currentUser.role === "manager" &&
                (currentUser.department ?? "").toLowerCase() === "accountant";
            if (!isAdmin && !isChiefAccountant) {
                throw appError_1.AppError.Forbidden("Chỉ Admin hoặc Kế toán trưởng mới có quyền hoàn thanh toán phiếu xuất kho", "FORBIDDEN_ACTION");
            }
            if (!Number.isInteger(outboundId) || outboundId <= 0) {
                throw appError_1.AppError.BadRequest("Mã phiếu xuất kho không hợp lệ", "MISSING_OUTBOUND_ID");
            }
            const trimmedReason = (reason || "").trim();
            if (!trimmedReason) {
                throw appError_1.AppError.BadRequest("Vui lòng nhập lý do hoàn thanh toán", "REVERSAL_REASON_REQUIRED");
            }
            const txResult = await (0, transactionHelper_1.runInTransaction)(async (transaction) => {
                const outbound = await paymentAllocationRepository_1.paymentAllocationRepository.findOutboundByPkForUpdate({
                    outboundId,
                    transaction,
                });
                if (!outbound) {
                    throw appError_1.AppError.NotFound("Không tìm thấy thông tin phiếu xuất kho", "OUTBOUND_NOT_FOUND");
                }
                // Chặn PXK đã xóa nợ (bọc cả dữ liệu cũ trước khi có paymentMethod = "write_off")
                if ((0, core_debt_helper_1.round2)(Number(outbound.writeOffAmount || 0)) > 0) {
                    throw appError_1.AppError.BadRequest("Phiếu xuất kho đã có xóa nợ, không thể hoàn về tiền dư khách hàng!", "OUTBOUND_HAS_WRITE_OFF");
                }
                // Lấy các đợt phân bổ còn hiệu lực sau mốc hoàn cuối cùng
                const allAllocations = await paymentAllocationRepository_1.paymentAllocationRepository.getAllocationsByOutboundId({
                    outboundId,
                    transaction,
                    lock: transaction.LOCK.UPDATE,
                });
                const activeAllocations = (0, core_debt_helper_1.getActiveAllocationsAfterLastReversal)(allAllocations);
                if (activeAllocations.some((a) => a.paymentMethod === "write_off")) {
                    throw appError_1.AppError.BadRequest("Phiếu xuất kho có đợt xóa nợ, không thể hoàn về tiền dư khách hàng!", "OUTBOUND_HAS_WRITE_OFF");
                }
                const currentPaid = (0, core_debt_helper_1.round2)(Number(outbound.paidAmount || 0));
                if (outbound.status === "unpaid" || currentPaid < 1 || activeAllocations.length === 0) {
                    throw appError_1.AppError.BadRequest("Phiếu xuất kho chưa có thanh toán hợp lệ để hoàn!", "OUTBOUND_NO_PAYMENT_TO_REVERSE");
                }
                const activeSum = (0, core_debt_helper_1.round2)(activeAllocations.reduce((sum, a) => sum + Number(a.amountAllocation || 0), 0));
                if (activeSum < 1) {
                    throw appError_1.AppError.BadRequest("Phiếu xuất kho chưa có thanh toán hợp lệ để hoàn!", "OUTBOUND_NO_PAYMENT_TO_REVERSE");
                }
                if (Math.abs(activeSum - currentPaid) >= 1) {
                    throw appError_1.AppError.BadRequest("Dữ liệu lịch sử cấn trừ không khớp với số tiền đã thanh toán của phiếu!", "ALLOCATION_AMOUNT_MISMATCH");
                }
                // Phân tách khoản cọc ORDER_DEPOSIT (hoàn lại cọc cho đúng đơn hàng)
                // và các khoản thanh toán thường / tiền dư tự do (hoàn về PAYMENT_REVERSAL)
                const surplusIds = [
                    ...new Set(activeAllocations
                        .map((a) => a.surplusId)
                        .filter((id) => typeof id === "number" && id > 0)),
                ];
                const legacyRequestIds = [
                    ...new Set(activeAllocations
                        .filter((a) => !a.surplusId && typeof a.requestId === "number" && a.requestId > 0)
                        .map((a) => a.requestId)),
                ];
                const [surplusRecords, legacyDepositEntries] = await Promise.all([
                    surplusIds.length > 0
                        ? customerSurplusRepository_1.customerSurplusRepo.getSurplusByIds({ surplusIds, transaction })
                        : Promise.resolve([]),
                    legacyRequestIds.length > 0
                        ? debtDeductionRepository_1.debtDeductionRepository.getDepositOrderGroupsByIds({
                            requestIds: legacyRequestIds,
                            transaction,
                        })
                        : Promise.resolve([]),
                ]);
                const surplusMap = new Map(surplusRecords.map((s) => [Number(s.surplusId), s]));
                const legacyDepositMap = new Map(legacyDepositEntries.map((entry) => [Number(entry.requestId), entry.orderGroupCode]));
                const depositRefundMap = new Map();
                let freeReversalAmount = 0;
                for (const alloc of activeAllocations) {
                    const allocAmount = (0, core_debt_helper_1.round2)(Number(alloc.amountAllocation || 0));
                    if (allocAmount <= 0)
                        continue;
                    const linkedSurplus = alloc.surplusId ? surplusMap.get(Number(alloc.surplusId)) : null;
                    if (linkedSurplus &&
                        linkedSurplus.sourceType === "ORDER_DEPOSIT" &&
                        linkedSurplus.orderGroupCode) {
                        const orderGroupCode = linkedSurplus.orderGroupCode.trim();
                        const requestId = linkedSurplus.requestId ?? alloc.requestId ?? null;
                        const paymentMethod = linkedSurplus.paymentMethod || alloc.paymentMethod || "MANUAL";
                        const bucketKey = `${orderGroupCode}::${requestId ?? ""}::${paymentMethod}`;
                        const existing = depositRefundMap.get(bucketKey);
                        if (existing) {
                            existing.amount = (0, core_debt_helper_1.round2)(existing.amount + allocAmount);
                        }
                        else {
                            depositRefundMap.set(bucketKey, {
                                orderGroupCode,
                                requestId,
                                paymentMethod,
                                amount: allocAmount,
                            });
                        }
                        continue;
                    }
                    const legacyGroupCode = !alloc.surplusId && alloc.requestId
                        ? legacyDepositMap.get(Number(alloc.requestId))
                        : undefined;
                    if (legacyGroupCode) {
                        const requestId = Number(alloc.requestId);
                        const paymentMethod = alloc.paymentMethod || "MANUAL";
                        const bucketKey = `${legacyGroupCode}::${requestId}::${paymentMethod}`;
                        const existing = depositRefundMap.get(bucketKey);
                        if (existing) {
                            existing.amount = (0, core_debt_helper_1.round2)(existing.amount + allocAmount);
                        }
                        else {
                            depositRefundMap.set(bucketKey, {
                                orderGroupCode: legacyGroupCode,
                                requestId,
                                paymentMethod,
                                amount: allocAmount,
                            });
                        }
                        continue;
                    }
                    freeReversalAmount = (0, core_debt_helper_1.round2)(freeReversalAmount + allocAmount);
                }
                const actorLabel = (currentUser.fullName || "").trim();
                const actorSuffix = actorLabel ? ` (${actorLabel})` : "";
                const surplusesToCreate = [];
                for (const deposit of depositRefundMap.values()) {
                    if (deposit.amount < 1) {
                        freeReversalAmount = (0, core_debt_helper_1.round2)(freeReversalAmount + deposit.amount);
                        continue;
                    }
                    surplusesToCreate.push({
                        amount: deposit.amount,
                        sourceType: "ORDER_DEPOSIT",
                        requestId: deposit.requestId,
                        orderGroupCode: deposit.orderGroupCode,
                        paymentMethod: deposit.paymentMethod,
                        note: `Hoàn cọc đơn ${deposit.orderGroupCode} từ PXK ${outbound.outboundSlipCode}${actorSuffix}: ${trimmedReason}`.slice(0, 255),
                    });
                }
                if (freeReversalAmount >= 1) {
                    surplusesToCreate.push({
                        amount: freeReversalAmount,
                        sourceType: "PAYMENT_REVERSAL",
                        paymentMethod: "MANUAL",
                        note: `Hoàn từ PXK ${outbound.outboundSlipCode}${actorSuffix}: ${trimmedReason}`.slice(0, 255),
                    });
                }
                if (surplusesToCreate.length === 0) {
                    throw appError_1.AppError.BadRequest("Phiếu xuất kho chưa có thanh toán hợp lệ để hoàn!", "OUTBOUND_NO_PAYMENT_TO_REVERSE");
                }
                // Tạo theo lô CustomerSurplus mới & đồng bộ CustomerPayment.surplusBalance 1 lần duy nhất
                const createdSurpluses = await (0, surplusHelper_1.saveCustomerSurpluses)({
                    customerId: outbound.customerId,
                    items: surplusesToCreate,
                    transaction,
                });
                if (createdSurpluses.length !== surplusesToCreate.length) {
                    throw appError_1.AppError.ServerError("Không thể khởi tạo đầy đủ bản ghi hoàn tiền dư khách hàng");
                }
                // Tạo bút toán đảo tương ứng trong payment_allocations (tổng âm = -activeSum)
                const reversalAt = new Date();
                await debtRepository_1.debtRepository.bulkCreatePaymentAllocation(surplusesToCreate.map((item, idx) => ({
                    outboundId: outbound.outboundId,
                    customerId: outbound.customerId,
                    surplusId: createdSurpluses[idx].surplusId,
                    amountAllocation: -item.amount,
                    paymentMethod: "reversal",
                    allocatedAt: reversalAt,
                })), transaction);
                // Đặt lại PXK về trạng thái ban đầu
                const totalPayment = (0, core_debt_helper_1.round2)(Number(outbound.totalPricePayment || 0));
                await outbound.update({
                    paidAmount: 0,
                    remainingAmount: totalPayment,
                    status: "unpaid",
                }, { transaction });
                // Đồng bộ lại status PXK lên Meilisearch
                const syncedOutbound = await warehouseRepository_1.warehouseRepository.syncOutboundForMeili(outboundId, transaction);
                if (syncedOutbound) {
                    await meiliService_1.meiliService.syncOrUpdateMeiliData({
                        indexKey: labelFields_1.MEILI_INDEX.OUTBOUNDS,
                        data: meiliTransformer_1.meiliTransformer.outbound(syncedOutbound),
                        transaction,
                    });
                }
                // Lấy Date gốc từ getDataValue để tránh getter của OutboundHistory cộng +7h lần 2
                const rawDateOutbound = typeof outbound.getDataValue === "function"
                    ? outbound.getDataValue("dateOutbound")
                    : outbound.dateOutbound;
                const refundedDepositAmount = (0, core_debt_helper_1.round2)(surplusesToCreate
                    .filter((item) => item.sourceType === "ORDER_DEPOSIT")
                    .reduce((sum, item) => sum + item.amount, 0));
                const refundedFreeSurplusAmount = (0, core_debt_helper_1.round2)(surplusesToCreate
                    .filter((item) => item.sourceType === "PAYMENT_REVERSAL")
                    .reduce((sum, item) => sum + item.amount, 0));
                const freeSurplusIndex = surplusesToCreate.findIndex((item) => item.sourceType === "PAYMENT_REVERSAL");
                const primarySurplusId = freeSurplusIndex >= 0
                    ? createdSurpluses[freeSurplusIndex].surplusId
                    : (createdSurpluses[0]?.surplusId ?? null);
                return {
                    outboundId: outbound.outboundId,
                    outboundSlipCode: outbound.outboundSlipCode,
                    customerId: outbound.customerId,
                    dateOutbound: rawDateOutbound,
                    reversedAmount: activeSum,
                    refundedDepositAmount,
                    refundedFreeSurplusAmount,
                    surplusId: primarySurplusId,
                    surplusIds: createdSurpluses.map((s) => s.surplusId),
                };
            });
            // Xóa cache outbound & báo cáo doanh thu tháng của PXK
            const obDateVn = (0, dayjs_config_1.dayjsUtc)(txResult.dateOutbound).tz(dayjs_config_1.VN_TZ);
            await Promise.all([
                cacheManager_1.CacheManager.clear("outbound"),
                redis_connect_1.safeRedis.del("outbound:grand_total"),
                cacheManager_1.CacheManager.clearByPrefix(`report:revenue_daily:${obDateVn.year()}-${obDateVn.month() + 1}:`),
                cacheManager_1.CacheManager.clearByPrefix("report:revenue_yearly:"),
            ]);
            return {
                message: `Hoàn thanh toán phiếu xuất kho ${txResult.outboundSlipCode} về tiền dư khách hàng thành công`,
                data: {
                    outboundId: txResult.outboundId,
                    outboundSlipCode: txResult.outboundSlipCode,
                    customerId: txResult.customerId,
                    reversedAmount: txResult.reversedAmount,
                    refundedDepositAmount: txResult.refundedDepositAmount,
                    refundedFreeSurplusAmount: txResult.refundedFreeSurplusAmount,
                    surplusId: txResult.surplusId,
                    surplusIds: txResult.surplusIds,
                },
            };
        }
        catch (error) {
            console.error("reverse outbound payments failed", error);
            if (error instanceof appError_1.AppError)
                throw error;
            throw appError_1.AppError.ServerError(error);
        }
    },
    exportExcelPaymentAllocations: async ({ res, fromDate, toDate, username, }) => {
        const baseQuery = paymentAllocationRepository_1.paymentAllocationRepository.buildAllocationQuery({
            isExport: true,
            fromDate,
            toDate,
        });
        await (0, excelExporter_1.exportExcelStreamResponse)(res, {
            baseQuery,
            model: paymentAllocation_1.PaymentAllocation,
            sheetName: "Lịch sử cấn trừ công nợ",
            fileName: "history_payment_allocation",
            columns: reportPaymentAllocationRowAndColumn_1.reportPaymentAllocationColumns,
            rows: reportPaymentAllocationRowAndColumn_1.mapReportPaymentAllocationRow,
            userName: username,
        });
    },
};
//# sourceMappingURL=paymentAllocationService.js.map