"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.getLatestDeliveryConfirmationsMap = exports.evaluateOrderDeliveryLeadTime = exports.isRollPaperProduct = exports.parseOrderShippingDate = exports.calculateWorkingMsExcludingSundays = exports.countOrderLayers = exports.MS_PER_DAY = void 0;
const sequelize_1 = require("sequelize");
const dayjs_config_1 = require("../../../../assets/configs/dayjs/dayjs.config");
const orderDeliveryConfirmation_1 = require("../../../../models/order/orderDeliveryConfirmation");
const systemConfigService_1 = require("../../../../service/admin/systemConfigService");
const systemConfigRegistry_1 = require("../../../config/systemConfigRegistry");
exports.MS_PER_DAY = 24 * 60 * 60 * 1000;
const CLOCK_SKEW_TOLERANCE_MS = 60 * 1000; // Chống lệch 1 phút giữa client và server
const countOrderLayers = (fields) => {
    const { day, matE, matB, matC, matA, matE2, songE, songB, songC, songA, songE2 } = fields;
    const allFields = [day, matE, matB, matA, matC, matE2, songE, songB, songC, songA, songE2];
    return allFields.filter((f) => typeof f === "string" && f.trim().length > 0).length;
};
exports.countOrderLayers = countOrderLayers;
/**
 * Tính tổng thời gian làm việc (ms) từ start -> end, loại trừ hoàn toàn ngày Chủ Nhật (VN_TZ).
 * Đủ 24 giờ làm việc = 1 ngày.
 */
const calculateWorkingMsExcludingSundays = (start, end) => {
    const startMs = start.getTime();
    const endMs = end.getTime();
    if (endMs <= startMs)
        return 0;
    let totalMs = 0;
    let cursor = (0, dayjs_config_1.dayjsUtc)(start).tz(dayjs_config_1.VN_TZ).startOf("day");
    const endDay = (0, dayjs_config_1.dayjsUtc)(end).tz(dayjs_config_1.VN_TZ).startOf("day");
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
exports.calculateWorkingMsExcludingSundays = calculateWorkingMsExcludingSundays;
/**
 * Parse ngày giao hàng từ request, giữ nguyên giờ phút giây.
 * Nếu chuỗi chỉ có YYYY-MM-DD (tương thích ngược), tự gán giờ phút giây từ fallbackTimeRef theo VN_TZ.
 */
const parseOrderShippingDate = (value, fallbackTimeRef) => {
    if (value instanceof Date && !Number.isNaN(value.getTime()))
        return value;
    const raw = String(value ?? "").trim();
    if (!raw)
        return fallbackTimeRef;
    if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
        const refVn = (0, dayjs_config_1.dayjsUtc)(fallbackTimeRef).tz(dayjs_config_1.VN_TZ);
        return dayjs_config_1.dayjsUtc
            .tz(`${raw} ${refVn.format("HH:mm:ss")}`, "YYYY-MM-DD HH:mm:ss", dayjs_config_1.VN_TZ)
            .toDate();
    }
    const parsed = /(Z|[+-]\d{2}:?\d{2})$/i.test(raw) ? (0, dayjs_config_1.dayjsUtc)(raw) : dayjs_config_1.dayjsUtc.tz(raw, dayjs_config_1.VN_TZ);
    return parsed.isValid() ? parsed.toDate() : fallbackTimeRef;
};
exports.parseOrderShippingDate = parseOrderShippingDate;
const isRollPaperProduct = (typeProduct) => (typeProduct ?? "").trim().toLowerCase() === "giấy quấn cuồn";
exports.isRollPaperProduct = isRollPaperProduct;
const evaluateOrderDeliveryLeadTime = async ({ orderFields, isBox, typeProduct, baseDate, shippingDate, transaction, }) => {
    const isRollPaper = (0, exports.isRollPaperProduct)(typeProduct);
    const layerCount = (0, exports.countOrderLayers)(orderFields);
    if (!isRollPaper && layerCount <= 0) {
        return {
            requiresPlanConfirm: false,
            isRollPaper: false,
            layerCount: 0,
            paperDays: 0,
            boxDays: 0,
            minRequiredDays: 0,
            workingDays: 0,
        };
    }
    const allRules = await systemConfigService_1.systemConfigService.getValue(systemConfigRegistry_1.SYSTEM_CONFIG_KEYS.ORDER_DELIVERY_LEAD_TIMES, transaction);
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
            workingDays: 0,
        };
    }
    const boxRule = isBox ? activeRules.find((r) => r.category === "BOX") : undefined;
    const paperDays = baseRule.minDays;
    const boxDays = isBox ? (boxRule?.minDays ?? 0) : 0;
    const minRequiredDays = paperDays + boxDays;
    const workingMs = (0, exports.calculateWorkingMsExcludingSundays)(baseDate, shippingDate);
    const workingDays = Number((workingMs / exports.MS_PER_DAY).toFixed(2));
    const requiresPlanConfirm = workingMs + CLOCK_SKEW_TOLERANCE_MS < minRequiredDays * exports.MS_PER_DAY;
    return {
        requiresPlanConfirm,
        isRollPaper,
        layerCount,
        paperDays,
        boxDays,
        minRequiredDays,
        workingDays,
    };
};
exports.evaluateOrderDeliveryLeadTime = evaluateOrderDeliveryLeadTime;
/**
 * Truy vấn lô bản ghi xác nhận ngày giao mới nhất cho danh sách orderIds (tránh N+1 query).
 */
const getLatestDeliveryConfirmationsMap = async (orderIds, transaction) => {
    const map = new Map();
    if (!orderIds.length)
        return map;
    const records = await orderDeliveryConfirmation_1.OrderDeliveryConfirmation.findAll({
        where: { orderId: { [sequelize_1.Op.in]: orderIds } },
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
exports.getLatestDeliveryConfirmationsMap = getLatestDeliveryConfirmationsMap;
//# sourceMappingURL=deliveryLeadTimeHelper.js.map