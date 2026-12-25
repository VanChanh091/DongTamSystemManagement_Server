"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.planDeliveryConfirmService = void 0;
const box_1 = require("../../models/order/box");
const user_1 = require("../../models/user/user");
const appError_1 = require("../../utils/appError");
const order_1 = require("../../models/order/order");
const meiliService_1 = require("../system/meiliService");
const labelFields_1 = require("../../assets/labelFields");
const product_1 = require("../../models/product/product");
const customer_1 = require("../../models/customer/customer");
const orderImage_1 = require("../../models/order/orderImage");
const cacheManager_1 = require("../../utils/helper/cache/cacheManager");
const transactionHelper_1 = require("../../utils/helper/transactionHelper");
const notificationRepository_1 = require("../../repository/notificationRepository");
const requestType_1 = require("../notification/requestType");
const orderDeliveryConfirmation_1 = require("../../models/order/orderDeliveryConfirmation");
const deliveryLeadTimeHelper_1 = require("../../utils/helper/modelHelper/order/deliveryLeadTimeHelper");
exports.planDeliveryConfirmService = {
    getOrdersWaitingPlanConfirm: async () => {
        try {
            const orders = await order_1.Order.findAll({
                where: { status: "waiting_plan_confirm" },
                include: [
                    { model: customer_1.Customer, attributes: ["customerId", "customerName", "companyName"] },
                    { model: product_1.Product, attributes: ["productId", "typeProduct", "productName", "maKhuon"] },
                    { model: box_1.Box, as: "box", attributes: { exclude: ["createdAt", "updatedAt"] } },
                    { model: orderImage_1.OrderImage, attributes: ["imageUrl"] },
                    { model: user_1.User, attributes: ["userId", "fullName", "department"] },
                ],
                order: [["orderSortValue", "ASC"]],
            });
            const orderIds = orders.map((o) => o.orderId);
            const confirmationMap = await (0, deliveryLeadTimeHelper_1.getLatestDeliveryConfirmationsMap)(orderIds);
            const data = orders.map((order) => {
                const latest = confirmationMap.get(order.orderId);
                return {
                    ...order.toJSON(),
                    latestDeliveryConfirmation: latest ? latest.toJSON() : null,
                };
            });
            return { message: "Get orders waiting plan confirm successfully", data };
        }
        catch (error) {
            console.error("Error getOrdersWaitingPlanConfirm:", error);
            if (error instanceof appError_1.AppError)
                throw error;
            throw appError_1.AppError.ServerError(error);
        }
    },
    handlePlanDeliveryConfirmation: async ({ req, orderId, action, rejectReason, }) => {
        try {
            if (!orderId) {
                throw appError_1.AppError.BadRequest("Mã đơn hàng không được để trống", "ORDER_ID_REQUIRED");
            }
            if (!["confirm", "reject"].includes(action)) {
                throw appError_1.AppError.BadRequest("Hành động không hợp lệ", "INVALID_ACTION");
            }
            const trimmedReason = (rejectReason ?? "").trim();
            if (action === "reject" && !trimmedReason) {
                throw appError_1.AppError.BadRequest("Vui lòng nhập lý do từ chối ngày giao hàng", "REASON_REQUIRED");
            }
            let createdNotif = null;
            let ownerId = null;
            let rejectBadgeCount = null;
            await (0, transactionHelper_1.runInTransaction)(async (transaction) => {
                const order = await order_1.Order.findOne({
                    where: { orderId },
                    include: [{ model: user_1.User, attributes: ["userId", "fullName", "department"] }],
                    lock: transaction.LOCK.UPDATE,
                    transaction,
                });
                if (!order) {
                    throw appError_1.AppError.NotFound("Không tìm thấy đơn hàng", "ORDER_NOT_FOUND");
                }
                if (order.status !== "waiting_plan_confirm") {
                    throw appError_1.AppError.BadRequest("Đơn hàng không ở trạng thái chờ Kế hoạch xác nhận ngày giao", "ORDER_NOT_WAITING_PLAN_CONFIRM");
                }
                ownerId = order.userId;
                const latestConfirmation = await orderDeliveryConfirmation_1.OrderDeliveryConfirmation.findOne({
                    where: { orderId },
                    order: [["confirmationId", "DESC"]],
                    lock: transaction.LOCK.UPDATE,
                    transaction,
                });
                const nextOrderStatus = action === "confirm" ? "pending" : "reject";
                const now = new Date();
                order.set({
                    status: nextOrderStatus,
                    rejectReason: action === "reject" ? trimmedReason : null,
                });
                await order.save({ transaction });
                if (latestConfirmation && latestConfirmation.status === "pending") {
                    await latestConfirmation.update({
                        status: action === "confirm" ? "confirmed" : "rejected",
                        handledBy: req.user.fullName,
                        handledAt: now,
                        rejectReason: action === "reject" ? trimmedReason : null,
                    }, { transaction });
                }
                else {
                    await orderDeliveryConfirmation_1.OrderDeliveryConfirmation.create({
                        orderId,
                        requestedShippingDate: order.dateRequestShipping,
                        minRequiredDays: latestConfirmation?.minRequiredDays ?? 0,
                        status: action === "confirm" ? "confirmed" : "rejected",
                        handledBy: req.user.fullName,
                        handledAt: now,
                        rejectReason: action === "reject" ? trimmedReason : null,
                    }, { transaction });
                }
                // Notification về Sale
                const notifType = action === "confirm"
                    ? requestType_1.RequestType.ORDER_DELIVERY_CONFIRM_APPROVED
                    : requestType_1.RequestType.ORDER_DELIVERY_CONFIRM_REJECTED;
                const config = requestType_1.REQUEST_CONFIG[notifType];
                const notif = await notificationRepository_1.notificationRepository.createNotification({
                    title: config.titleCreate(orderId),
                    type: notifType,
                    targetType: "user",
                    senderId: req.user.userId,
                    senderName: req.user.fullName,
                    senderDept: req.user.department,
                    status: action === "confirm" ? "approved" : "rejected",
                    payload: {
                        orderId,
                        reason: action === "reject" ? trimmedReason : undefined,
                        action: requestType_1.RequestAction.RESPONSE,
                    },
                    transaction,
                });
                await notificationRepository_1.notificationRepository.createUserNotification({
                    notificationId: notif.notificationId,
                    receiverId: ownerId,
                    receiverDept: order.User?.department || null,
                    transaction,
                });
                createdNotif = notif;
                if (action === "reject") {
                    rejectBadgeCount = await order_1.Order.count({
                        where: { status: "reject", userId: ownerId },
                        transaction,
                    });
                }
                await meiliService_1.meiliService.syncOrUpdateMeiliData({
                    indexKey: labelFields_1.MEILI_INDEX.ORDERS,
                    data: { orderSortValue: order.orderSortValue, status: nextOrderStatus },
                    transaction,
                    isUpdate: true,
                });
            });
            await Promise.all([
                cacheManager_1.CacheManager.clear("orderPendingReject", "all"),
                ownerId ? cacheManager_1.CacheManager.clear("orderPendingReject", `userId:${ownerId}`) : Promise.resolve(),
            ]);
            if (createdNotif && ownerId) {
                req.io?.to(`user-${ownerId}`).emit("new-notification", createdNotif);
            }
            if (action === "reject" && ownerId && rejectBadgeCount !== null) {
                req.io?.to(`reject-order-${ownerId}`).emit("updateBadgeCount", {
                    type: "REJECTED_ORDER",
                    count: rejectBadgeCount,
                });
            }
            return {
                message: action === "confirm"
                    ? "Đã xác nhận ngày giao hàng, đơn đã chuyển sang chờ duyệt"
                    : "Đã từ chối ngày giao hàng và thông báo cho Sale",
            };
        }
        catch (error) {
            console.error("Error handlePlanDeliveryConfirmation:", error);
            if (error instanceof appError_1.AppError)
                throw error;
            throw appError_1.AppError.ServerError(error);
        }
    },
};
//# sourceMappingURL=planDeliveryConfirmService.js.map