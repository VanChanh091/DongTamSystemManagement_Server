import { Op, Transaction } from "sequelize";
import { Order } from "../../../models/order/order";
import { Customer } from "../../../models/customer/customer";
import { dayjsUtc, VN_TZ } from "../../../assets/configs/dayjs/dayjs.config";
import { OutboundDetail } from "../../../models/warehouse/outbound/outboundDetail";
import { OutboundHistory } from "../../../models/warehouse/outbound/outboundHistory";
import { warehouseRepository } from "../../../repository/warehouse/warehouseRepository";
import { inventoryRepository } from "../../../repository/warehouse/inventoryRepository";
import { meiliTransformer } from "../../../assets/configs/meilisearch/meiliTransformer";
import { meiliService } from "../../../service/system/meiliService";
import { MEILI_INDEX } from "../../../assets/labelFields";
import { AppError } from "../../appError";
import { PaymentAllocation } from "../../../models/warehouse/payment/paymentAllocation";
import { round2 } from "../core_debt_helper";
import { debtDeductionRepository } from "../../../repository/debt/debtDeductionRepository";
import { paymentAllocationRepository } from "../../../repository/debt/paymentAllocationRepository";
import { extractOrderGroupPrefix } from "./orderHelpers";

export const buildSearchWhereCondition = async (
  field: string,
  keyword: string,
  startDate?: string,
  endDate?: string,
) => {
  let searchWhereCondition: any = {};

  if (field === "dateOutbound") {
    // Hàm phụ check xem chuỗi ngày từ FE
    const isValidDateString = (dateStr: any) => {
      if (
        !dateStr ||
        dateStr === "" ||
        dateStr === "Invalid date" ||
        dateStr === "null" ||
        dateStr === "undefined"
      ) {
        return false;
      }
      return dayjsUtc(dateStr).isValid();
    };

    if (isValidDateString(startDate) && isValidDateString(endDate)) {
      // Ép format về chuẩn YYYY-MM-DD của DB cho an toàn sạch sẽ
      const formattedStart = dayjsUtc.tz(startDate, VN_TZ).format("YYYY-MM-DD");
      const formattedEnd = dayjsUtc.tz(endDate, VN_TZ).format("YYYY-MM-DD");

      searchWhereCondition.dateOutbound = {
        [Op.between]: [`${formattedStart} 00:00:00`, `${formattedEnd} 23:59:59`],
      };
    }
  } else if (field === "customerName" && keyword) {
    const matchedRecords = await OutboundHistory.findAll({
      attributes: ["outboundId"],
      include: [
        {
          model: OutboundDetail,
          as: "detail",
          required: true,
          attributes: [],
          include: [
            {
              model: Order,
              required: true,
              attributes: [],
              include: [
                {
                  model: Customer,
                  required: true,
                  attributes: [],
                  where: { customerName: { [Op.like]: `%${keyword}%` } },
                },
              ],
            },
          ],
        },
      ],
      raw: true,
    });

    const allCustomerOutboundIds = Array.from(
      new Set(matchedRecords.map((item: any) => item.outboundId)),
    );
    searchWhereCondition = { outboundId: { [Op.in]: allCustomerOutboundIds } };
  }

  return searchWhereCondition;
};

export const calculateTotalPriceByDate = async (
  dataList: any[],
  searchWhereCondition: any = {},
): Promise<Record<string, number>> => {
  if (!dataList || dataList.length === 0) return {};

  const uniqueDates = Array.from(
    new Set(
      dataList.map((item: any) => dayjsUtc.tz(item.dateOutbound, VN_TZ).format("YYYY-MM-DD")),
    ),
  );

  const dateConditions = uniqueDates.map((date) => ({
    dateOutbound: { [Op.between]: [`${date} 00:00:00`, `${date} 23:59:59`] },
  }));

  const dbTotals = await warehouseRepository.getTotalPriceByDateRanges({
    whereCondition: {
      [Op.or]: dateConditions,
      ...searchWhereCondition,
    },
  });

  return dbTotals.reduce((acc: Record<string, number>, curr: any) => {
    acc[curr.dateStr] = Math.round(Number(curr.total));
    return acc;
  }, {});
};

export const calculateGrandTotal = async (
  whereCondition?: any,
): Promise<{
  totalPriceOrder: number;
  totalPriceVAT: number;
  totalPricePayment: number;
}> => {
  const result = await warehouseRepository.getTotalPriceGrandTotal(whereCondition);
  return {
    totalPriceOrder: Math.round(result?.totalPriceOrder || 0),
    totalPriceVAT: Math.round(result?.totalPriceVAT || 0),
    totalPricePayment: Math.round(result?.totalPricePayment || 0),
  };
};

export const syncDataOutbound = async (
  outboundId: number,
  orderIds: string | string[],
  transaction: Transaction,
) => {
  try {
    const listOrderIds = Array.isArray(orderIds) ? orderIds : [orderIds];

    const [outbound, inventories] = await Promise.all([
      warehouseRepository.syncOutboundForMeili(outboundId, transaction),
      inventoryRepository.syncAllInventoryToMeili(listOrderIds, transaction),
    ]);

    if (outbound) {
      const meiliFormatted = meiliTransformer.outbound(outbound);
      await meiliService.syncOrUpdateMeiliData({
        indexKey: MEILI_INDEX.OUTBOUNDS,
        data: meiliFormatted,
        transaction,
      });
    }

    // Phân loại: Khác 0 thì giữ/cập nhật, Bằng 0 thì xóa
    const validInventories: any[] = [];
    const deleteInventoryIds: number[] = [];

    for (const inv of inventories) {
      if (inv.qtyInventory !== 0) {
        validInventories.push(inv);
      } else {
        deleteInventoryIds.push(inv.inventoryId);
      }
    }

    // Upsert các đơn còn tồn kho
    if (validInventories.length > 0) {
      const flattenInventory = validInventories.map(meiliTransformer.inventory);
      await meiliService.syncOrUpdateMeiliData({
        indexKey: MEILI_INDEX.INVENTORIES,
        data: flattenInventory,
        transaction,
      });
    }

    // Delete khỏi Meilisearch các đơn đã hết tồn kho
    if (deleteInventoryIds.length > 0) {
      await meiliService.deleteMeiliData({
        indexKey: MEILI_INDEX.INVENTORIES,
        idOrIds: deleteInventoryIds,
        transaction,
      });
    }
  } catch (error) {
    console.log("err to sync data outbound: ", error);
    throw AppError.ServerError(error);
  }
};

export const applyOrderDepositsToOutbound = async ({
  outbound,
  groupAmountMap,
  customerId,
  transaction,
  preservedAllocatedAtMap,
}: {
  outbound: OutboundHistory;
  groupAmountMap: Map<string, number>;
  customerId: string;
  transaction: Transaction;
  preservedAllocatedAtMap?: Map<number, Date>;
}) => {
  const groupCodes = Array.from(groupAmountMap.keys());
  if (groupCodes.length === 0) return;

  const approvedDeposits = await debtDeductionRepository.getDebtDeductionByOrderGroup({
    customerId,
    groupCodes,
    transaction,
  });

  if (approvedDeposits.length === 0) return;

  const requestIds = approvedDeposits.map((d) => d.requestId);
  const existingAllocations = await paymentAllocationRepository.getPaymentAllocationById({
    requestIds,
    transaction,
  });

  const allocatedMap = new Map<number, number>();
  for (const row of existingAllocations as any[]) {
    allocatedMap.set(Number(row.requestId), Number(row.totalAllocated || 0));
  }

  // Giới hạn số tiền cọc của nhóm chỉ trừ tối đa bằng tổng tiền hàng của đúng nhóm đó trong PXK
  const remainingGroupBudget = new Map<string, number>(
    Array.from(groupAmountMap.entries()).map(([k, v]) => [k, round2(v)]),
  );

  let outboundPaid = Number(outbound.paidAmount || 0);
  let outboundRemaining = Number(outbound.remainingAmount || 0);
  const allocationsToCreate: any[] = [];

  for (const deposit of approvedDeposits) {
    if (outboundRemaining <= 0) break;

    const groupCode = deposit.orderGroupCode || "";
    const groupBudget = remainingGroupBudget.get(groupCode) ?? 0;
    if (groupBudget <= 0) continue;

    const alreadyAllocated = allocatedMap.get(deposit.requestId) || 0;
    const remainingDeposit = round2(Number(deposit.amountRequested || 0) - alreadyAllocated);
    if (remainingDeposit <= 0) continue;

    const applyAmount = round2(Math.min(remainingDeposit, groupBudget, outboundRemaining));
    if (applyAmount <= 0) continue;

    remainingGroupBudget.set(groupCode, round2(groupBudget - applyAmount));
    outboundPaid = round2(outboundPaid + applyAmount);
    outboundRemaining = Math.max(0, round2(outboundRemaining - applyAmount));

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
    await PaymentAllocation.bulkCreate(allocationsToCreate, { transaction });
    await outbound.update(
      {
        paidAmount: outboundPaid,
        remainingAmount: outboundRemaining,
        status: outboundRemaining === 0 ? "paid" : outboundPaid > 0 ? "partial" : "unpaid",
      },
      { transaction },
    );
  }
};

/**
 * Cộng dồn tiền hàng (đã gồm VAT) vào map theo prefix nhóm đơn hàng.
 */
export const accumulateGroupAmount = (
  groupAmountMap: Map<string, number>,
  orderId: string,
  lineTotalWithVat: number,
) => {
  const groupPrefix = extractOrderGroupPrefix(orderId);
  if (!groupPrefix) return;

  groupAmountMap.set(
    groupPrefix,
    (groupAmountMap.get(groupPrefix) || 0) + lineTotalWithVat,
  );
};

/**
 * Tính lại phần cấn trừ cọc (ORDER_DEPOSIT) khi cập nhật PXK:
 * giữ nguyên phần thanh toán công nợ ngoài cọc, thu hồi allocation cọc cũ và áp lại theo giá trị mới.
 */
export const recalculateOutboundDeposits = async ({
  outbound,
  groupAmountMap,
  customerId,
  totalPriceOrder,
  totalPriceVAT,
  totalPricePayment,
  totalOutboundQty,
  updatedBy,
  transaction,
}: {
  outbound: OutboundHistory;
  groupAmountMap: Map<string, number>;
  customerId: string;
  totalPriceOrder: number;
  totalPriceVAT: number;
  totalPricePayment: number;
  totalOutboundQty: number;
  updatedBy: string;
  transaction: Transaction;
}) => {
  const existingAllocations = await paymentAllocationRepository.getAllocationsByOutboundId({
    outboundId: outbound.outboundId,
    transaction,
    lock: transaction.LOCK.UPDATE,
  });

  const requestIds = [
    ...new Set(
      existingAllocations
        .map((a) => a.requestId)
        .filter((id): id is number => typeof id === "number" && id > 0),
    ),
  ];

  const depositRequestIds = await debtDeductionRepository.getDepositRequestIdsByIds({
    requestIds,
    transaction,
  });
  const depositRequestIdSet = new Set<number>(depositRequestIds);

  const depositAllocationIds: number[] = [];
  const preservedAllocatedAtMap = new Map<number, Date>();
  let totalDepositAllocated = 0;

  for (const alloc of existingAllocations) {
    if (alloc.requestId && depositRequestIdSet.has(alloc.requestId)) {
      depositAllocationIds.push(alloc.allocationId);
      totalDepositAllocated += Number(alloc.amountAllocation || 0);
      const allocDate = alloc.allocatedAt || alloc.createdAt;
      if (allocDate && !preservedAllocatedAtMap.has(alloc.requestId)) {
        preservedAllocatedAtMap.set(alloc.requestId, new Date(allocDate));
      }
    }
  }

  const roundedDepositAllocated = round2(totalDepositAllocated);
  const nonDepositPaid = Math.max(
    0,
    Math.round(Number(outbound.paidAmount ?? 0) - roundedDepositAllocated),
  );
  const writeOffAmount = Math.round(Number(outbound.writeOffAmount ?? 0));

  if (totalPricePayment < nonDepositPaid + writeOffAmount) {
    throw AppError.BadRequest(
      "Tổng tiền phiếu xuất kho sau chỉnh sửa không được nhỏ hơn số tiền đã thanh toán!",
      "OUTBOUND_PAYMENT_EXCEEDED",
    );
  }

  if (depositAllocationIds.length > 0) {
    await paymentAllocationRepository.deleteAllocationsByIds({
      allocationIds: depositAllocationIds,
      transaction,
    });
  }

  const baseRemaining = Math.max(0, totalPricePayment - nonDepositPaid - writeOffAmount);
  const baseStatus = baseRemaining === 0 ? "paid" : nonDepositPaid > 0 ? "partial" : "unpaid";

  await outbound.update(
    {
      customerId,
      totalPriceOrder,
      totalPriceVAT,
      totalPricePayment,
      paidAmount: nonDepositPaid,
      remainingAmount: baseRemaining,
      status: baseStatus,
      totalOutboundQty,
      updatedBy,
    },
    { transaction },
  );

  if (customerId && baseRemaining > 0 && groupAmountMap.size > 0) {
    await applyOrderDepositsToOutbound({
      outbound,
      groupAmountMap,
      customerId,
      transaction,
      preservedAllocatedAtMap,
    });
  }
};
