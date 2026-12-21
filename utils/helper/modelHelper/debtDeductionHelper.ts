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
import {
  convertFreeSurplusToOrderDeposit,
  getAvailableSurplusSummaryForDeposit,
  saveCustomerSurplus,
} from "./surplusHelper";
import { getMinDepositRate } from "../paymentConfigValidator";
import { extractOrderGroupPrefix } from "./order/orderHelpers";
import { Order } from "../../../models/order/order";
import { Customer } from "../../../models/customer/customer";
import { customerSurplusRepo } from "../../../repository/debt/customerSurplusRepository";
import { debtDeductionRepository } from "../../../repository/debt/debtDeductionRepository";
import { dayjsUtc, VN_TZ } from "../../../assets/configs/dayjs/dayjs.config";
import { escapeLike } from "../meiliSearchHelper";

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

/**
 * Kiểm tra điều kiện dùng tiền dư để cọc cho đơn hàng:
 * - Tiền dư tự do khả dụng (không gồm cọc đơn khác đang chạy) >= 30% tổng đơn nhóm
 * - Số tiền cọc nằm trong khoảng [>= 30% tổng đơn nhóm, <= tiền dư khả dụng]
 * - (Khi tạo/sửa) không vượt quá tổng giá trị đơn nhóm
 */
export const validateSurplusDepositRules = async ({
  customerId,
  orderGroupCode,
  amountRequested,
  excludeRequestId,
  checkPendingReservations = true,
  enforceMaxOrderTotal = true,
  transaction,
}: {
  customerId: string;
  orderGroupCode: string;
  amountRequested: number;
  excludeRequestId?: number;
  checkPendingReservations?: boolean;
  enforceMaxOrderTotal?: boolean;
  transaction?: Transaction;
}) => {
  const groupPrefix = extractOrderGroupPrefix(orderGroupCode);
  if (!groupPrefix) {
    throw AppError.BadRequest("Phiếu cọc thiếu mã đơn hàng tổng", "MISSING_ORDER_ID");
  }

  const [groupInfo, surplusSummary] = await Promise.all([
    debtRepository.getGroupTotalByOrderGroup(groupPrefix, transaction),
    getAvailableSurplusSummaryForDeposit({
      customerId,
      excludeRequestId,
      transaction,
    }),
  ]);

  const groupTotalPriceVAT = Number(groupInfo.totalPriceVAT || 0);
  if (groupTotalPriceVAT <= 0) {
    throw AppError.BadRequest(
      "Đơn hàng có tổng giá trị 0đ, không thể sử dụng tiền dư để cọc!",
      "INVALID_ORDER_TOTAL",
    );
  }

  const minDepositRate = getMinDepositRate();
  const depositPercent = Math.round(minDepositRate * 100);
  const requiredDeposit = Math.round(groupTotalPriceVAT * minDepositRate);
  const availableSurplus = checkPendingReservations
    ? surplusSummary.usableSurplusForDeposit
    : surplusSummary.freeSurplusBalance;

  if (availableSurplus < requiredDeposit) {
    throw AppError.BadRequest(
      `Tiền dư khả dụng (${Math.round(availableSurplus).toLocaleString()}đ) chưa đủ tối thiểu ${depositPercent}% giá trị đơn hàng (${requiredDeposit.toLocaleString()}đ) để cọc!`,
      "INSUFFICIENT_SURPLUS_FOR_DEPOSIT",
    );
  }

  if (amountRequested < requiredDeposit) {
    throw AppError.BadRequest(
      `Số tiền cọc từ tiền dư phải tối thiểu ${depositPercent}% giá trị đơn hàng (${requiredDeposit.toLocaleString()}đ)!`,
      "SURPLUS_DEPOSIT_BELOW_MINIMUM",
    );
  }

  if (amountRequested > availableSurplus) {
    throw AppError.BadRequest(
      `Số tiền cọc (${Math.round(amountRequested).toLocaleString()}đ) vượt quá tiền dư khả dụng (${Math.round(availableSurplus).toLocaleString()}đ)!`,
      "INSUFFICIENT_SURPLUS",
    );
  }

  if (enforceMaxOrderTotal && amountRequested > groupTotalPriceVAT) {
    throw AppError.BadRequest(
      `Số tiền cọc từ tiền dư không được vượt quá tổng giá trị đơn hàng (${Math.round(groupTotalPriceVAT).toLocaleString()}đ)!`,
      "DEPOSIT_EXCEEDS_ORDER_TOTAL",
    );
  }

  return {
    groupPrefix,
    groupTotalPriceVAT,
    requiredDeposit,
    availableSurplus,
    surplusSummary,
  };
};

/** Duyệt phiếu cọc ORDER_DEPOSIT:
 * - Nếu paymentMethod === "surplus": trích FIFO từ tiền dư tự do sang cọc ORDER_DEPOSIT cho đơn chỉ định
 * - Nếu chuyển khoản / tiền mặt: đưa toàn bộ tiền cọc mới vào CustomerSurplus & cộng surplusBalance
 */
export const processOrderDepositApproval = async ({
  request,
  transaction,
}: {
  request: DebtDeductionRequest;
  transaction: Transaction;
}): Promise<string> => {
  const groupCode = await validateOrderGroupActiveForDeposit(request.orderGroupCode, transaction);

  if (request.paymentMethod === "surplus") {
    const groupInfo = await debtRepository.getGroupTotalByOrderGroup(groupCode, transaction);
    const groupTotalPriceVAT = Number(groupInfo.totalPriceVAT || 0);
    if (groupTotalPriceVAT <= 0) {
      throw AppError.BadRequest(
        "Đơn hàng có tổng giá trị 0đ, không thể sử dụng tiền dư để cọc!",
        "INVALID_ORDER_TOTAL",
      );
    }

    const requiredDeposit = Math.round(groupTotalPriceVAT * getMinDepositRate());
    await convertFreeSurplusToOrderDeposit({
      customerId: request.customerId,
      amount: request.amountRequested,
      requestId: request.requestId,
      orderGroupCode: groupCode,
      minRequiredAmount: requiredDeposit,
      note: request.note,
      transaction,
    });

    return groupCode;
  }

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

export const resolveDebtDeductionFilterUserId = (currentUser: {
  userId: number;
  role?: string;
  department?: string;
}): number | undefined => {
  const dept = (currentUser.department ?? "").toLowerCase();
  const canViewAllRequests =
    currentUser.role === "admin" ||
    currentUser.role === "auditor" ||
    dept === "accountant" ||
    (currentUser.role === "manager" && dept === "sale");

  return canViewAllRequests ? undefined : currentUser.userId;
};

export const enrichDebtDeductionRows = async (rows: DebtDeductionRequest[]) => {
  if (rows.length === 0) return [];

  const customerIds = [...new Set(rows.map((r) => r.customerId))];
  const depositGroupCodes = [
    ...new Set(
      rows
        .filter((r) => r.requestType === "ORDER_DEPOSIT" && r.orderGroupCode)
        .map((r) => r.orderGroupCode as string),
    ),
  ];

  const [unpaidOutbounds, groupTotalsMap, surplusMap] = await Promise.all([
    customerIds.length > 0
      ? debtRepository.findOutboundUnpaid({
          customerId: customerIds,
          includeCustomer: false,
        })
      : Promise.resolve([]),
    depositGroupCodes.length > 0
      ? debtRepository.getGroupTotalsByOrderGroups(depositGroupCodes)
      : Promise.resolve(new Map<string, { totalPriceVAT: number; itemCount: number }>()),
    customerIds.length > 0
      ? customerSurplusRepo.getSurplusBalancesByCustomers({ customerIds })
      : Promise.resolve(new Map<string, number>()),
  ]);

  const debtMap = new Map<string, number>();
  unpaidOutbounds.forEach((ob: any) => {
    const current = debtMap.get(ob.customerId) || 0;
    debtMap.set(ob.customerId, current + (Number(ob.remainingAmount) || 0));
  });

  const minDepositRate = getMinDepositRate();
  return rows.map((item) => {
    const plainItem = item.get ? item.get({ plain: true }) : item;
    const groupInfo = item.orderGroupCode ? groupTotalsMap.get(item.orderGroupCode) : undefined;
    return {
      ...plainItem,
      currentDebt: Math.round(debtMap.get(item.customerId) || 0),
      surplusBalance: Math.round(surplusMap.get(item.customerId) || 0),
      groupTotalPriceVAT: groupInfo?.totalPriceVAT ?? null,
      itemCount: groupInfo?.itemCount ?? null,
      minDepositRate,
    };
  });
};

export const searchDebtDeductionMySqlFallback = async ({
  field,
  keyword,
  page,
  pageSize,
  requestType,
  startDate,
  endDate,
  filterUserId,
}: {
  field: string;
  keyword: string;
  page: number;
  pageSize: number;
  requestType?: string;
  startDate?: string;
  endDate?: string;
  filterUserId?: number;
}) => {
  const whereCondition: any = { status: "approved" };
  if (requestType) whereCondition.requestType = requestType;
  if (filterUserId) whereCondition.userId = filterUserId;

  if (field === "createdAt") {
    if (!startDate || !endDate) {
      return { rows: [], totalDebt: 0, totalPages: 0 };
    }
    whereCondition.createdAt = {
      [Op.between]: [
        dayjsUtc.tz(startDate, VN_TZ).startOf("day").toDate(),
        dayjsUtc.tz(endDate, VN_TZ).endOf("day").toDate(),
      ],
    };
  } else {
    const likePattern = `%${escapeLike(keyword)}%`;
    if (field === "customerName") {
      const matchedCustomers = await Customer.findAll({
        where: { customerName: { [Op.like]: likePattern } },
        attributes: ["customerId"],
        raw: true,
        limit: 500,
      });
      const matchedCustomerIds = matchedCustomers.map((c) => c.customerId);
      if (matchedCustomerIds.length === 0) {
        return { rows: [], totalDebt: 0, totalPages: 0 };
      }
      whereCondition.customerId = { [Op.in]: matchedCustomerIds };
    } else if (field === "orderGroupCode" || field === "requestedBy") {
      whereCondition[field] = { [Op.like]: likePattern };
    }
  }

  const fallbackOptions = debtDeductionRepository.buildDebtDeductionOptions({
    whereCondition,
  });
  fallbackOptions.offset = (page - 1) * pageSize;
  fallbackOptions.limit = pageSize + 1;
  fallbackOptions.order = [
    ["createdAt", "DESC"],
    ["requestId", "DESC"],
  ];

  const rows = await DebtDeductionRequest.findAll(fallbackOptions);
  const hasMore = rows.length > pageSize;
  const finalRows = hasMore ? rows.slice(0, pageSize) : rows;

  return {
    rows: finalRows,
    totalDebt: finalRows.length === 0 ? 0 : (page - 1) * pageSize + finalRows.length + (hasMore ? 1 : 0),
    totalPages: finalRows.length === 0 ? 0 : hasMore ? page + 1 : page,
  };
};
