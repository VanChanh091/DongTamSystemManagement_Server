import { Request } from "express";
import { Box } from "../../models/order/box";
import { User } from "../../models/user/user";
import { AppError } from "../../utils/appError";
import { Order } from "../../models/order/order";
import { meiliService } from "../system/meiliService";
import { MEILI_INDEX } from "../../assets/labelFields";
import { Product } from "../../models/product/product";
import { Customer } from "../../models/customer/customer";
import { OrderImage } from "../../models/order/orderImage";
import { CacheManager } from "../../utils/helper/cache/cacheManager";
import { runInTransaction } from "../../utils/helper/transactionHelper";
import { notificationRepository } from "../../repository/notificationRepository";
import { REQUEST_CONFIG, RequestAction, RequestType } from "../notification/requestType";
import { OrderDeliveryConfirmation } from "../../models/order/orderDeliveryConfirmation";
import { getLatestDeliveryConfirmationsMap } from "../../utils/helper/modelHelper/order/deliveryLeadTimeHelper";

export const planDeliveryConfirmService = {
  getOrdersWaitingPlanConfirm: async () => {
    try {
      const orders = await Order.findAll({
        where: { status: "waiting_plan_confirm" },
        include: [
          { model: Customer, attributes: ["customerId", "customerName", "companyName"] },
          { model: Product, attributes: ["productId", "typeProduct", "productName", "maKhuon"] },
          { model: Box, as: "box", attributes: { exclude: ["createdAt", "updatedAt"] } },
          { model: OrderImage, attributes: ["imageUrl"] },
          { model: User, attributes: ["userId", "fullName", "department"] },
        ],
        order: [["orderSortValue", "ASC"]],
      });

      const orderIds = orders.map((o) => o.orderId);
      const confirmationMap = await getLatestDeliveryConfirmationsMap(orderIds);

      const data = orders.map((order) => {
        const latest = confirmationMap.get(order.orderId);
        return {
          ...order.toJSON(),
          latestDeliveryConfirmation: latest ? latest.toJSON() : null,
        };
      });

      return { message: "Get orders waiting plan confirm successfully", data };
    } catch (error) {
      console.error("Error getOrdersWaitingPlanConfirm:", error);
      if (error instanceof AppError) throw error;
      throw AppError.ServerError(error);
    }
  },

  handlePlanDeliveryConfirmation: async ({
    req,
    orderId,
    action,
    rejectReason,
  }: {
    req: Request;
    orderId: string;
    action: "confirm" | "reject";
    rejectReason?: string;
  }) => {
    try {
      if (!orderId) {
        throw AppError.BadRequest("Mã đơn hàng không được để trống", "ORDER_ID_REQUIRED");
      }
      if (!["confirm", "reject"].includes(action)) {
        throw AppError.BadRequest("Hành động không hợp lệ", "INVALID_ACTION");
      }

      const trimmedReason = (rejectReason ?? "").trim();
      if (action === "reject" && !trimmedReason) {
        throw AppError.BadRequest("Vui lòng nhập lý do từ chối ngày giao hàng", "REASON_REQUIRED");
      }

      let createdNotif: any = null;
      let ownerId: number | null = null;
      let rejectBadgeCount: number | null = null;

      await runInTransaction(async (transaction) => {
        const order = await Order.findOne({
          where: { orderId },
          include: [{ model: User, attributes: ["userId", "fullName", "department"] }],
          lock: transaction.LOCK.UPDATE,
          transaction,
        });

        if (!order) {
          throw AppError.NotFound("Không tìm thấy đơn hàng", "ORDER_NOT_FOUND");
        }
        if (order.status !== "waiting_plan_confirm") {
          throw AppError.BadRequest(
            "Đơn hàng không ở trạng thái chờ Kế hoạch xác nhận ngày giao",
            "ORDER_NOT_WAITING_PLAN_CONFIRM",
          );
        }

        ownerId = order.userId;

        const latestConfirmation = await OrderDeliveryConfirmation.findOne({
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
          await latestConfirmation.update(
            {
              status: action === "confirm" ? "confirmed" : "rejected",
              handledBy: req.user.fullName,
              handledAt: now,
              rejectReason: action === "reject" ? trimmedReason : null,
            },
            { transaction },
          );
        } else {
          await OrderDeliveryConfirmation.create(
            {
              orderId,
              requestedShippingDate: order.dateRequestShipping,
              minRequiredDays: latestConfirmation?.minRequiredDays ?? 0,
              status: action === "confirm" ? "confirmed" : "rejected",
              handledBy: req.user.fullName,
              handledAt: now,
              rejectReason: action === "reject" ? trimmedReason : null,
            },
            { transaction },
          );
        }

        // Notification về Sale
        const notifType =
          action === "confirm"
            ? RequestType.ORDER_DELIVERY_CONFIRM_APPROVED
            : RequestType.ORDER_DELIVERY_CONFIRM_REJECTED;
        const config = REQUEST_CONFIG[notifType];

        const notif = await notificationRepository.createNotification({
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
            action: RequestAction.RESPONSE,
          },
          transaction,
        });

        await notificationRepository.createUserNotification({
          notificationId: notif.notificationId,
          receiverId: ownerId,
          receiverDept: order.User?.department || null,
          transaction,
        });

        createdNotif = notif;

        if (action === "reject") {
          rejectBadgeCount = await Order.count({
            where: { status: "reject", userId: ownerId },
            transaction,
          });
        }

        await meiliService.syncOrUpdateMeiliData({
          indexKey: MEILI_INDEX.ORDERS,
          data: { orderSortValue: order.orderSortValue, status: nextOrderStatus },
          transaction,
          isUpdate: true,
        });
      });

      await Promise.all([
        CacheManager.clear("orderPendingReject", "all"),
        ownerId ? CacheManager.clear("orderPendingReject", `userId:${ownerId}`) : Promise.resolve(),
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
        message:
          action === "confirm"
            ? "Đã xác nhận ngày giao hàng, đơn đã chuyển sang chờ duyệt"
            : "Đã từ chối ngày giao hàng và thông báo cho Sale",
      };
    } catch (error) {
      console.error("Error handlePlanDeliveryConfirmation:", error);
      if (error instanceof AppError) throw error;
      throw AppError.ServerError(error);
    }
  },
};
