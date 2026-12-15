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
Object.defineProperty(exports, "__esModule", { value: true });
exports.debtDeductionService = void 0;
const sequelize_1 = require("sequelize");
const user_1 = require("../../models/user/user");
const order_1 = require("../../models/order/order");
const appError_1 = require("../../utils/appError");
const socket_1 = require("../../utils/socket/socket");
const customer_1 = require("../../models/customer/customer");
const debtRepository_1 = require("../../repository/debt/debtRepository");
const redis_connect_1 = __importStar(require("../../assets/configs/connect/redis.connect"));
const transactionHelper_1 = require("../../utils/helper/transactionHelper");
const notification_1 = require("../../models/notification/notification");
const crud_helper_repository_1 = require("../../repository/helper/crud.helper.repository");
const telegramSendAlert_1 = require("../../utils/telegram/telegramSendAlert");
const debtDeductionRequest_1 = require("../../models/debt/debtDeductionRequest");
const paymentAllocation_1 = require("../../models/warehouse/payment/paymentAllocation");
const userNotifications_1 = require("../../models/notification/userNotifications");
const debtDeductionRepository_1 = require("../../repository/debt/debtDeductionRepository");
const requestType_1 = require("../notification/requestType");
const excelExporter_1 = require("../../utils/helper/excelExporter");
const reportDebtRowAndColumn_1 = require("../../utils/mapping/report/reportDebtRowAndColumn");
const dayjs_config_1 = require("../../assets/configs/dayjs/dayjs.config");
const core_debt_helper_1 = require("../../utils/helper/core_debt_helper");
const cacheKey_1 = require("../../utils/helper/cache/cacheKey");
const orderHelpers_1 = require("../../utils/helper/modelHelper/orderHelpers");
const paymentConfigValidator_1 = require("../../utils/helper/paymentConfigValidator");
const devEnvironment = process.env.NODE_ENV !== "production";
const { debtDeduction } = cacheKey_1.CacheKey.debt;
exports.debtDeductionService = {
    getDebtDeductionRequests: async ({ page, pageSize, status, currentUser, targetUserId, customerId, requestType, orderGroupCode, }) => {
        try {
            const dept = (currentUser.department ?? "").toLowerCase();
            const isAuthorizedManager = currentUser.role === "admin" ||
                (currentUser.role === "manager" && ["accountant", "sale"].includes(dept));
            const filterUserId = isAuthorizedManager ? targetUserId : currentUser.userId;
            const queryOptions = debtDeductionRepository_1.debtDeductionRepository.buildDebtDeductionOptions({
                page,
                pageSize,
                status,
                filterUserId,
                customerId,
                requestType,
                orderGroupCode,
            });
            const { rows, count } = await debtDeductionRequest_1.DebtDeductionRequest.findAndCountAll(queryOptions);
            const totalPages = Math.ceil(count / pageSize);
            if (rows.length === 0) {
                return {
                    message: "No debt deduction requests found",
                    data: [],
                    totalPapers: count,
                    totalPages,
                    currentPage: page,
                };
            }
            // Batch lookup không N+1: công nợ hiện tại + tổng đơn theo orderGroupCode
            const customerIds = [...new Set(rows.map((r) => r.customerId))];
            const depositGroupCodes = [
                ...new Set(rows
                    .filter((r) => r.requestType === "ORDER_DEPOSIT" && r.orderGroupCode)
                    .map((r) => r.orderGroupCode)),
            ];
            const [unpaidOutbounds, groupTotalsMap] = await Promise.all([
                customerIds.length > 0
                    ? debtRepository_1.debtRepository.findOutboundUnpaid({
                        customerId: customerIds,
                        includeCustomer: false,
                    })
                    : Promise.resolve([]),
                depositGroupCodes.length > 0
                    ? debtRepository_1.debtRepository.getGroupTotalsByOrderGroups(depositGroupCodes)
                    : Promise.resolve(new Map()),
            ]);
            const debtMap = new Map();
            unpaidOutbounds.forEach((ob) => {
                const current = debtMap.get(ob.customerId) || 0;
                debtMap.set(ob.customerId, current + (Number(ob.remainingAmount) || 0));
            });
            const minDepositRate = (0, paymentConfigValidator_1.getMinDepositRate)();
            const dataWithDebt = rows.map((item) => {
                const plainItem = item.get ? item.get({ plain: true }) : item;
                const groupInfo = item.orderGroupCode ? groupTotalsMap.get(item.orderGroupCode) : undefined;
                return {
                    ...plainItem,
                    currentDebt: Math.round(debtMap.get(item.customerId) || 0),
                    groupTotalPriceVAT: groupInfo?.totalPriceVAT ?? null,
                    itemCount: groupInfo?.itemCount ?? null,
                    minDepositRate,
                };
            });
            const responseData = {
                message: "Lấy danh sách yêu cầu cấn trừ nợ thành công",
                data: dataWithDebt,
                totalDebt: count,
                totalPages,
                currentPage: page,
            };
            // await redisCache.set(cacheKey, JSON.stringify(responseData), "EX", 3600);
            return responseData;
        }
        catch (error) {
            console.error("Error in getRequests:", error);
            if (error instanceof appError_1.AppError)
                throw error;
            throw appError_1.AppError.ServerError(error);
        }
    },
    createRequest: async ({ currentUser, customerId, amountRequested, paymentMethod, requestType = "DEBT_DEDUCTION", orderGroupCode, note, }) => {
        try {
            if (!amountRequested || amountRequested <= 0) {
                throw appError_1.AppError.BadRequest("Số tiền yêu cầu phải lớn hơn 0", "INVALID_AMOUNT");
            }
            const validTypes = ["DEBT_DEDUCTION", "ORDER_DEPOSIT"];
            if (!validTypes.includes(requestType)) {
                throw appError_1.AppError.BadRequest("Loại yêu cầu không hợp lệ", "INVALID_REQUEST_TYPE");
            }
            const normalizedGroupCode = requestType === "ORDER_DEPOSIT" ? (0, orderHelpers_1.extractOrderGroupPrefix)(orderGroupCode || "") : "";
            if (requestType === "ORDER_DEPOSIT" && !normalizedGroupCode) {
                throw appError_1.AppError.BadRequest("Phiếu cọc tiền bắt buộc phải gắn mã đơn hàng tổng", "MISSING_ORDER_ID");
            }
            let customerName = "";
            const newRequest = await (0, transactionHelper_1.runInTransaction)(async (transaction) => {
                const customer = await customer_1.Customer.findByPk(customerId, {
                    attributes: ["customerId", "customerName"],
                    transaction,
                });
                if (!customer) {
                    throw appError_1.AppError.NotFound("Không tìm thấy thông tin khách hàng", "CUSTOMER_NOT_FOUND");
                }
                if (requestType === "ORDER_DEPOSIT") {
                    const rawGroupOrders = await order_1.Order.findAll({
                        where: { orderId: { [sequelize_1.Op.like]: `${normalizedGroupCode}%` } },
                        attributes: ["orderId", "customerId", "status"],
                        raw: true,
                        transaction,
                    });
                    const matchedOrders = rawGroupOrders.filter((o) => (0, orderHelpers_1.extractOrderGroupPrefix)(o.orderId) === normalizedGroupCode);
                    if (matchedOrders.length === 0) {
                        throw appError_1.AppError.NotFound("Không tìm thấy đơn hàng", "ORDER_NOT_FOUND");
                    }
                    if (matchedOrders.some((o) => o.customerId !== customerId)) {
                        throw appError_1.AppError.BadRequest("Đơn hàng không thuộc khách hàng được chọn", "ORDER_CUSTOMER_MISMATCH");
                    }
                    if (!matchedOrders.some((o) => o.status === "pending")) {
                        throw appError_1.AppError.BadRequest("Chỉ có thể tạo phiếu cọc cho đơn hàng đang có mã chờ duyệt", "ORDER_NOT_PENDING");
                    }
                }
                customerName = customer.customerName;
                return await crud_helper_repository_1.CrudHelper.createData({
                    model: debtDeductionRequest_1.DebtDeductionRequest,
                    data: {
                        requestType,
                        customerId,
                        orderGroupCode: requestType === "ORDER_DEPOSIT" ? normalizedGroupCode : null,
                        amountRequested,
                        paymentMethod: paymentMethod || "MANUAL",
                        note: note?.trim() || null,
                        userId: currentUser.userId,
                        requestedBy: currentUser.fullName,
                    },
                    transaction,
                });
            });
            // Tạo thông báo đến Quản lý Kế toán
            sendNotificationToManagers({
                sender: currentUser,
                customerName,
                amountRequested,
                typeConfig: requestType === "ORDER_DEPOSIT"
                    ? requestType_1.RequestType.ORDER_DEPOSIT_REQUEST
                    : requestType_1.RequestType.DEBT_DEDUCTION_REQUEST,
                titleArg: requestType === "ORDER_DEPOSIT" ? normalizedGroupCode : undefined,
                extraPayload: requestType === "ORDER_DEPOSIT" ? { orderId: normalizedGroupCode } : undefined,
            });
            return {
                message: requestType === "ORDER_DEPOSIT"
                    ? "Tạo yêu cầu xác nhận cọc đơn hàng thành công, đang chờ Kế toán duyệt"
                    : "Tạo yêu cầu cấn trừ công nợ thành công, đang chờ quản lý duyệt",
                data: newRequest,
            };
        }
        catch (error) {
            console.error("Error in createRequest:", error);
            if (error instanceof appError_1.AppError)
                throw error;
            throw appError_1.AppError.ServerError(error);
        }
    },
    updateRequest: async ({ currentUser, requestId, amountRequested, paymentMethod, note, }) => {
        try {
            if (amountRequested !== undefined && amountRequested <= 0) {
                throw appError_1.AppError.BadRequest("Số tiền phải lớn hơn 0", "INVALID_AMOUNT");
            }
            let wasRejected = false;
            let customerName = "";
            let finalAmount = 0;
            const updatedRequest = await (0, transactionHelper_1.runInTransaction)(async (transaction) => {
                const request = await debtDeductionRepository_1.debtDeductionRepository.getDebtDeductionById({
                    requestId,
                    options: {
                        includeCustomer: true,
                        transaction,
                        lock: transaction.LOCK.UPDATE,
                    },
                });
                if (!request) {
                    throw appError_1.AppError.NotFound("Không tìm thấy yêu cầu", "REQUEST_NOT_FOUND");
                }
                // Chặn sửa khi yêu cầu đã được duyệt hoặc đã hủy
                if (request.status === "approved" || request.status === "cancelled") {
                    throw appError_1.AppError.BadRequest("Không thể sửa yêu cầu đã được duyệt hoặc đã hủy", "CANNOT_UPDATE_PROCESSED_REQUEST");
                }
                const isAdminOrManager = ["admin", "manager"].includes(currentUser.role);
                if (!isAdminOrManager && request.userId !== currentUser.userId) {
                    throw appError_1.AppError.Forbidden("Bạn không có quyền sửa yêu cầu của người khác", "CANNOT_UPDATE_OTHERS_REQUEST");
                }
                if (amountRequested !== undefined) {
                    request.amountRequested = amountRequested;
                }
                if (paymentMethod) {
                    request.paymentMethod = paymentMethod;
                }
                if (note !== undefined) {
                    request.note = note.trim() || null;
                }
                // Nếu yêu cầu bị từ chối trước đó -> tự động chuyển về pending để Quản lý duyệt lại
                wasRejected = request.status === "rejected";
                if (wasRejected) {
                    request.status = "pending";
                    request.rejectReason = null;
                    request.approvedBy = null;
                    request.isUrgent = false;
                }
                await request.save({ transaction });
                customerName = request.Customer?.customerName || "";
                finalAmount = request.amountRequested;
                return request;
            });
            // Nếu vừa cập nhật lại từ trạng thái rejected -> Gửi lại thông báo cho Quản lý
            if (wasRejected) {
                sendNotificationToManagers({
                    sender: currentUser,
                    customerName,
                    amountRequested: finalAmount,
                    typeConfig: requestType_1.RequestType.DEBT_DEDUCTION_RESUBMITTED,
                });
            }
            return {
                message: wasRejected
                    ? "Đã cập nhật lại yêu cầu và chuyển về trạng thái chờ duyệt"
                    : "Cập nhật yêu cầu cấn trừ công nợ thành công",
                data: updatedRequest,
            };
        }
        catch (error) {
            console.error("Error in updateRequest:", error);
            if (error instanceof appError_1.AppError)
                throw error;
            throw appError_1.AppError.ServerError(error);
        }
    },
    deleteRequest: async ({ currentUser, requestId }) => {
        try {
            return await (0, transactionHelper_1.runInTransaction)(async (transaction) => {
                const request = await debtDeductionRepository_1.debtDeductionRepository.getDebtDeductionById({
                    requestId,
                    options: { transaction, lock: transaction.LOCK.UPDATE },
                });
                if (!request) {
                    throw appError_1.AppError.NotFound("Không tìm thấy yêu cầu", "REQUEST_NOT_FOUND");
                }
                // Chỉ chặn xóa khi yêu cầu đã được duyệt thành công
                if (request.status === "approved") {
                    throw appError_1.AppError.BadRequest("Không thể xóa yêu cầu đã được duyệt thành công", "CANNOT_DELETE_PROCESSED_REQUEST");
                }
                const isAdminOrManager = ["admin", "manager"].includes(currentUser.role);
                if (!isAdminOrManager && request.userId !== currentUser.userId) {
                    throw appError_1.AppError.Forbidden("Bạn không có quyền xóa yêu cầu của người khác", "CANNOT_DELETE_OTHERS_REQUEST");
                }
                await request.destroy({ transaction });
                return { message: "Xóa yêu cầu cấn trừ công nợ thành công" };
            });
        }
        catch (error) {
            console.error("Error in deleteRequest:", error);
            if (error instanceof appError_1.AppError)
                throw error;
            throw appError_1.AppError.ServerError(error);
        }
    },
    // approved or reject debt deduction request (for admin/manager)
    updateRequestStatus: async ({ currentUser, requestId, newStatus, rejectReason, }) => {
        try {
            const isAdminOrManager = ["admin", "manager"].includes(currentUser.role);
            if (!isAdminOrManager) {
                throw appError_1.AppError.Forbidden("Bạn không có quyền duyệt hoặc từ chối yêu cầu này", "FORBIDDEN_ACTION");
            }
            if (!["approved", "rejected"].includes(newStatus)) {
                throw appError_1.AppError.BadRequest("Trạng thái mới không hợp lệ", "INVALID_STATUS");
            }
            const config = requestType_1.REQUEST_CONFIG[requestType_1.RequestType.DEBT_DEDUCTION_REQUEST];
            if (!config) {
                throw appError_1.AppError.BadRequest("Invalid request type", "INVALID_REQUEST_TYPE");
            }
            const { responseData, notificationPayload } = await (0, transactionHelper_1.runInTransaction)(async (transaction) => {
                const request = await debtDeductionRepository_1.debtDeductionRepository.getDebtDeductionById({
                    requestId,
                    options: { includeCustomer: true, transaction, lock: transaction.LOCK.UPDATE },
                });
                if (!request) {
                    throw appError_1.AppError.NotFound("Không tìm thấy yêu cầu", "REQUEST_NOT_FOUND");
                }
                if (request.status !== "pending") {
                    throw appError_1.AppError.BadRequest("Yêu cầu này không ở trạng thái chờ duyệt", "REQUEST_ALREADY_PROCESSED");
                }
                const isDeposit = request.requestType === "ORDER_DEPOSIT";
                const activeConfig = isDeposit
                    ? requestType_1.REQUEST_CONFIG[requestType_1.RequestType.ORDER_DEPOSIT_REQUEST]
                    : config;
                // ================= CASE TỪ CHỐI =================
                if (newStatus === "rejected") {
                    if (!rejectReason || !rejectReason.trim()) {
                        throw appError_1.AppError.BadRequest("Vui lòng nhập lý do từ chối", "REJECT_REASON_REQUIRED");
                    }
                    request.status = "rejected";
                    request.rejectReason = rejectReason;
                    request.approvedBy = currentUser.fullName;
                    await request.save({ transaction });
                    return {
                        notificationPayload: {
                            receiverId: request.userId,
                            title: activeConfig.titleRejected,
                            type: isDeposit
                                ? requestType_1.RequestType.ORDER_DEPOSIT_REJECTED
                                : requestType_1.RequestType.DEBT_DEDUCTION_REJECTED,
                            payload: {
                                requestId: request.requestId,
                                orderId: request.orderGroupCode,
                                customerName: request?.Customer?.customerName || "",
                                rejectReason: request.rejectReason,
                                action: requestType_1.RequestAction.RESPONSE,
                            },
                        },
                        responseData: {
                            message: `Đã từ chối yêu cầu #${requestId}`,
                            data: request,
                        },
                    };
                }
                // ================= CASE DUYỆT (APPROVED) =================
                if (isDeposit) {
                    const groupCode = await validateOrderGroupActiveForDeposit(request.orderGroupCode, transaction);
                    request.status = "approved";
                    request.approvedBy = currentUser.fullName;
                    await request.save({ transaction });
                    return {
                        notificationPayload: {
                            receiverId: request.userId,
                            title: activeConfig.titleApproved,
                            type: requestType_1.RequestType.ORDER_DEPOSIT_APPROVED,
                            payload: {
                                requestId: request.requestId,
                                customerId: request.customerId,
                                orderId: groupCode,
                                amountRequested: request.amountRequested,
                                action: requestType_1.RequestAction.RESPONSE,
                            },
                        },
                        responseData: {
                            message: `Duyệt phiếu cọc đơn hàng #${groupCode} thành công`,
                            requestId,
                            orderGroupCode: groupCode,
                            amountRequested: request.amountRequested,
                        },
                    };
                }
                const { allocatedTotal, excessAmount } = await processDebtDeductionApproval({
                    request,
                    transaction,
                });
                request.status = "approved";
                request.approvedBy = currentUser.fullName;
                await request.save({ transaction });
                return {
                    notificationPayload: {
                        receiverId: request.userId,
                        title: activeConfig.titleApproved,
                        type: requestType_1.RequestType.DEBT_DEDUCTION_APPROVED,
                        payload: {
                            requestId: request.requestId,
                            customerId: request.customerId,
                            amountRequested: request.amountRequested,
                            allocatedAmount: allocatedTotal,
                            excessAmount,
                            action: requestType_1.RequestAction.RESPONSE,
                        },
                    },
                    responseData: {
                        message: `Duyệt yêu cầu cấn trừ nợ #${requestId} thành công`,
                        requestId,
                        allocatedTotal,
                        excessAmount,
                    },
                };
            });
            // Gửi thông báo đến Sale tạo yêu cầu
            if (notificationPayload) {
                sendApprovalNotification({
                    receiverId: notificationPayload.receiverId,
                    title: notificationPayload.title,
                    type: notificationPayload.type,
                    payload: notificationPayload.payload,
                    sender: currentUser,
                });
            }
            return responseData;
        }
        catch (error) {
            console.error("Error in updateRequestStatus:", error);
            if (error instanceof appError_1.AppError)
                throw error;
            throw appError_1.AppError.ServerError(error);
        }
    },
    requestUrgentOtp: async ({ requestId }) => {
        try {
            const { responseMessage, telegramMessage } = await (0, transactionHelper_1.runInTransaction)(async (transaction) => {
                const request = await debtDeductionRepository_1.debtDeductionRepository.getDebtDeductionById({
                    requestId,
                    options: { transaction, includeCustomer: true },
                });
                if (!request) {
                    throw appError_1.AppError.NotFound("Không tìm thấy yêu cầu cấn trừ nợ", "REQUEST_NOT_FOUND");
                }
                if (request.status !== "pending") {
                    throw appError_1.AppError.BadRequest("Chỉ có thể yêu cầu OTP cho phiếu đang chờ duyệt", "REQUEST_NOT_PENDING");
                }
                const currentDebt = await debtRepository_1.debtRepository.getCustomerCurrentDebt(request.customerId, transaction);
                const roundedCurrentDebt = Math.round(currentDebt);
                // generate OTP code
                const otp = Math.floor(1000 + Math.random() * 9000);
                // save OTP code into Redis with 30 minutes expiration
                const redisKey = `debt_request_otp:${requestId}`;
                await (0, redis_connect_1.execRedisOtp)(() => redis_connect_1.default.set(redisKey, otp, "EX", 1800));
                request.isUrgent = true;
                await request.save({ transaction });
                const customerName = request.Customer?.customerName;
                const amountRequested = request.amountRequested;
                const message = `
            🚨 <b>YÊU CẦU OTP CẤN TRỪ CÔNG NỢ</b>

            👤 <b>Người yêu cầu:</b> ${request.requestedBy}
            🏢 <b>Khách hàng:</b> ${customerName}
            💵 <b>Số tiền cấn trừ:</b> ${amountRequested.toLocaleString()} đ
            📊 <b>Công nợ hiện tại:</b> ${roundedCurrentDebt.toLocaleString()} đ

            ───────────────────────
            🔑 <b>MÃ OTP XÁC NHẬN:</b> <code>${otp}</code>
            <i>(Mã có hiệu lực trong 30 phút. Chạm vào số để copy)</i>
            `.trim();
                return {
                    responseMessage: {
                        message: "Đã gửi thông báo khẩn cấp và mã OTP về Telegram của Quản lý!",
                    },
                    telegramMessage: message,
                };
            });
            if (telegramMessage) {
                (0, telegramSendAlert_1.sendTelegramAlertOtp)(telegramMessage).catch((err) => {
                    console.error("Lỗi gửi Telegram ngầm:", err);
                });
            }
            return responseMessage;
        }
        catch (error) {
            console.error("Error in requestUrgentOtp:", error);
            if (error instanceof appError_1.AppError)
                throw error;
            throw appError_1.AppError.ServerError(error);
        }
    },
    verifyUrgentOtp: async ({ username, requestId, otp, }) => {
        try {
            const redisKey = `debt_request_otp:${requestId}`;
            const savedOtp = await (0, redis_connect_1.execRedisOtp)(() => redis_connect_1.default.get(redisKey));
            if (!savedOtp || Number(savedOtp) !== Number(otp)) {
                throw appError_1.AppError.BadRequest("Mã OTP không hợp lệ hoặc đã hết hạn", "INVALID_OTP");
            }
            const txResult = await (0, transactionHelper_1.runInTransaction)(async (transaction) => {
                const request = await debtDeductionRepository_1.debtDeductionRepository.getDebtDeductionById({
                    requestId,
                    options: { transaction, lock: transaction.LOCK.UPDATE },
                });
                if (!request || request.status !== "pending") {
                    throw appError_1.AppError.BadRequest("Yêu cầu không hợp lệ hoặc đã được xử lý", "REQUEST_NOT_INVALID");
                }
                if (request.requestType === "ORDER_DEPOSIT") {
                    const groupCode = await validateOrderGroupActiveForDeposit(request.orderGroupCode, transaction);
                    request.status = "approved";
                    request.approvedBy = username;
                    await request.save({ transaction });
                    return {
                        message: `Xác thực OTP thành công. Đã duyệt cọc cho đơn hàng ${groupCode}!`,
                        requestId,
                        orderGroupCode: groupCode,
                        amountRequested: request.amountRequested,
                    };
                }
                const { allocatedTotal, excessAmount } = await processDebtDeductionApproval({
                    request,
                    transaction,
                });
                request.status = "approved";
                request.approvedBy = username;
                await request.save({ transaction });
                return {
                    message: "Xác thực OTP thành công. Đã cấn trừ công nợ cho khách hàng!",
                    requestId,
                    allocatedTotal,
                    excessAmount,
                };
            });
            await redis_connect_1.safeRedis.del(redisKey);
            return txResult;
        }
        catch (error) {
            console.error("Error in verifyUrgentOtpAndApprove:", error);
            if (error instanceof appError_1.AppError)
                throw error;
            throw appError_1.AppError.ServerError(error);
        }
    },
    cancelDepositRequest: async ({ currentUser, requestId, reason, }) => {
        try {
            const dept = (currentUser.department ?? "").toLowerCase();
            const isAdminOrAccountant = currentUser.role === "admin" || dept === "accountant";
            const isManagerSale = currentUser.role === "manager" && dept === "sale";
            return await (0, transactionHelper_1.runInTransaction)(async (transaction) => {
                const request = await debtDeductionRepository_1.debtDeductionRepository.getDebtDeductionById({
                    requestId,
                    options: { transaction, lock: transaction.LOCK.UPDATE },
                });
                if (!request) {
                    throw appError_1.AppError.NotFound("Không tìm thấy yêu cầu", "REQUEST_NOT_FOUND");
                }
                if (request.requestType !== "ORDER_DEPOSIT") {
                    throw appError_1.AppError.BadRequest("Chỉ hỗ trợ hủy thủ công đối với phiếu cọc tiền đơn hàng", "INVALID_REQUEST_TYPE");
                }
                if (request.status === "rejected" || request.status === "cancelled") {
                    throw appError_1.AppError.BadRequest("Phiếu cọc đã bị từ chối hoặc đã hủy trước đó", "INVALID_REQUEST_STATUS");
                }
                if (request.status === "pending") {
                    const isOwner = request.userId === currentUser.userId;
                    if (!isAdminOrAccountant && !isManagerSale && !isOwner) {
                        throw appError_1.AppError.Forbidden("Bạn không có quyền hủy phiếu cọc này", "FORBIDDEN_ACTION");
                    }
                }
                else if (request.status === "approved") {
                    if (!isAdminOrAccountant) {
                        throw appError_1.AppError.Forbidden("Phiếu cọc đã được duyệt, chỉ Kế toán hoặc Admin mới có quyền hủy!", "FORBIDDEN_ACTION");
                    }
                    const allocatedCount = await paymentAllocation_1.PaymentAllocation.count({
                        where: { requestId: request.requestId },
                        transaction,
                    });
                    if (allocatedCount > 0) {
                        throw appError_1.AppError.BadRequest("Khoản cọc này đã được cấn trừ vào phiếu xuất kho, không thể hủy!", "DEPOSIT_ALREADY_ALLOCATED");
                    }
                }
                request.status = "cancelled";
                if (reason?.trim())
                    request.rejectReason = reason.trim();
                await request.save({ transaction });
                return {
                    message: `Đã hủy phiếu cọc #${requestId} thành công`,
                    data: request,
                };
            });
        }
        catch (error) {
            console.error("Error in cancelDepositRequest:", error);
            if (error instanceof appError_1.AppError)
                throw error;
            throw appError_1.AppError.ServerError(error);
        }
    },
    exportExcelReportDebt: async ({ res, fromDate, toDate, username, }) => {
        try {
            const baseQuery = debtDeductionRepository_1.debtDeductionRepository.buildDebtDeductionOptions({
                isExport: true,
                status: ["approved"],
            });
            if (fromDate && toDate) {
                const startTimestamp = dayjs_config_1.dayjsUtc.tz(fromDate, dayjs_config_1.VN_TZ).startOf("day").toDate();
                const endTimestamp = dayjs_config_1.dayjsUtc.tz(toDate, dayjs_config_1.VN_TZ).endOf("day").toDate();
                // console.log(`start: ${fromDate} - end: ${toDate}`);
                // console.log(`startTimestamp: ${startTimestamp} - endTimestamp: ${endTimestamp}`);
                baseQuery.where = {
                    ...baseQuery.where,
                    createdAt: { [sequelize_1.Op.between]: [startTimestamp, endTimestamp] },
                };
            }
            await (0, excelExporter_1.exportExcelStreamResponse)(res, {
                baseQuery: baseQuery,
                model: debtDeductionRequest_1.DebtDeductionRequest,
                sheetName: "Lịch sử yêu cầu cấn trừ công nợ",
                fileName: "debt_deduction_report",
                columns: reportDebtRowAndColumn_1.reportDebtDeductionColumns,
                rows: reportDebtRowAndColumn_1.mapReportDebtDeductionRow,
                userName: username,
            });
        }
        catch (error) {
            console.error("Export Excel error:", error);
            if (error instanceof appError_1.AppError)
                throw error;
            throw appError_1.AppError.ServerError(error);
        }
    },
};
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
const processDebtDeductionApproval = async ({ request, transaction, }) => {
    const customerOutbounds = await debtRepository_1.debtRepository.findOutboundUnpaid({
        customerId: request.customerId,
        transaction,
        lock: transaction.LOCK.UPDATE,
        includeCustomer: false,
    });
    if (customerOutbounds.length === 0) {
        throw appError_1.AppError.BadRequest("Khách hàng không còn PXK nào cần thanh toán", "NO_OUTBOUND_TO_PAY");
    }
    const updatedOutboundMap = new Map();
    const allocationsToCreate = [];
    // Tái sử dụng engine cấn trừ FIFO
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
    const allocatedTotal = request.amountRequested - excessAmount;
    return { allocatedTotal, excessAmount };
};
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
//# sourceMappingURL=debtDeductionService.js.map