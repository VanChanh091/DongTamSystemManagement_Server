"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.adminService = void 0;
const dotenv_1 = __importDefault(require("dotenv"));
dotenv_1.default.config();
const bcrypt_1 = __importDefault(require("bcrypt"));
const appError_1 = require("../../utils/appError");
const meiliService_1 = require("../system/meiliService");
const user_1 = require("../../models/user/user");
const customer_1 = require("../../models/customer/customer");
const order_1 = require("../../models/order/order");
const orderApproved_1 = require("../../models/order/orderApproved");
const inventoryService_1 = require("../inventory/inventoryService");
const redis_connect_1 = __importDefault(require("../../assets/configs/connect/redis.connect"));
const debtRepository_1 = require("../../repository/debt/debtRepository");
const inventory_1 = require("../../models/warehouse/inventory/inventory");
const customerPayment_1 = require("../../models/customer/customerPayment");
const transactionHelper_1 = require("../../utils/helper/transactionHelper");
const labelFields_1 = require("../../assets/labelFields");
const adminRepository_1 = require("../../repository/admin/adminRepository");
const notification_1 = require("../../models/notification/notification");
const crud_helper_repository_1 = require("../../repository/helper/crud.helper.repository");
const telegramSendAlert_1 = require("../../utils/telegram/telegramSendAlert");
const telegramTemplates_1 = require("../../utils/telegram/telegramTemplates");
const userNotifications_1 = require("../../models/notification/userNotifications");
const inventoryRepository_1 = require("../../repository/warehouse/inventoryRepository");
const meiliTransformer_1 = require("../../assets/configs/meilisearch/meiliTransformer");
const requestType_1 = require("../notification/requestType");
const paymentConfigValidator_1 = require("../../utils/helper/paymentConfigValidator");
/**
 * Hàm dùng chung kiểm tra toàn bộ quy tắc duyệt đơn V2.2 cho cả updateStatusOrder và requestApprovalOTP.
 */
const evaluateOrderApprovalRules = async ({ order, transaction, }) => {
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
        const approvedDeposit = await debtRepository_1.debtRepository.getApprovedDepositByOrderId(order.orderId, transaction);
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
                message: "Số tiền còn lại của đơn vượt thẩm quyền duyệt của Quản lý kinh doanh (> 50 triệu). Vui lòng gửi lên Admin duyệt hoặc nhập OTP!",
                otpReasonSummary: `Vượt thẩm quyền QLKD (KH mới, còn phải thu ${remainingOrderAmount.toLocaleString()}đ > 50.000.000đ)`,
                metrics,
            };
        }
        return { allowed: true, otpReasonSummary: "Đủ điều kiện duyệt", metrics };
    }
    // 3. CASE 4a & 4b: Khách hàng cũ (hasCredit == true)
    if (!(0, paymentConfigValidator_1.isCustomerPaymentConfigValid)(payment)) {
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
        const reasons = [];
        if (paymentTermDays > 3)
            reasons.push(`hạn thanh toán ${paymentTermDays} ngày > 3 ngày`);
        if (amountToCheck > 50_000_000) {
            reasons.push(debtLimit > 0
                ? `hạn mức ${debtLimit.toLocaleString()}đ > 50.000.000đ`
                : `giá trị đơn ${orderPrice.toLocaleString()}đ > 50.000.000đ`);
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
    const isOverdue = await debtRepository_1.debtRepository.hasOverdueOutbound(order.customerId, transaction);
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
        const currentDebt = await debtRepository_1.debtRepository.getCustomerCurrentDebt(order.customerId, transaction);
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
exports.adminService = {
    //===============================ADMIN CRUD=====================================
    getAllItems: async ({ model, options }) => {
        try {
            const allItems = await crud_helper_repository_1.CrudHelper.findAll({ model, options });
            return { message: "get all items successfully", data: allItems };
        }
        catch (error) {
            console.error("get all item failed:", error);
            throw appError_1.AppError.ServerError();
        }
    },
    getItemById: async ({ model, itemId, options, }) => {
        try {
            const item = await crud_helper_repository_1.CrudHelper.findByPk({ model, id: itemId, options });
            if (!item) {
                throw appError_1.AppError.NotFound("item not found", "ITEM_NOT_FOUND");
            }
            return { message: `get item by id: ${itemId}`, data: item };
        }
        catch (error) {
            console.error(`failed to get item by id: ${itemId}`, error);
            if (error instanceof appError_1.AppError)
                throw error;
            throw appError_1.AppError.ServerError();
        }
    },
    createNewItem: async ({ model, data }) => {
        try {
            return await (0, transactionHelper_1.runInTransaction)(async (transaction) => {
                const newItem = await crud_helper_repository_1.CrudHelper.createData({ model, data, transaction });
                return { message: "create item successfully", data: newItem };
            });
        }
        catch (error) {
            console.error("create item failed:", error);
            if (error instanceof appError_1.AppError)
                throw error;
            throw appError_1.AppError.ServerError();
        }
    },
    updateItem: async ({ model, itemId, dataUpdated, }) => {
        try {
            return await (0, transactionHelper_1.runInTransaction)(async (transaction) => {
                const primaryKey = model.primaryKeyAttributes[0]; // tự động lấy primary key của model
                const [affectedCount] = await crud_helper_repository_1.CrudHelper.updateData({
                    model,
                    data: dataUpdated,
                    options: { where: { [primaryKey]: itemId }, transaction },
                });
                if (affectedCount === 0) {
                    throw appError_1.AppError.NotFound("item not found", "ITEM_NOT_FOUND");
                }
                return { message: "update item successfully", data: { itemId, ...dataUpdated } };
            });
        }
        catch (error) {
            console.error("update item failed:", error);
            if (error instanceof appError_1.AppError)
                throw error;
            throw appError_1.AppError.ServerError();
        }
    },
    deleteItem: async ({ model, itemId }) => {
        try {
            const existedItem = await crud_helper_repository_1.CrudHelper.findByPk({ model, id: itemId });
            if (!existedItem) {
                throw appError_1.AppError.NotFound("item not found ", "ITEM_NOT_FOUND");
            }
            await existedItem.destroy();
            return { message: "delete item successfully" };
        }
        catch (error) {
            console.error("delete item failed:", error);
            if (error instanceof appError_1.AppError)
                throw error;
            throw appError_1.AppError.ServerError();
        }
    },
    //===============================ADMIN ORDER=====================================
    getOrderPending: async () => {
        try {
            const data = await adminRepository_1.adminRepository.findOrderPending();
            const customerIds = Array.from(new Set(data.map((o) => o.customerId).filter(Boolean)));
            const orderIds = data.map((o) => o.orderId).filter(Boolean);
            const [debtMap, overdueCustomerSet, depositMap] = await Promise.all([
                customerIds.length > 0
                    ? debtRepository_1.debtRepository.getCustomersCurrentDebt(customerIds)
                    : Promise.resolve(new Map()),
                customerIds.length > 0
                    ? debtRepository_1.debtRepository.getOverdueCustomerIds(customerIds)
                    : Promise.resolve(new Set()),
                orderIds.length > 0
                    ? debtRepository_1.debtRepository.getApprovedDepositsByOrderIds(orderIds)
                    : Promise.resolve(new Map()),
            ]);
            for (const order of data) {
                if (order.Customer?.payment) {
                    const currentDebt = debtMap.get(order.customerId) || 0;
                    order.Customer.payment.setDataValue("debtCurrent", Math.round(currentDebt));
                }
                order.setDataValue("approvedDeposit", depositMap.get(order.orderId) || 0);
                order.setDataValue("hasOverdueDebt", overdueCustomerSet.has(order.customerId));
            }
            return { message: "get all order have status:pending", data };
        }
        catch (error) {
            console.error("failed to get order pending", error);
            throw appError_1.AppError.ServerError();
        }
    },
    updateStatusOrder: async ({ req, orderId, newStatus, rejectReason, senderId, confirmationOTP, }) => {
        try {
            const redisKey = `order_otp_code:${orderId}`;
            let shouldDeleteOtp = false;
            const result = await (0, transactionHelper_1.runInTransaction)(async (transaction) => {
                if (!["accept", "reject"].includes(newStatus)) {
                    throw appError_1.AppError.BadRequest("Invalid status", "INVALID_STATUS");
                }
                const order = await adminRepository_1.adminRepository.findByOrderId(orderId, transaction);
                if (!order) {
                    throw appError_1.AppError.NotFound("Order not found", "ORDER_NOT_FOUND");
                }
                if (order.status !== "pending") {
                    throw appError_1.AppError.BadRequest("Đơn hàng không ở trạng thái chờ duyệt", "ORDER_NOT_PENDING");
                }
                const ownerId = order.userId;
                if (newStatus === "reject") {
                    order.set({
                        status: newStatus,
                        rejectReason: rejectReason || "",
                        isEscalated: false,
                    });
                    const type = requestType_1.RequestType.ORDER_REJECT;
                    const config = requestType_1.REQUEST_CONFIG[type];
                    if (!config) {
                        throw appError_1.AppError.BadRequest("Invalid request type", "INVALID_REQUEST_TYPE");
                    }
                    const user = await user_1.User.findOne({ where: { userId: senderId }, transaction });
                    if (!user) {
                        throw appError_1.AppError.NotFound("User not found", "USER_NOT_FOUND");
                    }
                    const newNotif = await notification_1.NotificationModel.create({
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
                            action: requestType_1.RequestAction.RESPONSE,
                        },
                    });
                    await userNotifications_1.UserNotifications.create({
                        notificationId: newNotif.notificationId,
                        receiverId: ownerId,
                        receiverDept: order.User.department || null,
                        isRead: false,
                    });
                    //socket
                    req.io?.to(`user-${ownerId}`).emit("new-notification", newNotif);
                }
                else {
                    const isAdmin = req.user.role === "admin";
                    const isSalesManager = req.user.role === "manager" &&
                        (req.user.department ?? "").toLowerCase() === "sale";
                    if (!isAdmin) {
                        if (!isSalesManager) {
                            throw appError_1.AppError.Forbidden("Bạn không có quyền duyệt đơn hàng", "FORBIDDEN_ACTION");
                        }
                        // RULE 5: Có OTP -> Verify kèm Snapshot (chống sửa đơn sau khi cấp OTP)
                        if (confirmationOTP !== undefined && confirmationOTP !== null) {
                            const rawOtp = await redis_connect_1.default.get(redisKey);
                            if (!rawOtp) {
                                throw appError_1.AppError.BadRequest("Mã OTP không hợp lệ hoặc đã hết hạn.", "INVALID_OTP");
                            }
                            let otpData;
                            try {
                                otpData = JSON.parse(rawOtp);
                            }
                            catch {
                                throw appError_1.AppError.BadRequest("Mã OTP không hợp lệ hoặc đã hết hạn.", "INVALID_OTP");
                            }
                            const isCodeValid = Number(otpData.code) === Number(confirmationOTP);
                            const isSnapshotMatch = otpData.customerId === order.customerId &&
                                Number(otpData.totalPriceVAT) === Number(order.totalPriceVAT || 0) &&
                                Number(otpData.price) === Number(order.price || 0);
                            if (!isCodeValid || !isSnapshotMatch) {
                                throw appError_1.AppError.BadRequest("Mã OTP không hợp lệ hoặc thông tin đơn hàng đã bị thay đổi sau khi xin OTP.", "INVALID_OTP");
                            }
                            shouldDeleteOtp = true;
                        }
                        else {
                            // Khóa hàng đợi theo khách hàng để chống race condition trên PM2 cluster
                            await customer_1.Customer.findByPk(order.customerId, {
                                attributes: ["customerId"],
                                transaction,
                                lock: transaction.LOCK.UPDATE,
                            });
                            const evaluation = await evaluateOrderApprovalRules({ order, transaction });
                            if (!evaluation.allowed) {
                                if (evaluation.httpStatus === 403) {
                                    throw appError_1.AppError.Forbidden(evaluation.message, evaluation.code);
                                }
                                throw appError_1.AppError.BadRequest(evaluation.message, evaluation.code);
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
                    await orderApproved_1.OrderApproved.create({ orderId, approvedBy: req.user.fullName }, { transaction });
                    let success;
                    if (phiKhac) {
                        success = await inventory_1.Inventory.create({
                            totalQtyInbound: order.quantityCustomer,
                            qtyInventory: order.quantityCustomer,
                            valueInventory: order.totalPrice,
                            orderId,
                        }, { transaction });
                    }
                    else {
                        success = await inventoryService_1.inventoryService.createNewInventory(orderId, transaction);
                    }
                    //--------------------MEILISEARCH-----------------------
                    if (success) {
                        const inventory = await inventoryRepository_1.inventoryRepository.syncInventoryForMeili(orderId, transaction);
                        if (inventory) {
                            const flattenData = meiliTransformer_1.meiliTransformer.inventory(inventory);
                            await meiliService_1.meiliService.syncOrUpdateMeiliData({
                                indexKey: labelFields_1.MEILI_INDEX.INVENTORIES,
                                data: flattenData,
                                transaction,
                            });
                        }
                    }
                }
                await order.save({ transaction });
                //--------------------MEILISEARCH-----------------------
                await meiliService_1.meiliService.syncOrUpdateMeiliData({
                    indexKey: labelFields_1.MEILI_INDEX.ORDERS,
                    data: { orderSortValue: order.orderSortValue, status: newStatus },
                    transaction,
                    isUpdate: true,
                });
                return { message: "Order status updated successfully" };
            });
            if (shouldDeleteOtp) {
                await redis_connect_1.default.del(redisKey);
            }
            return result;
        }
        catch (error) {
            console.error("failed to update order", error);
            if (error instanceof appError_1.AppError)
                throw error;
            throw appError_1.AppError.ServerError();
        }
    },
    requestApprovalOTP: async ({ orderId, requesterName, }) => {
        try {
            const order = await order_1.Order.findByPk(orderId, {
                attributes: ["orderId", "price", "totalPriceVAT", "customerId"],
                include: [
                    {
                        model: customer_1.Customer,
                        attributes: ["customerId", "customerName"],
                        include: [
                            {
                                model: customerPayment_1.CustomerPayment,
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
                throw appError_1.AppError.NotFound("Không tìm thấy đơn hàng", "ORDER_NOT_FOUND");
            }
            const evaluation = await evaluateOrderApprovalRules({ order });
            if (evaluation.metrics.hasCredit && evaluation.metrics.currentDebt === 0) {
                evaluation.metrics.currentDebt = await debtRepository_1.debtRepository.getCustomerCurrentDebt(order.customerId);
            }
            const otp = Math.floor(1000 + Math.random() * 9000);
            const redisKey = `order_otp_code:${orderId}`;
            const snapshotPayload = JSON.stringify({
                code: otp,
                customerId: order.customerId,
                totalPriceVAT: Number(order.totalPriceVAT || 0),
                price: Number(order.price || 0),
            });
            await redis_connect_1.default.set(redisKey, snapshotPayload, "EX", 1800);
            const customerName = order.Customer?.customerName || order.customerId;
            const message = (0, telegramTemplates_1.orderApprovalReasonOtpTemplate)({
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
            (0, telegramSendAlert_1.sendTelegramAlertOtp)(message);
            return {
                message: "Đã gửi mã OTP xác nhận tới Telegram. Mã có hiệu lực trong 30 phút!",
            };
        }
        catch (error) {
            console.error("Lỗi gửi OTP Telegram:", error);
            if (error instanceof appError_1.AppError)
                throw error;
            throw appError_1.AppError.ServerError();
        }
    },
    escalateOrderToAdmin: async ({ req, orderId, }) => {
        try {
            const order = await (0, transactionHelper_1.runInTransaction)(async (transaction) => {
                const foundOrder = await order_1.Order.findByPk(orderId, {
                    include: [{ model: customer_1.Customer, attributes: ["customerId", "customerName"] }],
                    transaction,
                    lock: transaction.LOCK.UPDATE,
                });
                if (!foundOrder) {
                    throw appError_1.AppError.NotFound("Order not found", "ORDER_NOT_FOUND");
                }
                if (foundOrder.status !== "pending") {
                    throw appError_1.AppError.BadRequest("Chỉ có thể gửi yêu cầu lên Admin cho đơn hàng đang chờ duyệt", "ORDER_NOT_PENDING");
                }
                if (foundOrder.isEscalated) {
                    throw appError_1.AppError.Conflict("Đơn hàng này đã được gửi yêu cầu lên Admin duyệt trước đó", "ORDER_ALREADY_ESCALATED");
                }
                await foundOrder.update({ isEscalated: true }, { transaction });
                return foundOrder;
            });
            const admins = await user_1.User.findAll({
                where: { role: "admin" },
                attributes: ["userId", "department"],
            });
            if (admins.length > 0) {
                const config = requestType_1.REQUEST_CONFIG[requestType_1.RequestType.ORDER_ESCALATE_ADMIN];
                const newNotif = await notification_1.NotificationModel.create({
                    title: config.titleCreate(orderId),
                    type: requestType_1.RequestType.ORDER_ESCALATE_ADMIN,
                    targetType: "user",
                    senderId: req.user.userId,
                    senderName: req.user.fullName,
                    senderDept: req.user.department || "Sale",
                    payload: {
                        orderId,
                        customerId: order.customerId,
                        customerName: order.Customer?.customerName || "",
                        action: requestType_1.RequestAction.REQUEST,
                    },
                });
                await userNotifications_1.UserNotifications.bulkCreate(admins.map((a) => ({
                    notificationId: newNotif.notificationId,
                    receiverId: a.userId,
                    receiverDept: a.department || null,
                })));
                admins.forEach((a) => {
                    req.io?.to(`user-${a.userId}`).emit("new-notification", newNotif);
                });
            }
            return { message: "Đã gửi yêu cầu duyệt đơn hàng lên Admin", data: order };
        }
        catch (error) {
            console.error("Error in escalateOrderToAdmin:", error);
            if (error instanceof appError_1.AppError)
                throw error;
            throw appError_1.AppError.ServerError();
        }
    },
    //===============================ADMIN USER======================================
    getAllUsers: async () => {
        try {
            const data = await adminRepository_1.adminRepository.getAllUser();
            return { message: "Get all users successfully (excluding admin)", data: data };
        }
        catch (error) {
            console.error("Error fetching users:", error);
            throw appError_1.AppError.ServerError();
        }
    },
    updateUserRole: async (userId, newRole) => {
        try {
            return await (0, transactionHelper_1.runInTransaction)(async (transaction) => {
                const validRoles = ["admin", "manager", "user"];
                if (!validRoles.includes(newRole)) {
                    throw appError_1.AppError.BadRequest("Invalid role provided", "INVALID_ROLE");
                }
                const user = await adminRepository_1.adminRepository.getUserByPk(userId, transaction);
                if (!user) {
                    throw appError_1.AppError.NotFound("User not found", "USER_NOT_FOUND");
                }
                user.role = newRole;
                if (newRole === "admin") {
                    user.permissions = ["all"];
                }
                else if (newRole === "manager") {
                    if (!user.permissions || user.permissions.length === 0) {
                        user.permissions = ["read"];
                    }
                }
                else {
                    user.permissions = ["read"];
                }
                await user.save({ transaction });
                const sanitizedData = user.toJSON();
                delete sanitizedData.password;
                return { message: "User role updated successfully", data: sanitizedData };
            });
        }
        catch (error) {
            console.error("Error updating user role:", error);
            if (error instanceof appError_1.AppError)
                throw error;
            throw appError_1.AppError.ServerError();
        }
    },
    updatePermissions: async (userId, permissions) => {
        try {
            return await (0, transactionHelper_1.runInTransaction)(async (transaction) => {
                // Validate permissions input
                if (!Array.isArray(permissions) || permissions.length === 0) {
                    throw appError_1.AppError.BadRequest("Invalid permissions format", "INVALID_PERMISSIONS_FORMAT");
                }
                // check valid permissions
                const invalid = permissions.filter((p) => !labelFields_1.validPermissions.includes(p));
                if (invalid.length > 0) {
                    throw appError_1.AppError.BadRequest(`Invalid permissions: ${invalid.join(", ")}`, "INVALID_PERMISSIONS");
                }
                const user = await adminRepository_1.adminRepository.getUserByPk(userId, transaction);
                if (!user) {
                    throw appError_1.AppError.NotFound("User not found", "USER_NOT_FOUND");
                }
                // Update user's permissions
                user.permissions = permissions;
                await user.save({ transaction });
                return { message: "Permissions updated successfully", data: user };
            });
        }
        catch (error) {
            console.error("Error updating permissions:", error);
            if (error instanceof appError_1.AppError)
                throw error;
            throw appError_1.AppError.ServerError();
        }
    },
    updateUserDepartment: async (userId, newDepartment) => {
        try {
            return await (0, transactionHelper_1.runInTransaction)(async (transaction) => {
                const user = await adminRepository_1.adminRepository.getUserByPk(userId, transaction);
                if (!user) {
                    throw appError_1.AppError.NotFound("User not found", "USER_NOT_FOUND");
                }
                user.department = newDepartment;
                await user.save({ transaction });
                return { message: "User department updated successfully", data: user };
            });
        }
        catch (error) {
            console.error("Error updating user department:", error);
            if (error instanceof appError_1.AppError)
                throw error;
            throw appError_1.AppError.ServerError();
        }
    },
    resetPassword: async (userIds, newPassword) => {
        try {
            return await (0, transactionHelper_1.runInTransaction)(async (transaction) => {
                if (!Array.isArray(userIds) || userIds.length === 0 || !newPassword) {
                    throw appError_1.AppError.BadRequest("userIds must be a non-empty array and newPassword is required", "INVALID_INPUT");
                }
                const saltPassword = 10;
                const hashedPassword = await bcrypt_1.default.hash(newPassword, saltPassword);
                // Tìm và cập nhật tất cả user
                const updatedUserIds = [];
                for (const id of userIds) {
                    const user = await adminRepository_1.adminRepository.getUserByPk(id, transaction);
                    if (user) {
                        user.password = hashedPassword;
                        await user.save({ transaction });
                        updatedUserIds.push(user.userId);
                    }
                }
                if (updatedUserIds.length === 0) {
                    throw appError_1.AppError.NotFound("users not found to update", "USER_NOT_FOUND");
                }
                return { message: "Passwords reset successfully" };
            });
        }
        catch (error) {
            console.error("Error resetting passwords:", error);
            if (error instanceof appError_1.AppError)
                throw error;
            throw appError_1.AppError.ServerError();
        }
    },
    deleteUserById: async (userId) => {
        try {
            return await (0, transactionHelper_1.runInTransaction)(async (transaction) => {
                const user = await adminRepository_1.adminRepository.getUserByPk(userId, transaction);
                if (!user) {
                    throw appError_1.AppError.NotFound("User not found", "USER_NOT_FOUND");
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
        }
        catch (error) {
            console.error("Error deleting user:", error);
            if (error instanceof appError_1.AppError)
                throw error;
            throw appError_1.AppError.ServerError();
        }
    },
};
//# sourceMappingURL=adminService.js.map