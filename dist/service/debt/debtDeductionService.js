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
const order_1 = require("../../models/order/order");
const appError_1 = require("../../utils/appError");
const customer_1 = require("../../models/customer/customer");
const debtRepository_1 = require("../../repository/debt/debtRepository");
const redis_connect_1 = __importStar(require("../../assets/configs/connect/redis.connect"));
const transactionHelper_1 = require("../../utils/helper/transactionHelper");
const crud_helper_repository_1 = require("../../repository/helper/crud.helper.repository");
const telegramSendAlert_1 = require("../../utils/telegram/telegramSendAlert");
const debtDeductionRequest_1 = require("../../models/debt/debtDeductionRequest");
const debtDeductionRepository_1 = require("../../repository/debt/debtDeductionRepository");
const requestType_1 = require("../notification/requestType");
const excelExporter_1 = require("../../utils/helper/export/excelExporter");
const reportDebtRowAndColumn_1 = require("../../utils/mapping/report/reportDebtRowAndColumn");
const dayjs_config_1 = require("../../assets/configs/dayjs/dayjs.config");
const cacheKey_1 = require("../../utils/helper/cache/cacheKey");
const orderHelpers_1 = require("../../utils/helper/modelHelper/order/orderHelpers");
const surplusHelper_1 = require("../../utils/helper/modelHelper/surplusHelper");
const debtDeductionHelper_1 = require("../../utils/helper/modelHelper/debtDeductionHelper");
const labelFields_1 = require("../../assets/labelFields");
const meiliTransformer_1 = require("../../assets/configs/meilisearch/meiliTransformer");
const meiliService_1 = require("../system/meiliService");
const meiliSearchHelper_1 = require("../../utils/helper/meiliSearchHelper");
const devEnvironment = process.env.NODE_ENV !== "production";
const { debtDeduction } = cacheKey_1.CacheKey.debt;
exports.debtDeductionService = {
    getDebtDeductionRequests: async ({ page, pageSize, status, requestType, currentUser, }) => {
        try {
            const filterUserId = (0, debtDeductionHelper_1.resolveDebtDeductionFilterUserId)(currentUser);
            const queryOptions = debtDeductionRepository_1.debtDeductionRepository.buildDebtDeductionOptions({
                page,
                pageSize,
                status,
                filterUserId,
                requestType,
            });
            const { rows, count } = await debtDeductionRequest_1.DebtDeductionRequest.findAndCountAll(queryOptions);
            const totalPages = Math.ceil(count / pageSize);
            if (rows.length === 0) {
                return {
                    message: "No debt deduction requests found",
                    data: [],
                    totalDebt: count,
                    totalPages,
                    currentPage: page,
                };
            }
            const dataWithDebt = await (0, debtDeductionHelper_1.enrichDebtDeductionRows)(rows);
            const responseData = {
                message: "Lấy danh sách yêu cầu cấn trừ nợ thành công",
                data: dataWithDebt,
                totalDebt: count,
                totalPages,
                currentPage: page,
            };
            return responseData;
        }
        catch (error) {
            console.error("Error in getRequests:", error);
            if (error instanceof appError_1.AppError)
                throw error;
            throw appError_1.AppError.ServerError(error);
        }
    },
    getDebtDeductionByFields: async ({ field, keyword, page, pageSize, requestType, startDate, endDate, currentUser, }) => {
        try {
            const validFields = requestType === "DEBT_DEDUCTION"
                ? ["customerName", "requestedBy", "createdAt"]
                : ["customerName", "orderGroupCode", "requestedBy", "createdAt"];
            if (!validFields.includes(field)) {
                throw appError_1.AppError.BadRequest(`Field '${field}' is not supported for search`, "INVALID_FIELD");
            }
            const safePage = Math.max(1, Number(page) || 1);
            const safePageSize = Math.min(100, Math.max(1, Number(pageSize) || 35));
            const filterUserId = (0, debtDeductionHelper_1.resolveDebtDeductionFilterUserId)(currentUser);
            let searchKeyword = (keyword || "").trim();
            const filters = [`status = "approved"`];
            if (requestType)
                filters.push(`requestType = "${requestType}"`);
            if (filterUserId)
                filters.push(`userId = ${filterUserId}`);
            if (field === "createdAt") {
                searchKeyword = "";
                if (startDate && endDate) {
                    const startTimestamp = dayjs_config_1.dayjsUtc.tz(startDate, dayjs_config_1.VN_TZ).startOf("day").unix();
                    const endTimestamp = dayjs_config_1.dayjsUtc.tz(endDate, dayjs_config_1.VN_TZ).endOf("day").unix();
                    filters.push(`createdAt >= ${startTimestamp}`);
                    filters.push(`createdAt <= ${endTimestamp}`);
                }
            }
            let finalRows = [];
            let totalDebt = 0;
            let totalPages = 0;
            let currentPage = safePage;
            let isDegraded = false;
            try {
                const searchResult = await (0, meiliSearchHelper_1.safeMeiliSearch)(labelFields_1.MEILI_INDEX.DEBT_DEDUCTIONS, searchKeyword, {
                    filter: filters.join(" AND "),
                    attributesToRetrieve: ["requestId"],
                    attributesToSearchOn: searchKeyword ? [field] : [],
                    sort: ["createdAt:desc", "requestId:desc"],
                    page: safePage,
                    hitsPerPage: safePageSize,
                });
                const requestIds = searchResult.hits.map((hit) => Number(hit.requestId));
                if (requestIds.length === 0) {
                    return {
                        message: "No debt deduction requests found",
                        data: [],
                        totalDebt: 0,
                        totalPages: 0,
                        currentPage: safePage,
                    };
                }
                const dbRows = await debtDeductionRequest_1.DebtDeductionRequest.findAll(debtDeductionRepository_1.debtDeductionRepository.buildDebtDeductionOptions({
                    whereCondition: { requestId: { [sequelize_1.Op.in]: requestIds } },
                }));
                const rowMap = new Map(dbRows.map((row) => [row.requestId, row]));
                finalRows = requestIds
                    .map((id) => rowMap.get(id))
                    .filter((row) => Boolean(row));
                totalDebt = searchResult.totalHits ?? finalRows.length;
                totalPages = searchResult.totalPages ?? 1;
                currentPage = searchResult.page ?? safePage;
            }
            catch (err) {
                if (!(0, meiliSearchHelper_1.isMeiliUnavailableError)(err))
                    throw err;
                isDegraded = true;
                const fallback = await (0, debtDeductionHelper_1.searchDebtDeductionMySqlFallback)({
                    field,
                    keyword: searchKeyword,
                    page: safePage,
                    pageSize: safePageSize,
                    requestType,
                    startDate,
                    endDate,
                    filterUserId,
                });
                finalRows = fallback.rows;
                totalDebt = fallback.totalDebt;
                totalPages = fallback.totalPages;
                if (finalRows.length === 0) {
                    return {
                        message: "No debt deduction requests found",
                        data: [],
                        totalDebt: 0,
                        totalPages: 0,
                        currentPage: safePage,
                        isDegraded: true,
                    };
                }
            }
            const dataWithDebt = await (0, debtDeductionHelper_1.enrichDebtDeductionRows)(finalRows);
            return {
                message: isDegraded
                    ? "Lấy danh sách từ MySQL fallback thành công"
                    : "Lấy danh sách từ Meilisearch & DB thành công",
                data: dataWithDebt,
                totalDebt,
                totalPages,
                currentPage,
                ...(isDegraded ? { isDegraded: true } : {}),
            };
        }
        catch (error) {
            console.error("Error in getDebtDeductionByFields:", error);
            if (error instanceof appError_1.AppError)
                throw error;
            throw appError_1.AppError.ServerError(error);
        }
    },
    syncDebtDeductionForMeili: async (requestId, transaction) => {
        const request = await debtDeductionRepository_1.debtDeductionRepository.syncDebtDeductionForMeili(requestId, transaction);
        if (request) {
            await meiliService_1.meiliService.syncOrUpdateMeiliData({
                indexKey: labelFields_1.MEILI_INDEX.DEBT_DEDUCTIONS,
                data: meiliTransformer_1.meiliTransformer.debtDeduction(request),
                transaction,
            });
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
            const normalizedPaymentMethod = (paymentMethod || "MANUAL").trim();
            if (normalizedPaymentMethod === "surplus" && requestType !== "ORDER_DEPOSIT") {
                throw appError_1.AppError.BadRequest("Phương thức trừ từ tiền dư chỉ áp dụng cho phiếu cọc tiền đơn hàng", "INVALID_PAYMENT_METHOD");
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
                    lock: normalizedPaymentMethod === "surplus" ? transaction.LOCK.UPDATE : undefined,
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
                    if (normalizedPaymentMethod === "surplus") {
                        await (0, debtDeductionHelper_1.validateSurplusDepositRules)({
                            customerId,
                            orderGroupCode: normalizedGroupCode,
                            amountRequested,
                            checkPendingReservations: true,
                            enforceMaxOrderTotal: true,
                            transaction,
                        });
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
                        paymentMethod: normalizedPaymentMethod,
                        note: note?.trim() || null,
                        userId: currentUser.userId,
                        requestedBy: currentUser.fullName,
                    },
                    transaction,
                });
            });
            // Tạo thông báo đến Quản lý Kế toán
            (0, debtDeductionHelper_1.sendNotificationToManagers)({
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
                const nextAmount = amountRequested !== undefined ? amountRequested : request.amountRequested;
                const nextPaymentMethod = paymentMethod ? paymentMethod.trim() : request.paymentMethod;
                if (nextPaymentMethod === "surplus" && request.requestType !== "ORDER_DEPOSIT") {
                    throw appError_1.AppError.BadRequest("Phương thức trừ từ tiền dư chỉ áp dụng cho phiếu cọc tiền đơn hàng", "INVALID_PAYMENT_METHOD");
                }
                if (request.requestType === "ORDER_DEPOSIT" && nextPaymentMethod === "surplus") {
                    await customer_1.Customer.findByPk(request.customerId, {
                        attributes: ["customerId"],
                        transaction,
                        lock: transaction.LOCK.UPDATE,
                    });
                    await (0, debtDeductionHelper_1.validateSurplusDepositRules)({
                        customerId: request.customerId,
                        orderGroupCode: request.orderGroupCode || "",
                        amountRequested: nextAmount,
                        excludeRequestId: request.requestId,
                        checkPendingReservations: true,
                        enforceMaxOrderTotal: true,
                        transaction,
                    });
                }
                if (amountRequested !== undefined) {
                    request.amountRequested = amountRequested;
                }
                if (paymentMethod) {
                    request.paymentMethod = nextPaymentMethod;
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
                (0, debtDeductionHelper_1.sendNotificationToManagers)({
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
                    const groupCode = await (0, debtDeductionHelper_1.processOrderDepositApproval)({
                        request,
                        transaction,
                    });
                    request.status = "approved";
                    request.approvedBy = currentUser.fullName;
                    await request.save({ transaction });
                    //--------------------MEILISEARCH-----------------------
                    await exports.debtDeductionService.syncDebtDeductionForMeili(request.requestId, transaction);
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
                const { allocatedTotal, excessAmount } = await (0, debtDeductionHelper_1.processDebtDeductionApproval)({
                    request,
                    transaction,
                });
                request.status = "approved";
                request.approvedBy = currentUser.fullName;
                await request.save({ transaction });
                //--------------------MEILISEARCH-----------------------
                await exports.debtDeductionService.syncDebtDeductionForMeili(request.requestId, transaction);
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
                (0, debtDeductionHelper_1.sendApprovalNotification)({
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
                (0, telegramSendAlert_1.sendTelegramAlertOtp)(telegramMessage, "debt_deduction").catch((err) => {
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
                    const groupCode = await (0, debtDeductionHelper_1.processOrderDepositApproval)({
                        request,
                        transaction,
                    });
                    request.status = "approved";
                    request.approvedBy = username;
                    await request.save({ transaction });
                    //--------------------MEILISEARCH-----------------------
                    await exports.debtDeductionService.syncDebtDeductionForMeili(request.requestId, transaction);
                    return {
                        message: `Xác thực OTP thành công. Đã duyệt cọc cho đơn hàng ${groupCode}!`,
                        requestId,
                        orderGroupCode: groupCode,
                        amountRequested: request.amountRequested,
                    };
                }
                const { allocatedTotal, excessAmount } = await (0, debtDeductionHelper_1.processDebtDeductionApproval)({
                    request,
                    transaction,
                });
                request.status = "approved";
                request.approvedBy = username;
                await request.save({ transaction });
                //--------------------MEILISEARCH-----------------------
                await exports.debtDeductionService.syncDebtDeductionForMeili(request.requestId, transaction);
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
                const wasApproved = request.status === "approved";
                if (request.status === "pending") {
                    const isOwner = request.userId === currentUser.userId;
                    if (!isAdminOrAccountant && !isManagerSale && !isOwner) {
                        throw appError_1.AppError.Forbidden("Bạn không có quyền hủy phiếu cọc này", "FORBIDDEN_ACTION");
                    }
                }
                else if (wasApproved) {
                    if (!isAdminOrAccountant) {
                        throw appError_1.AppError.Forbidden("Phiếu cọc đã được duyệt, chỉ Kế toán hoặc Admin mới có quyền hủy!", "FORBIDDEN_ACTION");
                    }
                    await (0, surplusHelper_1.revokeApprovedOrderDepositSurplus)({
                        requestId: request.requestId,
                        customerId: request.customerId,
                        transaction,
                    });
                }
                request.status = "cancelled";
                if (reason?.trim())
                    request.rejectReason = reason.trim();
                await request.save({ transaction });
                //--------------------MEILISEARCH-----------------------
                if (wasApproved) {
                    await meiliService_1.meiliService.deleteMeiliData({
                        indexKey: labelFields_1.MEILI_INDEX.DEBT_DEDUCTIONS,
                        idOrIds: request.requestId,
                        transaction,
                    });
                }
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
//# sourceMappingURL=debtDeductionService.js.map