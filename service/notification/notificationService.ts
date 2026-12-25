import { Request } from "express";
import { Op } from "sequelize";
import { User } from "../../models/user/user";
import { AppError } from "../../utils/appError";
import { getIO } from "../../utils/socket/socket";
import { REQUEST_CONFIG, RequestAction, RequestType } from "./requestType";
import { PlanningPaper } from "../../models/planning/planningPaper";
import { runInTransaction } from "../../utils/helper/transactionHelper";
import { NotificationModel } from "../../models/notification/notification";
import { UserNotifications } from "../../models/notification/userNotifications";
import { notificationRepository } from "../../repository/notificationRepository";

export const notificationService = {
  getMyNofitications: async (req: Request) => {
    try {
      const userNotifications = await notificationRepository.getMyNotifications(req.user.userId);

      // Bóc tách JSON phẳng gửi về cho FE dễ parse
      const formattedData = userNotifications.map((item: any) => {
        const notifData = item.notification ? item.notification.toJSON() : {};
        return {
          ...notifData,
          userNotifyId: item.userNotifyId,
          isRead: item.isRead,
        };
      });

      return { message: "Lấy thông báo thành công.", data: formattedData };
    } catch (error) {
      console.error("❌ Get my notifications failed:", error);
      throw AppError.ServerError(error);
    }
  },

  // accept request from sale
  confirmRequestChanging: async ({
    notificationId,
    userId,
  }: {
    notificationId: number;
    userId: number;
  }) => {
    try {
      return await runInTransaction(async (transaction) => {
        const notification = await NotificationModel.findOne({
          where: { notificationId },
          transaction,
        });
        if (!notification) {
          throw AppError.NotFound("Notification not found", "NOTIFICATION_NOT_FOUND");
        }

        // Thông báo chỉ đánh dấu đã đọc cho riêng user (không ghi đè payload dùng chung)
        const isMarkReadOnlyNotif =
          notification.type === RequestType.INSPECTION_REQUEST ||
          notification.type === RequestType.INSPECTION_REMIND ||
          notification.type === RequestType.ORDER_DELIVERY_CONFIRM_REQUEST;

        if (isMarkReadOnlyNotif) {
          await UserNotifications.update(
            { isRead: true },
            { where: { notificationId, receiverId: userId }, transaction },
          );
          return { message: "Đã đánh dấu đã đọc thông báo" };
        }

        const typeConfirm = RequestType.ORDER_CONFIRM;
        const config = REQUEST_CONFIG[typeConfirm];
        if (!config) {
          throw AppError.BadRequest("Invalid request type", "INVALID_REQUEST_TYPE");
        }

        const updatedPayload = {
          ...notification.payload,
          status: "confirmed",
          requestType: typeConfirm,
        };
        await notification.update({ payload: updatedPayload }, { transaction });

        await UserNotifications.update(
          { isRead: true },
          { where: { notificationId, receiverId: userId }, transaction },
        );

        return { message: "Đã xác nhận yêu cầu thay đổi thông tin đơn hàng" };
      });
    } catch (error) {
      console.error("Error in confirm request change info order:", error);
      if (error instanceof AppError) throw error;
      throw AppError.ServerError(error);
    }
  },

  // Xác nhận nhanh hàng loạt thông báo cho user hiện tại
  confirmAllNotifications: async ({
    notificationIds,
    userId,
  }: {
    notificationIds: unknown[];
    userId: number;
  }) => {
    const normalizedIds = Array.from(
      new Set(
        notificationIds
          .map((id) => Number(id))
          .filter((id) => Number.isInteger(id) && id > 0),
      ),
    );

    if (normalizedIds.length === 0) {
      throw AppError.BadRequest(
        "Danh sách thông báo cần xác nhận không hợp lệ",
        "NOTIFICATION_IDS_REQUIRED",
      );
    }

    try {
      return await runInTransaction(async (transaction) => {
        const userNotifs = await UserNotifications.findAll({
          where: {
            notificationId: { [Op.in]: normalizedIds },
            receiverId: userId,
            isRead: false,
          },
          include: [
            {
              model: NotificationModel,
              as: "notification",
              required: true,
            },
          ],
          transaction,
        });

        // Lọc bỏ các thông báo yêu cầu duyệt kế hoạch đang chờ (bắt buộc duyệt Chấp nhận/Từ chối riêng)
        const validNotifications = userNotifs
          .map((item: any) => item.notification as NotificationModel | undefined)
          .filter((notif): notif is NotificationModel => {
            if (!notif) return false;
            const payload = (notif.payload || {}) as Record<string, any>;
            const status = String(payload.status || "").toLowerCase();
            const isResponse = String(payload.action || "").toUpperCase() === RequestAction.RESPONSE;
            const isPendingPlanningApproval =
              (notif.type === RequestType.ORDER_CHANGE_DATE ||
                notif.type === RequestType.ORDER_CANCEL) &&
              status === "pending" &&
              !isResponse;
            return !isPendingPlanningApproval;
          });

        if (validNotifications.length === 0) {
          return {
            message: "Không có thông báo nào cần xác nhận nhanh",
            confirmedNotificationIds: [] as number[],
            confirmedCount: 0,
          };
        }

        const confirmedNotificationIds = validNotifications.map((n) => n.notificationId);

        await UserNotifications.update(
          { isRead: true },
          {
            where: {
              notificationId: { [Op.in]: confirmedNotificationIds },
              receiverId: userId,
              isRead: false,
            },
            transaction,
          },
        );

        const nonInspectionNotifs = validNotifications.filter(
          (n) =>
            n.type !== RequestType.INSPECTION_REQUEST &&
            n.type !== RequestType.INSPECTION_REMIND,
        );

        if (nonInspectionNotifs.length > 0) {
          const typeConfirm = RequestType.ORDER_CONFIRM;
          await Promise.all(
            nonInspectionNotifs.map((notif) =>
              notif.update(
                {
                  payload: {
                    ...(notif.payload as Record<string, any>),
                    status: "confirmed",
                    requestType: typeConfirm,
                  },
                },
                { transaction },
              ),
            ),
          );
        }

        return {
          message: `Đã xác nhận nhanh ${confirmedNotificationIds.length} thông báo`,
          confirmedNotificationIds,
          confirmedCount: confirmedNotificationIds.length,
        };
      });
    } catch (error) {
      console.error("Error in confirmAllNotifications:", error);
      if (error instanceof AppError) throw error;
      throw AppError.ServerError(error);
    }
  },

  // Gửi thông báo đến phòng QC khi có yêu cầu kiểm tra mới
  notiffyQcDepartment: async ({
    orderId,
    planningId,
    inspectionId,
    machine,
    requestedBy,
    requestedAt,
    user,
  }: {
    orderId?: string;
    planningId: number;
    inspectionId: number;
    machine?: string;
    requestedBy?: string;
    requestedAt?: Date;
    user?: {
      userId?: number;
      fullName?: string;
      department?: string;
    };
  }) => {
    try {
      const io = getIO();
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
      const qcUsers = await User.findAll({
        where: { department: "QC" },
        attributes: ["userId", "department"],
      });

      if (qcUsers.length === 0) {
        console.warn("⚠️ Không tìm thấy nhân viên nào có department = 'QC'");
        return;
      }

      const config = REQUEST_CONFIG[RequestType.INSPECTION_REQUEST];
      if (!config) {
        throw AppError.BadRequest("Invalid request type", "INVALID_REQUEST_TYPE");
      }

      // Tìm orderId từ planningId nếu chưa có
      let targetOrderId = orderId || "";
      if (!targetOrderId && planningId) {
        const planning = await PlanningPaper.findByPk(planningId, { attributes: ["orderId"] });

        if (planning?.orderId) {
          targetOrderId = planning.orderId;
        }
      }

      // Xác định thông tin người gửi (bộ phận sản xuất)
      let senderId = user?.userId || 0;
      let senderName = user?.fullName || requestedBy || "Sản xuất";
      let senderDept = user?.department || "SX";

      if (!user?.userId && requestedBy) {
        const foundUser = await User.findOne({
          where: { fullName: requestedBy },
          attributes: ["userId", "fullName", "department"],
        });
        if (foundUser) {
          senderId = foundUser.userId;
          senderName = foundUser.fullName;
          senderDept = foundUser.department;
        }
      }

      const newNotif = await NotificationModel.create({
        title: config.titleCreate(targetOrderId || String(planningId)),
        type: RequestType.INSPECTION_REQUEST,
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
          action: RequestAction.REQUEST,
          status: "pending",
        },
      });

      const userNotifications = qcUsers.map((qcUser) => ({
        notificationId: newNotif.notificationId,
        receiverId: qcUser.userId,
        receiverDept: qcUser.department || "QC",
        isRead: false,
      }));

      await UserNotifications.bulkCreate(userNotifications);

      // Phát socket realtime new-notification đến phòng QC
      io.to("department-qc").emit("new-notification", newNotif);

      return newNotif;
    } catch (error) {
      console.error("❌ Lỗi khi gửi thông báo cho phòng QC:", error);
    }
  },
};
