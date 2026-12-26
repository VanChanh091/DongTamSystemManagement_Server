import { Request } from "express";
import { Op } from "sequelize";
import { User } from "../../models/user/user";
import { Order } from "../../models/order/order";
import { PlanningPaper } from "../../models/planning/planningPaper";
import { REQUEST_CONFIG, RequestAction, RequestType, normalizeDeliveryDate } from "./requestType";
import { AppError } from "../../utils/appError";
import { runInTransaction } from "../../utils/helper/transactionHelper";
import { notificationRepository } from "../../repository/notificationRepository";

export const orderNotificationService = {
  //notification
  requestChangeInfoOrder: async ({
    req,
    senderId,
    receiverId,
  }: {
    req: Request;
    senderId: number;
    receiverId: number;
  }) => {
    const { orderId, requestType, newDeliveryDate, reason } = req.body;

    const config = REQUEST_CONFIG[requestType];
    if (!config) {
      throw AppError.BadRequest("Loại yêu cầu không hợp lệ", "INVALID_REQUEST_TYPE");
    }

    if (!orderId) {
      throw AppError.BadRequest("Mã đơn hàng không được để trống", "ORDER_ID_REQUIRED");
    }

    if (requestType === "ORDER_CHANGE_DATE" && !newDeliveryDate) {
      throw AppError.BadRequest(
        "Ngày giao hàng mới không được để trống",
        "NEW_DELIVERY_DATE_REQUIRED",
      );
    }

    const payload: Record<string, any> = {
      orderId,
      reason,
      action: RequestAction.REQUEST,
    };

    if (requestType === "ORDER_CHANGE_DATE") {
      const normalizedDate = normalizeDeliveryDate(newDeliveryDate);
      if (!normalizedDate) {
        throw AppError.BadRequest("Ngày giao hàng mới không hợp lệ", "INVALID_NEW_DELIVERY_DATE");
      }
      payload.newDeliveryDate = normalizedDate;
    }

    let createdNotifData: any = null;
    const isRestrictedRequest =
      requestType === RequestType.ORDER_CHANGE_DATE || requestType === RequestType.ORDER_CANCEL;

    try {
      await runInTransaction(async (transaction) => {
        // lấy thông tin người nhận, đơn hàng & kiểm tra SL sản xuất song song
        const [receiver, order, producedPaper] = await Promise.all([
          User.findOne({ where: { userId: receiverId }, transaction }),
          isRestrictedRequest
            ? Order.findByPk(orderId, {
                attributes: ["orderId", "status"],
                transaction,
              })
            : Promise.resolve(null),
          isRestrictedRequest
            ? PlanningPaper.findOne({
                attributes: ["planningId"],
                where: { orderId, qtyProduced: { [Op.gt]: 0 } },
                transaction,
              })
            : Promise.resolve(null),
        ]);

        if (!receiver) {
          throw AppError.NotFound("Không tìm thấy thông tin người nhận", "USER_NOT_FOUND");
        }

        if (isRestrictedRequest) {
          if (!order) {
            throw AppError.NotFound("Không tìm thấy đơn hàng", "ORDER_NOT_FOUND");
          }

          const actionLabel =
            requestType === RequestType.ORDER_CANCEL ? "hủy đơn hàng" : "thay đổi ngày giao hàng";

          if (order.status === "completed") {
            throw AppError.BadRequest(
              `Không thể yêu cầu ${actionLabel} vì đơn hàng đã hoàn thành`,
              "ORDER_ALREADY_COMPLETED",
            );
          }

          if (producedPaper) {
            throw AppError.BadRequest(
              `Không thể yêu cầu ${actionLabel} vì đơn hàng đã có số lượng sản xuất`,
              "ORDER_ALREADY_PRODUCED",
            );
          }
        }

        const newNotif = await notificationRepository.createNotification({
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

        await notificationRepository.createUserNotification({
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

      const successMessage =
        requestType === "ORDER_CANCEL"
          ? "Đã gửi yêu cầu hủy đơn hàng thành công."
          : "Đã gửi yêu cầu thay đổi ngày giao hàng thành công.";

      return { message: successMessage };
    } catch (error) {
      console.error("Error in request change info order:", error);
      if (error instanceof AppError) throw error;
      throw AppError.ServerError(error);
    }
  },
};
