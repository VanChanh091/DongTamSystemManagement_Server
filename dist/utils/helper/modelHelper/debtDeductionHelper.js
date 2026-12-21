"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.searchDebtDeductionMySqlFallback = exports.enrichDebtDeductionRows = exports.resolveDebtDeductionFilterUserId = exports.processOrderDepositApproval = exports.validateSurplusDepositRules = exports.validateOrderGroupActiveForDeposit = exports.processDebtDeductionApproval = exports.sendApprovalNotification = exports.sendNotificationToManagers = void 0;
const sequelize_1 = require("sequelize");
const debtDeductionRequest_1 = require("../../../models/debt/debtDeductionRequest");
const notification_1 = require("../../../models/notification/notification");
const userNotifications_1 = require("../../../models/notification/userNotifications");
const user_1 = require("../../../models/user/user");
const requestType_1 = require("../../../service/notification/requestType");
const appError_1 = require("../../appError");
const socket_1 = require("../../socket/socket");
const debtRepository_1 = require("../../../repository/debt/debtRepository");
const core_debt_helper_1 = require("../core_debt_helper");
const surplusHelper_1 = require("./surplusHelper");
const paymentConfigValidator_1 = require("../paymentConfigValidator");
const orderHelpers_1 = require("./order/orderHelpers");
const order_1 = require("../../../models/order/order");
const customer_1 = require("../../../models/customer/customer");
const customerSurplusRepository_1 = require("../../../repository/debt/customerSurplusRepository");
const debtDeductionRepository_1 = require("../../../repository/debt/debtDeductionRepository");
const dayjs_config_1 = require("../../../assets/configs/dayjs/dayjs.config");
const meiliSearchHelper_1 = require("../meiliSearchHelper");
//helpers
const sendNotificationToManagers = async ({ sender, customerName, amountRequested, typeConfig, titleArg, extraPayload, }) => {
    try {
        const managers = await user_1.User.findAll({
            where: { role: ["manager"], department: "Accountant" },
            attributes: ["userId", "department"],
        });
        if (managers.length === 0)
            return;
        const config = requestType_1.REQUEST_CONFIG[typeConfig];
        if (!config) {
            throw appError_1.AppError.BadRequest("Invalid request type", "INVALID_REQUEST_TYPE");
        }
        const notif = await notification_1.NotificationModel.create({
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
                action: requestType_1.RequestAction.REQUEST,
            },
        });
        await userNotifications_1.UserNotifications.bulkCreate(managers.map((m) => ({
            notificationId: notif.notificationId,
            receiverId: m.userId,
            receiverDept: m.department || null,
        })));
        const io = (0, socket_1.getIO)();
        managers.forEach((m) => {
            io.to(`user-${m.userId}`).emit("new-notification", notif);
        });
    }
    catch (error) {
        console.error("Error in send Notification To Managers:", error);
        if (error instanceof appError_1.AppError)
            throw error;
    }
};
exports.sendNotificationToManagers = sendNotificationToManagers;
const sendApprovalNotification = async ({ receiverId, sender, title, type, payload, }) => {
    try {
        const notif = await notification_1.NotificationModel.create({
            title,
            type,
            targetType: "user",
            senderId: sender.userId,
            senderName: sender.fullName,
            senderDept: sender.department || "Manager",
            payload,
        });
        await userNotifications_1.UserNotifications.create({
            notificationId: notif.notificationId,
            receiverId,
            receiverDept: null,
            isRead: false,
        });
        const io = (0, socket_1.getIO)();
        io.to(`user-${receiverId}`).emit("new-notification", notif);
    }
    catch (error) {
        console.error("Không thể gửi thông báo duyệt/từ chối:", error);
    }
};
exports.sendApprovalNotification = sendApprovalNotification;
const processDebtDeductionApproval = async ({ request, transaction, }) => {
    const customerOutbounds = await debtRepository_1.debtRepository.findOutboundUnpaid({
        customerId: request.customerId,
        transaction,
        lock: transaction.LOCK.UPDATE,
        includeCustomer: false,
    });
    const updatedOutboundMap = new Map();
    const allocationsToCreate = [];
    // Tái sử dụng engine cấn trừ FIFO (nếu KH nợ 0đ thì excessAmount = toàn bộ amountRequested)
    const excessAmount = (0, core_debt_helper_1.coreCustomerPayment)({
        amount: request.amountRequested,
        paymentMethod: request.paymentMethod,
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
        const bulkUpdateData = Array.from(updatedOutboundMap.values()).map(({ outbound, paidAmount, remainingAmount }) => ({
            ...outbound,
            paidAmount,
            remainingAmount,
            status: remainingAmount === 0 ? "paid" : "partial",
        }));
        await debtRepository_1.debtRepository.bulkUpdateOutboundStatus(bulkUpdateData, transaction);
    }
    // Bulk create chi tiết phân bổ tiền
    if (allocationsToCreate.length > 0) {
        await debtRepository_1.debtRepository.bulkCreatePaymentAllocation(allocationsToCreate, transaction);
    }
    // Lưu phần tiền dư vào tài khoản tiền dư khách hàng để tự động trừ ở PXK sau
    if (excessAmount >= 1) {
        await (0, surplusHelper_1.saveCustomerSurplus)({
            customerId: request.customerId,
            amount: excessAmount,
            sourceType: "DEBT_DEDUCTION",
            requestId: request.requestId,
            paymentMethod: request.paymentMethod,
            note: request.note || "Tiền dư từ cấn trừ công nợ",
            transaction,
        });
    }
    const allocatedTotal = (0, core_debt_helper_1.round2)(request.amountRequested - excessAmount);
    return { allocatedTotal, excessAmount };
};
exports.processDebtDeductionApproval = processDebtDeductionApproval;
const validateOrderGroupActiveForDeposit = async (rawOrderGroupCode, transaction) => {
    const groupPrefix = (0, orderHelpers_1.extractOrderGroupPrefix)(rawOrderGroupCode || "");
    if (!groupPrefix) {
        throw appError_1.AppError.BadRequest("Phiếu cọc thiếu mã đơn hàng tổng", "MISSING_ORDER_ID");
    }
    const groupOrders = await order_1.Order.findAll({
        where: { orderId: { [sequelize_1.Op.like]: `${groupPrefix}%` } },
        attributes: ["orderId", "status"],
        raw: true,
        transaction,
    });
    const hasActiveOrder = groupOrders.some((o) => (0, orderHelpers_1.extractOrderGroupPrefix)(o.orderId) === groupPrefix && !["reject", "stop"].includes(o.status));
    if (!hasActiveOrder) {
        throw appError_1.AppError.BadRequest("Đơn hàng không tồn tại hoặc tất cả mã hàng đã bị từ chối/hủy!", "ORDER_REJECTED_OR_INVALID");
    }
    return groupPrefix;
};
exports.validateOrderGroupActiveForDeposit = validateOrderGroupActiveForDeposit;
/**
 * Kiểm tra điều kiện dùng tiền dư để cọc cho đơn hàng:
 * - Tiền dư tự do khả dụng (không gồm cọc đơn khác đang chạy) >= 30% tổng đơn nhóm
 * - Số tiền cọc nằm trong khoảng [>= 30% tổng đơn nhóm, <= tiền dư khả dụng]
 * - (Khi tạo/sửa) không vượt quá tổng giá trị đơn nhóm
 */
const validateSurplusDepositRules = async ({ customerId, orderGroupCode, amountRequested, excludeRequestId, checkPendingReservations = true, enforceMaxOrderTotal = true, transaction, }) => {
    const groupPrefix = (0, orderHelpers_1.extractOrderGroupPrefix)(orderGroupCode);
    if (!groupPrefix) {
        throw appError_1.AppError.BadRequest("Phiếu cọc thiếu mã đơn hàng tổng", "MISSING_ORDER_ID");
    }
    const [groupInfo, surplusSummary] = await Promise.all([
        debtRepository_1.debtRepository.getGroupTotalByOrderGroup(groupPrefix, transaction),
        (0, surplusHelper_1.getAvailableSurplusSummaryForDeposit)({
            customerId,
            excludeRequestId,
            transaction,
        }),
    ]);
    const groupTotalPriceVAT = Number(groupInfo.totalPriceVAT || 0);
    if (groupTotalPriceVAT <= 0) {
        throw appError_1.AppError.BadRequest("Đơn hàng có tổng giá trị 0đ, không thể sử dụng tiền dư để cọc!", "INVALID_ORDER_TOTAL");
    }
    const minDepositRate = (0, paymentConfigValidator_1.getMinDepositRate)();
    const depositPercent = Math.round(minDepositRate * 100);
    const requiredDeposit = Math.round(groupTotalPriceVAT * minDepositRate);
    const availableSurplus = checkPendingReservations
        ? surplusSummary.usableSurplusForDeposit
        : surplusSummary.freeSurplusBalance;
    if (availableSurplus < requiredDeposit) {
        throw appError_1.AppError.BadRequest(`Tiền dư khả dụng (${Math.round(availableSurplus).toLocaleString()}đ) chưa đủ tối thiểu ${depositPercent}% giá trị đơn hàng (${requiredDeposit.toLocaleString()}đ) để cọc!`, "INSUFFICIENT_SURPLUS_FOR_DEPOSIT");
    }
    if (amountRequested < requiredDeposit) {
        throw appError_1.AppError.BadRequest(`Số tiền cọc từ tiền dư phải tối thiểu ${depositPercent}% giá trị đơn hàng (${requiredDeposit.toLocaleString()}đ)!`, "SURPLUS_DEPOSIT_BELOW_MINIMUM");
    }
    if (amountRequested > availableSurplus) {
        throw appError_1.AppError.BadRequest(`Số tiền cọc (${Math.round(amountRequested).toLocaleString()}đ) vượt quá tiền dư khả dụng (${Math.round(availableSurplus).toLocaleString()}đ)!`, "INSUFFICIENT_SURPLUS");
    }
    if (enforceMaxOrderTotal && amountRequested > groupTotalPriceVAT) {
        throw appError_1.AppError.BadRequest(`Số tiền cọc từ tiền dư không được vượt quá tổng giá trị đơn hàng (${Math.round(groupTotalPriceVAT).toLocaleString()}đ)!`, "DEPOSIT_EXCEEDS_ORDER_TOTAL");
    }
    return {
        groupPrefix,
        groupTotalPriceVAT,
        requiredDeposit,
        availableSurplus,
        surplusSummary,
    };
};
exports.validateSurplusDepositRules = validateSurplusDepositRules;
/** Duyệt phiếu cọc ORDER_DEPOSIT:
 * - Nếu paymentMethod === "surplus": trích FIFO từ tiền dư tự do sang cọc ORDER_DEPOSIT cho đơn chỉ định
 * - Nếu chuyển khoản / tiền mặt: đưa toàn bộ tiền cọc mới vào CustomerSurplus & cộng surplusBalance
 */
const processOrderDepositApproval = async ({ request, transaction, }) => {
    const groupCode = await (0, exports.validateOrderGroupActiveForDeposit)(request.orderGroupCode, transaction);
    if (request.paymentMethod === "surplus") {
        const groupInfo = await debtRepository_1.debtRepository.getGroupTotalByOrderGroup(groupCode, transaction);
        const groupTotalPriceVAT = Number(groupInfo.totalPriceVAT || 0);
        if (groupTotalPriceVAT <= 0) {
            throw appError_1.AppError.BadRequest("Đơn hàng có tổng giá trị 0đ, không thể sử dụng tiền dư để cọc!", "INVALID_ORDER_TOTAL");
        }
        const requiredDeposit = Math.round(groupTotalPriceVAT * (0, paymentConfigValidator_1.getMinDepositRate)());
        await (0, surplusHelper_1.convertFreeSurplusToOrderDeposit)({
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
    await (0, surplusHelper_1.saveCustomerSurplus)({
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
exports.processOrderDepositApproval = processOrderDepositApproval;
const resolveDebtDeductionFilterUserId = (currentUser) => {
    const dept = (currentUser.department ?? "").toLowerCase();
    const canViewAllRequests = currentUser.role === "admin" ||
        currentUser.role === "auditor" ||
        dept === "accountant" ||
        (currentUser.role === "manager" && dept === "sale");
    return canViewAllRequests ? undefined : currentUser.userId;
};
exports.resolveDebtDeductionFilterUserId = resolveDebtDeductionFilterUserId;
const enrichDebtDeductionRows = async (rows) => {
    if (rows.length === 0)
        return [];
    const customerIds = [...new Set(rows.map((r) => r.customerId))];
    const depositGroupCodes = [
        ...new Set(rows
            .filter((r) => r.requestType === "ORDER_DEPOSIT" && r.orderGroupCode)
            .map((r) => r.orderGroupCode)),
    ];
    const [unpaidOutbounds, groupTotalsMap, surplusMap] = await Promise.all([
        customerIds.length > 0
            ? debtRepository_1.debtRepository.findOutboundUnpaid({
                customerId: customerIds,
                includeCustomer: false,
            })
            : Promise.resolve([]),
        depositGroupCodes.length > 0
            ? debtRepository_1.debtRepository.getGroupTotalsByOrderGroups(depositGroupCodes)
            : Promise.resolve(new Map()),
        customerIds.length > 0
            ? customerSurplusRepository_1.customerSurplusRepo.getSurplusBalancesByCustomers({ customerIds })
            : Promise.resolve(new Map()),
    ]);
    const debtMap = new Map();
    unpaidOutbounds.forEach((ob) => {
        const current = debtMap.get(ob.customerId) || 0;
        debtMap.set(ob.customerId, current + (Number(ob.remainingAmount) || 0));
    });
    const minDepositRate = (0, paymentConfigValidator_1.getMinDepositRate)();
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
exports.enrichDebtDeductionRows = enrichDebtDeductionRows;
const searchDebtDeductionMySqlFallback = async ({ field, keyword, page, pageSize, requestType, startDate, endDate, filterUserId, }) => {
    const whereCondition = { status: "approved" };
    if (requestType)
        whereCondition.requestType = requestType;
    if (filterUserId)
        whereCondition.userId = filterUserId;
    if (field === "createdAt") {
        if (!startDate || !endDate) {
            return { rows: [], totalDebt: 0, totalPages: 0 };
        }
        whereCondition.createdAt = {
            [sequelize_1.Op.between]: [
                dayjs_config_1.dayjsUtc.tz(startDate, dayjs_config_1.VN_TZ).startOf("day").toDate(),
                dayjs_config_1.dayjsUtc.tz(endDate, dayjs_config_1.VN_TZ).endOf("day").toDate(),
            ],
        };
    }
    else {
        const likePattern = `%${(0, meiliSearchHelper_1.escapeLike)(keyword)}%`;
        if (field === "customerName") {
            const matchedCustomers = await customer_1.Customer.findAll({
                where: { customerName: { [sequelize_1.Op.like]: likePattern } },
                attributes: ["customerId"],
                raw: true,
                limit: 500,
            });
            const matchedCustomerIds = matchedCustomers.map((c) => c.customerId);
            if (matchedCustomerIds.length === 0) {
                return { rows: [], totalDebt: 0, totalPages: 0 };
            }
            whereCondition.customerId = { [sequelize_1.Op.in]: matchedCustomerIds };
        }
        else if (field === "orderGroupCode" || field === "requestedBy") {
            whereCondition[field] = { [sequelize_1.Op.like]: likePattern };
        }
    }
    const fallbackOptions = debtDeductionRepository_1.debtDeductionRepository.buildDebtDeductionOptions({
        whereCondition,
    });
    fallbackOptions.offset = (page - 1) * pageSize;
    fallbackOptions.limit = pageSize + 1;
    fallbackOptions.order = [
        ["createdAt", "DESC"],
        ["requestId", "DESC"],
    ];
    const rows = await debtDeductionRequest_1.DebtDeductionRequest.findAll(fallbackOptions);
    const hasMore = rows.length > pageSize;
    const finalRows = hasMore ? rows.slice(0, pageSize) : rows;
    return {
        rows: finalRows,
        totalDebt: finalRows.length === 0 ? 0 : (page - 1) * pageSize + finalRows.length + (hasMore ? 1 : 0),
        totalPages: finalRows.length === 0 ? 0 : hasMore ? page + 1 : page,
    };
};
exports.searchDebtDeductionMySqlFallback = searchDebtDeductionMySqlFallback;
//# sourceMappingURL=debtDeductionHelper.js.map