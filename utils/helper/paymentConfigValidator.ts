import { PaymentType } from "../../models/customer/customerPayment";
import { AppError } from "../appError";

export const getManagerCreditLimitThreshold = (): number =>
  Number(process.env.MANAGER_CREDIT_LIMIT_THRESHOLD) || 50_000_000;

export const getManagerMaxPaymentTermDays = (): number =>
  Number(process.env.MANAGER_MAX_PAYMENT_TERM_DAYS) || 3;

export const getMinDepositRate = (): number => {
  const rate = Number(process.env.MIN_DEPOSIT_RATE);
  return Number.isFinite(rate) && rate > 0 && rate <= 1 ? rate : 0.3;
};

export const getManagerMaxOverdueDays = (): number => {
  const raw = process.env.MANAGER_MAX_OVERDUE_DAYS;
  if (raw === undefined || raw.trim() === "") return 5;
  const days = Number(raw);
  return Number.isInteger(days) && days >= 0 ? days : 5;
};

export const getOverdueDebtToleranceAmount = (): number => {
  const raw = process.env.OVERDUE_DEBT_TOLERANCE_AMOUNT;
  if (raw === undefined || raw.trim() === "") return 50_000;
  const amount = Number(raw);
  return Number.isFinite(amount) && amount >= 0 ? amount : 50_000;
};

export interface NormalizedPaymentConfig {
  debtLimit: number;
  paymentType: PaymentType;
  closingDays: number[];
  paymentTermDays: number;
}

const VALID_PAYMENT_TYPES: PaymentType[] = ["daily", "weekly", "monthly", "custom_days"];

/**
 * Chuẩn hóa và validate cấu hình 4 kiểu thanh toán (daily, weekly, monthly, custom_days).
 */
export const validateAndNormalizePaymentConfig = (input: {
  debtLimit: unknown;
  paymentType: unknown;
  closingDays?: unknown;
  paymentTermDays: unknown;
}): NormalizedPaymentConfig => {
  const debtLimit = Number(input.debtLimit ?? 0);
  const paymentTermDays = Number(input.paymentTermDays ?? 0);
  const paymentType = String(input.paymentType ?? "").trim() as PaymentType;
  const rawClosingDays = Array.isArray(input.closingDays) ? input.closingDays.map(Number) : [];

  if (!Number.isFinite(debtLimit) || debtLimit < 0) {
    throw AppError.BadRequest("Hạn mức công nợ không hợp lệ (>= 0)", "INVALID_DEBT_LIMIT");
  }
  if (!Number.isInteger(paymentTermDays) || paymentTermDays < 0) {
    throw AppError.BadRequest("Số ngày công nợ phải là số nguyên >= 0", "INVALID_PAYMENT_TERM");
  }
  if (!VALID_PAYMENT_TYPES.includes(paymentType)) {
    throw AppError.BadRequest("Kiểu thanh toán không hợp lệ", "INVALID_PAYMENT_TYPE");
  }

  switch (paymentType) {
    case "daily":
      // Theo ngày: chốt hằng ngày (closingDays = []), cho phép cấu hình paymentTermDays >= 0
      return {
        debtLimit,
        paymentType,
        closingDays: [],
        paymentTermDays,
      };

    case "weekly": {
      if (
        rawClosingDays.length === 0 ||
        rawClosingDays.some((d) => !Number.isInteger(d) || d < 0 || d > 6)
      ) {
        throw AppError.BadRequest(
          "Kiểu thanh toán theo tuần phải chọn thứ chốt nợ hợp lệ (0: CN, 1..6: T2..T7)",
          "INVALID_CLOSING_DAYS",
        );
      }
      return {
        debtLimit,
        paymentType,
        closingDays: Array.from(new Set(rawClosingDays)),
        paymentTermDays,
      };
    }

    case "monthly": {
      if (
        rawClosingDays.length !== 1 ||
        !Number.isInteger(rawClosingDays[0]) ||
        rawClosingDays[0] < 1 ||
        rawClosingDays[0] > 31
      ) {
        throw AppError.BadRequest(
          "Kiểu thanh toán theo tháng phải chọn đúng 1 ngày chốt trong tháng (1..31)",
          "INVALID_CLOSING_DAYS",
        );
      }
      return {
        debtLimit,
        paymentType,
        closingDays: [rawClosingDays[0]],
        paymentTermDays,
      };
    }

    case "custom_days": {
      if (
        rawClosingDays.length === 0 ||
        rawClosingDays.some((d) => !Number.isInteger(d) || d < 1 || d > 31)
      ) {
        throw AppError.BadRequest(
          "Kiểu thanh toán tùy chỉnh phải có danh sách ngày chốt hợp lệ (1..31)",
          "INVALID_CLOSING_DAYS",
        );
      }
      return {
        debtLimit,
        paymentType,
        closingDays: Array.from(new Set(rawClosingDays)).sort((a, b) => a - b),
        paymentTermDays,
      };
    }
  }
};

export const hasCreditPaymentConfig = (config: {
  debtLimit: number;
  paymentType: PaymentType;
  paymentTermDays: number;
}): boolean =>
  config.debtLimit > 0 || config.paymentTermDays > 0 || config.paymentType !== "daily";

/**
 * Kiểm tra cấu hình thanh toán hiện tại của KH cũ có hợp lệ để duyệt đơn hay không.
 */
export const isCustomerPaymentConfigValid = (payment?: {
  paymentType?: PaymentType | null;
  closingDays?: number[] | null;
  paymentTermDays?: number | null;
}): boolean => {
  if (!payment || !payment.paymentType) return false;
  try {
    validateAndNormalizePaymentConfig({
      debtLimit: 0,
      paymentType: payment.paymentType,
      closingDays: payment.closingDays ?? [],
      paymentTermDays: payment.paymentTermDays ?? 0,
    });
    return true;
  } catch {
    return false;
  }
};
