"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.customerCreditService = void 0;
const sequelize_1 = require("sequelize");
const customer_1 = require("../../models/customer/customer");
const customerPayment_1 = require("../../models/customer/customerPayment");
const customerCreditRequest_1 = require("../../models/debt/customerCreditRequest");
const notification_1 = require("../../models/notification/notification");
const userNotifications_1 = require("../../models/notification/userNotifications");
const user_1 = require("../../models/user/user");
const customerCreditRepository_1 = require("../../repository/debt/customerCreditRepository");
const appError_1 = require("../../utils/appError");
const cacheManager_1 = require("../../utils/helper/cache/cacheManager");
const paymentConfigValidator_1 = require("../../utils/helper/paymentConfigValidator");
const transactionHelper_1 = require("../../utils/helper/transactionHelper");
const socket_1 = require("../../utils/socket/socket");
const customerService_1 = require("../customerService");
const requestType_1 = require("../notification/requestType");
exports.customerCreditService = {
    getCreditRequests: async ({ page, pageSize, status, currentUser, targetUserId, customerId, }) => {
        try {
            const dept = (currentUser.department ?? "").toLowerCase();
            const canViewAll = currentUser.role === "admin" || (currentUser.role === "manager" && dept === "sale");
            const filterUserId = canViewAll ? targetUserId : currentUser.userId;
            const queryOptions = customerCreditRepository_1.customerCreditRepository.buildCreditRequestOptions({
                page,
                pageSize,
                status,
                filterUserId,
                customerId,
            });
            const { rows, count } = await customerCreditRequest_1.CustomerCreditRequest.findAndCountAll(queryOptions);
            const totalPages = Math.ceil(count / pageSize) || 1;
            return {
                message: "Lấy danh sách yêu cầu duyệt công nợ thành công",
                data: rows,
                totalRequests: count,
                totalPages,
                currentPage: page,
            };
        }
        catch (error) {
            console.error("Error in getCreditRequests:", error);
            if (error instanceof appError_1.AppError)
                throw error;
            throw appError_1.AppError.ServerError();
        }
    },
    createCreditRequest: async ({ currentUser, customerId, debtLimit, paymentType, closingDays, paymentTermDays, reason, }) => {
        try {
            if (!customerId || !customerId.trim()) {
                throw appError_1.AppError.BadRequest("Thiếu mã khách hàng", "MISSING_CUSTOMER_ID");
            }
            if (!reason || !reason.trim()) {
                throw appError_1.AppError.BadRequest("Vui lòng nhập lý do xin cấp / điều chỉnh công nợ", "REASON_REQUIRED");
            }
            const normalized = (0, paymentConfigValidator_1.validateAndNormalizePaymentConfig)({
                debtLimit,
                paymentType,
                closingDays,
                paymentTermDays,
            });
            let customerName = "";
            const createdRequest = await (0, transactionHelper_1.runInTransaction)(async (transaction) => {
                const customer = await customer_1.Customer.findByPk(customerId, {
                    attributes: ["customerId", "customerName"],
                    include: [{ model: customerPayment_1.CustomerPayment, as: "payment" }],
                    transaction,
                });
                if (!customer) {
                    throw appError_1.AppError.NotFound("Không tìm thấy thông tin khách hàng", "CUSTOMER_NOT_FOUND");
                }
                customerName = customer.customerName;
                const existingPending = await customerCreditRequest_1.CustomerCreditRequest.findOne({
                    where: { customerId, status: "pending" },
                    transaction,
                });
                if (existingPending) {
                    throw appError_1.AppError.Conflict("Khách hàng này đang có một yêu cầu công nợ chờ duyệt", "CREDIT_REQUEST_ALREADY_PENDING");
                }
                const oldPayment = customer.payment;
                return await customerCreditRequest_1.CustomerCreditRequest.create({
                    customerId,
                    userId: currentUser.userId,
                    requestedBy: currentUser.fullName,
                    oldDebtLimit: Number(oldPayment?.debtLimit || 0),
                    oldPaymentType: oldPayment?.paymentType || "daily",
                    oldClosingDays: oldPayment?.closingDays || [],
                    oldPaymentTermDays: Number(oldPayment?.paymentTermDays || 0),
                    oldHasCredit: Boolean(oldPayment?.hasCredit),
                    proposedDebtLimit: normalized.debtLimit,
                    proposedPaymentType: normalized.paymentType,
                    proposedClosingDays: normalized.closingDays,
                    proposedPaymentTermDays: normalized.paymentTermDays,
                    reason: reason.trim(),
                }, { transaction });
            });
            notifyAdminsCreditRequest({
                sender: currentUser,
                customerId,
                customerName,
                requestId: createdRequest.requestId,
                type: requestType_1.RequestType.CREDIT_LIMIT_REQUEST,
            });
            return {
                message: "Đã gửi yêu cầu duyệt công nợ tới Admin",
                data: createdRequest,
            };
        }
        catch (error) {
            if (error instanceof sequelize_1.UniqueConstraintError) {
                throw appError_1.AppError.Conflict("Khách hàng này đang có một yêu cầu công nợ chờ duyệt", "CREDIT_REQUEST_ALREADY_PENDING");
            }
            console.error("Error in createCreditRequest:", error);
            if (error instanceof appError_1.AppError)
                throw error;
            throw appError_1.AppError.ServerError();
        }
    },
    updateCreditRequest: async ({ currentUser, requestId, debtLimit, paymentType, closingDays, paymentTermDays, reason, }) => {
        try {
            let wasRejected = false;
            let customerName = "";
            const updatedRequest = await (0, transactionHelper_1.runInTransaction)(async (transaction) => {
                const request = await customerCreditRepository_1.customerCreditRepository.findCreditRequestById({
                    requestId,
                    includeCustomer: true,
                    transaction,
                    lock: transaction.LOCK.UPDATE,
                });
                if (!request) {
                    throw appError_1.AppError.NotFound("Không tìm thấy yêu cầu duyệt công nợ", "REQUEST_NOT_FOUND");
                }
                if (request.status === "approved") {
                    throw appError_1.AppError.BadRequest("Không thể sửa yêu cầu công nợ đã được duyệt", "CANNOT_UPDATE_PROCESSED_REQUEST");
                }
                const isAdmin = currentUser.role === "admin";
                if (!isAdmin && request.userId !== currentUser.userId) {
                    throw appError_1.AppError.Forbidden("Bạn không có quyền sửa yêu cầu của người khác", "CANNOT_UPDATE_OTHERS_REQUEST");
                }
                const nextReason = reason !== undefined ? reason.trim() : request.reason;
                if (!nextReason) {
                    throw appError_1.AppError.BadRequest("Vui lòng nhập lý do xin cấp / điều chỉnh công nợ", "REASON_REQUIRED");
                }
                const normalized = (0, paymentConfigValidator_1.validateAndNormalizePaymentConfig)({
                    debtLimit: debtLimit ?? request.proposedDebtLimit,
                    paymentType: paymentType ?? request.proposedPaymentType,
                    closingDays: closingDays ?? request.proposedClosingDays,
                    paymentTermDays: paymentTermDays ?? request.proposedPaymentTermDays,
                });
                wasRejected = request.status === "rejected";
                if (wasRejected) {
                    const existingPending = await customerCreditRequest_1.CustomerCreditRequest.findOne({
                        where: { customerId: request.customerId, status: "pending" },
                        transaction,
                    });
                    if (existingPending) {
                        throw appError_1.AppError.Conflict("Khách hàng này đang có một yêu cầu công nợ khác chờ duyệt", "CREDIT_REQUEST_ALREADY_PENDING");
                    }
                    request.status = "pending";
                    request.rejectReason = null;
                    request.approverId = null;
                    request.approvedBy = null;
                    request.approvedAt = null;
                }
                request.proposedDebtLimit = normalized.debtLimit;
                request.proposedPaymentType = normalized.paymentType;
                request.proposedClosingDays = normalized.closingDays;
                request.proposedPaymentTermDays = normalized.paymentTermDays;
                request.reason = nextReason;
                await request.save({ transaction });
                customerName = request.Customer?.customerName || "";
                return request;
            });
            if (wasRejected) {
                notifyAdminsCreditRequest({
                    sender: currentUser,
                    customerId: updatedRequest.customerId,
                    customerName,
                    requestId: updatedRequest.requestId,
                    type: requestType_1.RequestType.CREDIT_LIMIT_RESUBMITTED,
                });
            }
            return {
                message: wasRejected
                    ? "Đã cập nhật và gửi lại yêu cầu duyệt công nợ"
                    : "Cập nhật yêu cầu duyệt công nợ thành công",
                data: updatedRequest,
            };
        }
        catch (error) {
            if (error instanceof sequelize_1.UniqueConstraintError) {
                throw appError_1.AppError.Conflict("Khách hàng này đang có một yêu cầu công nợ khác chờ duyệt", "CREDIT_REQUEST_ALREADY_PENDING");
            }
            console.error("Error in updateCreditRequest:", error);
            if (error instanceof appError_1.AppError)
                throw error;
            throw appError_1.AppError.ServerError();
        }
    },
    deleteCreditRequest: async ({ currentUser, requestId, }) => {
        try {
            return await (0, transactionHelper_1.runInTransaction)(async (transaction) => {
                const request = await customerCreditRepository_1.customerCreditRepository.findCreditRequestById({
                    requestId,
                    transaction,
                    lock: transaction.LOCK.UPDATE,
                });
                if (!request) {
                    throw appError_1.AppError.NotFound("Không tìm thấy yêu cầu duyệt công nợ", "REQUEST_NOT_FOUND");
                }
                if (request.status === "approved") {
                    throw appError_1.AppError.BadRequest("Không thể xóa yêu cầu đã được duyệt", "CANNOT_DELETE_PROCESSED_REQUEST");
                }
                const isAdmin = currentUser.role === "admin";
                if (!isAdmin && request.userId !== currentUser.userId) {
                    throw appError_1.AppError.Forbidden("Bạn không có quyền xóa yêu cầu của người khác", "CANNOT_DELETE_OTHERS_REQUEST");
                }
                await request.destroy({ transaction });
                return { message: "Xóa yêu cầu duyệt công nợ thành công" };
            });
        }
        catch (error) {
            console.error("Error in deleteCreditRequest:", error);
            if (error instanceof appError_1.AppError)
                throw error;
            throw appError_1.AppError.ServerError();
        }
    },
    updateCreditRequestStatus: async ({ currentUser, requestId, newStatus, rejectReason, }) => {
        try {
            if (currentUser.role !== "admin") {
                throw appError_1.AppError.Forbidden("Chỉ Admin mới có quyền duyệt hoặc từ chối yêu cầu công nợ", "FORBIDDEN_ACTION");
            }
            if (!["approved", "rejected"].includes(newStatus)) {
                throw appError_1.AppError.BadRequest("Trạng thái duyệt không hợp lệ", "INVALID_STATUS");
            }
            const config = requestType_1.REQUEST_CONFIG[requestType_1.RequestType.CREDIT_LIMIT_REQUEST];
            const { responseData, notificationPayload } = await (0, transactionHelper_1.runInTransaction)(async (transaction) => {
                const request = await customerCreditRepository_1.customerCreditRepository.findCreditRequestById({
                    requestId,
                    includeCustomer: true,
                    transaction,
                    lock: transaction.LOCK.UPDATE,
                });
                if (!request) {
                    throw appError_1.AppError.NotFound("Không tìm thấy yêu cầu duyệt công nợ", "REQUEST_NOT_FOUND");
                }
                if (request.status !== "pending") {
                    throw appError_1.AppError.BadRequest("Yêu cầu này không ở trạng thái chờ duyệt", "REQUEST_ALREADY_PROCESSED");
                }
                if (newStatus === "rejected") {
                    if (!rejectReason || !rejectReason.trim()) {
                        throw appError_1.AppError.BadRequest("Vui lòng nhập lý do từ chối", "REJECT_REASON_REQUIRED");
                    }
                    await request.update({
                        status: "rejected",
                        rejectReason: rejectReason.trim(),
                        approverId: currentUser.userId,
                        approvedBy: currentUser.fullName,
                        approvedAt: new Date(),
                    }, { transaction });
                    return {
                        responseData: {
                            message: `Đã từ chối yêu cầu duyệt công nợ #${requestId}`,
                            data: request,
                        },
                        notificationPayload: {
                            receiverId: request.userId,
                            title: config.titleRejected,
                            type: requestType_1.RequestType.CREDIT_LIMIT_REJECTED,
                            payload: {
                                requestId: request.requestId,
                                customerId: request.customerId,
                                customerName: request.Customer?.customerName || "",
                                rejectReason: request.rejectReason,
                                action: requestType_1.RequestAction.RESPONSE,
                            },
                        },
                    };
                }
                // APPROVED: Áp giá trị đề xuất vào CustomerPayment + bật hasCredit = true
                await request.update({
                    status: "approved",
                    approverId: currentUser.userId,
                    approvedBy: currentUser.fullName,
                    approvedAt: new Date(),
                }, { transaction });
                const [payment, created] = await customerPayment_1.CustomerPayment.findOrCreate({
                    where: { customerId: request.customerId },
                    defaults: {
                        customerId: request.customerId,
                        debtLimit: request.proposedDebtLimit,
                        paymentType: request.proposedPaymentType,
                        closingDays: request.proposedClosingDays,
                        paymentTermDays: request.proposedPaymentTermDays,
                        hasCredit: true,
                    },
                    transaction,
                });
                if (!created) {
                    await payment.update({
                        debtLimit: request.proposedDebtLimit,
                        paymentType: request.proposedPaymentType,
                        closingDays: request.proposedClosingDays,
                        paymentTermDays: request.proposedPaymentTermDays,
                        hasCredit: true,
                    }, { transaction });
                }
                await customerService_1.customerService.syncCustomerForMeili(request.customerId, transaction);
                return {
                    responseData: {
                        message: `Duyệt yêu cầu công nợ #${requestId} thành công`,
                        data: request,
                    },
                    notificationPayload: {
                        receiverId: request.userId,
                        title: config.titleApproved,
                        type: requestType_1.RequestType.CREDIT_LIMIT_APPROVED,
                        payload: {
                            requestId: request.requestId,
                            customerId: request.customerId,
                            customerName: request.Customer?.customerName || "",
                            proposedDebtLimit: request.proposedDebtLimit,
                            proposedPaymentTermDays: request.proposedPaymentTermDays,
                            action: requestType_1.RequestAction.RESPONSE,
                        },
                    },
                };
            });
            if (newStatus === "approved") {
                await cacheManager_1.CacheManager.clear("customer");
            }
            if (notificationPayload) {
                sendCreditResultNotification({
                    receiverId: notificationPayload.receiverId,
                    sender: currentUser,
                    title: notificationPayload.title,
                    type: notificationPayload.type,
                    payload: notificationPayload.payload,
                });
            }
            return responseData;
        }
        catch (error) {
            console.error("Error in updateCreditRequestStatus:", error);
            if (error instanceof appError_1.AppError)
                throw error;
            throw appError_1.AppError.ServerError();
        }
    },
};
const notifyAdminsCreditRequest = async ({ sender, customerId, customerName, requestId, type, }) => {
    try {
        const admins = await user_1.User.findAll({
            where: { role: "admin" },
            attributes: ["userId", "department"],
        });
        if (admins.length === 0)
            return;
        const config = requestType_1.REQUEST_CONFIG[type];
        if (!config)
            return;
        const notif = await notification_1.NotificationModel.create({
            title: config.titleCreate(customerName),
            type,
            targetType: "user",
            senderId: sender.userId,
            senderName: sender.fullName,
            senderDept: sender.department || "Sale",
            payload: {
                requestId,
                customerId,
                customerName,
                action: requestType_1.RequestAction.REQUEST,
            },
        });
        await userNotifications_1.UserNotifications.bulkCreate(admins.map((a) => ({
            notificationId: notif.notificationId,
            receiverId: a.userId,
            receiverDept: a.department || null,
        })));
        const io = (0, socket_1.getIO)();
        admins.forEach((a) => {
            io.to(`user-${a.userId}`).emit("new-notification", notif);
        });
    }
    catch (error) {
        console.error("Error notifying admins for credit request:", error);
    }
};
const sendCreditResultNotification = async ({ receiverId, sender, title, type, payload, }) => {
    try {
        const notif = await notification_1.NotificationModel.create({
            title,
            type,
            targetType: "user",
            senderId: sender.userId,
            senderName: sender.fullName,
            senderDept: sender.department || "Admin",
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
        console.error("Error sending credit result notification:", error);
    }
};
//# sourceMappingURL=customerCreditService.js.map