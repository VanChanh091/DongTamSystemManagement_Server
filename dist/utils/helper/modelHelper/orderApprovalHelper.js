"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.evaluateOrderApprovalRules = void 0;
const debtRepository_1 = require("../../../repository/debt/debtRepository");
const paymentConfigValidator_1 = require("../paymentConfigValidator");
const orderHelpers_1 = require("./orderHelpers");
// Hàm dùng chung kiểm tra toàn bộ quy tắc duyệt đơn cho cả updateStatusOrder và requestApprovalOTP.
const evaluateOrderApprovalRules = async ({ order, transaction, }) => {
    const payment = order.Customer?.payment;
    const hasCredit = Boolean(payment?.hasCredit);
    const debtLimit = Number(payment?.debtLimit || 0);
    const paymentTermDays = Number(payment?.paymentTermDays || 0);
    const orderPrice = Number(order.totalPriceVAT || 0);
    const managerLimit = (0, paymentConfigValidator_1.getManagerCreditLimitThreshold)();
    const maxTermDays = (0, paymentConfigValidator_1.getManagerMaxPaymentTermDays)();
    const minDepositRate = (0, paymentConfigValidator_1.getMinDepositRate)();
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
    const isOverdue = await debtRepository_1.debtRepository.hasOverdueOutbound(order.customerId, transaction);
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
        const groupPrefix = (0, orderHelpers_1.extractOrderGroupPrefix)(order.orderId);
        const [groupInfo, approvedDeposit] = await Promise.all([
            debtRepository_1.debtRepository.getGroupTotalByOrderGroup(groupPrefix, transaction),
            debtRepository_1.debtRepository.getApprovedDepositByOrderGroup(groupPrefix, transaction),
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
    if (!(0, paymentConfigValidator_1.isCustomerPaymentConfigValid)(payment)) {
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
            debtRepository_1.debtRepository.getCustomerCurrentDebt(order.customerId, transaction),
            debtRepository_1.debtRepository.getCustomerPendingOutboundDebt(order.customerId, transaction),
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
exports.evaluateOrderApprovalRules = evaluateOrderApprovalRules;
//# sourceMappingURL=orderApprovalHelper.js.map