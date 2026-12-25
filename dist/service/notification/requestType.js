"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.REQUEST_CONFIG = exports.RequestAction = exports.RequestType = exports.normalizeDeliveryDate = void 0;
const dayjs_config_1 = require("../../assets/configs/dayjs/dayjs.config");
/**
 * Chuẩn hóa ngày giao hàng về chuỗi "YYYY-MM-DD" theo múi giờ VN (VN_TZ) bằng dayjsUtc.
 * - Chuỗi có offset/Z (vd "...Z"): parse UTC/offset rồi đổi sang VN_TZ.
 * - Chuỗi không có offset (vd "YYYY-MM-DD" hoặc "YYYY-MM-DDTHH:mm:ss.000"): parse trực tiếp theo VN_TZ.
 */
const normalizeDeliveryDate = (value) => {
    if (!value)
        return null;
    const raw = String(value).trim();
    if (!raw)
        return null;
    const hasTimezone = /(Z|[+-]\d{2}:?\d{2})$/i.test(raw);
    const parsed = hasTimezone ? (0, dayjs_config_1.dayjsUtc)(raw).tz(dayjs_config_1.VN_TZ) : dayjs_config_1.dayjsUtc.tz(raw, dayjs_config_1.VN_TZ);
    return parsed.isValid() ? parsed.format("YYYY-MM-DD") : null;
};
exports.normalizeDeliveryDate = normalizeDeliveryDate;
var RequestType;
(function (RequestType) {
    // order
    RequestType["ORDER_CHANGE_DATE"] = "ORDER_CHANGE_DATE";
    RequestType["ORDER_CANCEL"] = "ORDER_CANCEL";
    RequestType["ORDER_REJECT"] = "ORDER_REJECT";
    RequestType["ORDER_CONFIRM"] = "ORDER_CONFIRM";
    RequestType["ORDER_UPDATE"] = "ORDER_UPDATE";
    // inspection
    RequestType["INSPECTION_REQUEST"] = "INSPECTION_REQUEST";
    RequestType["INSPECTION_REMIND"] = "INSPECTION_REMIND";
    // debt deduction
    RequestType["DEBT_DEDUCTION_REQUEST"] = "DEBT_DEDUCTION_REQUEST";
    RequestType["DEBT_DEDUCTION_RESUBMITTED"] = "DEBT_DEDUCTION_RESUBMITTED";
    RequestType["DEBT_DEDUCTION_REJECTED"] = "DEBT_DEDUCTION_REJECTED";
    RequestType["DEBT_DEDUCTION_APPROVED"] = "DEBT_DEDUCTION_APPROVED";
    // order deposit
    RequestType["ORDER_DEPOSIT_REQUEST"] = "ORDER_DEPOSIT_REQUEST";
    RequestType["ORDER_DEPOSIT_APPROVED"] = "ORDER_DEPOSIT_APPROVED";
    RequestType["ORDER_DEPOSIT_REJECTED"] = "ORDER_DEPOSIT_REJECTED";
    RequestType["ORDER_DEPOSIT_CANCELLED"] = "ORDER_DEPOSIT_CANCELLED";
    // customer credit request
    RequestType["CREDIT_LIMIT_REQUEST"] = "CREDIT_LIMIT_REQUEST";
    RequestType["CREDIT_LIMIT_RESUBMITTED"] = "CREDIT_LIMIT_RESUBMITTED";
    RequestType["CREDIT_LIMIT_ESCALATED"] = "CREDIT_LIMIT_ESCALATED";
    RequestType["CREDIT_LIMIT_APPROVED"] = "CREDIT_LIMIT_APPROVED";
    RequestType["CREDIT_LIMIT_REJECTED"] = "CREDIT_LIMIT_REJECTED";
    // order escalation
    RequestType["ORDER_ESCALATE_ADMIN"] = "ORDER_ESCALATE_ADMIN";
    // order delivery date confirmation by planning
    RequestType["ORDER_DELIVERY_CONFIRM_REQUEST"] = "ORDER_DELIVERY_CONFIRM_REQUEST";
    RequestType["ORDER_DELIVERY_CONFIRM_APPROVED"] = "ORDER_DELIVERY_CONFIRM_APPROVED";
    RequestType["ORDER_DELIVERY_CONFIRM_REJECTED"] = "ORDER_DELIVERY_CONFIRM_REJECTED";
})(RequestType || (exports.RequestType = RequestType = {}));
var RequestAction;
(function (RequestAction) {
    RequestAction["REQUEST"] = "REQUEST";
    RequestAction["REJECTED"] = "REJECTED";
    RequestAction["RESPONSE"] = "RESPONSE";
    RequestAction["REMIND"] = "REMIND";
})(RequestAction || (exports.RequestAction = RequestAction = {}));
exports.REQUEST_CONFIG = {
    //order
    [RequestType.ORDER_CHANGE_DATE]: {
        titleCreate: () => "Yêu cầu thay đổi ngày giao hàng",
        titleApproved: "Đã nhận thông báo thay đổi",
        titleRejected: "Từ chối thay đổi ngày giao hàng",
    },
    [RequestType.ORDER_CANCEL]: {
        titleCreate: () => "Yêu cầu hủy sản xuất đơn hàng",
        titleApproved: "Chấp nhận hủy sản xuất đơn hàng",
        titleRejected: "Từ chối hủy sản xuất đơn hàng",
    },
    [RequestType.ORDER_REJECT]: {
        titleCreate: () => "Có đơn hàng bị từ chối",
        titleApproved: "Đã nhận thông báo thay đổi",
        titleRejected: "Từ chối đơn hàng bị từ chối",
    },
    [RequestType.ORDER_CONFIRM]: {
        titleCreate: () => "Xác nhận đơn hàng",
        titleApproved: "Xác nhận",
        titleRejected: "Từ chối",
    },
    //inspection
    [RequestType.INSPECTION_REQUEST]: {
        titleCreate: (orderId) => `Có yêu cầu kiểm tra mới từ cho đơn hàng ${orderId}`,
        titleApproved: "Đã nhận thông báo kiểm tra",
        titleRejected: "Từ chối yêu cầu kiểm tra",
    },
    [RequestType.INSPECTION_REMIND]: {
        titleCreate: (payload) => `[Nhắc nhở] Kế hoạch ${payload?.planningId || ""} tại ${payload?.machine || "máy"} sắp hết thời gian tiếp nhận!`,
        titleApproved: "Đã xem",
        titleRejected: "Bỏ qua",
    },
    //debt deduction
    [RequestType.DEBT_DEDUCTION_REQUEST]: {
        titleCreate: () => "Yêu cầu cấn trừ công nợ",
        titleApproved: "Yêu cầu cấn trừ công nợ đã được duyệt",
        titleRejected: "Yêu cầu cấn trừ công nợ đã bị từ chối",
    },
    [RequestType.DEBT_DEDUCTION_RESUBMITTED]: {
        titleCreate: () => "Yêu cầu cấn trừ công nợ đã được gửi lại",
        titleApproved: "Yêu cầu cấn trừ công nợ đã được duyệt",
        titleRejected: "Yêu cầu cấn trừ công nợ đã bị từ chối",
    },
    //order deposit
    [RequestType.ORDER_DEPOSIT_REQUEST]: {
        titleCreate: (orderId) => orderId ? `Yêu cầu xác nhận cọc đơn hàng ${orderId}` : "Yêu cầu xác nhận cọc đơn hàng",
        titleApproved: "Yêu cầu cọc tiền đơn hàng đã được duyệt",
        titleRejected: "Yêu cầu cọc tiền đơn hàng đã bị từ chối",
    },
    //customer credit request
    [RequestType.CREDIT_LIMIT_REQUEST]: {
        titleCreate: (customerName) => customerName
            ? `Đề xuất duyệt công nợ khách hàng ${customerName}`
            : "Đề xuất duyệt công nợ khách hàng",
        titleApproved: "Đề xuất duyệt công nợ khách hàng đã được duyệt",
        titleRejected: "Đề xuất duyệt công nợ khách hàng đã bị từ chối",
    },
    [RequestType.CREDIT_LIMIT_RESUBMITTED]: {
        titleCreate: (customerName) => customerName
            ? `Gửi lại đề xuất duyệt công nợ khách hàng ${customerName}`
            : "Gửi lại đề xuất duyệt công nợ khách hàng",
        titleApproved: "Đề xuất duyệt công nợ khách hàng đã được duyệt",
        titleRejected: "Đề xuất duyệt công nợ khách hàng đã bị từ chối",
    },
    [RequestType.CREDIT_LIMIT_ESCALATED]: {
        titleCreate: (customerName) => customerName
            ? `QL Kinh doanh chuyển tiếp Admin duyệt hạn mức: ${customerName}`
            : "QL Kinh doanh chuyển tiếp Admin duyệt hạn mức",
        titleApproved: "Đề xuất duyệt công nợ khách hàng đã được duyệt",
        titleRejected: "Đề xuất duyệt công nợ khách hàng đã bị từ chối",
    },
    //order escalation
    [RequestType.ORDER_ESCALATE_ADMIN]: {
        titleCreate: (orderId) => orderId ? `Trình duyệt đơn hàng ${orderId}` : "Có đơn hàng mới trình duyệt",
        titleApproved: "Đơn hàng đã được duyệt",
        titleRejected: "Đơn hàng bị từ chối",
    },
    //order delivery date confirmation by planning
    [RequestType.ORDER_DELIVERY_CONFIRM_REQUEST]: {
        titleCreate: (orderId) => orderId
            ? `Đơn hàng ${orderId} cần được xác nhận ngày giao gấp`
            : "Có đơn hàng cần được xác nhận ngày giao gấp",
        titleApproved: "Kế hoạch đã xác nhận ngày giao hàng",
        titleRejected: "Kế hoạch từ chối ngày giao hàng",
    },
    [RequestType.ORDER_DELIVERY_CONFIRM_APPROVED]: {
        titleCreate: (orderId) => orderId
            ? `Kế hoạch đã xác nhận ngày giao cho đơn ${orderId}`
            : "Kế hoạch đã xác nhận ngày giao hàng",
        titleApproved: "Đã xem",
        titleRejected: "Đã xem",
    },
    [RequestType.ORDER_DELIVERY_CONFIRM_REJECTED]: {
        titleCreate: (orderId) => orderId ? `Kế hoạch từ chối ngày giao cho đơn ${orderId}` : "Kế hoạch từ chối ngày giao hàng",
        titleApproved: "Đã xem",
        titleRejected: "Đã xem",
    },
};
//# sourceMappingURL=requestType.js.map