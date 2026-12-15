import { Op, Transaction } from "sequelize";
import { CustomerPayment } from "../../../models/customer/customerPayment";
import { round2 } from "../core_debt_helper";
import { CustomerSurplus, SurplusSourceType } from "../../../models/customer/customerSurplus";
import { OutboundHistory } from "../../../models/warehouse/outbound/outboundHistory";
import { customerSurplusRepo } from "../../../repository/debt/customerSurplusRepository";
import {
  PaymentAllocation,
  PaymentMethodType,
} from "../../../models/warehouse/payment/paymentAllocation";
import { paymentAllocationRepository } from "../../../repository/debt/paymentAllocationRepository";
import { Order } from "../../../models/order/order";
import { DebtDeductionRequest } from "../../../models/debt/debtDeductionRequest";
import { extractOrderGroupPrefix } from "./order/orderHelpers";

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

/** Tự động cấn trừ tiền dư (FIFO) vào PXK mới hoặc PXK đang cập nhật. */
export const applyCustomerSurplusToOutbound = async ({
  outbound,
  customerId,
  transaction,
  preservedAllocatedAtMap,
}: {
  outbound: OutboundHistory;
  customerId: string;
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
  const allocationsToCreate: any[] = [];

  for (const surplus of availableSurpluses) {
    if (outboundRemaining < SURPLUS_EPSILON) break;

    const currentRemaining = round2(Number(surplus.remainingAmount || 0));
    if (currentRemaining < SURPLUS_EPSILON) continue;

    const applyAmount = round2(Math.min(currentRemaining, outboundRemaining));
    if (applyAmount <= 0) continue;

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

    outboundPaid = round2(outboundPaid + applyAmount);
    outboundRemaining = Math.max(0, round2(outboundRemaining - applyAmount));
    totalSurplusUsed = round2(totalSurplusUsed + applyAmount);

    allocationsToCreate.push({
      outboundId: outbound.outboundId,
      requestId: surplus.requestId ?? undefined,
      surplusId: surplus.surplusId,
      customerId,
      amountAllocation: applyAmount,
      paymentMethod: (surplus.paymentMethod || "MANUAL") as PaymentMethodType,
      allocatedAt: preservedAllocatedAtMap?.get(surplus.surplusId) ?? new Date(),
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
 * Chuyển phần tiền cọc ORDER_DEPOSIT còn thừa của nhóm đơn sang tiền dư khách hàng.
 * - Tự động gọi lúc hoàn thành đơn (force = false): chỉ xả khi tất cả đơn trong nhóm đã kết thúc.
 * - Kế toán/Sale bấm giải phóng thủ công (force = true): giải phóng đúng các phiếu được chỉ định (hoặc theo groupCodes).
 */
export const releaseOrderDepositSurplusForGroups = async ({
  orderIds = [],
  groupCodes = [],
  requestIds,
  force = false,
  transaction,
}: {
  orderIds?: string[];
  groupCodes?: string[];
  requestIds?: number[];
  force?: boolean;
  transaction: Transaction;
}) => {
  const uniquePrefixes = [
    ...new Set(
      [
        ...orderIds.map((id) => extractOrderGroupPrefix(id)),
        ...groupCodes.map((code) => extractOrderGroupPrefix(code)),
      ].filter(Boolean),
    ),
  ];
  if (uniquePrefixes.length === 0 && (!requestIds || requestIds.length === 0)) return [];

  const whereClause: any = {
    requestType: "ORDER_DEPOSIT",
    status: "approved",
  };
  if (requestIds && requestIds.length > 0) {
    whereClause.requestId = { [Op.in]: requestIds };
  } else {
    whereClause.orderGroupCode = { [Op.in]: uniquePrefixes };
  }

  const approvedDeposits = await DebtDeductionRequest.findAll({
    where: whereClause,
    transaction,
    lock: transaction.LOCK.UPDATE,
  });
  if (approvedDeposits.length === 0) return [];

  const depositGroupCodes = [
    ...new Set(approvedDeposits.map((d) => d.orderGroupCode).filter(Boolean) as string[]),
  ];
  const depositGroupCodeSet = new Set(depositGroupCodes);

  let targetDeposits = approvedDeposits;

  if (!force) {
    // Khóa các dòng Order của nhóm để tránh race condition dưới REPEATABLE READ
    const groupOrders = await Order.findAll({
      where: {
        [Op.or]: depositGroupCodes.map((prefix) => ({ orderId: { [Op.like]: `${prefix}%` } })),
      },
      attributes: ["orderId", "status"],
      raw: true,
      transaction,
      lock: transaction.LOCK.UPDATE,
    });

    const activeGroupSet = new Set<string>();
    for (const order of groupOrders as any[]) {
      const prefix = extractOrderGroupPrefix(order.orderId);
      // Khớp chính xác prefix để tránh LIKE '100/26/11/D%' dính nhầm '100/26/11/DB'
      if (
        prefix &&
        depositGroupCodeSet.has(prefix) &&
        !TERMINAL_ORDER_STATUSES.includes(order.status)
      ) {
        activeGroupSet.add(prefix);
      }
    }

    targetDeposits = approvedDeposits.filter(
      (d) => d.orderGroupCode && !activeGroupSet.has(d.orderGroupCode),
    );
  }

  if (targetDeposits.length === 0) return [];

  const depositIds = targetDeposits.map((d) => d.requestId);
  const [allocations, releasedMap] = await Promise.all([
    paymentAllocationRepository.getPaymentAllocationById({ requestIds: depositIds, transaction }),
    customerSurplusRepo.sumReleasedByRequestIds({ requestIds: depositIds, transaction }),
  ]);

  const allocatedMap = new Map<number, number>();
  for (const row of allocations as any[]) {
    allocatedMap.set(Number(row.requestId), Number(row.totalAllocated || 0));
  }

  const createdSurpluses = [];
  for (const deposit of targetDeposits) {
    const alreadyAllocated = allocatedMap.get(deposit.requestId) || 0;
    const alreadyReleased = releasedMap.get(deposit.requestId) || 0;
    const remainingDeposit = round2(
      Number(deposit.amountRequested || 0) - alreadyAllocated - alreadyReleased,
    );

    if (remainingDeposit >= SURPLUS_EPSILON) {
      const saved = await saveCustomerSurplus({
        customerId: deposit.customerId,
        amount: remainingDeposit,
        sourceType: "ORDER_DEPOSIT",
        requestId: deposit.requestId,
        orderGroupCode: deposit.orderGroupCode,
        paymentMethod: deposit.paymentMethod || "MANUAL",
        note: `Tiền cọc dư từ nhóm đơn ${deposit.orderGroupCode}`,
        transaction,
      });
      if (saved) createdSurpluses.push(saved);
    }
  }

  return createdSurpluses;
};
