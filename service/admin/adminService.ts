import dotenv from "dotenv";
dotenv.config();

import bcrypt from "bcrypt";
import { Request } from "express";
import { Transaction } from "sequelize";
import { AppError } from "../../utils/appError";
import { meiliService } from "../system/meiliService";
import { User, userRole } from "../../models/user/user";
import { Customer } from "../../models/customer/customer";
import { Order, OrderStatus } from "../../models/order/order";
import { OrderApproved } from "../../models/order/orderApproved";
import { inventoryService } from "../inventory/inventoryService";
import redisCache from "../../assets/configs/connect/redis.connect";
import { debtRepository } from "../../repository/debt/debtRepository";
import { Inventory } from "../../models/warehouse/inventory/inventory";
import { CustomerPayment } from "../../models/customer/customerPayment";
import { runInTransaction } from "../../utils/helper/transactionHelper";
import { MEILI_INDEX, validPermissions } from "../../assets/labelFields";
import { adminRepository } from "../../repository/admin/adminRepository";
import { NotificationModel } from "../../models/notification/notification";
import { CrudHelper } from "../../repository/helper/crud.helper.repository";
import { sendTelegramAlertOtp } from "../../utils/telegram/telegramSendAlert";
import { orderApprovalReasonOtpTemplate } from "../../utils/telegram/telegramTemplates";
import { UserNotifications } from "../../models/notification/userNotifications";
import { inventoryRepository } from "../../repository/warehouse/inventoryRepository";
import { meiliTransformer } from "../../assets/configs/meilisearch/meiliTransformer";
import { REQUEST_CONFIG, RequestAction, RequestType } from "../notification/requestType";
import { isCustomerPaymentConfigValid } from "../../utils/helper/paymentConfigValidator";

export interface OrderApprovalEvaluation {
  allowed: boolean;
  code?:
    | "REQUIRE_OTP_CONFIRMATION"
    | "ORDER_DEPOSIT_REQUIRED"
    | "EXCEED_MANAGER_APPROVAL_LIMIT"
    | "MISSING_PAYMENT_TERM"
    | "CUSTOMER_PAYMENT_OVERDUE"
    | "DEBT_LIMIT_EXCEEDED";
  httpStatus?: 400 | 403;
  message?: string;
  otpReasonSummary: string;
  metrics: {
    orderPrice: number;
    hasCredit: boolean;
    debtLimit: number;
    paymentTermDays: number;
    currentDebt: number;
    debtToCheck: number;
    approvedDeposit: number;
    requiredDeposit: number;
  };
}

/**
 * Hàm dùng chung kiểm tra toàn bộ quy tắc duyệt đơn V2.2 cho cả updateStatusOrder và requestApprovalOTP.
 */
const evaluateOrderApprovalRules = async ({
  order,
  transaction,
}: {
  order: any;
  transaction?: Transaction;
}): Promise<OrderApprovalEvaluation> => {
  const payment = order.Customer?.payment;
  const hasCredit = Boolean(payment?.hasCredit);
  const debtLimit = Number(payment?.debtLimit || 0);
  const paymentTermDays = Number(payment?.paymentTermDays || 0);
  const orderPrice = Number(order.totalPriceVAT || 0);

  const metrics = {
    orderPrice,
    hasCredit,
    debtLimit,
    paymentTermDays,
    currentDebt: 0,
    debtToCheck: orderPrice,
    approvedDeposit: 0,
    requiredDeposit: 0,
  };

  // 1. Đơn giá 0đ -> Bắt buộc OTP
  if (Number(order.price ?? 0) <= 0) {
    return {
      allowed: false,
      code: "REQUIRE_OTP_CONFIRMATION",
      httpStatus: 400,
      message: "Đơn hàng có đơn giá 0đ, cần nhập mã OTP để duyệt đơn này!",
      otpReasonSummary: "Đơn hàng có đơn giá 0đ",
      metrics,
    };
  }

  // 2. CASE 4c: Khách hàng mới (hasCredit == false) -> Cọc >= 30% + còn lại <= 50tr
  if (!hasCredit) {
    const approvedDeposit = await debtRepository.getApprovedDepositByOrderId(
      order.orderId,
      transaction,
    );
    const requiredDeposit = Math.round(orderPrice * 0.3);
    metrics.approvedDeposit = approvedDeposit;
    metrics.requiredDeposit = requiredDeposit;

    if (approvedDeposit <= 0 || approvedDeposit < requiredDeposit) {
      return {
        allowed: false,
        code: "ORDER_DEPOSIT_REQUIRED",
        httpStatus: 400,
        message: `Khách hàng mới chưa có công nợ. Cần Kế toán duyệt cọc tối thiểu 30% (${requiredDeposit.toLocaleString()}đ), hiện mới có ${approvedDeposit.toLocaleString()}đ!`,
        otpReasonSummary: `Khách mới chưa đủ cọc 30% (đã cọc ${approvedDeposit.toLocaleString()}đ / yêu cầu ${requiredDeposit.toLocaleString()}đ)`,
        metrics,
      };
    }

    const remainingOrderAmount = Math.max(0, orderPrice - approvedDeposit);
    if (remainingOrderAmount > 50_000_000) {
      return {
        allowed: false,
        code: "EXCEED_MANAGER_APPROVAL_LIMIT",
        httpStatus: 403,
        message:
          "Số tiền còn lại của đơn vượt thẩm quyền duyệt của Quản lý kinh doanh (> 50 triệu). Vui lòng gửi lên Admin duyệt hoặc nhập OTP!",
        otpReasonSummary: `Vượt thẩm quyền QLKD (KH mới, còn phải thu ${remainingOrderAmount.toLocaleString()}đ > 50.000.000đ)`,
        metrics,
      };
    }

    return { allowed: true, otpReasonSummary: "Đủ điều kiện duyệt", metrics };
  }

  // 3. CASE 4a & 4b: Khách hàng cũ (hasCredit == true)
  if (!isCustomerPaymentConfigValid(payment)) {
    return {
      allowed: false,
      code: "MISSING_PAYMENT_TERM",
      httpStatus: 400,
      message: "Khách hàng chưa được cấu hình đầy đủ phương thức & hạn thanh toán!",
      otpReasonSummary: "Thiếu cấu hình kiểu thanh toán / ngày chốt",
      metrics,
    };
  }

  // Rule 1 Hướng B: paymentTermDays <= 3 VÀ (debtLimit > 0 ? debtLimit : orderPrice) <= 50tr
  const amountToCheck = debtLimit > 0 ? debtLimit : orderPrice;
  if (paymentTermDays > 3 || amountToCheck > 50_000_000) {
    const reasons: string[] = [];
    if (paymentTermDays > 3) reasons.push(`hạn thanh toán ${paymentTermDays} ngày > 3 ngày`);
    if (amountToCheck > 50_000_000) {
      reasons.push(
        debtLimit > 0
          ? `hạn mức ${debtLimit.toLocaleString()}đ > 50.000.000đ`
          : `giá trị đơn ${orderPrice.toLocaleString()}đ > 50.000.000đ`,
      );
    }

    return {
      allowed: false,
      code: "EXCEED_MANAGER_APPROVAL_LIMIT",
      httpStatus: 403,
      message: `Đơn hàng vượt thẩm quyền duyệt của Quản lý kinh doanh (${reasons.join(", ")}). Vui lòng gửi lên Admin duyệt hoặc nhập OTP!`,
      otpReasonSummary: `Vượt thẩm quyền QLKD (${reasons.join(", ")})`,
      metrics,
    };
  }

  // Rule 4a & 4b: Quá hạn thanh toán (dueDate < 00:00 hôm nay giờ VN)
  const isOverdue = await debtRepository.hasOverdueOutbound(order.customerId, transaction);
  if (isOverdue) {
    return {
      allowed: false,
      code: "CUSTOMER_PAYMENT_OVERDUE",
      httpStatus: 400,
      message: "Khách hàng có đơn hàng đã quá hạn thanh toán chưa tất toán. Không thể duyệt đơn!",
      otpReasonSummary: "Khách hàng có công nợ quá hạn thanh toán chưa tất toán",
      metrics,
    };
  }

  // Rule 4b: Trần hạn mức (chỉ check khi debtLimit > 0)
  if (debtLimit > 0) {
    const currentDebt = await debtRepository.getCustomerCurrentDebt(order.customerId, transaction);
    const debtToCheck = currentDebt + orderPrice;
    metrics.currentDebt = currentDebt;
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

  return { allowed: true, otpReasonSummary: "Đủ điều kiện duyệt", metrics };
};

export const adminService = {
  //===============================ADMIN CRUD=====================================

  getAllItems: async ({ model, options }: { model: any; options?: any }) => {
    try {
      const allItems = await CrudHelper.findAll({ model, options });
      return { message: "get all items successfully", data: allItems };
    } catch (error) {
      console.error("get all item failed:", error);
      throw AppError.ServerError();
    }
  },

  getItemById: async ({
    model,
    itemId,
    options,
  }: {
    model: any;
    itemId: number;
    options?: any;
  }) => {
    try {
      const item = await CrudHelper.findByPk({ model, id: itemId, options });
      if (!item) {
        throw AppError.NotFound("item not found", "ITEM_NOT_FOUND");
      }

      return { message: `get item by id: ${itemId}`, data: item };
    } catch (error) {
      console.error(`failed to get item by id: ${itemId}`, error);
      if (error instanceof AppError) throw error;
      throw AppError.ServerError();
    }
  },

  createNewItem: async ({ model, data }: { model: any; data: any }) => {
    try {
      return await runInTransaction(async (transaction) => {
        const newItem = await CrudHelper.createData({ model, data, transaction });
        return { message: "create item successfully", data: newItem };
      });
    } catch (error) {
      console.error("create item failed:", error);
      if (error instanceof AppError) throw error;
      throw AppError.ServerError();
    }
  },

  updateItem: async ({
    model,
    itemId,
    dataUpdated,
  }: {
    model: any;
    itemId: number;
    dataUpdated: any;
  }) => {
    try {
      return await runInTransaction(async (transaction) => {
        const primaryKey = model.primaryKeyAttributes[0]; // tự động lấy primary key của model

        const [affectedCount] = await CrudHelper.updateData({
          model,
          data: dataUpdated,
          options: { where: { [primaryKey]: itemId }, transaction },
        });

        if (affectedCount === 0) {
          throw AppError.NotFound("item not found", "ITEM_NOT_FOUND");
        }

        return { message: "update item successfully", data: { itemId, ...dataUpdated } };
      });
    } catch (error) {
      console.error("update item failed:", error);
      if (error instanceof AppError) throw error;
      throw AppError.ServerError();
    }
  },

  deleteItem: async ({ model, itemId }: { model: any; itemId: number }) => {
    try {
      const existedItem = await CrudHelper.findByPk({ model, id: itemId });
      if (!existedItem) {
        throw AppError.NotFound("item not found ", "ITEM_NOT_FOUND");
      }

      await existedItem.destroy();

      return { message: "delete item successfully" };
    } catch (error) {
      console.error("delete item failed:", error);
      if (error instanceof AppError) throw error;
      throw AppError.ServerError();
    }
  },

  //===============================ADMIN ORDER=====================================

  getOrderPending: async () => {
    try {
      const data = await adminRepository.findOrderPending();

      const customerIds = Array.from(new Set(data.map((o: any) => o.customerId).filter(Boolean)));
      const orderIds = data.map((o: any) => o.orderId).filter(Boolean);

      const [debtMap, overdueCustomerSet, depositMap] = await Promise.all([
        customerIds.length > 0
          ? debtRepository.getCustomersCurrentDebt(customerIds)
          : Promise.resolve(new Map<string, number>()),
        customerIds.length > 0
          ? debtRepository.getOverdueCustomerIds(customerIds)
          : Promise.resolve(new Set<string>()),
        orderIds.length > 0
          ? debtRepository.getApprovedDepositsByOrderIds(orderIds)
          : Promise.resolve(new Map<string, number>()),
      ]);

      for (const order of data) {
        if (order.Customer?.payment) {
          const currentDebt = debtMap.get(order.customerId) || 0;
          (order.Customer.payment as any).setDataValue("debtCurrent", Math.round(currentDebt));
        }
        (order as any).setDataValue("approvedDeposit", depositMap.get(order.orderId) || 0);
        (order as any).setDataValue("hasOverdueDebt", overdueCustomerSet.has(order.customerId));
      }

      return { message: "get all order have status:pending", data };
    } catch (error) {
      console.error("failed to get order pending", error);
      throw AppError.ServerError();
    }
  },

  updateStatusOrder: async ({
    req,
    orderId,
    newStatus,
    rejectReason,
    senderId,
    confirmationOTP,
  }: {
    req: Request;
    orderId: string;
    newStatus: OrderStatus;
    rejectReason: string;
    senderId: number;
    confirmOverLimit?: boolean;
    confirmationOTP?: number;
  }) => {
    try {
      const redisKey = `order_otp_code:${orderId}`;
      let shouldDeleteOtp = false;

      const result = await runInTransaction(async (transaction) => {
        if (!["accept", "reject"].includes(newStatus)) {
          throw AppError.BadRequest("Invalid status", "INVALID_STATUS");
        }

        const order = await adminRepository.findByOrderId(orderId, transaction);
        if (!order) {
          throw AppError.NotFound("Order not found", "ORDER_NOT_FOUND");
        }
        if (order.status !== "pending") {
          throw AppError.BadRequest(
            "Đơn hàng không ở trạng thái chờ duyệt",
            "ORDER_NOT_PENDING",
          );
        }

        const ownerId = order.userId;

        if (newStatus === "reject") {
          order.set({
            status: newStatus,
            rejectReason: rejectReason || "",
            isEscalated: false,
          });

          const type = RequestType.ORDER_REJECT;
          const config = REQUEST_CONFIG[type];
          if (!config) {
            throw AppError.BadRequest("Invalid request type", "INVALID_REQUEST_TYPE");
          }

          const user = await User.findOne({ where: { userId: senderId }, transaction });
          if (!user) {
            throw AppError.NotFound("User not found", "USER_NOT_FOUND");
          }

          const newNotif = await NotificationModel.create({
            title: config.titleCreate(),
            type: type,
            targetType: "user",
            senderId,
            senderName: user.fullName,
            senderDept: user.department,
            payload: {
              orderId,
              status: "pending",
              reason: rejectReason,
              action: RequestAction.RESPONSE,
            },
          });

          await UserNotifications.create({
            notificationId: newNotif.notificationId,
            receiverId: ownerId,
            receiverDept: order.User.department || null,
            isRead: false,
          });

          //socket
          req.io?.to(`user-${ownerId}`).emit("new-notification", newNotif);
        } else {
          const isAdmin = req.user.role === "admin";
          const isSalesManager =
            req.user.role === "manager" &&
            (req.user.department ?? "").toLowerCase() === "sale";

          if (!isAdmin) {
            if (!isSalesManager) {
              throw AppError.Forbidden("Bạn không có quyền duyệt đơn hàng", "FORBIDDEN_ACTION");
            }

            // RULE 5: Có OTP -> Verify kèm Snapshot (chống sửa đơn sau khi cấp OTP)
            if (confirmationOTP !== undefined && confirmationOTP !== null) {
              const rawOtp = await redisCache.get(redisKey);
              if (!rawOtp) {
                throw AppError.BadRequest("Mã OTP không hợp lệ hoặc đã hết hạn.", "INVALID_OTP");
              }

              let otpData: {
                code: number;
                customerId: string;
                totalPriceVAT: number;
                price: number;
              };
              try {
                otpData = JSON.parse(rawOtp);
              } catch {
                throw AppError.BadRequest("Mã OTP không hợp lệ hoặc đã hết hạn.", "INVALID_OTP");
              }

              const isCodeValid = Number(otpData.code) === Number(confirmationOTP);
              const isSnapshotMatch =
                otpData.customerId === order.customerId &&
                Number(otpData.totalPriceVAT) === Number(order.totalPriceVAT || 0) &&
                Number(otpData.price) === Number(order.price || 0);

              if (!isCodeValid || !isSnapshotMatch) {
                throw AppError.BadRequest(
                  "Mã OTP không hợp lệ hoặc thông tin đơn hàng đã bị thay đổi sau khi xin OTP.",
                  "INVALID_OTP",
                );
              }

              shouldDeleteOtp = true;
            } else {
              // Khóa hàng đợi theo khách hàng để chống race condition trên PM2 cluster
              await Customer.findByPk(order.customerId, {
                attributes: ["customerId"],
                transaction,
                lock: transaction.LOCK.UPDATE,
              });

              const evaluation = await evaluateOrderApprovalRules({ order, transaction });
              if (!evaluation.allowed) {
                if (evaluation.httpStatus === 403) {
                  throw AppError.Forbidden(evaluation.message!, evaluation.code!);
                }
                throw AppError.BadRequest(evaluation.message!, evaluation.code!);
              }
            }
          }

          //check type product
          const phiKhac = order.Product.typeProduct == "Phí Khác";
          order.set({
            status: phiKhac ? "planning" : newStatus,
            rejectReason: null,
            dayApproved: new Date(),
            isEscalated: false,
          });

          await OrderApproved.create({ orderId, approvedBy: req.user.fullName }, { transaction });

          let success;
          if (phiKhac) {
            success = await Inventory.create(
              {
                totalQtyInbound: order.quantityCustomer,
                qtyInventory: order.quantityCustomer,
                valueInventory: order.totalPrice,
                orderId,
              },
              { transaction },
            );
          } else {
            success = await inventoryService.createNewInventory(orderId, transaction);
          }

          //--------------------MEILISEARCH-----------------------
          if (success) {
            const inventory = await inventoryRepository.syncInventoryForMeili(orderId, transaction);

            if (inventory) {
              const flattenData = meiliTransformer.inventory(inventory);
              await meiliService.syncOrUpdateMeiliData({
                indexKey: MEILI_INDEX.INVENTORIES,
                data: flattenData,
                transaction,
              });
            }
          }
        }

        await order.save({ transaction });

        //--------------------MEILISEARCH-----------------------
        await meiliService.syncOrUpdateMeiliData({
          indexKey: MEILI_INDEX.ORDERS,
          data: { orderSortValue: order.orderSortValue, status: newStatus },
          transaction,
          isUpdate: true,
        });

        return { message: "Order status updated successfully" };
      });

      if (shouldDeleteOtp) {
        await redisCache.del(redisKey);
      }

      return result;
    } catch (error) {
      console.error("failed to update order", error);
      if (error instanceof AppError) throw error;
      throw AppError.ServerError();
    }
  },

  requestApprovalOTP: async ({
    orderId,
    requesterName,
  }: {
    orderId: string;
    requesterName: string;
  }) => {
    try {
      const order = await Order.findByPk(orderId, {
        attributes: ["orderId", "price", "totalPriceVAT", "customerId"],
        include: [
          {
            model: Customer,
            attributes: ["customerId", "customerName"],
            include: [
              {
                model: CustomerPayment,
                as: "payment",
                attributes: [
                  "debtCurrent",
                  "debtLimit",
                  "hasCredit",
                  "paymentType",
                  "closingDays",
                  "paymentTermDays",
                ],
              },
            ],
          },
        ],
      });

      if (!order) {
        throw AppError.NotFound("Không tìm thấy đơn hàng", "ORDER_NOT_FOUND");
      }

      const evaluation = await evaluateOrderApprovalRules({ order });
      if (evaluation.metrics.hasCredit && evaluation.metrics.currentDebt === 0) {
        evaluation.metrics.currentDebt = await debtRepository.getCustomerCurrentDebt(order.customerId);
      }

      const otp = Math.floor(1000 + Math.random() * 9000);
      const redisKey = `order_otp_code:${orderId}`;
      const snapshotPayload = JSON.stringify({
        code: otp,
        customerId: order.customerId,
        totalPriceVAT: Number(order.totalPriceVAT || 0),
        price: Number(order.price || 0),
      });

      await redisCache.set(redisKey, snapshotPayload, "EX", 1800);

      const customerName = order.Customer?.customerName || order.customerId;
      const message = orderApprovalReasonOtpTemplate({
        orderId,
        requesterName,
        customerName,
        reasonSummary: evaluation.otpReasonSummary,
        orderPrice: evaluation.metrics.orderPrice,
        currentDebt: evaluation.metrics.currentDebt,
        debtLimit: evaluation.metrics.debtLimit,
        paymentTermDays: evaluation.metrics.paymentTermDays,
        approvedDeposit: evaluation.metrics.approvedDeposit,
        requiredDeposit: evaluation.metrics.requiredDeposit,
        hasCredit: evaluation.metrics.hasCredit,
        otp,
      });

      sendTelegramAlertOtp(message);

      return {
        message: "Đã gửi mã OTP xác nhận tới Telegram. Mã có hiệu lực trong 30 phút!",
      };
    } catch (error) {
      console.error("Lỗi gửi OTP Telegram:", error);
      if (error instanceof AppError) throw error;
      throw AppError.ServerError();
    }
  },

  escalateOrderToAdmin: async ({
    req,
    orderId,
  }: {
    req: Request;
    orderId: string;
  }) => {
    try {
      const order = await runInTransaction(async (transaction) => {
        const foundOrder = await Order.findByPk(orderId, {
          include: [{ model: Customer, attributes: ["customerId", "customerName"] }],
          transaction,
          lock: transaction.LOCK.UPDATE,
        });

        if (!foundOrder) {
          throw AppError.NotFound("Order not found", "ORDER_NOT_FOUND");
        }
        if (foundOrder.status !== "pending") {
          throw AppError.BadRequest(
            "Chỉ có thể gửi yêu cầu lên Admin cho đơn hàng đang chờ duyệt",
            "ORDER_NOT_PENDING",
          );
        }
        if (foundOrder.isEscalated) {
          throw AppError.Conflict(
            "Đơn hàng này đã được gửi yêu cầu lên Admin duyệt trước đó",
            "ORDER_ALREADY_ESCALATED",
          );
        }

        await foundOrder.update({ isEscalated: true }, { transaction });
        return foundOrder;
      });

      const admins = await User.findAll({
        where: { role: "admin" },
        attributes: ["userId", "department"],
      });

      if (admins.length > 0) {
        const config = REQUEST_CONFIG[RequestType.ORDER_ESCALATE_ADMIN];
        const newNotif = await NotificationModel.create({
          title: config.titleCreate(orderId),
          type: RequestType.ORDER_ESCALATE_ADMIN,
          targetType: "user",
          senderId: req.user.userId,
          senderName: req.user.fullName,
          senderDept: req.user.department || "Sale",
          payload: {
            orderId,
            customerId: order.customerId,
            customerName: order.Customer?.customerName || "",
            action: RequestAction.REQUEST,
          },
        });

        await UserNotifications.bulkCreate(
          admins.map((a) => ({
            notificationId: newNotif.notificationId,
            receiverId: a.userId,
            receiverDept: a.department || null,
          })),
        );

        admins.forEach((a) => {
          req.io?.to(`user-${a.userId}`).emit("new-notification", newNotif);
        });
      }

      return { message: "Đã gửi yêu cầu duyệt đơn hàng lên Admin", data: order };
    } catch (error) {
      console.error("Error in escalateOrderToAdmin:", error);
      if (error instanceof AppError) throw error;
      throw AppError.ServerError();
    }
  },

  //===============================ADMIN USER======================================
  getAllUsers: async () => {
    try {
      const data = await adminRepository.getAllUser();
      return { message: "Get all users successfully (excluding admin)", data: data };
    } catch (error) {
      console.error("Error fetching users:", error);
      throw AppError.ServerError();
    }
  },

  updateUserRole: async (userId: number, newRole: userRole) => {
    try {
      return await runInTransaction(async (transaction) => {
        const validRoles = ["admin", "manager", "user"];
        if (!validRoles.includes(newRole)) {
          throw AppError.BadRequest("Invalid role provided", "INVALID_ROLE");
        }

        const user = await adminRepository.getUserByPk(userId, transaction);
        if (!user) {
          throw AppError.NotFound("User not found", "USER_NOT_FOUND");
        }

        user.role = newRole as "admin" | "manager" | "user";

        if (newRole === "admin") {
          user.permissions = ["all"];
        } else if (newRole === "manager") {
          if (!user.permissions || user.permissions.length === 0) {
            user.permissions = ["read"];
          }
        } else {
          user.permissions = ["read"];
        }

        await user.save({ transaction });

        const sanitizedData = user.toJSON() as Record<string, any>;
        delete sanitizedData.password;

        return { message: "User role updated successfully", data: sanitizedData };
      });
    } catch (error) {
      console.error("Error updating user role:", error);
      if (error instanceof AppError) throw error;
      throw AppError.ServerError();
    }
  },

  updatePermissions: async (userId: number, permissions: string | string[]) => {
    try {
      return await runInTransaction(async (transaction) => {
        // Validate permissions input
        if (!Array.isArray(permissions) || permissions.length === 0) {
          throw AppError.BadRequest("Invalid permissions format", "INVALID_PERMISSIONS_FORMAT");
        }

        // check valid permissions
        const invalid = permissions.filter((p) => !validPermissions.includes(p));
        if (invalid.length > 0) {
          throw AppError.BadRequest(
            `Invalid permissions: ${invalid.join(", ")}`,
            "INVALID_PERMISSIONS",
          );
        }

        const user = await adminRepository.getUserByPk(userId, transaction);
        if (!user) {
          throw AppError.NotFound("User not found", "USER_NOT_FOUND");
        }

        // Update user's permissions
        user.permissions = permissions;
        await user.save({ transaction });

        return { message: "Permissions updated successfully", data: user };
      });
    } catch (error) {
      console.error("Error updating permissions:", error);
      if (error instanceof AppError) throw error;
      throw AppError.ServerError();
    }
  },

  updateUserDepartment: async (userId: number, newDepartment: string) => {
    try {
      return await runInTransaction(async (transaction) => {
        const user = await adminRepository.getUserByPk(userId, transaction);
        if (!user) {
          throw AppError.NotFound("User not found", "USER_NOT_FOUND");
        }

        user.department = newDepartment;
        await user.save({ transaction });

        return { message: "User department updated successfully", data: user };
      });
    } catch (error) {
      console.error("Error updating user department:", error);
      if (error instanceof AppError) throw error;
      throw AppError.ServerError();
    }
  },

  resetPassword: async (userIds: number | number[], newPassword: string) => {
    try {
      return await runInTransaction(async (transaction) => {
        if (!Array.isArray(userIds) || userIds.length === 0 || !newPassword) {
          throw AppError.BadRequest(
            "userIds must be a non-empty array and newPassword is required",
            "INVALID_INPUT",
          );
        }
        const saltPassword = 10;
        const hashedPassword = await bcrypt.hash(newPassword, saltPassword);

        // Tìm và cập nhật tất cả user
        const updatedUserIds = [];
        for (const id of userIds) {
          const user = await adminRepository.getUserByPk(id, transaction);
          if (user) {
            user.password = hashedPassword;
            await user.save({ transaction });
            updatedUserIds.push(user.userId);
          }
        }

        if (updatedUserIds.length === 0) {
          throw AppError.NotFound("users not found to update", "USER_NOT_FOUND");
        }

        return { message: "Passwords reset successfully" };
      });
    } catch (error) {
      console.error("Error resetting passwords:", error);
      if (error instanceof AppError) throw error;
      throw AppError.ServerError();
    }
  },

  deleteUserById: async (userId: number) => {
    try {
      return await runInTransaction(async (transaction) => {
        const user = await adminRepository.getUserByPk(userId, transaction);
        if (!user) {
          throw AppError.NotFound("User not found", "USER_NOT_FOUND");
        }

        // const imageName = user.avatar;

        // await user.destroy({ transaction });

        // if (imageName && imageName.includes("cloudinary.com")) {
        //   const publicId = getCloudinaryPublicId(imageName);
        //   if (publicId) {
        //     await cloudinary.uploader.destroy(publicId);
        //   }
        // }

        return { message: "User deleted successfully" };
      });
    } catch (error) {
      console.error("Error deleting user:", error);
      if (error instanceof AppError) throw error;
      throw AppError.ServerError();
    }
  },
};
