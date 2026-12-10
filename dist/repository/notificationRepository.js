"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.notificationRepository = exports.EXCLUDED_ADMIN_NOTIFICATION_USER_IDS = void 0;
const sequelize_1 = require("sequelize");
const user_1 = require("../models/user/user");
const notification_1 = require("../models/notification/notification");
const userNotifications_1 = require("../models/notification/userNotifications");
// Danh sách userId (VD: tài khoản dev) không nhận thông báo gửi lên nhóm Admin
exports.EXCLUDED_ADMIN_NOTIFICATION_USER_IDS = [1];
exports.notificationRepository = {
    //==========================NOTIFICATION=============================
    findAdminReceivers: async () => {
        const where = { role: "admin" };
        if (exports.EXCLUDED_ADMIN_NOTIFICATION_USER_IDS.length > 0) {
            where.userId = { [sequelize_1.Op.notIn]: exports.EXCLUDED_ADMIN_NOTIFICATION_USER_IDS };
        }
        return await user_1.User.findAll({
            where,
            attributes: ["userId", "department"],
        });
    },
    getMyNotifications: async (userId) => {
        return await userNotifications_1.UserNotifications.findAll({
            where: { receiverId: userId, isRead: false },
            attributes: { exclude: ["updatedAt"] },
            include: [
                {
                    model: notification_1.NotificationModel,
                    as: "notification",
                    attributes: { exclude: ["updatedAt"] },
                },
            ],
            order: [["createdAt", "DESC"]],
        });
    },
    createNotification: async ({ title, type, targetType, senderId, senderName, senderDept, status, payload = {}, transaction, }) => {
        return await notification_1.NotificationModel.create({
            title,
            type,
            targetType,
            senderId,
            senderName,
            senderDept,
            payload: { ...payload, status },
        }, { transaction });
    },
    createUserNotification: async ({ notificationId, receiverId, receiverDept, transaction, }) => {
        return await userNotifications_1.UserNotifications.create({ notificationId, receiverId, receiverDept }, { transaction });
    },
    //=============================ORDER=================================
    //============================PLANNING===============================
};
//# sourceMappingURL=notificationRepository.js.map