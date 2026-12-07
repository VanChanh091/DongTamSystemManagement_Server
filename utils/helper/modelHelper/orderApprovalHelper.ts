import { Transaction } from "sequelize";
import { debtRepository } from "../../../repository/debt/debtRepository";
import {
  getManagerCreditLimitThreshold,
  getManagerMaxPaymentTermDays,
  getMinDepositRate,
  isCustomerPaymentConfigValid,
} from "../paymentConfigValidator";
import { extractOrderGroupPrefix } from "./orderHelpers";

export interface OrderApprovalEvaluation {
  allowed: boolean;
  code?:
    | "REQUIRE_OTP_CONFIRMATION"
    | "ORDER_DEPOSIT_REQUIRED"
    | "EXCEED_MANAGER_APPROVAL_LIMIT"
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
    requiredDeposit: number;
    groupTotalPrice: number;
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
  const managerLimit = getManagerCreditLimitThreshold();
  const maxTermDays = getManagerMaxPaymentTermDays();
  const minDepositRate = getMinDepositRate();
  const depositPercent = Math.round(minDepositRate * 100);

  const metrics = {
    orderPrice,
    hasCredit,
    debtLimit,
    paymentTermDays,
    currentDebt: 0,
    pendingOutboundDebt: 0,
    debtToCheck: orderPrice,
    approvedDeposit: 0,
    requiredDeposit: 0,
    groupTotalPrice: orderPrice,
  };

  // Quá hạn thanh toán (áp dụng chung cho cả khách mới và khách cũ)
  const isOverdue = await debtRepository.hasOverdueOutbound(order.customerId, transaction);
  if (isOverdue) {
    return {
      allowed: false,
      code: "CUSTOMER_PAYMENT_OVERDUE",
      httpStatus: 400,
      message: "Khách hàng đang có công nợ quá hạn thanh toán, không thể duyệt đơn!",
      otpReasonSummary: "Khách hàng có công nợ quá hạn thanh toán",
      metrics,
    };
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

  // Trần hạn mức: tính cả nợ PXK hiện tại + các đơn đã duyệt nhưng chưa xuất kho + đơn đang duyệt
  if (debtLimit > 0) {
    const [currentDebt, pendingOutboundDebt] = await Promise.all([
      debtRepository.getCustomerCurrentDebt(order.customerId, transaction),
      debtRepository.getCustomerPendingOutboundDebt(order.customerId, transaction),
    ]);
    const debtToCheck = Math.round(currentDebt + pendingOutboundDebt + orderPrice);
    metrics.currentDebt = currentDebt;
    metrics.pendingOutboundDebt = pendingOutboundDebt;
    metrics.debtToCheck = debtToCheck;

    if (debtToCheck > debtLimit) {
      return {
        allowed: false,
        code: "DEBT_LIMIT_EXCEEDED",
        httpStatus: 400,
        message: "Khách hàng vượt quá hạn mức công nợ cho phép!",
        otpReasonSummary: `Vượt hạn mức công nợ (${debtToCheck.toLocaleString()}đ / ${debtLimit.toLocaleString()}đ)`,
        metrics,
      };
    }
  }

  // Quyền hạn QLKD: paymentTermDays <= maxTermDays VÀ (debtLimit > 0 ? debtLimit : orderPrice) <= managerLimit
  const amountToCheck = debtLimit > 0 ? debtLimit : orderPrice;
  if (paymentTermDays > maxTermDays || amountToCheck > managerLimit) {
    return {
      allowed: false,
      code: "EXCEED_MANAGER_APPROVAL_LIMIT",
      httpStatus: 403,
      message: `Đơn hàng vượt quá quyền hạn duyệt đơn. Vui lòng gửi lên Admin duyệt hoặc xin công nợ mới!`,
      otpReasonSummary: `Vượt quá quyền hạn duyệt đơn`,
      metrics,
    };
  }

  return { allowed: true, otpReasonSummary: "Đủ điều kiện duyệt", metrics };
};
