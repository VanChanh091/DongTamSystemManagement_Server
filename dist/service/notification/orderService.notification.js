"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.orderNotificationService = void 0;
const sequelize_1 = require("sequelize");
const user_1 = require("../../models/user/user");
const order_1 = require("../../models/order/order");
const planningPaper_1 = require("../../models/planning/planningPaper");
const requestType_1 = require("./requestType");
const appError_1 = require("../../utils/appError");
const transactionHelper_1 = require("../../utils/helper/transactionHelper");
const notificationRepository_1 = require("../../repository/notificationRepository");
exports.orderNotificationService = {
    //notification
    requestChangeInfoOrder: async ({ req, senderId, receiverId, }) => {
        const { orderId, requestType, newDeliveryDate, reason } = req.body;
        const config = requestType_1.REQUEST_CONFIG[requestType];
        if (!config) {
            throw appError_1.AppError.BadRequest("Loại yêu cầu không hợp lệ", "INVALID_REQUEST_TYPE");
        }
        if (!orderId) {
            throw appError_1.AppError.BadRequest("Mã đơn hàng không được để trống", "ORDER_ID_REQUIRED");
        }
        if (requestType === "ORDER_CHANGE_DATE" && !newDeliveryDate) {
            throw appError_1.AppError.BadRequest("Ngày giao hàng mới không được để trống", "NEW_DELIVERY_DATE_REQUIRED");
        }
        const payload = {
            orderId,
            reason,
            action: requestType_1.RequestAction.REQUEST,
        };
        if (requestType === "ORDER_CHANGE_DATE") {
            const normalizedDate = (0, requestType_1.normalizeDeliveryDate)(newDeliveryDate);
            if (!normalizedDate) {
                throw appError_1.AppError.BadRequest("Ngày giao hàng mới không hợp lệ", "INVALID_NEW_DELIVERY_DATE");
            }
            payload.newDeliveryDate = normalizedDate;
        }
        let createdNotifData = null;
        const isRestrictedRequest = requestType === requestType_1.RequestType.ORDER_CHANGE_DATE || requestType === requestType_1.RequestType.ORDER_CANCEL;
        try {
            await (0, transactionHelper_1.runInTransaction)(async (transaction) => {
                // lấy thông tin người nhận, đơn hàng & kiểm tra SL sản xuất song song
                const [receiver, order, producedPaper] = await Promise.all([
                    user_1.User.findOne({ where: { userId: receiverId }, transaction }),
                    isRestrictedRequest
                        ? order_1.Order.findByPk(orderId, {
                            attributes: ["orderId", "status"],
                            transaction,
                        })
                        : Promise.resolve(null),
                    isRestrictedRequest
                        ? planningPaper_1.PlanningPaper.findOne({
                            attributes: ["planningId"],
                            where: { orderId, qtyProduced: { [sequelize_1.Op.gt]: 0 } },
                            transaction,
                        })
                        : Promise.resolve(null),
                ]);
                if (!receiver) {
                    throw appError_1.AppError.NotFound("Không tìm thấy thông tin người nhận", "USER_NOT_FOUND");
                }
                if (isRestrictedRequest) {
                    if (!order) {
                        throw appError_1.AppError.NotFound("Không tìm thấy đơn hàng", "ORDER_NOT_FOUND");
                    }
                    const actionLabel = requestType === requestType_1.RequestType.ORDER_CANCEL ? "hủy đơn hàng" : "thay đổi ngày giao hàng";
                    if (order.status === "completed") {
                        throw appError_1.AppError.BadRequest(`Không thể yêu cầu ${actionLabel} vì đơn hàng đã hoàn thành`, "ORDER_ALREADY_COMPLETED");
                    }
                    if (producedPaper) {
                        throw appError_1.AppError.BadRequest(`Không thể yêu cầu ${actionLabel} vì đơn hàng đã có số lượng sản xuất`, "ORDER_ALREADY_PRODUCED");
                    }
                }
                const newNotif = await notificationRepository_1.notificationRepository.createNotification({
                    title: config.titleCreate(),
                    type: requestType,
                    targetType: "user",
                    senderId: senderId,
                    senderName: req.user.fullName,
                    senderDept: req.user.department,
                    status: "pending",
                    payload,
                    transaction,
                });
                await notificationRepository_1.notificationRepository.createUserNotification({
                    notificationId: newNotif.notificationId,
                    receiverId: receiverId,
                    receiverDept: receiver?.department || null,
                    transaction,
                });
                createdNotifData = newNotif;
            });
            //socket
            // req.io?.to(`user-${newNotif.receiver_id}`).emit("new-notification", newNotif);
            if (createdNotifData) {
                req.io?.to(`user-${receiverId}`).emit("new-notification", createdNotifData);
            }
            const successMessage = requestType === "ORDER_CANCEL"
                ? "Đã gửi yêu cầu hủy đơn hàng thành công."
                : "Đã gửi yêu cầu thay đổi ngày giao hàng thành công.";
            return { message: successMessage };
        }
        catch (error) {
            console.error("Error in request change info order:", error);
            if (error instanceof appError_1.AppError)
                throw error;
            throw appError_1.AppError.ServerError(error);
        }
    },
};
//# sourceMappingURL=orderService.notification.js.map