"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.mapReportDebtDeductionRow = exports.reportDebtDeductionColumns = void 0;
const dayjs_config_1 = require("../../../assets/configs/dayjs/dayjs.config");
exports.reportDebtDeductionColumns = [
    { header: "STT", key: "index" },
    { header: "Tên Khách Hàng", key: "customerName" },
    { header: "Tên Công Ty", key: "companyName" },
    { header: "Ngày Yêu Cầu", key: "createdAt", style: { numFmt: "dd/mm/yyyy" } },
    { header: "Số Tiền Yêu Cầu", key: "amountRequested", style: { numFmt: "#,##0" } },
    { header: "Kiểu Thanh Toán", key: "paymentMethod" },
    { header: "Người Yêu Cầu", key: "requestedBy" },
    { header: "Người Duyệt", key: "approvedBy" },
    { header: "Khẩn Cấp?", key: "isUrgent" },
];
const mapReportDebtDeductionRow = (item, index) => {
    const formatPaymentMethod = (method) => {
        switch (method) {
            case "cash":
                return "Tiền Mặt";
            case "bank_transfer":
                return "Chuyển Khoản";
            case "surplus":
                return "Trừ Từ Tiền Dư";
            default:
                return method;
        }
    };
    return {
        index: index + 1,
        customerName: item.Customer?.customerName || "",
        companyName: item.Customer?.companyName || "",
        createdAt: item.createdAt
            ? (0, dayjs_config_1.dayjsUtc)(item.createdAt).tz(dayjs_config_1.VN_TZ).format("DD/MM/YYYY HH:mm")
            : "",
        amountRequested: item.amountRequested,
        paymentMethod: formatPaymentMethod(item.paymentMethod),
        requestedBy: item.requestedBy,
        approvedBy: item.approvedBy || "",
        isUrgent: item.isUrgent ? "Có" : "Không",
    };
};
exports.mapReportDebtDeductionRow = mapReportDebtDeductionRow;
//# sourceMappingURL=reportDebtRowAndColumn.js.map