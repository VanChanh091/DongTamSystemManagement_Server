"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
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
const redis_connect_1 = __importStar(require("../../assets/configs/connect/redis.connect"));
const debtRepository_1 = require("../../repository/debt/debtRepository");
const inventory_1 = require("../../models/warehouse/inventory/inventory");
const customerPayment_1 = require("../../models/customer/customerPayment");
const transactionHelper_1 = require("../../utils/helper/transactionHelper");
const labelFields_1 = require("../../assets/labelFields");
const adminRepository_1 = require("../../repository/admin/adminRepository");
const notificationRepository_1 = require("../../repository/notificationRepository");
const notification_1 = require("../../models/notification/notification");
const crud_helper_repository_1 = require("../../repository/helper/crud.helper.repository");
const telegramSendAlert_1 = require("../../utils/telegram/telegramSendAlert");
const paymentConfigValidator_1 = require("../../utils/helper/paymentConfigValidator");
const userNotifications_1 = require("../../models/notification/userNotifications");
const inventoryRepository_1 = require("../../repository/warehouse/inventoryRepository");
const meiliTransformer_1 = require("../../assets/configs/meilisearch/meiliTransformer");
const orderHelpers_1 = require("../../utils/helper/modelHelper/order/orderHelpers");
const telegramTemplates_1 = require("../../utils/telegram/telegramTemplates");
const requestType_1 = require("../notification/requestType");
const orderApprovalHelper_1 = require("../../utils/helper/modelHelper/order/orderApprovalHelper");
exports.adminService = {
    //===============================ADMIN CRUD=====================================
    getAllItems: async ({ model, options }) => {
        try {
            const allItems = await crud_helper_repository_1.CrudHelper.findAll({ model, options });
            return { message: "get all items successfully", data: allItems };
        }
        catch (error) {
            console.error("get all item failed:", error);
            throw appError_1.AppError.ServerError(error);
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
            if (error instanceof appError_1.AppError)
                throw error;
            console.error(`failed to get item by id: ${itemId}`, error);
            throw appError_1.AppError.ServerError(error);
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
            if (error instanceof appError_1.AppError)
                throw error;
            console.error("create item failed:", error);
            throw appError_1.AppError.ServerError(error);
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
            if (error instanceof appError_1.AppError)
                throw error;
            console.error("update item failed:", error);
            throw appError_1.AppError.ServerError(error);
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
            if (error instanceof appError_1.AppError)
                throw error;
            console.error("delete item failed:", error);
            throw appError_1.AppError.ServerError(error);
        }
    },
    //===============================ADMIN ORDER=====================================
    getOrderPending: async () => {
        try {
            const orders = await adminRepository_1.adminRepository.findOrderPending();
            if (!orders.length) {
                return { message: "get all order have status:pending", data: [] };
            }
            const customerIds = [...new Set(orders.map((o) => o.customerId).filter(Boolean))];
            const groupPrefixes = [
                ...new Set(orders.map((o) => (0, orderHelpers_1.extractOrderGroupPrefix)(o.orderId)).filter(Boolean)),
            ];
            const orderGroupPairs = orders
                .map((o) => ({
                customerId: o.customerId,
                groupPrefix: (0, orderHelpers_1.extractOrderGroupPrefix)(o.orderId),
            }))
                .filter((p) => Boolean(p.customerId && p.groupPrefix));
            const minDepositRate = (0, paymentConfigValidator_1.getMinDepositRate)();
            const [debtMap, pendingBreakdown, overdueSummaryMap, groupTotalsMap, depositMap, availableDepositMap,] = await Promise.all([
                customerIds.length
                    ? debtRepository_1.debtRepository.getCustomersCurrentDebt(customerIds)
                    : new Map(),
                customerIds.length
                    ? debtRepository_1.debtRepository.getCustomersPendingOutboundBreakdown(customerIds)
                    : {
                        pendingDebtByCustomer: new Map(),
                        unexportedByGroup: new Map(),
                    },
                customerIds.length
                    ? debtRepository_1.debtRepository.getCustomersOverdueSummary(customerIds)
                    : new Map(),
                groupPrefixes.length
                    ? debtRepository_1.debtRepository.getGroupTotalsByOrderGroups(groupPrefixes)
                    : new Map(),
                groupPrefixes.length
                    ? debtRepository_1.debtRepository.getApprovedDepositsByOrderGroups(groupPrefixes)
                    : new Map(),
                orderGroupPairs.length
                    ? debtRepository_1.debtRepository.getAvailableOrderDepositsByGroups(orderGroupPairs)
                    : new Map(),
            ]);
            const pendingOutboundDebtMap = pendingBreakdown.pendingDebtByCustomer;
            const unexportedByGroup = pendingBreakdown.unexportedByGroup;
            const escalatedOrderIds = orders.filter((o) => o.isEscalated).map((o) => o.orderId);
            const otpTtlMap = new Map();
            if (escalatedOrderIds.length && typeof redis_connect_1.safeRedis.ttl === "function") {
                const ttls = await Promise.all(escalatedOrderIds.map((id) => redis_connect_1.safeRedis.ttl(`order_otp_code:${id}`)));
                escalatedOrderIds.forEach((id, idx) => {
                    otpTtlMap.set(id, ttls[idx] ?? 0);
                });
            }
            const data = orders.map((order) => {
                const prefix = (0, orderHelpers_1.extractOrderGroupPrefix)(order.orderId);
                const groupInfo = groupTotalsMap.get(prefix);
                const groupKey = `${order.customerId}::${prefix}`;
                const groupUnexportedApproved = unexportedByGroup.get(groupKey) ?? 0;
                const remainingGroupDeposit = availableDepositMap.get(groupKey) ?? 0;
                const usableDeposit = Math.max(0, Math.round(remainingGroupDeposit - groupUnexportedApproved));
                const overdueInfo = overdueSummaryMap.get(order.customerId);
                return {
                    ...order.toJSON(),
                    Customer: order.Customer
                        ? {
                            ...order.Customer.toJSON(),
                            payment: order.Customer.payment
                                ? {
                                    ...order.Customer.payment.toJSON(),
                                    debtCurrent: Math.round(debtMap.get(order.customerId) ?? 0),
                                    pendingOutboundDebt: pendingOutboundDebtMap.get(order.customerId) ?? 0,
                                }
                                : null,
                        }
                        : null,
                    groupTotalPriceVAT: groupInfo?.totalPriceVAT ?? Number(order.totalPriceVAT || 0),
                    approvedDeposit: depositMap.get(prefix) ?? 0,
                    usableDeposit,
                    minDepositRate,
                    hasOverdueDebt: overdueInfo?.hasOverdueDebt ?? false,
                    maxOverdueDays: overdueInfo?.maxOverdueDays ?? 0,
                    totalOverdueAmount: overdueInfo?.totalOverdueAmount ?? 0,
                    otpRemainingSeconds: order.isEscalated ? (otpTtlMap.get(order.orderId) ?? 0) : 0,
                };
            });
            return { message: "get all order have status:pending", data };
        }
        catch (error) {
            if (error instanceof appError_1.AppError)
                throw error;
            console.error("failed to get order pending", error);
            throw appError_1.AppError.ServerError(error);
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
                    const isSalesManager = req.user.role === "manager" && (req.user.department ?? "").toLowerCase() === "sale";
                    if (!isAdmin) {
                        if (!isSalesManager) {
                            throw appError_1.AppError.Forbidden("Bạn không có quyền duyệt đơn hàng", "FORBIDDEN_ACTION");
                        }
                        // RULE 5: Có OTP -> Verify kèm Snapshot (chống sửa đơn sau khi cấp OTP)
                        if (confirmationOTP !== undefined && confirmationOTP !== null) {
                            const rawOtp = await (0, redis_connect_1.execRedisOtp)(() => redis_connect_1.default.get(redisKey));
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
                            await customer_1.Customer.findByPk(order.customerId, {
                                attributes: ["customerId"],
                                transaction,
                                lock: transaction.LOCK.UPDATE,
                            });
                            const evaluation = await (0, orderApprovalHelper_1.evaluateOrderApprovalRules)({ order, transaction });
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
                await redis_connect_1.safeRedis.del(redisKey);
            }
            return result;
        }
        catch (error) {
            if (error instanceof appError_1.AppError)
                throw error;
            console.error("failed to update order", error);
            throw appError_1.AppError.ServerError(error);
        }
    },
    requestApprovalOTP: async ({ orderId, requesterName, }) => {
        try {
            const order = await order_1.Order.findByPk(orderId, {
                attributes: ["orderId", "price", "totalPrice", "totalPriceVAT", "customerId"],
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
            const evaluation = await (0, orderApprovalHelper_1.evaluateOrderApprovalRules)({ order });
            if (evaluation.metrics.hasCredit && evaluation.metrics.currentDebt === 0) {
                const [currentDebt, pendingOutboundDebt] = await Promise.all([
                    debtRepository_1.debtRepository.getCustomerCurrentDebt(order.customerId),
                    evaluation.metrics.pendingOutboundDebt === 0
                        ? debtRepository_1.debtRepository.getCustomerPendingOutboundDebt(order.customerId)
                        : Promise.resolve(evaluation.metrics.pendingOutboundDebt),
                ]);
                evaluation.metrics.currentDebt = currentDebt;
                evaluation.metrics.pendingOutboundDebt = pendingOutboundDebt;
            }
            const otp = Math.floor(1000 + Math.random() * 9000);
            const redisKey = `order_otp_code:${orderId}`;
            const snapshotPayload = JSON.stringify({
                code: otp,
                customerId: order.customerId,
                totalPriceVAT: Number(order.totalPriceVAT || 0),
                price: Number(order.price || 0),
            });
            await (0, redis_connect_1.execRedisOtp)(() => redis_connect_1.default.set(redisKey, snapshotPayload, "EX", 1800));
            const customerName = order.Customer?.customerName || order.customerId;
            const message = (0, telegramTemplates_1.orderApprovalReasonOtpTemplate)({
                orderId,
                requesterName,
                customerName,
                reasonSummary: evaluation.otpReasonSummary,
                orderPrice: evaluation.metrics.orderPrice,
                currentDebt: evaluation.metrics.currentDebt,
                pendingOutboundDebt: evaluation.metrics.pendingOutboundDebt,
                debtLimit: evaluation.metrics.debtLimit,
                paymentTermDays: evaluation.metrics.paymentTermDays,
                approvedDeposit: evaluation.metrics.approvedDeposit,
                appliedDeposit: evaluation.metrics.appliedDeposit,
                requiredDeposit: evaluation.metrics.requiredDeposit,
                minDepositRate: (0, paymentConfigValidator_1.getMinDepositRate)(),
                hasCredit: evaluation.metrics.hasCredit,
                otp,
            });
            (0, telegramSendAlert_1.sendTelegramAlertOtp)(message, "order_approval");
            return {
                message: "Đã gửi mã OTP xác nhận tới Telegram. Mã có hiệu lực trong 30 phút!",
            };
        }
        catch (error) {
            if (error instanceof appError_1.AppError)
                throw error;
            console.error("Lỗi gửi OTP Telegram:", error);
            throw appError_1.AppError.ServerError(error);
        }
    },
    escalateOrderToAdmin: async ({ req, orderId }) => {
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
            const admins = await notificationRepository_1.notificationRepository.findAdminReceivers();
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
            if (error instanceof appError_1.AppError)
                throw error;
            console.error("Error in escalateOrderToAdmin:", error);
            throw appError_1.AppError.ServerError(error);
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
            throw appError_1.AppError.ServerError(error);
        }
    },
    updateUserRole: async (userId, newRole) => {
        try {
            return await (0, transactionHelper_1.runInTransaction)(async (transaction) => {
                const validRoles = ["admin", "manager", "user", "auditor"];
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
            if (error instanceof appError_1.AppError)
                throw error;
            console.error("Error updating user role:", error);
            throw appError_1.AppError.ServerError(error);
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
            if (error instanceof appError_1.AppError)
                throw error;
            console.error("Error updating permissions:", error);
            throw appError_1.AppError.ServerError(error);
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
            if (error instanceof appError_1.AppError)
                throw error;
            console.error("Error updating user department:", error);
            throw appError_1.AppError.ServerError(error);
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
            if (error instanceof appError_1.AppError)
                throw error;
            console.error("Error resetting passwords:", error);
            throw appError_1.AppError.ServerError(error);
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
            if (error instanceof appError_1.AppError)
                throw error;
            console.error("Error deleting user:", error);
            throw appError_1.AppError.ServerError(error);
        }
    },
};
//# sourceMappingURL=adminService.js.map