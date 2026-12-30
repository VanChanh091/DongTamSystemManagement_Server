import { Response } from "express";
import { Transaction } from "sequelize";
import { AppError } from "../../utils/appError";
import { dayjsUtc, VN_TZ } from "../../assets/configs/dayjs/dayjs.config";
import { paymentAllocationRepository } from "../../repository/debt/paymentAllocationRepository";
import { exportExcelStreamResponse } from "../../utils/helper/export/excelExporter";
import {
  PaymentAllocation,
  PaymentMethodType,
} from "../../models/warehouse/payment/paymentAllocation";
import {
  mapReportPaymentAllocationRow,
  reportPaymentAllocationColumns,
} from "../../utils/mapping/report/reportPaymentAllocationRowAndColumn";
import { runInTransaction } from "../../utils/helper/transactionHelper";
import { getActiveAllocationsAfterLastReversal, round2 } from "../../utils/helper/core_debt_helper";
import { customerSurplusRepo } from "../../repository/debt/customerSurplusRepository";
import { debtDeductionRepository } from "../../repository/debt/debtDeductionRepository";
import { debtRepository } from "../../repository/debt/debtRepository";
import {
  SaveCustomerSurplusItemInput,
  saveCustomerSurpluses,
} from "../../utils/helper/modelHelper/surplusHelper";
import { warehouseRepository } from "../../repository/warehouse/warehouseRepository";
import { meiliService } from "../system/meiliService";
import { MEILI_INDEX } from "../../assets/labelFields";
import { meiliTransformer } from "../../assets/configs/meilisearch/meiliTransformer";
import { CacheManager } from "../../utils/helper/cache/cacheManager";
import { safeRedis } from "../../assets/configs/connect/redis.connect";

export const paymentAllocationService = {
  getPaymentAlocationHistory: async ({ outboundId }: { outboundId: number }) => {
    try {
      if (!outboundId) {
        throw AppError.BadRequest("Thiếu mã phiếu xuất kho", "MISSING_OUTBOUND_ID");
      }

      const result = await paymentAllocationRepository.getOutboundAllocationHistory(outboundId);
      if (!result) {
        throw AppError.NotFound("Không tìm thấy thông tin phiếu xuất kho", "OUTBOUND_NOT_FOUND");
      }

      const formattedData = result.map((item: any) => {
        const { surplus, ...rest } = item;
        return {
          ...rest,
          note: item.paymentMethod === "reversal" ? (surplus?.note ?? null) : null,
          createdAt: item.createdAt
            ? dayjsUtc(item.createdAt).tz(VN_TZ).format("YYYY-MM-DDTHH:mm:ss")
            : null,
        };
      });

      return { message: "Lấy lịch sử cấn trừ của phiếu thành công", data: formattedData };
    } catch (error) {
      if (error instanceof AppError) throw error;
      console.error("get outbound allocation history failed", error);
      throw AppError.ServerError(error);
    }
  },

  reverseOutboundPayments: async ({
    outboundId,
    reason,
    currentUser,
  }: {
    outboundId: number;
    reason: string;
    currentUser: { userId: number; role: string; department?: string; fullName: string };
  }) => {
    try {
      const isAdmin = currentUser.role === "admin";
      const isChiefAccountant =
        currentUser.role === "manager" &&
        (currentUser.department ?? "").toLowerCase() === "accountant";
      if (!isAdmin && !isChiefAccountant) {
        throw AppError.Forbidden(
          "Chỉ Admin hoặc Kế toán trưởng mới có quyền hoàn thanh toán phiếu xuất kho",
          "FORBIDDEN_ACTION",
        );
      }

      if (!Number.isInteger(outboundId) || outboundId <= 0) {
        throw AppError.BadRequest("Mã phiếu xuất kho không hợp lệ", "MISSING_OUTBOUND_ID");
      }

      const trimmedReason = (reason || "").trim();
      if (!trimmedReason) {
        throw AppError.BadRequest(
          "Vui lòng nhập lý do hoàn thanh toán",
          "REVERSAL_REASON_REQUIRED",
        );
      }

      const txResult = await runInTransaction(async (transaction: Transaction) => {
        const outbound = await paymentAllocationRepository.findOutboundByPkForUpdate({
          outboundId,
          transaction,
        });
        if (!outbound) {
          throw AppError.NotFound("Không tìm thấy thông tin phiếu xuất kho", "OUTBOUND_NOT_FOUND");
        }

        // Chặn PXK đã xóa nợ (bọc cả dữ liệu cũ trước khi có paymentMethod = "write_off")
        if (round2(Number(outbound.writeOffAmount || 0)) > 0) {
          throw AppError.BadRequest(
            "Phiếu xuất kho đã có xóa nợ, không thể hoàn về tiền dư khách hàng!",
            "OUTBOUND_HAS_WRITE_OFF",
          );
        }

        // Lấy các đợt phân bổ còn hiệu lực sau mốc hoàn cuối cùng
        const allAllocations = await paymentAllocationRepository.getAllocationsByOutboundId({
          outboundId,
          transaction,
          lock: transaction.LOCK.UPDATE,
        });
        const activeAllocations = getActiveAllocationsAfterLastReversal(allAllocations);

        if (activeAllocations.some((a) => a.paymentMethod === "write_off")) {
          throw AppError.BadRequest(
            "Phiếu xuất kho có đợt xóa nợ, không thể hoàn về tiền dư khách hàng!",
            "OUTBOUND_HAS_WRITE_OFF",
          );
        }

        const currentPaid = round2(Number(outbound.paidAmount || 0));
        if (outbound.status === "unpaid" || currentPaid < 1 || activeAllocations.length === 0) {
          throw AppError.BadRequest(
            "Phiếu xuất kho chưa có thanh toán hợp lệ để hoàn!",
            "OUTBOUND_NO_PAYMENT_TO_REVERSE",
          );
        }

        const activeSum = round2(
          activeAllocations.reduce((sum, a) => sum + Number(a.amountAllocation || 0), 0),
        );
        if (activeSum < 1) {
          throw AppError.BadRequest(
            "Phiếu xuất kho chưa có thanh toán hợp lệ để hoàn!",
            "OUTBOUND_NO_PAYMENT_TO_REVERSE",
          );
        }
        if (Math.abs(activeSum - currentPaid) >= 1) {
          throw AppError.BadRequest(
            "Dữ liệu lịch sử cấn trừ không khớp với số tiền đã thanh toán của phiếu!",
            "ALLOCATION_AMOUNT_MISMATCH",
          );
        }

        // Phân tách khoản cọc ORDER_DEPOSIT (hoàn lại cọc cho đúng đơn hàng)
        // và các khoản thanh toán thường / tiền dư tự do (hoàn về PAYMENT_REVERSAL)
        const surplusIds = [
          ...new Set(
            activeAllocations
              .map((a) => a.surplusId)
              .filter((id): id is number => typeof id === "number" && id > 0),
          ),
        ];
        const legacyRequestIds = [
          ...new Set(
            activeAllocations
              .filter((a) => !a.surplusId && typeof a.requestId === "number" && a.requestId > 0)
              .map((a) => a.requestId as number),
          ),
        ];

        const [surplusRecords, legacyDepositEntries] = await Promise.all([
          surplusIds.length > 0
            ? customerSurplusRepo.getSurplusByIds({ surplusIds, transaction })
            : Promise.resolve([]),
          legacyRequestIds.length > 0
            ? debtDeductionRepository.getDepositOrderGroupsByIds({
                requestIds: legacyRequestIds,
                transaction,
              })
            : Promise.resolve([]),
        ]);

        const surplusMap = new Map(surplusRecords.map((s) => [Number(s.surplusId), s]));
        const legacyDepositMap = new Map(
          legacyDepositEntries.map((entry) => [Number(entry.requestId), entry.orderGroupCode]),
        );

        const depositRefundMap = new Map<
          string,
          {
            orderGroupCode: string;
            requestId: number | null;
            paymentMethod: string;
            amount: number;
          }
        >();
        let freeReversalAmount = 0;

        for (const alloc of activeAllocations) {
          const allocAmount = round2(Number(alloc.amountAllocation || 0));
          if (allocAmount <= 0) continue;

          const linkedSurplus = alloc.surplusId ? surplusMap.get(Number(alloc.surplusId)) : null;
          if (
            linkedSurplus &&
            linkedSurplus.sourceType === "ORDER_DEPOSIT" &&
            linkedSurplus.orderGroupCode
          ) {
            const orderGroupCode = linkedSurplus.orderGroupCode.trim();
            const requestId = linkedSurplus.requestId ?? alloc.requestId ?? null;
            const paymentMethod = linkedSurplus.paymentMethod || alloc.paymentMethod || "MANUAL";
            const bucketKey = `${orderGroupCode}::${requestId ?? ""}::${paymentMethod}`;
            const existing = depositRefundMap.get(bucketKey);
            if (existing) {
              existing.amount = round2(existing.amount + allocAmount);
            } else {
              depositRefundMap.set(bucketKey, {
                orderGroupCode,
                requestId,
                paymentMethod,
                amount: allocAmount,
              });
            }
            continue;
          }

          const legacyGroupCode =
            !alloc.surplusId && alloc.requestId
              ? legacyDepositMap.get(Number(alloc.requestId))
              : undefined;
          if (legacyGroupCode) {
            const requestId = Number(alloc.requestId);
            const paymentMethod = alloc.paymentMethod || "MANUAL";
            const bucketKey = `${legacyGroupCode}::${requestId}::${paymentMethod}`;
            const existing = depositRefundMap.get(bucketKey);
            if (existing) {
              existing.amount = round2(existing.amount + allocAmount);
            } else {
              depositRefundMap.set(bucketKey, {
                orderGroupCode: legacyGroupCode,
                requestId,
                paymentMethod,
                amount: allocAmount,
              });
            }
            continue;
          }

          freeReversalAmount = round2(freeReversalAmount + allocAmount);
        }

        const actorLabel = (currentUser.fullName || "").trim();
        const actorSuffix = actorLabel ? ` (${actorLabel})` : "";
        const surplusesToCreate: SaveCustomerSurplusItemInput[] = [];

        for (const deposit of depositRefundMap.values()) {
          if (deposit.amount < 1) {
            freeReversalAmount = round2(freeReversalAmount + deposit.amount);
            continue;
          }
          surplusesToCreate.push({
            amount: deposit.amount,
            sourceType: "ORDER_DEPOSIT",
            requestId: deposit.requestId,
            orderGroupCode: deposit.orderGroupCode,
            paymentMethod: deposit.paymentMethod,
            note: `Hoàn cọc đơn ${deposit.orderGroupCode} từ PXK ${outbound.outboundSlipCode}${actorSuffix}: ${trimmedReason}`.slice(
              0,
              255,
            ),
          });
        }

        if (freeReversalAmount >= 1) {
          surplusesToCreate.push({
            amount: freeReversalAmount,
            sourceType: "PAYMENT_REVERSAL",
            paymentMethod: "MANUAL",
            note: `Hoàn từ PXK ${outbound.outboundSlipCode}${actorSuffix}: ${trimmedReason}`.slice(
              0,
              255,
            ),
          });
        }

        if (surplusesToCreate.length === 0) {
          throw AppError.BadRequest(
            "Phiếu xuất kho chưa có thanh toán hợp lệ để hoàn!",
            "OUTBOUND_NO_PAYMENT_TO_REVERSE",
          );
        }

        // Tạo theo lô CustomerSurplus mới & đồng bộ CustomerPayment.surplusBalance 1 lần duy nhất
        const createdSurpluses = await saveCustomerSurpluses({
          customerId: outbound.customerId,
          items: surplusesToCreate,
          transaction,
        });
        if (createdSurpluses.length !== surplusesToCreate.length) {
          throw AppError.ServerError("Không thể khởi tạo đầy đủ bản ghi hoàn tiền dư khách hàng");
        }

        // Tạo bút toán đảo tương ứng trong payment_allocations (tổng âm = -activeSum)
        const reversalAt = new Date();
        await debtRepository.bulkCreatePaymentAllocation(
          surplusesToCreate.map((item, idx) => ({
            outboundId: outbound.outboundId,
            customerId: outbound.customerId,
            surplusId: createdSurpluses[idx].surplusId,
            amountAllocation: -item.amount,
            paymentMethod: "reversal" as PaymentMethodType,
            allocatedAt: reversalAt,
          })),
          transaction,
        );

        // Đặt lại PXK về trạng thái ban đầu
        const totalPayment = round2(Number(outbound.totalPricePayment || 0));
        await outbound.update(
          {
            paidAmount: 0,
            remainingAmount: totalPayment,
            status: "unpaid",
          },
          { transaction },
        );

        // Đồng bộ lại status PXK lên Meilisearch
        const syncedOutbound = await warehouseRepository.syncOutboundForMeili(
          outboundId,
          transaction,
        );
        if (syncedOutbound) {
          await meiliService.syncOrUpdateMeiliData({
            indexKey: MEILI_INDEX.OUTBOUNDS,
            data: meiliTransformer.outbound(syncedOutbound),
            transaction,
          });
        }

        // Lấy Date gốc từ getDataValue để tránh getter của OutboundHistory cộng +7h lần 2
        const rawDateOutbound =
          typeof (outbound as any).getDataValue === "function"
            ? (outbound as any).getDataValue("dateOutbound")
            : outbound.dateOutbound;
        const refundedDepositAmount = round2(
          surplusesToCreate
            .filter((item) => item.sourceType === "ORDER_DEPOSIT")
            .reduce((sum, item) => sum + item.amount, 0),
        );
        const refundedFreeSurplusAmount = round2(
          surplusesToCreate
            .filter((item) => item.sourceType === "PAYMENT_REVERSAL")
            .reduce((sum, item) => sum + item.amount, 0),
        );
        const freeSurplusIndex = surplusesToCreate.findIndex(
          (item) => item.sourceType === "PAYMENT_REVERSAL",
        );
        const primarySurplusId =
          freeSurplusIndex >= 0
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
      const obDateVn = dayjsUtc(txResult.dateOutbound).tz(VN_TZ);
      await Promise.all([
        CacheManager.clear("outbound"),
        safeRedis.del("outbound:grand_total"),
        CacheManager.clearByPrefix(
          `report:revenue_daily:${obDateVn.year()}-${obDateVn.month() + 1}:`,
        ),
        CacheManager.clearByPrefix("report:revenue_yearly:"),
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
    } catch (error) {
      if (error instanceof AppError) throw error;
      console.error("reverse outbound payments failed", error);
      throw AppError.ServerError(error);
    }
  },

  exportExcelPaymentAllocations: async ({
    res,
    fromDate,
    toDate,
    username,
  }: {
    res: Response;
    fromDate: string | Date;
    toDate: string | Date;
    username: string;
  }) => {
    const baseQuery = paymentAllocationRepository.buildAllocationQuery({
      isExport: true,
      fromDate,
      toDate,
    });

    await exportExcelStreamResponse(res, {
      baseQuery,
      model: PaymentAllocation,
      sheetName: "Lịch sử cấn trừ công nợ",
      fileName: "history_payment_allocation",
      columns: reportPaymentAllocationColumns,
      rows: mapReportPaymentAllocationRow,
      userName: username,
    });
  },
};
