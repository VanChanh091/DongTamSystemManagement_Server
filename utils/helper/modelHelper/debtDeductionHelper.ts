import { Op, Transaction } from "sequelize";
import { DebtDeductionRequest } from "../../../models/debt/debtDeductionRequest";
import { NotificationModel } from "../../../models/notification/notification";
import { UserNotifications } from "../../../models/notification/userNotifications";
import { User } from "../../../models/user/user";
import { REQUEST_CONFIG, RequestAction } from "../../../service/notification/requestType";
import { AppError } from "../../appError";
import { getIO } from "../../socket/socket";
import { debtRepository } from "../../../repository/debt/debtRepository";
import { coreCustomerPayment, round2 } from "../core_debt_helper";
import { saveCustomerSurplus } from "./surplusHelper";
import { extractOrderGroupPrefix } from "./order/orderHelpers";
import { Order } from "../../../models/order/order";

//helpers
export const sendNotificationToManagers = async ({
  sender,
  customerName,
  amountRequested,
  typeConfig,
  titleArg,
  extraPayload,
}: {
  sender: { userId: number; fullName: string; department: string };
  customerName: string;
  amountRequested: number;
  typeConfig: string;
  titleArg?: string;
  extraPayload?: Record<string, any>;
}) => {
  try {
    const managers = await User.findAll({
      where: { role: ["manager"], department: "Accountant" },
      attributes: ["userId", "department"],
    });
    if (managers.length === 0) return;

    const config = REQUEST_CONFIG[typeConfig];
    if (!config) {
      throw AppError.BadRequest("Invalid request type", "INVALID_REQUEST_TYPE");
    }

    const notif = await NotificationModel.create({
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
        action: RequestAction.REQUEST,
      },
    });

    await UserNotifications.bulkCreate(
      managers.map((m) => ({
        notificationId: notif.notificationId,
        receiverId: m.userId,
        receiverDept: m.department || null,
      })),
    );

    const io = getIO();
    managers.forEach((m) => {
      io.to(`user-${m.userId}`).emit("new-notification", notif);
    });
  } catch (error) {
    console.error("Error in send Notification To Managers:", error);
    if (error instanceof AppError) throw error;
  }
};

export const sendApprovalNotification = async ({
  receiverId,
  sender,
  title,
  type,
  payload,
}: {
  receiverId: number;
  sender: { userId: number; fullName: string; department?: string };
  title: string;
  type: string;
  payload: Record<string, any>;
}) => {
  try {
    const notif = await NotificationModel.create({
      title,
      type,
      targetType: "user",
      senderId: sender.userId,
      senderName: sender.fullName,
      senderDept: sender.department || "Manager",
      payload,
    });

    await UserNotifications.create({
      notificationId: notif.notificationId,
      receiverId,
      receiverDept: null,
      isRead: false,
    });

    const io = getIO();
    io.to(`user-${receiverId}`).emit("new-notification", notif);
  } catch (error) {
    console.error("Không thể gửi thông báo duyệt/từ chối:", error);
  }
};

export const processDebtDeductionApproval = async ({
  request,
  transaction,
}: {
  request: DebtDeductionRequest;
  transaction: Transaction;
}) => {
  const customerOutbounds = await debtRepository.findOutboundUnpaid({
    customerId: request.customerId,
    transaction,
    lock: transaction.LOCK.UPDATE,
    includeCustomer: false,
  });

  const updatedOutboundMap = new Map();
  const allocationsToCreate: any[] = [];

  // Tái sử dụng engine cấn trừ FIFO (nếu KH nợ 0đ thì excessAmount = toàn bộ amountRequested)
  const excessAmount = coreCustomerPayment({
    amount: request.amountRequested,
    paymentMethod: request.paymentMethod as any,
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
    const bulkUpdateData = Array.from(updatedOutboundMap.values()).map(
      ({ outbound, paidAmount, remainingAmount }) => ({
        ...outbound,
        paidAmount,
        remainingAmount,
        status: remainingAmount === 0 ? "paid" : "partial",
      }),
    );
    await debtRepository.bulkUpdateOutboundStatus(bulkUpdateData, transaction);
  }

  // Bulk create chi tiết phân bổ tiền
  if (allocationsToCreate.length > 0) {
    await debtRepository.bulkCreatePaymentAllocation(allocationsToCreate, transaction);
  }

  // Lưu phần tiền dư vào tài khoản tiền dư khách hàng để tự động trừ ở PXK sau
  if (excessAmount >= 1) {
    await saveCustomerSurplus({
      customerId: request.customerId,
      amount: excessAmount,
      sourceType: "DEBT_DEDUCTION",
      requestId: request.requestId,
      paymentMethod: request.paymentMethod,
      note: request.note || "Tiền dư từ cấn trừ công nợ",
      transaction,
    });
  }

  const allocatedTotal = round2(request.amountRequested - excessAmount);
  return { allocatedTotal, excessAmount };
};

export const validateOrderGroupActiveForDeposit = async (
  rawOrderGroupCode: string | null | undefined,
  transaction: Transaction,
): Promise<string> => {
  const groupPrefix = extractOrderGroupPrefix(rawOrderGroupCode || "");
  if (!groupPrefix) {
    throw AppError.BadRequest("Phiếu cọc thiếu mã đơn hàng tổng", "MISSING_ORDER_ID");
  }

  const groupOrders = await Order.findAll({
    where: { orderId: { [Op.like]: `${groupPrefix}%` } },
    attributes: ["orderId", "status"],
    raw: true,
    transaction,
  });

  const hasActiveOrder = groupOrders.some(
    (o) =>
      extractOrderGroupPrefix(o.orderId) === groupPrefix && !["reject", "stop"].includes(o.status),
  );
  if (!hasActiveOrder) {
    throw AppError.BadRequest(
      "Đơn hàng không tồn tại hoặc tất cả mã hàng đã bị từ chối/hủy!",
      "ORDER_REJECTED_OR_INVALID",
    );
  }

  return groupPrefix;
};

/** Duyệt phiếu cọc ORDER_DEPOSIT và đưa ngay toàn bộ số tiền cọc vào CustomerSurplus của khách hàng. */
export const processOrderDepositApproval = async ({
  request,
  transaction,
}: {
  request: DebtDeductionRequest;
  transaction: Transaction;
}): Promise<string> => {
  const groupCode = await validateOrderGroupActiveForDeposit(request.orderGroupCode, transaction);

  await saveCustomerSurplus({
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
