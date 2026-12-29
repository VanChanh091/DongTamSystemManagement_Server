import { FindOptions, Op, Transaction } from "sequelize";
import { CustomerPayment } from "../../../models/customer/customerPayment";
import { round2 } from "../core_debt_helper";
import {
  CustomerSurplus,
  CustomerSurplusStatus,
  SurplusSourceType,
} from "../../../models/customer/customerSurplus";
import { DebtDeductionRequest } from "../../../models/debt/debtDeductionRequest";
import { OutboundHistory } from "../../../models/warehouse/outbound/outboundHistory";
import { customerSurplusRepo } from "../../../repository/debt/customerSurplusRepository";
import {
  PaymentAllocation,
  PaymentMethodType,
} from "../../../models/warehouse/payment/paymentAllocation";
import { Order } from "../../../models/order/order";
import { Inventory } from "../../../models/warehouse/inventory/inventory";
import { extractOrderGroupPrefix } from "./order/orderHelpers";
import { AppError } from "../../appError";

const TERMINAL_ORDER_STATUSES = ["completed", "reject", "stop"];
const SURPLUS_EPSILON = 1; // Ngưỡng < 1 VNĐ coi như đã dùng hết

const lockCustomerPaymentRow = async ({
  customerId,
  createIfMissing = false,
  transaction,
}: {
  customerId: string;
  createIfMissing?: boolean;
  transaction: Transaction;
}): Promise<CustomerPayment | null> => {
  if (createIfMissing) {
    await CustomerPayment.findOrCreate({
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

  return await CustomerPayment.findOne({
    where: { customerId },
    transaction,
    lock: transaction.LOCK.UPDATE,
  });
};

const applySurplusBalanceDelta = async ({
  lockedPayment,
  delta,
  transaction,
}: {
  lockedPayment: CustomerPayment | null;
  delta: number;
  transaction: Transaction;
}) => {
  if (!lockedPayment || delta === 0) return;
  const rawNext = round2(Number(lockedPayment.surplusBalance || 0) + delta);
  const nextBalance = rawNext < SURPLUS_EPSILON ? 0 : rawNext;
  await lockedPayment.update({ surplusBalance: nextBalance }, { transaction });
};

/** Lưu khoản tiền dư mới của khách hàng và đồng bộ CustomerPayment.surplusBalance. */
export const saveCustomerSurplus = async ({
  customerId,
  amount,
  sourceType,
  requestId,
  orderGroupCode,
  paymentMethod = "MANUAL",
  note,
  transaction,
}: {
  customerId: string;
  amount: number;
  sourceType: SurplusSourceType;
  requestId?: number | null;
  orderGroupCode?: string | null;
  paymentMethod?: string;
  note?: string | null;
  transaction: Transaction;
}) => {
  const roundedAmount = round2(amount);
  if (roundedAmount < SURPLUS_EPSILON) return null;

  // Khóa CustomerPayment trước để giữ đúng thứ tự lock
  const lockedPayment = await lockCustomerPaymentRow({
    customerId,
    createIfMissing: true,
    transaction,
  });

  // Tạo bản ghi sổ chi tiết tiền dư
  const surplus = await CustomerSurplus.create(
    {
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
    },
    { transaction },
  );

  // Cộng số dư tổng
  await applySurplusBalanceDelta({
    lockedPayment,
    delta: roundedAmount,
    transaction,
  });

  return surplus;
};

export interface SaveCustomerSurplusItemInput {
  amount: number;
  sourceType: SurplusSourceType;
  requestId?: number | null;
  orderGroupCode?: string | null;
  paymentMethod?: string;
  note?: string | null;
}

/** Lưu theo lô nhiều khoản tiền dư của cùng 1 khách hàng và đồng bộ CustomerPayment.surplusBalance 1 lần duy nhất. */
export const saveCustomerSurpluses = async ({
  customerId,
  items,
  transaction,
}: {
  customerId: string;
  items: SaveCustomerSurplusItemInput[];
  transaction: Transaction;
}): Promise<CustomerSurplus[]> => {
  const validItems = items
    .map((item) => ({ ...item, amount: round2(item.amount) }))
    .filter((item) => item.amount >= SURPLUS_EPSILON);

  if (validItems.length === 0) return [];

  // Khóa CustomerPayment trước để giữ đúng thứ tự lock (CustomerPayment -> CustomerSurplus)
  const lockedPayment = await lockCustomerPaymentRow({
    customerId,
    createIfMissing: true,
    transaction,
  });

  const created = await CustomerSurplus.bulkCreate(
    validItems.map((item) => ({
      customerId,
      sourceType: item.sourceType,
      requestId: item.requestId ?? null,
      orderGroupCode: item.orderGroupCode ?? null,
      paymentMethod: item.paymentMethod || "MANUAL",
      initialAmount: item.amount,
      usedAmount: 0,
      remainingAmount: item.amount,
      status: "available" as CustomerSurplusStatus,
      note: item.note ?? null,
    })),
    { transaction },
  );

  const totalDelta = round2(validItems.reduce((sum, item) => sum + item.amount, 0));
  await applySurplusBalanceDelta({
    lockedPayment,
    delta: totalDelta,
    transaction,
  });

  return created;
};

/**
 * Xác định các nhóm đơn hàng đã hoàn tất (mọi đơn đã terminal hoặc đã xuất đủ SL khách đặt).
 * Chỉ khi nhóm đơn A đã xong thì phần cọc ORDER_DEPOSIT còn dư của A mới được phép trừ cho đơn khác.
 */
export const getFinishedOrderGroupSet = async ({
  groupCodes,
  pendingOutboundQtyByOrder,
  transaction,
  lock,
}: {
  groupCodes: string[];
  pendingOutboundQtyByOrder?: Map<string, number>;
  transaction?: Transaction;
  lock?: FindOptions["lock"];
}): Promise<Set<string>> => {
  const uniquePrefixes = [...new Set(groupCodes.map(extractOrderGroupPrefix).filter(Boolean))];
  const finishedSet = new Set<string>();
  if (uniquePrefixes.length === 0) return finishedSet;

  const effectiveLock = lock ?? transaction?.LOCK.UPDATE;
  const prefixSet = new Set(uniquePrefixes);
  const orders = await Order.findAll({
    where: {
      [Op.or]: uniquePrefixes.map((prefix) => ({ orderId: { [Op.like]: `${prefix}%` } })),
    },
    attributes: ["orderId", "status", "quantityCustomer"],
    raw: true,
    transaction,
    lock: effectiveLock,
  });

  const activeOrderIds = (orders as any[])
    .filter((o) => {
      const prefix = extractOrderGroupPrefix(o.orderId);
      return prefix && prefixSet.has(prefix) && !TERMINAL_ORDER_STATUSES.includes(o.status);
    })
    .map((o) => o.orderId as string);

  const inventoryMap = new Map<string, number>();
  if (activeOrderIds.length > 0) {
    const inventories = await Inventory.findAll({
      where: { orderId: { [Op.in]: activeOrderIds } },
      attributes: ["orderId", "totalQtyOutbound"],
      raw: true,
      transaction,
      lock: effectiveLock,
    });
    for (const inv of inventories as any[]) {
      inventoryMap.set(inv.orderId, Number(inv.totalQtyOutbound || 0));
    }
  }

  const ordersByGroup = new Map<string, any[]>();
  for (const order of orders as any[]) {
    const prefix = extractOrderGroupPrefix(order.orderId);
    if (!prefix || !prefixSet.has(prefix)) continue;
    const list = ordersByGroup.get(prefix) || [];
    list.push(order);
    ordersByGroup.set(prefix, list);
  }

  for (const prefix of uniquePrefixes) {
    const groupOrders = ordersByGroup.get(prefix) || [];
    if (groupOrders.length === 0) continue;

    const allFinished = groupOrders.every((order) => {
      if (TERMINAL_ORDER_STATUSES.includes(order.status)) return true;
      const requiredQty = Number(order.quantityCustomer || 0);
      if (requiredQty <= 0) return true;
      const exportedInDb = inventoryMap.get(order.orderId) ?? 0;
      const pendingQty = Number(pendingOutboundQtyByOrder?.get(order.orderId) || 0);
      return exportedInDb + pendingQty >= requiredQty;
    });

    if (allFinished) finishedSet.add(prefix);
  }

  return finishedSet;
};

/**
 * Lọc danh sách khoản tiền dư TỰ DO có thể dùng để cọc cho đơn mới:
 * - Tiền dư tự do (DEBT_DEDUCTION, DIRECT_PAYMENT, EXCEL_IMPORT)
 * - Phần cọc ORDER_DEPOSIT còn thừa của các nhóm đơn ĐÃ HOÀN TẤT (không đụng vào cọc đơn đang chạy)
 */
export const getFreeAvailableSurplusesForCustomer = async ({
  customerId,
  transaction,
  lock,
}: {
  customerId: string;
  transaction?: Transaction;
  lock?: FindOptions["lock"];
}) => {
  const allAvailableSurpluses = await customerSurplusRepo.getAvailableByCustomer({
    customerId,
    transaction,
    lock,
  });

  const depositGroupCodes = [
    ...new Set(
      allAvailableSurpluses
        .filter((s) => s.sourceType === "ORDER_DEPOSIT" && Boolean(s.orderGroupCode))
        .map((s) => s.orderGroupCode as string),
    ),
  ];

  const finishedGroupSet =
    depositGroupCodes.length > 0
      ? await getFinishedOrderGroupSet({
          groupCodes: depositGroupCodes,
          transaction,
        })
      : new Set<string>();

  const freeSurpluses = allAvailableSurpluses.filter((s) => {
    if (s.sourceType !== "ORDER_DEPOSIT" || !s.orderGroupCode) return true;
    return finishedGroupSet.has(s.orderGroupCode);
  });

  const totalSurplusBalance = round2(
    allAvailableSurpluses.reduce((sum, s) => sum + Number(s.remainingAmount || 0), 0),
  );
  const freeSurplusBalance = round2(
    freeSurpluses.reduce((sum, s) => sum + Number(s.remainingAmount || 0), 0),
  );
  const lockedDepositBalance = Math.max(0, round2(totalSurplusBalance - freeSurplusBalance));

  return {
    allAvailableSurpluses,
    freeSurpluses,
    totalSurplusBalance,
    freeSurplusBalance,
    lockedDepositBalance,
  };
};

export interface AvailableSurplusForDepositSummary {
  customerId: string;
  totalSurplusBalance: number;
  lockedDepositBalance: number;
  freeSurplusBalance: number;
  pendingSurplusDeposit: number;
  usableSurplusForDeposit: number;
}

/**
 * Tính tổng hợp tiền dư khả dụng cho cọc đơn hàng:
 * - Loại trừ cọc ORDER_DEPOSIT đang khóa cho đơn khác chưa hoàn tất
 * - Trừ các phiếu cọc từ tiền dư đang ở trạng thái pending (tránh tạo trùng vượt số dư)
 */
export const getAvailableSurplusSummaryForDeposit = async ({
  customerId,
  excludeRequestId,
  transaction,
  lock,
}: {
  customerId: string;
  excludeRequestId?: number;
  transaction?: Transaction;
  lock?: FindOptions["lock"];
}): Promise<AvailableSurplusForDepositSummary> => {
  const { totalSurplusBalance, lockedDepositBalance, freeSurplusBalance } =
    await getFreeAvailableSurplusesForCustomer({
      customerId,
      transaction,
      lock,
    });

  const pendingWhere: any = {
    customerId,
    requestType: "ORDER_DEPOSIT",
    paymentMethod: "surplus",
    status: "pending",
  };
  if (excludeRequestId) {
    pendingWhere.requestId = { [Op.ne]: excludeRequestId };
  }

  const rawPending = await DebtDeductionRequest.sum("amountRequested", {
    where: pendingWhere,
    transaction,
  });
  const pendingSurplusDeposit = round2(Number(rawPending || 0));
  const usableSurplusForDeposit = Math.max(0, round2(freeSurplusBalance - pendingSurplusDeposit));

  return {
    customerId,
    totalSurplusBalance,
    lockedDepositBalance,
    freeSurplusBalance,
    pendingSurplusDeposit,
    usableSurplusForDeposit,
  };
};

/**
 * Chuyển đổi một phần tiền dư tự do (theo thứ tự FIFO) thành khoản cọc ORDER_DEPOSIT
 * gắn riêng cho orderGroupCode. Tổng CustomerPayment.surplusBalance giữ nguyên (chỉ trừ lẻ < 1đ nếu có).
 */
export const convertFreeSurplusToOrderDeposit = async ({
  customerId,
  amount,
  requestId,
  orderGroupCode,
  minRequiredAmount,
  note,
  transaction,
}: {
  customerId: string;
  amount: number;
  requestId: number;
  orderGroupCode: string;
  minRequiredAmount?: number;
  note?: string | null;
  transaction: Transaction;
}) => {
  const roundedAmount = round2(amount);
  if (roundedAmount < SURPLUS_EPSILON) {
    throw AppError.BadRequest("Số tiền cọc từ tiền dư không hợp lệ", "INVALID_AMOUNT");
  }

  // Khóa CustomerPayment trước để giữ đúng thứ tự lock (CustomerPayment -> CustomerSurplus -> Order -> Inventory)
  const lockedPayment = await lockCustomerPaymentRow({
    customerId,
    createIfMissing: false,
    transaction,
  });

  const { freeSurpluses, freeSurplusBalance } = await getFreeAvailableSurplusesForCustomer({
    customerId,
    transaction,
    lock: transaction.LOCK.UPDATE,
  });

  if (minRequiredAmount !== undefined && minRequiredAmount > 0) {
    if (freeSurplusBalance < minRequiredAmount) {
      throw AppError.BadRequest(
        `Tiền dư khả dụng (${Math.round(freeSurplusBalance).toLocaleString()}đ) chưa đủ tối thiểu (${Math.round(minRequiredAmount).toLocaleString()}đ) để cọc!`,
        "INSUFFICIENT_SURPLUS_FOR_DEPOSIT",
      );
    }
    if (roundedAmount < minRequiredAmount) {
      throw AppError.BadRequest(
        `Số tiền cọc từ tiền dư phải tối thiểu ${Math.round(minRequiredAmount).toLocaleString()}đ!`,
        "SURPLUS_DEPOSIT_BELOW_MINIMUM",
      );
    }
  }

  if (freeSurplusBalance < roundedAmount) {
    throw AppError.BadRequest(
      `Số dư tiền thừa khả dụng (${Math.round(freeSurplusBalance).toLocaleString()}đ) không đủ để trích cọc ${Math.round(roundedAmount).toLocaleString()}đ!`,
      "INSUFFICIENT_SURPLUS",
    );
  }

  let remainingToConvert = roundedAmount;
  let actualConverted = 0;
  let totalRemovedFromFree = 0;
  const surplusUpdates: Array<{
    surplusId: number;
    customerId: string;
    sourceType: SurplusSourceType;
    paymentMethod: string;
    initialAmount: number;
    usedAmount: number;
    remainingAmount: number;
    status: CustomerSurplusStatus;
  }> = [];

  for (const surplus of freeSurpluses) {
    if (remainingToConvert < SURPLUS_EPSILON) break;
    const currentRemaining = round2(Number(surplus.remainingAmount || 0));
    if (currentRemaining < SURPLUS_EPSILON) continue;

    const takeAmount = round2(Math.min(currentRemaining, remainingToConvert));
    if (takeAmount <= 0) continue;

    const rawNextRemaining = round2(currentRemaining - takeAmount);
    const isExhausted = rawNextRemaining < SURPLUS_EPSILON;
    const nextRemaining = isExhausted ? 0 : rawNextRemaining;
    const nextUsed = isExhausted
      ? round2(Number(surplus.initialAmount || 0))
      : round2(Number(surplus.usedAmount || 0) + takeAmount);
    const nextStatus: CustomerSurplusStatus = isExhausted ? "exhausted" : "available";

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

    totalRemovedFromFree = round2(totalRemovedFromFree + (currentRemaining - nextRemaining));
    actualConverted = round2(actualConverted + takeAmount);
    remainingToConvert = Math.max(0, round2(remainingToConvert - takeAmount));
  }

  if (actualConverted < roundedAmount) {
    throw AppError.BadRequest(
      "Số dư tiền thừa khả dụng không đủ để trích cọc cho đơn hàng này!",
      "INSUFFICIENT_SURPLUS",
    );
  }

  if (surplusUpdates.length > 0) {
    await CustomerSurplus.bulkCreate(surplusUpdates, {
      updateOnDuplicate: ["usedAmount", "remainingAmount", "status"],
      transaction,
    });
  }

  const depositSurplus = await CustomerSurplus.create(
    {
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
    },
    { transaction },
  );

  // Tổng surplusBalance không thay đổi vì chỉ chuyển từ tiền dư tự do sang cọc đơn hàng
  // (chỉ đồng bộ chênh lệch làm tròn < 1đ nếu có bản ghi exhausted)
  const balanceDelta = round2(actualConverted - totalRemovedFromFree);
  if (balanceDelta !== 0) {
    await applySurplusBalanceDelta({
      lockedPayment,
      delta: balanceDelta,
      transaction,
    });
  }

  return depositSurplus;
};

/**
 * Tự động cấn trừ tiền dư vào PXK mới hoặc PXK đang cập nhật (Cách A):
 * - Lượt 1: ưu tiên dùng cọc ORDER_DEPOSIT khớp đúng orderGroupCode trong PXK.
 * - Lượt 2: dùng tiền dư tự do (DEBT_DEDUCTION, DIRECT_PAYMENT, EXCEL_IMPORT)
 *           và tiền cọc ORDER_DEPOSIT của các nhóm đơn ĐÃ XONG theo thứ tự FIFO.
 */
export const applyCustomerSurplusToOutbound = async ({
  outbound,
  customerId,
  groupAmountMap,
  pendingOutboundQtyByOrder,
  transaction,
  preservedAllocatedAtMap,
}: {
  outbound: OutboundHistory;
  customerId: string;
  groupAmountMap?: Map<string, number>;
  pendingOutboundQtyByOrder?: Map<string, number>;
  transaction: Transaction;
  preservedAllocatedAtMap?: Map<number, Date>;
}): Promise<number> => {
  let outboundRemaining = round2(Number(outbound.remainingAmount || 0));
  if (outboundRemaining < SURPLUS_EPSILON) return 0;

  // Khóa CustomerPayment trước khi khóa danh sách CustomerSurplus
  const lockedPayment = await lockCustomerPaymentRow({
    customerId,
    createIfMissing: false,
    transaction,
  });

  const availableSurpluses = await customerSurplusRepo.getAvailableByCustomer({
    customerId,
    transaction,
    lock: transaction.LOCK.UPDATE,
  });

  if (availableSurpluses.length === 0) return 0;

  let outboundPaid = Number(outbound.paidAmount || 0);
  let totalSurplusUsed = 0;
  const allocationBySurplusId = new Map<number, { surplus: any; amount: number }>();

  const consumeSurplus = async (surplus: any, maxAllowed: number): Promise<number> => {
    if (maxAllowed < SURPLUS_EPSILON) return 0;
    const currentRemaining = round2(Number(surplus.remainingAmount || 0));
    if (currentRemaining < SURPLUS_EPSILON) return 0;

    const applyAmount = round2(Math.min(currentRemaining, maxAllowed, outboundRemaining));
    if (applyAmount <= 0) return 0;

    const rawNextRemaining = round2(currentRemaining - applyAmount);
    const isExhausted = rawNextRemaining < SURPLUS_EPSILON;
    const nextRemaining = isExhausted ? 0 : rawNextRemaining;
    const nextUsed = isExhausted
      ? round2(Number(surplus.initialAmount || 0))
      : round2(Number(surplus.usedAmount || 0) + applyAmount);

    await surplus.update(
      {
        usedAmount: nextUsed,
        remainingAmount: nextRemaining,
        status: isExhausted ? "exhausted" : "available",
      },
      { transaction },
    );

    // Đồng bộ trực tiếp lên instance trong bộ nhớ để Lượt 2 đọc lại remainingAmount chính xác
    surplus.usedAmount = nextUsed;
    surplus.remainingAmount = nextRemaining;
    surplus.status = isExhausted ? "exhausted" : "available";

    outboundPaid = round2(outboundPaid + applyAmount);
    outboundRemaining = Math.max(0, round2(outboundRemaining - applyAmount));
    totalSurplusUsed = round2(totalSurplusUsed + applyAmount);

    const existing = allocationBySurplusId.get(surplus.surplusId);
    if (existing) {
      existing.amount = round2(existing.amount + applyAmount);
    } else {
      allocationBySurplusId.set(surplus.surplusId, { surplus, amount: applyAmount });
    }

    return applyAmount;
  };

  // Lượt 1: Trừ đúng cọc ORDER_DEPOSIT khớp với từng nhóm đơn hàng trong PXK
  const remainingGroupBudget = new Map<string, number>(
    Array.from(groupAmountMap?.entries() ?? []).map(([k, v]) => [k, round2(v)]),
  );
  if (remainingGroupBudget.size > 0) {
    for (const surplus of availableSurpluses) {
      if (outboundRemaining < SURPLUS_EPSILON) break;
      if (surplus.sourceType !== "ORDER_DEPOSIT" || !surplus.orderGroupCode) continue;

      const groupCode = surplus.orderGroupCode;
      const groupBudget = remainingGroupBudget.get(groupCode) ?? 0;
      if (groupBudget < SURPLUS_EPSILON) continue;

      const applied = await consumeSurplus(surplus, groupBudget);
      if (applied > 0) {
        remainingGroupBudget.set(groupCode, round2(groupBudget - applied));
      }
    }
  }

  // Lượt 2: Nếu PXK vẫn còn phải thu, dùng tiền dư tự do + cọc của các nhóm đơn ĐÃ XONG
  if (outboundRemaining >= SURPLUS_EPSILON) {
    const depositGroupCodes = [
      ...new Set(
        availableSurpluses
          .filter(
            (s) =>
              s.sourceType === "ORDER_DEPOSIT" &&
              Boolean(s.orderGroupCode) &&
              round2(Number(s.remainingAmount || 0)) >= SURPLUS_EPSILON,
          )
          .map((s) => s.orderGroupCode as string),
      ),
    ];

    const finishedGroupSet =
      depositGroupCodes.length > 0
        ? await getFinishedOrderGroupSet({
            groupCodes: depositGroupCodes,
            pendingOutboundQtyByOrder,
            transaction,
          })
        : new Set<string>();

    for (const surplus of availableSurpluses) {
      if (outboundRemaining < SURPLUS_EPSILON) break;

      if (surplus.sourceType === "ORDER_DEPOSIT" && surplus.orderGroupCode) {
        if (!finishedGroupSet.has(surplus.orderGroupCode)) continue;
      }

      await consumeSurplus(surplus, outboundRemaining);
    }
  }

  if (allocationBySurplusId.size > 0) {
    const allocationsToCreate = Array.from(allocationBySurplusId.values()).map(
      ({ surplus, amount }) => ({
        outboundId: outbound.outboundId,
        requestId: surplus.requestId ?? undefined,
        surplusId: surplus.surplusId,
        customerId,
        amountAllocation: amount,
        paymentMethod: (surplus.paymentMethod || "MANUAL") as PaymentMethodType,
        allocatedAt: preservedAllocatedAtMap?.get(surplus.surplusId) ?? new Date(),
      }),
    );

    await PaymentAllocation.bulkCreate(allocationsToCreate, { transaction });
    await outbound.update(
      {
        paidAmount: outboundPaid,
        remainingAmount: outboundRemaining,
        status: outboundRemaining === 0 ? "paid" : outboundPaid > 0 ? "partial" : "unpaid",
      },
      { transaction },
    );
    await applySurplusBalanceDelta({
      lockedPayment,
      delta: -totalSurplusUsed,
      transaction,
    });
  }

  return totalSurplusUsed;
};

/** Hoàn trả các khoản tiền dư đã phân bổ vào một PXK khi PXK đó được tính toán lại. */
export const restoreSurplusAllocations = async ({
  surplusAllocations,
  customerId,
  transaction,
}: {
  surplusAllocations: { surplusId?: number | null; amountAllocation: number }[];
  customerId: string;
  transaction: Transaction;
}) => {
  if (surplusAllocations.length === 0) return;

  const restoreBySurplusId = new Map<number, number>();
  let totalRestored = 0;

  for (const alloc of surplusAllocations) {
    if (!alloc.surplusId) continue;
    const amount = round2(Number(alloc.amountAllocation || 0));
    if (amount <= 0) continue;

    restoreBySurplusId.set(
      alloc.surplusId,
      round2((restoreBySurplusId.get(alloc.surplusId) || 0) + amount),
    );
    totalRestored = round2(totalRestored + amount);
  }

  if (restoreBySurplusId.size === 0) return;

  // Khóa CustomerPayment trước khi khóa CustomerSurplus
  const lockedPayment = await lockCustomerPaymentRow({
    customerId,
    createIfMissing: false,
    transaction,
  });

  const surplusRecords = await customerSurplusRepo.getSurplusByIds({
    surplusIds: Array.from(restoreBySurplusId.keys()),
    transaction,
    lock: transaction.LOCK.UPDATE,
  });

  for (const surplus of surplusRecords) {
    const restoreAmount = restoreBySurplusId.get(surplus.surplusId) || 0;
    if (restoreAmount <= 0) continue;

    const nextUsed = Math.max(0, round2(Number(surplus.usedAmount || 0) - restoreAmount));
    const nextRemaining = Math.min(
      round2(Number(surplus.initialAmount || 0)),
      round2(Number(surplus.remainingAmount || 0) + restoreAmount),
    );

    await surplus.update(
      {
        usedAmount: nextUsed,
        remainingAmount: nextRemaining,
        status: nextRemaining >= SURPLUS_EPSILON ? "available" : "exhausted",
      },
      { transaction },
    );
  }

  if (totalRestored > 0) {
    await applySurplusBalanceDelta({
      lockedPayment,
      delta: totalRestored,
      transaction,
    });
  }
};

/**
 * Thu hồi khoản tiền dư gắn với phiếu cọc ORDER_DEPOSIT khi hủy phiếu đã duyệt.
 * Chặn hủy nếu khoản tiền cọc này đã bị sử dụng (dù chỉ 1 phần) vào PXK.
 */
export const revokeApprovedOrderDepositSurplus = async ({
  requestId,
  customerId,
  transaction,
}: {
  requestId: number;
  customerId: string;
  transaction: Transaction;
}) => {
  const lockedPayment = await lockCustomerPaymentRow({
    customerId,
    createIfMissing: false,
    transaction,
  });

  const surplusRecords = await CustomerSurplus.findAll({
    where: { requestId, sourceType: "ORDER_DEPOSIT" },
    transaction,
    lock: transaction.LOCK.UPDATE,
  });
  const surplusIds = surplusRecords.map((s) => s.surplusId);

  const [allocCountByRequest, allocCountBySurplus] = await Promise.all([
    PaymentAllocation.count({ where: { requestId }, transaction }),
    surplusIds.length > 0
      ? PaymentAllocation.count({ where: { surplusId: { [Op.in]: surplusIds } }, transaction })
      : Promise.resolve(0),
  ]);

  const hasUsedSurplus = surplusRecords.some(
    (s) =>
      round2(Number(s.usedAmount || 0)) > 0 ||
      round2(Number(s.remainingAmount || 0)) < round2(Number(s.initialAmount || 0)) ||
      s.status === "exhausted",
  );

  if (allocCountByRequest > 0 || allocCountBySurplus > 0 || hasUsedSurplus) {
    throw AppError.BadRequest(
      "Khoản cọc này đã được sử dụng vào phiếu xuất kho, không thể hủy!",
      "DEPOSIT_ALREADY_ALLOCATED",
    );
  }

  if (surplusIds.length > 0) {
    const surplusFundedRecords = surplusRecords.filter((s) => s.paymentMethod === "surplus");
    const externalFundedRecords = surplusRecords.filter((s) => s.paymentMethod !== "surplus");

    // Khoản cọc trích từ tiền dư -> hoàn về lại tiền dư tự do (không trừ surplusBalance)
    if (surplusFundedRecords.length > 0) {
      const surplusFundedIds = surplusFundedRecords.map((s) => s.surplusId);
      const firstGroupCode = surplusFundedRecords.find((s) => s.orderGroupCode)?.orderGroupCode;
      await CustomerSurplus.update(
        {
          sourceType: "DEBT_DEDUCTION",
          orderGroupCode: null,
          requestId: null,
          paymentMethod: "MANUAL",
          note: `Hoàn tiền dư từ hủy phiếu cọc #${requestId}${firstGroupCode ? ` (đơn ${firstGroupCode})` : ""}`,
        },
        {
          where: { surplusId: { [Op.in]: surplusFundedIds } },
          transaction,
        },
      );
    }

    // Khoản cọc tiền mặt/chuyển khoản -> thu hồi và trừ khỏi surplusBalance như cũ
    if (externalFundedRecords.length > 0) {
      const externalIds = externalFundedRecords.map((s) => s.surplusId);
      const totalToRevoke = round2(
        externalFundedRecords.reduce((sum, s) => sum + Number(s.remainingAmount || 0), 0),
      );
      await CustomerSurplus.destroy({
        where: { surplusId: { [Op.in]: externalIds } },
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

/**
 * Thanh toán công nợ cho các PXK từ tiền dư TỰ DO khả dụng của khách hàng:
 * - Chỉ sử dụng tiền dư tự do (DEBT_DEDUCTION, DIRECT_PAYMENT, EXCEL_IMPORT)
 *   và phần dư cọc ORDER_DEPOSIT của các nhóm đơn ĐÃ HOÀN TẤT (đã trừ phiếu cọc surplus đang pending).
 * - Khi chỉ định outboundSlipCodes: chỉ cấn trừ tối đa đúng tổng nợ của các PXK đã chọn
 *   (nếu không truyền amount thì tự động bốc đủ số tiền cần thanh toán của các PXK đó).
 * - Không tạo ngược lại bản ghi CustomerSurplus mới từ phần dư chưa dùng.
 */
export const payOutboundsFromFreeSurplus = async ({
  customerId,
  amount,
  outboundSlipCodes,
  outbounds,
  transaction,
}: {
  customerId: string;
  amount?: number;
  outboundSlipCodes?: string[];
  outbounds: any[];
  transaction: Transaction;
}) => {
  const normalizedSlipCodes = Array.from(
    new Set((outboundSlipCodes ?? []).map((code) => String(code || "").trim()).filter(Boolean)),
  );

  const hasExplicitAmount = amount !== undefined && amount !== null;
  if (hasExplicitAmount && (!Number.isFinite(amount) || amount <= 0)) {
    throw AppError.BadRequest("Số tiền phải lớn hơn 0", "INVALID_AMOUNT");
  }
  if (!hasExplicitAmount && normalizedSlipCodes.length === 0) {
    throw AppError.BadRequest(
      "Vui lòng nhập số tiền thanh toán hoặc mã phiếu xuất kho",
      "INVALID_AMOUNT",
    );
  }

  // 1. Xác định danh sách PXK mục tiêu
  let targetOutbounds: any[] = [];
  if (normalizedSlipCodes.length > 0) {
    const outboundByCode = new Map<string, any>();
    for (const ob of outbounds) {
      if (ob.outboundSlipCode) {
        outboundByCode.set(String(ob.outboundSlipCode).trim().toUpperCase(), ob);
      }
    }

    for (const slipCode of normalizedSlipCodes) {
      const matched = outboundByCode.get(slipCode.toUpperCase());
      if (!matched) {
        throw AppError.BadRequest(`Không tìm thấy PXK: ${slipCode}`, "OUTBOUND_NOT_FOUND");
      }
      if (round2(Number(matched.remainingAmount || 0)) < SURPLUS_EPSILON) {
        throw AppError.BadRequest(
          `PXK: ${slipCode} đã được thanh toán hết`,
          "OUTBOUND_ALREADY_PAID",
        );
      }
      targetOutbounds.push(matched);
    }
  } else {
    targetOutbounds = outbounds.filter(
      (ob) => round2(Number(ob.remainingAmount || 0)) >= SURPLUS_EPSILON,
    );
    if (targetOutbounds.length === 0) {
      throw AppError.BadRequest(
        "Khách hàng không có phiếu xuất kho nào cần thanh toán",
        "NO_UNPAID_OUTBOUND",
      );
    }
  }

  const targetTotalRemaining = round2(
    targetOutbounds.reduce((sum, ob) => sum + Number(ob.remainingAmount || 0), 0),
  );
  const requestedAmount = hasExplicitAmount ? round2(amount as number) : targetTotalRemaining;
  const amountToAllocate = round2(Math.min(requestedAmount, targetTotalRemaining));

  if (amountToAllocate < SURPLUS_EPSILON) {
    throw AppError.BadRequest(
      "Không có khoản công nợ hợp lệ để thanh toán",
      "NO_UNPAID_OUTBOUND",
    );
  }

  // 2. Khóa CustomerPayment -> CustomerSurplus (giữ đúng thứ tự lock)
  const lockedPayment = await lockCustomerPaymentRow({
    customerId,
    createIfMissing: false,
    transaction,
  });

  const { freeSurpluses, freeSurplusBalance, lockedDepositBalance } =
    await getFreeAvailableSurplusesForCustomer({
      customerId,
      transaction,
      lock: transaction.LOCK.UPDATE,
    });

  const rawPending = await DebtDeductionRequest.sum("amountRequested", {
    where: {
      customerId,
      requestType: "ORDER_DEPOSIT",
      paymentMethod: "surplus",
      status: "pending",
    },
    transaction,
  });
  const pendingSurplusDeposit = round2(Number(rawPending || 0));
  const usableFreeSurplus = Math.max(0, round2(freeSurplusBalance - pendingSurplusDeposit));

  if (usableFreeSurplus < SURPLUS_EPSILON) {
    const lockedHint =
      lockedDepositBalance > 0
        ? ` (hiện còn ${Math.round(lockedDepositBalance).toLocaleString()}đ đang khóa cọc cho đơn chưa hoàn tất)`
        : "";
    throw AppError.BadRequest(
      `Khách hàng không có tiền dư tự do khả dụng để thanh toán${lockedHint}!`,
      "INSUFFICIENT_SURPLUS",
    );
  }

  if (usableFreeSurplus < amountToAllocate) {
    throw AppError.BadRequest(
      `Tiền dư tự do khả dụng (${Math.round(usableFreeSurplus).toLocaleString()}đ) không đủ để thanh toán ${Math.round(amountToAllocate).toLocaleString()}đ!`,
      "INSUFFICIENT_SURPLUS",
    );
  }

  // 3. Phân bổ FIFO từ freeSurpluses vào targetOutbounds (tính toán trong RAM, không query trong vòng lặp)
  let remainingToPay = amountToAllocate;
  let surplusIdx = 0;
  let currentSurplusRem =
    freeSurpluses.length > 0 ? round2(Number(freeSurpluses[0].remainingAmount || 0)) : 0;

  const surplusStateMap = new Map<
    number,
    {
      surplus: CustomerSurplus;
      usedAmount: number;
      remainingAmount: number;
      status: CustomerSurplusStatus;
    }
  >();

  const updatedOutboundData: any[] = [];
  const allocationsToCreate: any[] = [];
  const allocatedAt = new Date();
  let actualAllocated = 0;
  let totalRemovedFromBalance = 0;

  for (const outbound of targetOutbounds) {
    if (remainingToPay < SURPLUS_EPSILON) break;

    const obRemaining = round2(Number(outbound.remainingAmount || 0));
    if (obRemaining < SURPLUS_EPSILON) continue;

    let obNeed = round2(Math.min(obRemaining, remainingToPay));
    let obPaidAdded = 0;

    while (obNeed >= SURPLUS_EPSILON && surplusIdx < freeSurpluses.length) {
      const surplus = freeSurpluses[surplusIdx];
      if (currentSurplusRem < SURPLUS_EPSILON) {
        surplusIdx++;
        currentSurplusRem =
          surplusIdx < freeSurpluses.length
            ? round2(Number(freeSurpluses[surplusIdx].remainingAmount || 0))
            : 0;
        continue;
      }

      const take = round2(Math.min(obNeed, currentSurplusRem));
      if (take <= 0) break;

      const rawNextRem = round2(currentSurplusRem - take);
      const isExhausted = rawNextRem < SURPLUS_EPSILON;
      const nextRem = isExhausted ? 0 : rawNextRem;

      const prevState = surplusStateMap.get(surplus.surplusId);
      const baseUsed = prevState ? prevState.usedAmount : Number(surplus.usedAmount || 0);
      const nextUsed = isExhausted
        ? round2(Number(surplus.initialAmount || 0))
        : round2(baseUsed + take);
      const removedDelta = round2(currentSurplusRem - nextRem);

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
        paymentMethod: "surplus" as PaymentMethodType,
        allocatedAt,
      });

      currentSurplusRem = nextRem;
      obNeed = Math.max(0, round2(obNeed - take));
      obPaidAdded = round2(obPaidAdded + take);
      actualAllocated = round2(actualAllocated + take);
      totalRemovedFromBalance = round2(totalRemovedFromBalance + removedDelta);
      remainingToPay = Math.max(0, round2(remainingToPay - take));

      if (isExhausted) {
        surplusIdx++;
        currentSurplusRem =
          surplusIdx < freeSurpluses.length
            ? round2(Number(freeSurpluses[surplusIdx].remainingAmount || 0))
            : 0;
      }
    }

    if (obPaidAdded > 0) {
      const newPaid = round2(Number(outbound.paidAmount || 0) + obPaidAdded);
      const rawObNextRem = round2(obRemaining - obPaidAdded);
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
    const surplusUpdates = Array.from(surplusStateMap.values()).map(
      ({ surplus, usedAmount, remainingAmount, status }) => {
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
      },
    );

    await CustomerSurplus.bulkCreate(surplusUpdates, {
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
    remainingFreeSurplus: Math.max(0, round2(usableFreeSurplus - totalRemovedFromBalance)),
    updatedOutboundData,
    allocationsToCreate,
  };
};
