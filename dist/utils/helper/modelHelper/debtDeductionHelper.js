"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.processOrderDepositApproval = exports.validateOrderGroupActiveForDeposit = exports.processDebtDeductionApproval = exports.sendApprovalNotification = exports.sendNotificationToManagers = void 0;
const sequelize_1 = require("sequelize");
const notification_1 = require("../../../models/notification/notification");
const userNotifications_1 = require("../../../models/notification/userNotifications");
const user_1 = require("../../../models/user/user");
const requestType_1 = require("../../../service/notification/requestType");
const appError_1 = require("../../appError");
const socket_1 = require("../../socket/socket");
const debtRepository_1 = require("../../../repository/debt/debtRepository");
const core_debt_helper_1 = require("../core_debt_helper");
const surplusHelper_1 = require("./surplusHelper");
const orderHelpers_1 = require("./order/orderHelpers");
const order_1 = require("../../../models/order/order");
//helpers
const sendNotificationToManagers = async ({ sender, customerName, amountRequested, typeConfig, titleArg, extraPayload, }) => {
    try {
        const managers = await user_1.User.findAll({
            where: { role: ["manager"], department: "Accountant" },
            attributes: ["userId", "department"],
        });
        if (managers.length === 0)
            return;
        const config = requestType_1.REQUEST_CONFIG[typeConfig];
        if (!config) {
            throw appError_1.AppError.BadRequest("Invalid request type", "INVALID_REQUEST_TYPE");
        }
        const notif = await notification_1.NotificationModel.create({
            title: config.titleCreate(titleArg),
            type: typeConfig,
            targetType: "user",
            senderId: sender.userId,
            senderName: sender.fullName,
            senderDept: sender.department,
            payload: {
                customerName,
                amountRequested,
                ...extraPayload,
                action: requestType_1.RequestAction.REQUEST,
            },
        });
        await userNotifications_1.UserNotifications.bulkCreate(managers.map((m) => ({
            notificationId: notif.notificationId,
            receiverId: m.userId,
            receiverDept: m.department || null,
        })));
        const io = (0, socket_1.getIO)();
        managers.forEach((m) => {
            io.to(`user-${m.userId}`).emit("new-notification", notif);
        });
    }
    catch (error) {
        console.error("Error in send Notification To Managers:", error);
        if (error instanceof appError_1.AppError)
            throw error;
    }
};
exports.sendNotificationToManagers = sendNotificationToManagers;
const sendApprovalNotification = async ({ receiverId, sender, title, type, payload, }) => {
    try {
        const notif = await notification_1.NotificationModel.create({
            title,
            type,
            targetType: "user",
            senderId: sender.userId,
            senderName: sender.fullName,
            senderDept: sender.department || "Manager",
            payload,
        });
        await userNotifications_1.UserNotifications.create({
            notificationId: notif.notificationId,
            receiverId,
            receiverDept: null,
            isRead: false,
        });
        const io = (0, socket_1.getIO)();
        io.to(`user-${receiverId}`).emit("new-notification", notif);
    }
    catch (error) {
        console.error("Không thể gửi thông báo duyệt/từ chối:", error);
    }
};
exports.sendApprovalNotification = sendApprovalNotification;
const processDebtDeductionApproval = async ({ request, transaction, }) => {
    const customerOutbounds = await debtRepository_1.debtRepository.findOutboundUnpaid({
        customerId: request.customerId,
        transaction,
        lock: transaction.LOCK.UPDATE,
        includeCustomer: false,
    });
    const updatedOutboundMap = new Map();
    const allocationsToCreate = [];
    // Tái sử dụng engine cấn trừ FIFO (nếu KH nợ 0đ thì excessAmount = toàn bộ amountRequested)
    const excessAmount = (0, core_debt_helper_1.coreCustomerPayment)({
        amount: request.amountRequested,
        paymentMethod: request.paymentMethod,
        customerOutbounds,
        allocatedAt: new Date(),
        updatedOutboundMap,
        allocationsToCreate,
    });
    // Gán requestId để lưu vết lịch sử
    allocationsToCreate.forEach((alloc) => {
        alloc.requestId = request.requestId;
    });
    // Bulk update trạng thái các Phiếu xuất kho
    if (updatedOutboundMap.size > 0) {
        const bulkUpdateData = Array.from(updatedOutboundMap.values()).map(({ outbound, paidAmount, remainingAmount }) => ({
            ...outbound,
            paidAmount,
            remainingAmount,
            status: remainingAmount === 0 ? "paid" : "partial",
        }));
        await debtRepository_1.debtRepository.bulkUpdateOutboundStatus(bulkUpdateData, transaction);
    }
    // Bulk create chi tiết phân bổ tiền
    if (allocationsToCreate.length > 0) {
        await debtRepository_1.debtRepository.bulkCreatePaymentAllocation(allocationsToCreate, transaction);
    }
    // Lưu phần tiền dư vào tài khoản tiền dư khách hàng để tự động trừ ở PXK sau
    if (excessAmount >= 1) {
        await (0, surplusHelper_1.saveCustomerSurplus)({
            customerId: request.customerId,
            amount: excessAmount,
            sourceType: "DEBT_DEDUCTION",
            requestId: request.requestId,
            paymentMethod: request.paymentMethod,
            note: request.note || "Tiền dư từ cấn trừ công nợ",
            transaction,
        });
    }
    const allocatedTotal = (0, core_debt_helper_1.round2)(request.amountRequested - excessAmount);
    return { allocatedTotal, excessAmount };
};
exports.processDebtDeductionApproval = processDebtDeductionApproval;
const validateOrderGroupActiveForDeposit = async (rawOrderGroupCode, transaction) => {
    const groupPrefix = (0, orderHelpers_1.extractOrderGroupPrefix)(rawOrderGroupCode || "");
    if (!groupPrefix) {
        throw appError_1.AppError.BadRequest("Phiếu cọc thiếu mã đơn hàng tổng", "MISSING_ORDER_ID");
    }
    const groupOrders = await order_1.Order.findAll({
        where: { orderId: { [sequelize_1.Op.like]: `${groupPrefix}%` } },
        attributes: ["orderId", "status"],
        raw: true,
        transaction,
    });
    const hasActiveOrder = groupOrders.some((o) => (0, orderHelpers_1.extractOrderGroupPrefix)(o.orderId) === groupPrefix && !["reject", "stop"].includes(o.status));
    if (!hasActiveOrder) {
        throw appError_1.AppError.BadRequest("Đơn hàng không tồn tại hoặc tất cả mã hàng đã bị từ chối/hủy!", "ORDER_REJECTED_OR_INVALID");
    }
    return groupPrefix;
};
exports.validateOrderGroupActiveForDeposit = validateOrderGroupActiveForDeposit;
/** Duyệt phiếu cọc ORDER_DEPOSIT và đưa ngay toàn bộ số tiền cọc vào CustomerSurplus của khách hàng. */
const processOrderDepositApproval = async ({ request, transaction, }) => {
    const groupCode = await (0, exports.validateOrderGroupActiveForDeposit)(request.orderGroupCode, transaction);
    await (0, surplusHelper_1.saveCustomerSurplus)({
        customerId: request.customerId,
        amount: request.amountRequested,
        sourceType: "ORDER_DEPOSIT",
        requestId: request.requestId,
        orderGroupCode: groupCode,
        paymentMethod: request.paymentMethod || "MANUAL",
        note: request.note || `Tiền cọc đơn hàng #${groupCode}`,
        transaction,
    });
    return groupCode;
};
exports.processOrderDepositApproval = processOrderDepositApproval;
//# sourceMappingURL=debtDeductionHelper.js.map