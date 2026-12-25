"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.notificationService = void 0;
const sequelize_1 = require("sequelize");
const user_1 = require("../../models/user/user");
const appError_1 = require("../../utils/appError");
const socket_1 = require("../../utils/socket/socket");
const requestType_1 = require("./requestType");
const planningPaper_1 = require("../../models/planning/planningPaper");
const transactionHelper_1 = require("../../utils/helper/transactionHelper");
const notification_1 = require("../../models/notification/notification");
const userNotifications_1 = require("../../models/notification/userNotifications");
const notificationRepository_1 = require("../../repository/notificationRepository");
exports.notificationService = {
    getMyNofitications: async (req) => {
        try {
            const userNotifications = await notificationRepository_1.notificationRepository.getMyNotifications(req.user.userId);
            // Bóc tách JSON phẳng gửi về cho FE dễ parse
            const formattedData = userNotifications.map((item) => {
                const notifData = item.notification ? item.notification.toJSON() : {};
                return {
                    ...notifData,
                    userNotifyId: item.userNotifyId,
                    isRead: item.isRead,
                };
            });
            return { message: "Lấy thông báo thành công.", data: formattedData };
        }
        catch (error) {
            console.error("❌ Get my notifications failed:", error);
            throw appError_1.AppError.ServerError(error);
        }
    },
    // accept request from sale
    confirmRequestChanging: async ({ notificationId, userId, }) => {
        try {
            return await (0, transactionHelper_1.runInTransaction)(async (transaction) => {
                const notification = await notification_1.NotificationModel.findOne({
                    where: { notificationId },
                    transaction,
                });
                if (!notification) {
                    throw appError_1.AppError.NotFound("Notification not found", "NOTIFICATION_NOT_FOUND");
                }
                // Thông báo chỉ đánh dấu đã đọc cho riêng user (không ghi đè payload dùng chung)
                const isMarkReadOnlyNotif = notification.type === requestType_1.RequestType.INSPECTION_REQUEST ||
                    notification.type === requestType_1.RequestType.INSPECTION_REMIND ||
                    notification.type === requestType_1.RequestType.ORDER_DELIVERY_CONFIRM_REQUEST;
                if (isMarkReadOnlyNotif) {
                    await userNotifications_1.UserNotifications.update({ isRead: true }, { where: { notificationId, receiverId: userId }, transaction });
                    return { message: "Đã đánh dấu đã đọc thông báo" };
                }
                const typeConfirm = requestType_1.RequestType.ORDER_CONFIRM;
                const config = requestType_1.REQUEST_CONFIG[typeConfirm];
                if (!config) {
                    throw appError_1.AppError.BadRequest("Invalid request type", "INVALID_REQUEST_TYPE");
                }
                const updatedPayload = {
                    ...notification.payload,
                    status: "confirmed",
                    requestType: typeConfirm,
                };
                await notification.update({ payload: updatedPayload }, { transaction });
                await userNotifications_1.UserNotifications.update({ isRead: true }, { where: { notificationId, receiverId: userId }, transaction });
                return { message: "Đã xác nhận yêu cầu thay đổi thông tin đơn hàng" };
            });
        }
        catch (error) {
            console.error("Error in confirm request change info order:", error);
            if (error instanceof appError_1.AppError)
                throw error;
            throw appError_1.AppError.ServerError(error);
        }
    },
    // Xác nhận nhanh hàng loạt thông báo cho user hiện tại
    confirmAllNotifications: async ({ notificationIds, userId, }) => {
        const normalizedIds = Array.from(new Set(notificationIds
            .map((id) => Number(id))
            .filter((id) => Number.isInteger(id) && id > 0)));
        if (normalizedIds.length === 0) {
            throw appError_1.AppError.BadRequest("Danh sách thông báo cần xác nhận không hợp lệ", "NOTIFICATION_IDS_REQUIRED");
        }
        try {
            return await (0, transactionHelper_1.runInTransaction)(async (transaction) => {
                const userNotifs = await userNotifications_1.UserNotifications.findAll({
                    where: {
                        notificationId: { [sequelize_1.Op.in]: normalizedIds },
                        receiverId: userId,
                        isRead: false,
                    },
                    include: [
                        {
                            model: notification_1.NotificationModel,
                            as: "notification",
                            required: true,
                        },
                    ],
                    transaction,
                });
                // Lọc bỏ các thông báo yêu cầu duyệt kế hoạch đang chờ (bắt buộc duyệt Chấp nhận/Từ chối riêng)
                const validNotifications = userNotifs
                    .map((item) => item.notification)
                    .filter((notif) => {
                    if (!notif)
                        return false;
                    const payload = (notif.payload || {});
                    const status = String(payload.status || "").toLowerCase();
                    const isResponse = String(payload.action || "").toUpperCase() === requestType_1.RequestAction.RESPONSE;
                    const isPendingPlanningApproval = (notif.type === requestType_1.RequestType.ORDER_CHANGE_DATE ||
                        notif.type === requestType_1.RequestType.ORDER_CANCEL) &&
                        status === "pending" &&
                        !isResponse;
                    return !isPendingPlanningApproval;
                });
                if (validNotifications.length === 0) {
                    return {
                        message: "Không có thông báo nào cần xác nhận nhanh",
                        confirmedNotificationIds: [],
                        confirmedCount: 0,
                    };
                }
                const confirmedNotificationIds = validNotifications.map((n) => n.notificationId);
                await userNotifications_1.UserNotifications.update({ isRead: true }, {
                    where: {
                        notificationId: { [sequelize_1.Op.in]: confirmedNotificationIds },
                        receiverId: userId,
                        isRead: false,
                    },
                    transaction,
                });
                const nonInspectionNotifs = validNotifications.filter((n) => n.type !== requestType_1.RequestType.INSPECTION_REQUEST &&
                    n.type !== requestType_1.RequestType.INSPECTION_REMIND);
                if (nonInspectionNotifs.length > 0) {
                    const typeConfirm = requestType_1.RequestType.ORDER_CONFIRM;
                    await Promise.all(nonInspectionNotifs.map((notif) => notif.update({
                        payload: {
                            ...notif.payload,
                            status: "confirmed",
                            requestType: typeConfirm,
                        },
                    }, { transaction })));
                }
                return {
                    message: `Đã xác nhận nhanh ${confirmedNotificationIds.length} thông báo`,
                    confirmedNotificationIds,
                    confirmedCount: confirmedNotificationIds.length,
                };
            });
        }
        catch (error) {
            console.error("Error in confirmAllNotifications:", error);
            if (error instanceof appError_1.AppError)
                throw error;
            throw appError_1.AppError.ServerError(error);
        }
    },
    // Gửi thông báo đến phòng QC khi có yêu cầu kiểm tra mới
    notiffyQcDepartment: async ({ orderId, planningId, inspectionId, machine, requestedBy, requestedAt, user, }) => {
        try {
            const io = (0, socket_1.getIO)();
            // Phát socket nghiệp vụ thông báo yêu cầu kiểm tra mới đến phòng QC
            io.to("department-qc").emit("NEW_INSPECTION_REQUEST", {
                inspectionId,
                planningId,
                machine,
                requestedBy,
                requestedAt,
                message: `Có yêu cầu kiểm tra mới từ ${requestedBy || "Sản xuất"} tại ${machine || "máy"} cho kế hoạch ${planningId}`,
            });
            // Lưu Notification vào Database & phát socket new-notification
            const qcUsers = await user_1.User.findAll({
                where: { department: "QC" },
                attributes: ["userId", "department"],
            });
            if (qcUsers.length === 0) {
                console.warn("⚠️ Không tìm thấy nhân viên nào có department = 'QC'");
                return;
            }
            const config = requestType_1.REQUEST_CONFIG[requestType_1.RequestType.INSPECTION_REQUEST];
            if (!config) {
                throw appError_1.AppError.BadRequest("Invalid request type", "INVALID_REQUEST_TYPE");
            }
            // Tìm orderId từ planningId nếu chưa có
            let targetOrderId = orderId || "";
            if (!targetOrderId && planningId) {
                const planning = await planningPaper_1.PlanningPaper.findByPk(planningId, { attributes: ["orderId"] });
                if (planning?.orderId) {
                    targetOrderId = planning.orderId;
                }
            }
            // Xác định thông tin người gửi (bộ phận sản xuất)
            let senderId = user?.userId || 0;
            let senderName = user?.fullName || requestedBy || "Sản xuất";
            let senderDept = user?.department || "SX";
            if (!user?.userId && requestedBy) {
                const foundUser = await user_1.User.findOne({
                    where: { fullName: requestedBy },
                    attributes: ["userId", "fullName", "department"],
                });
                if (foundUser) {
                    senderId = foundUser.userId;
                    senderName = foundUser.fullName;
                    senderDept = foundUser.department;
                }
            }
            const newNotif = await notification_1.NotificationModel.create({
                title: config.titleCreate(targetOrderId || String(planningId)),
                type: requestType_1.RequestType.INSPECTION_REQUEST,
                targetType: "department",
                senderId,
                senderName,
                senderDept,
                payload: {
                    orderId: targetOrderId,
                    planningId,
                    inspectionId,
                    machine,
                    reason: `Yêu cầu kiểm tra sản phẩm tại ${machine}`,
                    action: requestType_1.RequestAction.REQUEST,
                    status: "pending",
                },
            });
            const userNotifications = qcUsers.map((qcUser) => ({
                notificationId: newNotif.notificationId,
                receiverId: qcUser.userId,
                receiverDept: qcUser.department || "QC",
                isRead: false,
            }));
            await userNotifications_1.UserNotifications.bulkCreate(userNotifications);
            // Phát socket realtime new-notification đến phòng QC
            io.to("department-qc").emit("new-notification", newNotif);
            return newNotif;
        }
        catch (error) {
            console.error("❌ Lỗi khi gửi thông báo cho phòng QC:", error);
        }
    },
};
//# sourceMappingURL=notificationService.js.map