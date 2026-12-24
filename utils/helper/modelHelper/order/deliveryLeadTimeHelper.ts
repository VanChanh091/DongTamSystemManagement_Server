import { Op, Transaction } from "sequelize";
import { dayjsUtc, VN_TZ } from "../../../../assets/configs/dayjs/dayjs.config";
import { OrderDeliveryConfirmation } from "../../../../models/order/orderDeliveryConfirmation";
import { systemConfigService } from "../../../../service/admin/systemConfigService";
import {
  DeliveryLeadTimeRule,
  SYSTEM_CONFIG_KEYS,
} from "../../../config/systemConfigRegistry";

export const MS_PER_DAY = 24 * 60 * 60 * 1000;
const CLOCK_SKEW_TOLERANCE_MS = 60 * 1000; // Chống lệch 1 phút giữa client và server

export const countOrderLayers = (fields: Record<string, any>): number => {
  const { day, matE, matB, matC, matA, matE2, songE, songB, songC, songA, songE2 } = fields;
  const allFields = [day, matE, matB, matA, matC, matE2, songE, songB, songC, songA, songE2];
  return allFields.filter((f) => typeof f === "string" && f.trim().length > 0).length;
};

/**
 * Tính tổng thời gian làm việc (ms) từ start -> end, loại trừ hoàn toàn ngày Chủ Nhật (VN_TZ).
 * Đủ 24 giờ làm việc = 1 ngày.
 */
export const calculateWorkingMsExcludingSundays = (start: Date, end: Date): number => {
  const startMs = start.getTime();
  const endMs = end.getTime();
  if (endMs <= startMs) return 0;

  let totalMs = 0;
  let cursor = dayjsUtc(start).tz(VN_TZ).startOf("day");
  const endDay = dayjsUtc(end).tz(VN_TZ).startOf("day");

  while (!cursor.isAfter(endDay)) {
    // 0 = Chủ Nhật -> bỏ qua
    if (cursor.day() !== 0) {
      const dayStartMs = cursor.valueOf();
      const dayEndMs = cursor.add(1, "day").valueOf();
      const overlapStart = Math.max(startMs, dayStartMs);
      const overlapEnd = Math.min(endMs, dayEndMs);
      if (overlapEnd > overlapStart) {
        totalMs += overlapEnd - overlapStart;
      }
    }
    cursor = cursor.add(1, "day");
  }

  return totalMs;
};

/**
 * Parse ngày giao hàng từ request, giữ nguyên giờ phút giây.
 * Nếu chuỗi chỉ có YYYY-MM-DD (tương thích ngược), tự gán giờ phút giây từ fallbackTimeRef theo VN_TZ.
 */
export const parseOrderShippingDate = (value: unknown, fallbackTimeRef: Date): Date => {
  if (value instanceof Date && !Number.isNaN(value.getTime())) return value;
  const raw = String(value ?? "").trim();
  if (!raw) return fallbackTimeRef;

  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    const refVn = dayjsUtc(fallbackTimeRef).tz(VN_TZ);
    return dayjsUtc
      .tz(`${raw} ${refVn.format("HH:mm:ss")}`, "YYYY-MM-DD HH:mm:ss", VN_TZ)
      .toDate();
  }

  const parsed = /(Z|[+-]\d{2}:?\d{2})$/i.test(raw) ? dayjsUtc(raw) : dayjsUtc.tz(raw, VN_TZ);
  return parsed.isValid() ? parsed.toDate() : fallbackTimeRef;
};

export const isRollPaperProduct = (typeProduct?: string | null): boolean =>
  (typeProduct ?? "").trim().toLowerCase() === "giấy quấn cuồn";

export interface DeliveryLeadTimeEvaluation {
  requiresPlanConfirm: boolean;
  isRollPaper: boolean;
  layerCount: number;
  paperDays: number;
  boxDays: number;
  minRequiredDays: number;
}

export const evaluateOrderDeliveryLeadTime = async ({
  orderFields,
  isBox,
  typeProduct,
  baseDate,
  shippingDate,
  transaction,
}: {
  orderFields: Record<string, any>;
  isBox: boolean;
  typeProduct?: string | null;
  baseDate: Date;
  shippingDate: Date;
  transaction?: Transaction;
}): Promise<DeliveryLeadTimeEvaluation> => {
  const isRollPaper = isRollPaperProduct(typeProduct);
  const layerCount = countOrderLayers(orderFields);
  if (!isRollPaper && layerCount <= 0) {
    return {
      requiresPlanConfirm: false,
      isRollPaper: false,
      layerCount: 0,
      paperDays: 0,
      boxDays: 0,
      minRequiredDays: 0,
    };
  }

  const allRules = await systemConfigService.getValue<DeliveryLeadTimeRule[]>(
    SYSTEM_CONFIG_KEYS.ORDER_DELIVERY_LEAD_TIMES,
    transaction,
  );
  const activeRules = allRules.filter((r) => r.isActive);

  const baseRule = isRollPaper
    ? activeRules.find((r) => r.category === "ROLL_PAPER")
    : activeRules.find((r) => r.category === "PAPER" && r.layerCount === layerCount);

  if (!baseRule || baseRule.minDays <= 0) {
    return {
      requiresPlanConfirm: false,
      isRollPaper,
      layerCount,
      paperDays: 0,
      boxDays: 0,
      minRequiredDays: 0,
    };
  }

  const boxRule = isBox ? activeRules.find((r) => r.category === "BOX") : undefined;
  const paperDays = baseRule.minDays;
  const boxDays = isBox ? (boxRule?.minDays ?? 0) : 0;
  const minRequiredDays = paperDays + boxDays;

  const workingMs = calculateWorkingMsExcludingSundays(baseDate, shippingDate);
  const requiresPlanConfirm = workingMs + CLOCK_SKEW_TOLERANCE_MS < minRequiredDays * MS_PER_DAY;

  return {
    requiresPlanConfirm,
    isRollPaper,
    layerCount,
    paperDays,
    boxDays,
    minRequiredDays,
  };
};

/**
 * Truy vấn lô bản ghi xác nhận ngày giao mới nhất cho danh sách orderIds (tránh N+1 query).
 */
export const getLatestDeliveryConfirmationsMap = async (
  orderIds: string[],
  transaction?: Transaction,
): Promise<Map<string, OrderDeliveryConfirmation>> => {
  const map = new Map<string, OrderDeliveryConfirmation>();
  if (!orderIds.length) return map;

  const records = await OrderDeliveryConfirmation.findAll({
    where: { orderId: { [Op.in]: orderIds } },
    order: [["confirmationId", "DESC"]],
    transaction,
  });

  for (const record of records) {
    if (!map.has(record.orderId)) {
      map.set(record.orderId, record);
    }
  }

  return map;
};
