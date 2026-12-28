import { Transaction } from "sequelize";
import { debtRepository } from "../../../../repository/debt/debtRepository";
import {
  getManagerMaxOverdueDays,
  getMinDepositRate,
  getOverdueDebtToleranceAmount,
  isCustomerPaymentConfigValid,
} from "../../paymentConfigValidator";
import { extractOrderGroupPrefix } from "./orderHelpers";

export interface OrderApprovalEvaluation {
  allowed: boolean;
  code?:
    | "REQUIRE_OTP_CONFIRMATION"
    | "ORDER_DEPOSIT_REQUIRED"
    | "MISSING_PAYMENT_TERM"
    | "CUSTOMER_PAYMENT_OVERDUE"
    | "DEBT_LIMIT_EXCEEDED";
  httpStatus?: 400 | 403;
  message?: string;
  otpReasonSummary: string;
  metrics: {
    orderPrice: number;
    hasCredit: boolean;
    debtLimit: number;
    paymentTermDays: number;
    currentDebt: number;
    pendingOutboundDebt: number;
    debtToCheck: number;
    approvedDeposit: number;
    usableDeposit: number;
    appliedDeposit: number;
    netOrderPrice: number;
    isFullyDeposited: boolean;
    requiredDeposit: number;
    groupTotalPrice: number;
    maxOverdueDays: number;
    totalOverdueAmount: number;
  };
}

// Hàm dùng chung kiểm tra toàn bộ quy tắc duyệt đơn cho cả updateStatusOrder và requestApprovalOTP.
export const evaluateOrderApprovalRules = async ({
  order,
  transaction,
}: {
  order: any;
  transaction?: Transaction;
}): Promise<OrderApprovalEvaluation> => {
  const payment = order.Customer?.payment;
  const hasCredit = Boolean(payment?.hasCredit);
  const debtLimit = Number(payment?.debtLimit || 0);
  const paymentTermDays = Number(payment?.paymentTermDays || 0);
  const orderPrice = Number(order.totalPriceVAT || 0);
  const minDepositRate = getMinDepositRate();
  const depositPercent = Math.round(minDepositRate * 100);
  const maxAllowedOverdueDays = getManagerMaxOverdueDays();
  const overdueToleranceAmount = getOverdueDebtToleranceAmount();

  const metrics = {
    orderPrice,
    hasCredit,
    debtLimit,
    paymentTermDays,
    currentDebt: 0,
    pendingOutboundDebt: 0,
    debtToCheck: orderPrice,
    approvedDeposit: 0,
    usableDeposit: 0,
    appliedDeposit: 0,
    netOrderPrice: orderPrice,
    isFullyDeposited: false,
    requiredDeposit: 0,
    groupTotalPrice: orderPrice,
    maxOverdueDays: 0,
    totalOverdueAmount: 0,
  };

  // Quá hạn thanh toán (áp dụng chung cho cả khách mới và khách cũ)
  const overdueSummary = await debtRepository.getCustomerOverdueSummary(
    order.customerId,
    transaction,
  );
  metrics.maxOverdueDays = overdueSummary.maxOverdueDays;
  metrics.totalOverdueAmount = overdueSummary.totalOverdueAmount;

  if (overdueSummary.hasOverdueDebt) {
    const formattedOverdueAmount = overdueSummary.totalOverdueAmount.toLocaleString("vi-VN", {
      maximumFractionDigits: 2,
    });

    // Ưu tiên 1: Số ngày quá hạn > ngưỡng cho phép -> Chặn QLKD duyệt đơn
    if (overdueSummary.maxOverdueDays > maxAllowedOverdueDays) {
      const amountHint =
        overdueSummary.totalOverdueAmount <= overdueToleranceAmount
          ? ` (còn nợ ${formattedOverdueAmount}đ)`
          : ` (tổng quá hạn ${formattedOverdueAmount}đ)`;

      return {
        allowed: false,
        code: "CUSTOMER_PAYMENT_OVERDUE",
        httpStatus: 400,
        message: `Khách hàng đang có PXK quá hạn thanh toán ${overdueSummary.maxOverdueDays} ngày (> ${maxAllowedOverdueDays} ngày)${amountHint}!`,
        otpReasonSummary: `PXK quá hạn ${overdueSummary.maxOverdueDays} ngày (> ${maxAllowedOverdueDays} ngày, còn nợ ${formattedOverdueAmount}đ)`,
        metrics,
      };
    }

    // Ưu tiên 2: Quá hạn <= ngưỡng ngày nhưng tổng tiền nợ quá hạn > ngưỡng sai số -> Chặn QLKD
    if (overdueSummary.totalOverdueAmount > overdueToleranceAmount) {
      return {
        allowed: false,
        code: "CUSTOMER_PAYMENT_OVERDUE",
        httpStatus: 400,
        message: `Khách hàng đang có công nợ quá hạn ${formattedOverdueAmount}đ (> ${overdueToleranceAmount.toLocaleString("vi-VN")}đ, quá hạn xa nhất ${overdueSummary.maxOverdueDays} ngày), không thể duyệt đơn!`,
        otpReasonSummary: `Công nợ quá hạn ${formattedOverdueAmount}đ (> ${overdueToleranceAmount.toLocaleString("vi-VN")}đ, trễ ${overdueSummary.maxOverdueDays} ngày)`,
        metrics,
      };
    }
  }

  // Đơn giá 0đ -> Bắt buộc OTP
  if (Number(order.totalPrice ?? 0) <= 0 || Number(order.totalPriceVAT ?? 0) <= 0) {
    return {
      allowed: false,
      code: "REQUIRE_OTP_CONFIRMATION",
      httpStatus: 400,
      message: "Đơn hàng có đơn giá 0đ, cần nhập mã OTP để duyệt đơn này!",
      otpReasonSummary: "Đơn hàng có đơn giá 0đ",
      metrics,
    };
  }

  // Khách hàng mới -> Tính cọc theo tổng đơn nhóm
  if (!hasCredit) {
    const groupPrefix = extractOrderGroupPrefix(order.orderId);
    const [groupInfo, approvedDeposit] = await Promise.all([
      debtRepository.getGroupTotalByOrderGroup(groupPrefix, transaction),
      debtRepository.getApprovedDepositByOrderGroup(groupPrefix, transaction),
    ]);

    const groupTotalPrice = groupInfo.totalPriceVAT > 0 ? groupInfo.totalPriceVAT : orderPrice;
    const requiredDeposit = Math.round(groupTotalPrice * minDepositRate);

    metrics.groupTotalPrice = groupTotalPrice;
    metrics.approvedDeposit = approvedDeposit;
    metrics.requiredDeposit = requiredDeposit;

    if (approvedDeposit <= 0 || approvedDeposit < requiredDeposit) {
      return {
        allowed: false,
        code: "ORDER_DEPOSIT_REQUIRED",
        httpStatus: 400,
        message: `Khách hàng mới chưa có công nợ. Cần cọc tiền trước khi duyệt đơn.`,
        otpReasonSummary: `Khách mới chưa đủ cọc ${depositPercent}% đơn ${groupPrefix} (đã cọc ${approvedDeposit.toLocaleString()}đ)`,
        metrics,
      };
    }

    return { allowed: true, otpReasonSummary: "Đủ điều kiện duyệt", metrics };
  }

  // Khách hàng cũ thiếu cấu hình thanh toán
  if (!isCustomerPaymentConfigValid(payment)) {
    return {
      allowed: false,
      code: "MISSING_PAYMENT_TERM",
      httpStatus: 400,
      message: "Khách hàng chưa được cấu hình đầy đủ phương thức & hạn thanh toán!",
      otpReasonSummary: "Thiếu cấu hình kiểu thanh toán / ngày chốt",
      metrics,
    };
  }

  // Trần hạn mức: tính nợ PXK hiện tại + đơn đã duyệt chưa xuất (đã trừ cọc theo nhóm) + phần nợ ròng của đơn đang duyệt
  if (debtLimit > 0) {
    const groupPrefix = extractOrderGroupPrefix(order.orderId);
    const groupKey = `${order.customerId}::${groupPrefix}`;

    const [currentDebt, pendingBreakdown, groupInfo, approvedDeposit, availableDepositMap] =
      await Promise.all([
        debtRepository.getCustomerCurrentDebt(order.customerId, transaction),
        debtRepository.getCustomersPendingOutboundBreakdown([order.customerId], transaction),
        debtRepository.getGroupTotalByOrderGroup(groupPrefix, transaction),
        debtRepository.getApprovedDepositByOrderGroup(groupPrefix, transaction),
        debtRepository.getAvailableOrderDepositsByGroups(
          [{ customerId: order.customerId, groupPrefix }],
          transaction,
        ),
      ]);

    const pendingOutboundDebt = pendingBreakdown.pendingDebtByCustomer.get(order.customerId) ?? 0;
    const groupUnexportedApproved = pendingBreakdown.unexportedByGroup.get(groupKey) ?? 0;
    const remainingGroupDeposit = availableDepositMap.get(groupKey) ?? 0;

    const groupTotalPrice = groupInfo.totalPriceVAT > 0 ? groupInfo.totalPriceVAT : orderPrice;
    const requiredDeposit = Math.round(groupTotalPrice * minDepositRate);
    const hasEnoughMinDeposit = approvedDeposit > 0 && approvedDeposit >= requiredDeposit;

    const usableDeposit = Math.max(0, Math.round(remainingGroupDeposit - groupUnexportedApproved));
    const appliedDeposit = hasEnoughMinDeposit ? Math.min(orderPrice, usableDeposit) : 0;
    const netOrderPrice = Math.max(0, Math.round(orderPrice - appliedDeposit));
    const isFullyDeposited = hasEnoughMinDeposit && orderPrice > 0 && usableDeposit >= orderPrice;
    const debtToCheck = Math.round(currentDebt + pendingOutboundDebt + netOrderPrice);

    metrics.currentDebt = currentDebt;
    metrics.pendingOutboundDebt = pendingOutboundDebt;
    metrics.groupTotalPrice = groupTotalPrice;
    metrics.requiredDeposit = requiredDeposit;
    metrics.approvedDeposit = approvedDeposit;
    metrics.usableDeposit = usableDeposit;
    metrics.appliedDeposit = appliedDeposit;
    metrics.netOrderPrice = netOrderPrice;
    metrics.isFullyDeposited = isFullyDeposited;
    metrics.debtToCheck = debtToCheck;

    // Đơn đã cọc đủ 100% (và đạt >= 30% tổng nhóm đơn) -> cho phép duyệt riêng đơn này kể cả khi đang vượt sẵn hạn mức
    if (isFullyDeposited) {
      return {
        allowed: true,
        otpReasonSummary: "Đơn hàng đã cọc đủ 100%",
        metrics,
      };
    }

    if (debtToCheck > debtLimit) {
      const depositHint =
        appliedDeposit > 0
          ? ` (đã trừ cọc ${appliedDeposit.toLocaleString()}đ)`
          : approvedDeposit > 0 && !hasEnoughMinDeposit
            ? ` (cọc ${approvedDeposit.toLocaleString()}đ chưa đạt tối thiểu ${depositPercent}%: ${requiredDeposit.toLocaleString()}đ)`
            : "";

      return {
        allowed: false,
        code: "DEBT_LIMIT_EXCEEDED",
        httpStatus: 400,
        message: "Khách hàng vượt quá hạn mức công nợ cho phép!",
        otpReasonSummary: `Vượt hạn mức công nợ (${debtToCheck.toLocaleString()}đ / ${debtLimit.toLocaleString()}đ)${depositHint}`,
        metrics,
      };
    }
  }

  return { allowed: true, otpReasonSummary: "Đủ điều kiện duyệt", metrics };
};
