import { Transaction } from "sequelize";
import { debtRepository } from "../../../repository/debt/debtRepository";
import {
  getManagerCreditLimitThreshold,
  isCustomerPaymentConfigValid,
} from "../paymentConfigValidator";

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
    debtToCheck: number;
    approvedDeposit: number;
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

  const metrics = {
    orderPrice,
    hasCredit,
    debtLimit,
    paymentTermDays,
    currentDebt: 0,
    debtToCheck: orderPrice,
    approvedDeposit: 0,
  };

  // 1. Đơn giá 0đ -> Bắt buộc OTP
  if (Number(order.price ?? 0) <= 0) {
    return {
      allowed: false,
      code: "REQUIRE_OTP_CONFIRMATION",
      httpStatus: 400,
      message: "Đơn hàng có đơn giá 0đ, cần nhập mã OTP để duyệt đơn này!",
      otpReasonSummary: "Đơn hàng có đơn giá 0đ",
      metrics,
    };
  }

  // 2. CASE 4c: Khách hàng mới (hasCredit == false) -> Có cọc > 0đ + còn lại <= managerLimit
  if (!hasCredit) {
    const approvedDeposit = await debtRepository.getApprovedDepositByOrderId(
      order.orderId,
      transaction,
    );
    metrics.approvedDeposit = approvedDeposit;

    if (approvedDeposit <= 0) {
      return {
        allowed: false,
        code: "ORDER_DEPOSIT_REQUIRED",
        httpStatus: 400,
        message: "Khách hàng mới chưa có công nợ. Cần duyệt tiền cọc trước khi duyệt đơn!",
        otpReasonSummary: "Khách mới chưa có tiền cọc được duyệt",
        metrics,
      };
    }

    const remainingOrderAmount = Math.max(0, orderPrice - approvedDeposit);
    if (remainingOrderAmount > managerLimit) {
      const formattedLimit = `${managerLimit.toLocaleString()}đ`;
      return {
        allowed: false,
        code: "EXCEED_MANAGER_APPROVAL_LIMIT",
        httpStatus: 403,
        message: `Số tiền còn lại của đơn vượt quá quyền hạn duyệt đơn (> ${formattedLimit}). Vui lòng gửi lên Admin duyệt hoặc nhập OTP!`,
        otpReasonSummary: `Vượt quá quyền hạn duyệt (KH mới, còn phải thu ${remainingOrderAmount.toLocaleString()}đ > ${formattedLimit})`,
        metrics,
      };
    }

    return { allowed: true, otpReasonSummary: "Đủ điều kiện duyệt", metrics };
  }

  // 3. CASE 4a & 4b: Khách hàng cũ (hasCredit == true)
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

  // Rule 1 Hướng B: paymentTermDays <= 3 VÀ (debtLimit > 0 ? debtLimit : orderPrice) <= managerLimit
  const amountToCheck = debtLimit > 0 ? debtLimit : orderPrice;
  if (paymentTermDays > 3 || amountToCheck > managerLimit) {
    const formattedLimit = `${managerLimit.toLocaleString()}đ`;
    const reasons: string[] = [];
    if (paymentTermDays > 3) reasons.push(`hạn thanh toán ${paymentTermDays} ngày > 3 ngày`);
    if (amountToCheck > managerLimit) {
      reasons.push(
        debtLimit > 0
          ? `hạn mức ${debtLimit.toLocaleString()}đ > ${formattedLimit}`
          : `giá trị đơn ${orderPrice.toLocaleString()}đ > ${formattedLimit}`,
      );
    }

    return {
      allowed: false,
      code: "EXCEED_MANAGER_APPROVAL_LIMIT",
      httpStatus: 403,
      message: `Đơn hàng vượt quá quyền hạn duyệt đơn (${reasons.join(", ")}). Vui lòng gửi lên Admin duyệt hoặc nhập OTP!`,
      otpReasonSummary: `Vượt quá quyền hạn duyệt đơn (${reasons.join(", ")})`,
      metrics,
    };
  }

  // Rule 4a & 4b: Quá hạn thanh toán (dueDate < 00:00 hôm nay giờ VN)
  const isOverdue = await debtRepository.hasOverdueOutbound(order.customerId, transaction);
  if (isOverdue) {
    return {
      allowed: false,
      code: "CUSTOMER_PAYMENT_OVERDUE",
      httpStatus: 400,
      message: "Khách hàng có đơn hàng đã quá hạn thanh toán chưa tất toán. Không thể duyệt đơn!",
      otpReasonSummary: "Khách hàng có công nợ quá hạn thanh toán chưa tất toán",
      metrics,
    };
  }

  // Rule 4b: Trần hạn mức (chỉ check khi debtLimit > 0)
  if (debtLimit > 0) {
    const currentDebt = await debtRepository.getCustomerCurrentDebt(order.customerId, transaction);
    const debtToCheck = currentDebt + orderPrice;
    metrics.currentDebt = currentDebt;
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

  return { allowed: true, otpReasonSummary: "Đủ điều kiện duyệt", metrics };
};
