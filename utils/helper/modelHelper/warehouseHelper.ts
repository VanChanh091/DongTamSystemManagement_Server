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
import { debtDeductionRepository } from "../../../repository/debt/debtDeductionRepository";
import { paymentAllocationRepository } from "../../../repository/debt/paymentAllocationRepository";
import { extractOrderGroupPrefix } from "./order/orderHelpers";
import { applyCustomerSurplusToOutbound, restoreSurplusAllocations } from "./surplusHelper";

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

export const accumulateGroupAmount = (
  groupAmountMap: Map<string, number>,
  orderId: string,
  lineTotalWithVat: number,
) => {
  const groupPrefix = extractOrderGroupPrefix(orderId);
  if (!groupPrefix) return;

  groupAmountMap.set(groupPrefix, (groupAmountMap.get(groupPrefix) || 0) + lineTotalWithVat);
};

/**
 * Tính lại phần cấn trừ tiền dư (bao gồm cọc ORDER_DEPOSIT) khi cập nhật PXK:
 * giữ nguyên phần thanh toán công nợ ngoài tiền dư/cọc, thu hồi allocation cũ và áp lại theo giá trị mới.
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
  const surplusAllocations: any[] = [];
  const surplusAllocationIds: number[] = [];
  const preservedSurplusAllocatedAtMap = new Map<number, Date>();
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
    } else if (alloc.requestId && depositRequestIdSet.has(alloc.requestId)) {
      depositAllocationIds.push(alloc.allocationId);
      totalDepositAllocated += Number(alloc.amountAllocation || 0);
    }
  }

  const roundedDepositAllocated = Math.round(totalDepositAllocated * 100) / 100;
  const roundedSurplusAllocated = Math.round(totalSurplusAllocated * 100) / 100;
  const nonDepositPaid = Math.max(
    0,
    Math.round(Number(outbound.paidAmount ?? 0) - roundedDepositAllocated - roundedSurplusAllocated),
  );
  const writeOffAmount = Math.round(Number(outbound.writeOffAmount ?? 0));

  if (totalPricePayment < nonDepositPaid + writeOffAmount) {
    throw AppError.BadRequest(
      "Tổng tiền phiếu xuất kho sau chỉnh sửa không được nhỏ hơn số tiền đã thanh toán!",
      "OUTBOUND_PAYMENT_EXCEEDED",
    );
  }

  const allocationIdsToDelete = [...depositAllocationIds, ...surplusAllocationIds];
  if (allocationIdsToDelete.length > 0) {
    await paymentAllocationRepository.deleteAllocationsByIds({
      allocationIds: allocationIdsToDelete,
      transaction,
    });
  }

  if (surplusAllocations.length > 0) {
    await restoreSurplusAllocations({
      surplusAllocations,
      customerId: customerId || outbound.customerId,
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

  // Áp lại tiền dư khách hàng (bao gồm cọc ORDER_DEPOSIT khớp nhóm trước + tiền dư tự do/cọc đơn đã xong)
  if (customerId && baseRemaining >= 1) {
    await applyCustomerSurplusToOutbound({
      outbound,
      customerId,
      groupAmountMap,
      transaction,
      preservedAllocatedAtMap: preservedSurplusAllocatedAtMap,
    });
  }
};
