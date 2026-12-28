"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.orderService = void 0;
const dotenv_1 = __importDefault(require("dotenv"));
dotenv_1.default.config();
const sequelize_1 = require("sequelize");
const box_1 = require("../models/order/box");
const appError_1 = require("../utils/appError");
const order_1 = require("../models/order/order");
const orderDeliveryConfirmation_1 = require("../models/order/orderDeliveryConfirmation");
const user_1 = require("../models/user/user");
const userNotifications_1 = require("../models/notification/userNotifications");
const notificationRepository_1 = require("../repository/notificationRepository");
const requestType_1 = require("./notification/requestType");
const dayjs_config_1 = require("../assets/configs/dayjs/dayjs.config");
const deliveryLeadTimeHelper_1 = require("../utils/helper/modelHelper/order/deliveryLeadTimeHelper");
const planningPaper_1 = require("../models/planning/planningPaper");
const inventoryTransfers_1 = require("../models/warehouse/inventory/inventoryTransfers");
const meiliService_1 = require("./system/meiliService");
const orderImage_1 = require("../models/order/orderImage");
const cacheKey_1 = require("../utils/helper/cache/cacheKey");
const orderRepository_1 = require("../repository/orderRepository");
const debtRepository_1 = require("../repository/debt/debtRepository");
const redis_connect_1 = require("../assets/configs/connect/redis.connect");
const cacheManager_1 = require("../utils/helper/cache/cacheManager");
const transactionHelper_1 = require("../utils/helper/transactionHelper");
const crud_helper_repository_1 = require("../repository/helper/crud.helper.repository");
const customer_1 = require("../models/customer/customer");
const product_1 = require("../models/product/product");
const paperClassifications_1 = require("../models/admin/paperClassifications/paperClassifications");
const supplierPaperCodes_1 = require("../models/admin/paperClassifications/supplierPaperCodes");
const suppliers_1 = require("../models/admin/paperClassifications/suppliers");
const meiliSearchHelper_1 = require("../utils/helper/meiliSearchHelper");
const orderHelpers_1 = require("../utils/helper/modelHelper/order/orderHelpers");
const paymentConfigValidator_1 = require("../utils/helper/paymentConfigValidator");
const meiliTransformer_1 = require("../assets/configs/meilisearch/meiliTransformer");
const labelFields_1 = require("../assets/labelFields");
const devEnvironment = process.env.NODE_ENV !== "production";
const { order } = cacheKey_1.CacheKey;
exports.orderService = {
    getOrderAcceptted: async (ownOnly, user) => {
        const { userId, role } = user;
        try {
            const keyRole = role === "admin" || role === "auditor" || role === "manager" ? "all" : `userId:${userId}`;
            const cacheKey = order.accept(keyRole, ownOnly); //orders:all:accept:page:1
            const { isChanged } = await cacheManager_1.CacheManager.check([
                { model: order_1.Order, where: { status: ["accept"] } },
                { model: planningPaper_1.PlanningPaper },
                { model: inventoryTransfers_1.InventoryTransfers },
            ], "orderAccept");
            if (isChanged) {
                await cacheManager_1.CacheManager.clear("orderAcceptted", keyRole);
            }
            else {
                const cachedData = await redis_connect_1.safeRedis.get(cacheKey);
                if (cachedData) {
                    if (devEnvironment)
                        console.log("✅ Data Order accept from Redis");
                    const parsed = JSON.parse(cachedData);
                    return { message: "Get Order from cache", ...parsed };
                }
            }
            // Lấy data đã lọc từ cachedStatus
            const result = await (0, orderHelpers_1.getOrderByStatus)({
                statusList: ["accept"],
                userId,
                role,
                ownOnly,
            });
            const filteredOrders = await (0, orderHelpers_1.filterUnplannedAndPartialOrders)(result.data);
            const finalResult = { data: filteredOrders };
            await redis_connect_1.safeRedis.set(cacheKey, JSON.stringify(finalResult), "EX", 3600);
            return { message: "Get all orders from DB with status: accept", ...finalResult };
        }
        catch (error) {
            console.error("Error get order acceptted:", error);
            if (error instanceof appError_1.AppError)
                throw error;
            throw appError_1.AppError.ServerError(error);
        }
    },
    getOrderPendingAndReject: async (ownOnly, user) => {
        const { userId, role } = user;
        try {
            const keyRole = role === "admin" || role === "auditor" || role === "manager" ? "all" : `userId:${userId}`;
            const cacheKey = order.pendingReject(keyRole, ownOnly);
            const { isChanged } = await cacheManager_1.CacheManager.check([
                { model: order_1.Order, where: { status: ["waiting_plan_confirm", "pending", "reject"] } },
                { model: orderDeliveryConfirmation_1.OrderDeliveryConfirmation },
            ], "orderPending");
            if (isChanged) {
                await cacheManager_1.CacheManager.clear("orderPendingReject", keyRole);
            }
            else {
                const cachedData = await redis_connect_1.safeRedis.get(cacheKey);
                if (cachedData) {
                    if (devEnvironment)
                        console.log("✅ Data Order pending_reject from Redis");
                    const parsed = JSON.parse(cachedData);
                    return { message: "Get Order from cache", ...parsed };
                }
            }
            const result = await (0, orderHelpers_1.getOrderByStatus)({
                statusList: ["waiting_plan_confirm", "pending", "reject"],
                userId,
                role,
                ownOnly,
            });
            const orderIds = result.data.map((o) => o.orderId);
            const confirmationMap = await (0, deliveryLeadTimeHelper_1.getLatestDeliveryConfirmationsMap)(orderIds);
            const enrichedData = result.data.map((o) => {
                const latest = confirmationMap.get(o.orderId);
                return {
                    ...o.toJSON(),
                    latestDeliveryConfirmation: latest ? latest.toJSON() : null,
                };
            });
            const finalResult = { data: enrichedData };
            await redis_connect_1.safeRedis.set(cacheKey, JSON.stringify(finalResult), "EX", 3600);
            return {
                message: "Get all orders from DB with status: waiting_plan_confirm, pending and reject",
                ...finalResult,
            };
        }
        catch (error) {
            console.error("Error in getOrderPendingAndReject:", error);
            if (error instanceof appError_1.AppError)
                throw error;
            throw appError_1.AppError.ServerError(error);
        }
    },
    getOrderByField: async ({ field, keyword, user }) => {
        const { userId, role } = user;
        try {
            const validFields = ["orderId", "customerName", "productName", "QC_box", "price"];
            if (!validFields.includes(field)) {
                throw appError_1.AppError.BadRequest(`Field '${field}' is not supported for search`, "INVALID_FIELD");
            }
            // Phân quyền và Trạng thái
            let filters = [`status IN ["accept"]`];
            if (role !== "admin" && role !== "auditor" && role !== "manager") {
                filters.push(`userId = ${userId}`);
            }
            // 1. Tìm kiếm trên Meilisearch (có timeout 850ms + Circuit Breaker + AsyncLocalStorage abortSignal)
            let searchResult;
            try {
                searchResult = await (0, meiliSearchHelper_1.safeMeiliSearch)("orders", keyword, {
                    filter: filters.join(" AND "),
                    attributesToSearchOn: [field],
                    attributesToRetrieve: ["orderId"], // Chỉ lấy orderId
                });
            }
            catch (err) {
                // Fallback sang MySQL (Sequelize ORM 2 bước lấy orderId -> load full, tránh hasMany cắt LIMIT)
                if ((0, meiliSearchHelper_1.isMeiliUnavailableError)(err)) {
                    const trimmed = (keyword || "").trim();
                    const escaped = (0, meiliSearchHelper_1.escapeLike)(trimmed);
                    const whereCondition = { status: "accept" };
                    if (role !== "admin" && role !== "auditor" && role !== "manager") {
                        whereCondition.userId = userId;
                    }
                    const filterInclude = [];
                    if (field === "orderId") {
                        whereCondition.orderId = { [sequelize_1.Op.like]: `${escaped}%` };
                    }
                    else if (field === "QC_box") {
                        whereCondition.QC_box = { [sequelize_1.Op.like]: `%${escaped}%` };
                    }
                    else if (field === "price") {
                        const numPrice = Number(trimmed);
                        if (!trimmed || Number.isNaN(numPrice)) {
                            return { message: "No orders found", data: [], isDegraded: true };
                        }
                        whereCondition.price = numPrice;
                    }
                    else if (field === "customerName") {
                        filterInclude.push({
                            model: customer_1.Customer,
                            attributes: [],
                            where: { customerName: { [sequelize_1.Op.like]: `%${escaped}%` } },
                            required: true,
                        });
                    }
                    else if (field === "productName") {
                        filterInclude.push({
                            model: product_1.Product,
                            attributes: [],
                            where: { productName: { [sequelize_1.Op.like]: `%${escaped}%` } },
                            required: true,
                        });
                    }
                    const matchedOrders = await order_1.Order.findAll({
                        attributes: ["orderId"],
                        where: whereCondition,
                        include: filterInclude,
                        order: [
                            ["statusPriority", "DESC"],
                            ["orderSortValue", "ASC"],
                        ],
                        limit: 100,
                        subQuery: false,
                    });
                    const fallbackOrderIds = matchedOrders.map((o) => o.orderId);
                    if (fallbackOrderIds.length === 0) {
                        return { message: "No orders found", data: [], isDegraded: true };
                    }
                    const fallbackQuery = orderRepository_1.orderRepository.buildOrdersOptions({
                        whereCondition: { orderId: { [sequelize_1.Op.in]: fallbackOrderIds } },
                    });
                    const fallbackOrders = await order_1.Order.findAll(fallbackQuery);
                    const filteredFallback = await (0, orderHelpers_1.filterUnplannedAndPartialOrders)(fallbackOrders);
                    return {
                        message: "Get orders from MySQL fallback successfully",
                        data: filteredFallback,
                        isDegraded: true,
                    };
                }
                throw err;
            }
            const orderIds = searchResult.hits.map((hit) => hit.orderId);
            if (orderIds.length === 0) {
                return { message: "No orders found", data: [] };
            }
            // Truy vấn DB để lấy data dựa trên orderIds
            const query = orderRepository_1.orderRepository.buildOrdersOptions({
                whereCondition: { orderId: { [sequelize_1.Op.in]: orderIds } },
            });
            const fullOrders = await order_1.Order.findAll(query);
            const filteredOrders = await (0, orderHelpers_1.filterUnplannedAndPartialOrders)(fullOrders);
            // Sắp xếp lại thứ tự của SQL theo đúng thứ tự của Meilisearch
            const finalData = orderIds
                .map((id) => filteredOrders.find((order) => order.orderId === id))
                .filter(Boolean);
            return {
                message: "Get orders from Meilisearch & DB successfully",
                data: finalData,
            };
        }
        catch (error) {
            console.error(`❌ Failed to get orders by ${field}:`, error);
            if (error instanceof appError_1.AppError)
                throw error;
            throw appError_1.AppError.ServerError(error);
        }
    },
    //start get Order for auto complete
    getOrderIdRaw: async (orderId) => {
        try {
            const data = await orderRepository_1.orderRepository.getOrderIdRaw(orderId);
            if (data.length === 0) {
                return { message: "No orderId found", data: [] };
            }
            return { message: "Get orderId raw successfully", data };
        }
        catch (error) {
            console.error("Error in getOrderIdRaw:", error);
            if (error instanceof appError_1.AppError)
                throw error;
            throw appError_1.AppError.ServerError(error);
        }
    },
    getPendingOrdersByCustomer: async (customerId) => {
        try {
            const trimmedId = customerId?.trim();
            if (!trimmedId) {
                return { message: "No pending orders found", data: [] };
            }
            const orders = await orderRepository_1.orderRepository.getPendingOrdersByCustomer(trimmedId);
            const minDepositRate = (0, paymentConfigValidator_1.getMinDepositRate)();
            // Gom các mã hàng thành đơn tổng (prefix) — chỉ giữ nhóm có ít nhất 1 mã pending
            const groupMap = new Map();
            for (const item of orders) {
                const prefix = (0, orderHelpers_1.extractOrderGroupPrefix)(item.orderId);
                if (!prefix)
                    continue;
                const existing = groupMap.get(prefix) ?? {
                    totalPriceVAT: 0,
                    itemCount: 0,
                    hasPending: false,
                };
                existing.totalPriceVAT += Number(item.totalPriceVAT || 0);
                existing.itemCount += 1;
                if (item.status === "pending")
                    existing.hasPending = true;
                groupMap.set(prefix, existing);
            }
            const data = Array.from(groupMap.entries())
                .filter(([, group]) => group.hasPending)
                .map(([prefix, group]) => ({
                orderId: prefix,
                totalPriceVAT: Math.round(group.totalPriceVAT),
                itemCount: group.itemCount,
                minDepositRate,
            }));
            return { message: "Get pending orders by customer successfully", data };
        }
        catch (error) {
            console.error("Error in getPendingOrdersByCustomer:", error);
            if (error instanceof appError_1.AppError)
                throw error;
            throw appError_1.AppError.ServerError(error);
        }
    },
    getOrderDetail: async (orderId) => {
        try {
            const data = await orderRepository_1.orderRepository.getOrderDetail(orderId);
            if (!data) {
                throw appError_1.AppError.NotFound("OrderId not found", "ORDER_ID_NOT_FOUND");
            }
            const customerId = data.customerId;
            const [currentDebt, pendingOutboundDebt, overdueSummary] = customerId
                ? await Promise.all([
                    debtRepository_1.debtRepository.getCustomerCurrentDebt(customerId),
                    debtRepository_1.debtRepository.getCustomerPendingOutboundDebt(customerId),
                    debtRepository_1.debtRepository.getCustomerOverdueSummary(customerId),
                ])
                : [
                    0,
                    0,
                    {
                        hasOverdueDebt: false,
                        maxOverdueDays: 0,
                        totalOverdueAmount: 0,
                        overdueOutboundCount: 0,
                    },
                ];
            const plainData = {
                ...data.toJSON(),
                Customer: data.Customer
                    ? {
                        ...data.Customer.toJSON(),
                        payment: data.Customer.payment
                            ? {
                                ...data.Customer.payment.toJSON(),
                                debtCurrent: Math.round(currentDebt),
                                pendingOutboundDebt,
                            }
                            : null,
                    }
                    : null,
                hasOverdueDebt: overdueSummary.hasOverdueDebt,
                maxOverdueDays: overdueSummary.maxOverdueDays,
                totalOverdueAmount: overdueSummary.totalOverdueAmount,
                minDepositRate: (0, paymentConfigValidator_1.getMinDepositRate)(),
            };
            return { message: "Get orderId autocomplete successfully", data: plainData };
        }
        catch (error) {
            console.error("Error in getOrderAutocomplete:", error);
            if (error instanceof appError_1.AppError)
                throw error;
            throw appError_1.AppError.ServerError(error);
        }
    },
    //end get Order for auto complete
    //create order service
    createOrder: async (req) => {
        const { userId } = req.user;
        const { orderData } = req.body;
        const parsedOrderData = typeof orderData === "string" ? JSON.parse(orderData) : orderData;
        const { prefix = "DH", customerId, productId, box, imageData, status: _ignoredClientStatus, ...restOrderData } = parsedOrderData;
        try {
            let planNotif = null;
            const createdResult = await (0, transactionHelper_1.runInTransaction)(async (transaction) => {
                if (!userId) {
                    throw appError_1.AppError.BadRequest("Invalid userId parameter", "INVALID_FIELD");
                }
                const validation = await (0, orderHelpers_1.validateCustomerAndProduct)(customerId, productId, transaction);
                if (!validation.success) {
                    if (validation.statusCode === 403) {
                        throw appError_1.AppError.Forbidden(validation.message, validation.errorCode);
                    }
                    throw appError_1.AppError.NotFound(validation.message);
                }
                //create id + number auto increase
                const metrics = await (0, orderHelpers_1.calculateOrderMetrics)(restOrderData, transaction);
                const { newOrderId, existingCustomerId } = await (0, orderHelpers_1.generateOrderId)(prefix, transaction);
                if (existingCustomerId && existingCustomerId !== customerId) {
                    throw appError_1.AppError.Conflict(`Mã đơn hàng: ${newOrderId} đã liên kết với khách hàng ${existingCustomerId}.`, "PREFIX_CUSTOMER_MISMATCH");
                }
                const now = new Date();
                const shippingDate = (0, deliveryLeadTimeHelper_1.parseOrderShippingDate)(restOrderData.dateRequestShipping, now);
                const leadTimeEval = await (0, deliveryLeadTimeHelper_1.evaluateOrderDeliveryLeadTime)({
                    orderFields: restOrderData,
                    isBox: Boolean(restOrderData.isBox),
                    typeProduct: validation.product?.typeProduct,
                    baseDate: now,
                    shippingDate,
                    transaction,
                });
                const initialStatus = leadTimeEval.requiresPlanConfirm
                    ? "waiting_plan_confirm"
                    : "pending";
                //create order
                const newOrder = await order_1.Order.create({
                    orderId: newOrderId,
                    customerId: customerId,
                    productId: productId,
                    userId: userId,
                    dayReceiveOrder: now,
                    ...restOrderData,
                    dateRequestShipping: shippingDate,
                    status: initialStatus,
                    price: Number(restOrderData.price ?? 0),
                    ...metrics,
                }, { transaction });
                if (leadTimeEval.requiresPlanConfirm) {
                    await orderDeliveryConfirmation_1.OrderDeliveryConfirmation.create({
                        orderId: newOrderId,
                        requestedShippingDate: shippingDate,
                        minRequiredDays: leadTimeEval.minRequiredDays,
                        status: "pending",
                    }, { transaction });
                    planNotif = await notifyPlanningForDeliveryConfirm({
                        req,
                        orderId: newOrderId,
                        requestedShippingDate: shippingDate,
                        minRequiredDays: leadTimeEval.minRequiredDays,
                        transaction,
                    });
                }
                //Cập nhật thông tin hình ảnh
                if (imageData && imageData.imageUrl && imageData.publicId) {
                    const newImagePayload = {
                        orderId: newOrderId,
                        publicId: imageData.publicId,
                        imageUrl: imageData.imageUrl,
                    };
                    await orderImage_1.OrderImage.create(newImagePayload, { transaction });
                }
                //create table data
                if (newOrder.isBox) {
                    try {
                        await (0, orderHelpers_1.createDataTable)({
                            model: box_1.Box,
                            data: { orderId: newOrderId, ...box },
                            transaction,
                        });
                    }
                    catch (error) {
                        console.error("Error creating related data:", error);
                        if (error instanceof appError_1.AppError)
                            throw error;
                        throw appError_1.AppError.ServerError(error);
                    }
                }
                //--------------------MEILISEARCH-----------------------
                const orderCreated = await orderRepository_1.orderRepository.syncOrderForMeili({
                    orderId: newOrderId,
                    transaction,
                });
                if (orderCreated) {
                    const flattenData = meiliTransformer_1.meiliTransformer.order(orderCreated);
                    await meiliService_1.meiliService.syncOrUpdateMeiliData({
                        indexKey: labelFields_1.MEILI_INDEX.ORDERS,
                        data: flattenData,
                        transaction,
                    });
                }
                return {
                    order: newOrder,
                    orderId: newOrderId,
                    status: initialStatus,
                    requiresPlanConfirm: leadTimeEval.requiresPlanConfirm,
                };
            });
            await Promise.all([
                cacheManager_1.CacheManager.clear("orderPendingReject", "all"),
                cacheManager_1.CacheManager.clear("orderPendingReject", `userId:${userId}`),
            ]);
            if (planNotif) {
                for (const recipientId of planNotif.recipientIds) {
                    req.io?.to(`user-${recipientId}`).emit("new-notification", planNotif.notif);
                }
            }
            return createdResult;
        }
        catch (error) {
            console.error("Error in createOrder:", error);
            if (error instanceof appError_1.AppError)
                throw error;
            throw appError_1.AppError.ServerError(error);
        }
    },
    //update order service
    updateOrder: async (req, orderId) => {
        const { orderData } = req.body;
        const parsedOrderData = typeof orderData === "string" ? JSON.parse(orderData) : orderData;
        const { box, imageData, isDeleteImage, status: _ignoredClientStatus, ...restOrderData } = parsedOrderData;
        try {
            let planNotif = null;
            let ownerIdToClear = null;
            const updatedResult = await (0, transactionHelper_1.runInTransaction)(async (transaction) => {
                const order = await crud_helper_repository_1.CrudHelper.findOne({
                    model: order_1.Order,
                    where: { orderId },
                    options: { transaction, lock: transaction.LOCK.UPDATE },
                });
                if (!order) {
                    throw appError_1.AppError.NotFound("Order not found");
                }
                ownerIdToClear = order.userId;
                if (restOrderData.customerId === null || restOrderData.productId === null) {
                    throw appError_1.AppError.BadRequest("customerId and productId cannot be null", "INVALID_FIELD");
                }
                const targetCustomerId = restOrderData.customerId ?? order.customerId;
                const targetProductId = restOrderData.productId ?? order.productId;
                const validation = await (0, orderHelpers_1.validateCustomerAndProduct)(targetCustomerId, targetProductId, transaction);
                if (!validation.success) {
                    if (validation.statusCode === 403) {
                        throw appError_1.AppError.Forbidden(validation.message, validation.errorCode);
                    }
                    throw appError_1.AppError.NotFound(validation.message);
                }
                const now = new Date();
                const newShippingDate = restOrderData.dateRequestShipping
                    ? (0, deliveryLeadTimeHelper_1.parseOrderShippingDate)(restOrderData.dateRequestShipping, now)
                    : order.dateRequestShipping;
                const mergedData = {
                    ...order.toJSON(),
                    ...restOrderData,
                    dateRequestShipping: newShippingDate,
                };
                const metrics = await (0, orderHelpers_1.calculateOrderMetrics)(mergedData, transaction);
                // Kiểm tra định mức ngày giao & luồng xác nhận Kế hoạch
                const latestConfirmation = await orderDeliveryConfirmation_1.OrderDeliveryConfirmation.findOne({
                    where: { orderId },
                    order: [["confirmationId", "DESC"]],
                    transaction,
                });
                let nextStatus = order.status;
                let nextRejectReason = restOrderData.rejectReason;
                if (["waiting_plan_confirm", "pending", "reject"].includes(order.status)) {
                    const isRejectedByPlan = order.status === "reject" && latestConfirmation?.status === "rejected";
                    if (isRejectedByPlan && latestConfirmation) {
                        const rejectedDay = (0, dayjs_config_1.dayjsUtc)(latestConfirmation.requestedShippingDate)
                            .tz(dayjs_config_1.VN_TZ)
                            .format("YYYY-MM-DD");
                        const newDay = (0, dayjs_config_1.dayjsUtc)(newShippingDate).tz(dayjs_config_1.VN_TZ).format("YYYY-MM-DD");
                        if (newDay <= rejectedDay) {
                            throw appError_1.AppError.BadRequest(`Đơn hàng đã bị Kế hoạch từ chối ngày giao (${(0, dayjs_config_1.dayjsUtc)(latestConfirmation.requestedShippingDate).tz(dayjs_config_1.VN_TZ).format("DD/MM/YYYY")}). Vui lòng chọn ngày giao muộn hơn!`, "SHIPPING_DATE_MUST_INCREASE");
                        }
                    }
                    const leadTimeEval = await (0, deliveryLeadTimeHelper_1.evaluateOrderDeliveryLeadTime)({
                        orderFields: mergedData,
                        isBox: Boolean(mergedData.isBox),
                        typeProduct: validation.product?.typeProduct,
                        baseDate: now,
                        shippingDate: newShippingDate,
                        transaction,
                    });
                    if (order.status === "waiting_plan_confirm") {
                        if (leadTimeEval.requiresPlanConfirm) {
                            nextStatus = "waiting_plan_confirm";
                            nextRejectReason = null;
                            if (latestConfirmation && latestConfirmation.status === "pending") {
                                await latestConfirmation.update({
                                    requestedShippingDate: newShippingDate,
                                    minRequiredDays: leadTimeEval.minRequiredDays,
                                }, { transaction });
                            }
                            else {
                                await orderDeliveryConfirmation_1.OrderDeliveryConfirmation.create({
                                    orderId,
                                    requestedShippingDate: newShippingDate,
                                    minRequiredDays: leadTimeEval.minRequiredDays,
                                    status: "pending",
                                }, { transaction });
                            }
                        }
                        else {
                            nextStatus = "pending";
                            nextRejectReason = null;
                            if (latestConfirmation && latestConfirmation.status === "pending") {
                                await latestConfirmation.destroy({ transaction });
                            }
                        }
                    }
                    else if (order.status === "reject") {
                        nextRejectReason = null;
                        if (leadTimeEval.requiresPlanConfirm) {
                            nextStatus = "waiting_plan_confirm";
                            await orderDeliveryConfirmation_1.OrderDeliveryConfirmation.create({
                                orderId,
                                requestedShippingDate: newShippingDate,
                                minRequiredDays: leadTimeEval.minRequiredDays,
                                status: "pending",
                            }, { transaction });
                            planNotif = await notifyPlanningForDeliveryConfirm({
                                req,
                                orderId,
                                requestedShippingDate: newShippingDate,
                                minRequiredDays: leadTimeEval.minRequiredDays,
                                transaction,
                            });
                        }
                        else {
                            nextStatus = "pending";
                        }
                    }
                    else if (order.status === "pending") {
                        if (latestConfirmation?.status === "confirmed") {
                            const confirmedDay = (0, dayjs_config_1.dayjsUtc)(latestConfirmation.requestedShippingDate)
                                .tz(dayjs_config_1.VN_TZ)
                                .format("YYYY-MM-DD");
                            const newDay = (0, dayjs_config_1.dayjsUtc)(newShippingDate).tz(dayjs_config_1.VN_TZ).format("YYYY-MM-DD");
                            const needReconfirm = leadTimeEval.requiresPlanConfirm &&
                                (newDay < confirmedDay ||
                                    leadTimeEval.minRequiredDays > latestConfirmation.minRequiredDays);
                            if (needReconfirm) {
                                nextStatus = "waiting_plan_confirm";
                                await orderDeliveryConfirmation_1.OrderDeliveryConfirmation.create({
                                    orderId,
                                    requestedShippingDate: newShippingDate,
                                    minRequiredDays: leadTimeEval.minRequiredDays,
                                    status: "pending",
                                }, { transaction });
                                planNotif = await notifyPlanningForDeliveryConfirm({
                                    req,
                                    orderId,
                                    requestedShippingDate: newShippingDate,
                                    minRequiredDays: leadTimeEval.minRequiredDays,
                                    transaction,
                                });
                            }
                        }
                        else if (leadTimeEval.requiresPlanConfirm) {
                            nextStatus = "waiting_plan_confirm";
                            await orderDeliveryConfirmation_1.OrderDeliveryConfirmation.create({
                                orderId,
                                requestedShippingDate: newShippingDate,
                                minRequiredDays: leadTimeEval.minRequiredDays,
                                status: "pending",
                            }, { transaction });
                            planNotif = await notifyPlanningForDeliveryConfirm({
                                req,
                                orderId,
                                requestedShippingDate: newShippingDate,
                                minRequiredDays: leadTimeEval.minRequiredDays,
                                transaction,
                            });
                        }
                    }
                }
                //Cập nhật thông tin hoặc xóa hình ảnh
                if (isDeleteImage) {
                    await orderImage_1.OrderImage.destroy({ where: { orderId }, transaction });
                }
                else if (imageData && imageData.imageUrl && imageData.publicId) {
                    const existedImg = await orderImage_1.OrderImage.findOne({
                        where: { orderId },
                        transaction,
                    });
                    const newImagePayload = {
                        orderId: orderId,
                        publicId: imageData.publicId,
                        imageUrl: imageData.imageUrl,
                    };
                    if (existedImg) {
                        await existedImg.update(newImagePayload, { transaction });
                    }
                    else {
                        await orderImage_1.OrderImage.create(newImagePayload, { transaction });
                    }
                }
                await order.update({
                    ...restOrderData,
                    dateRequestShipping: newShippingDate,
                    status: nextStatus,
                    ...(nextRejectReason !== undefined ? { rejectReason: nextRejectReason } : {}),
                    price: Number(restOrderData.price ?? order.price ?? 0),
                    ...metrics,
                }, { transaction });
                if (order.isBox) {
                    await (0, orderHelpers_1.updateChildTable)({
                        model: box_1.Box,
                        where: { orderId },
                        data: { orderId, ...box },
                        transaction,
                    });
                }
                else {
                    await box_1.Box.destroy({ where: { orderId }, transaction });
                }
                //update socket for reject order
                const ownerId = order.userId;
                const badgeCount = await order_1.Order.count({
                    where: { status: "reject", userId: ownerId },
                    transaction,
                });
                req.io?.to(`reject-order-${ownerId}`).emit("updateBadgeCount", {
                    type: "REJECTED_ORDER",
                    count: badgeCount,
                });
                //--------------------MEILISEARCH-----------------------
                const orderUpdated = await orderRepository_1.orderRepository.syncOrderForMeili({ orderId, transaction });
                if (orderUpdated) {
                    const flattenData = meiliTransformer_1.meiliTransformer.order(orderUpdated);
                    await meiliService_1.meiliService.syncOrUpdateMeiliData({
                        indexKey: labelFields_1.MEILI_INDEX.ORDERS,
                        data: flattenData,
                        transaction,
                        isUpdate: true,
                    });
                }
                return {
                    message: "Order updated successfully",
                    data: order,
                    orderId,
                    status: nextStatus,
                };
            });
            await Promise.all([
                cacheManager_1.CacheManager.clear("orderPendingReject", "all"),
                ownerIdToClear
                    ? cacheManager_1.CacheManager.clear("orderPendingReject", `userId:${ownerIdToClear}`)
                    : Promise.resolve(),
            ]);
            if (planNotif) {
                for (const recipientId of planNotif.recipientIds) {
                    req.io?.to(`user-${recipientId}`).emit("new-notification", planNotif.notif);
                }
            }
            return updatedResult;
        }
        catch (error) {
            console.error("Error in updateOrder:", error);
            if (error instanceof appError_1.AppError)
                throw error;
            if (error instanceof sequelize_1.ForeignKeyConstraintError) {
                throw appError_1.AppError.BadRequest("Invalid customerId or productId reference", "FOREIGN_KEY_CONSTRAINT");
            }
            throw appError_1.AppError.ServerError(error);
        }
    },
    //delete order service
    deleteOrder: async (orderId) => {
        try {
            return await (0, transactionHelper_1.runInTransaction)(async (transaction) => {
                const order = await order_1.Order.findOne({ where: { orderId }, transaction });
                if (!order) {
                    throw appError_1.AppError.NotFound("Order không tồn tại");
                }
                //save value before delete for meilisearch
                const orderValue = order.orderSortValue;
                await order.destroy({ transaction });
                //--------------------MEILISEARCH-----------------------
                await meiliService_1.meiliService.deleteMeiliData({
                    indexKey: labelFields_1.MEILI_INDEX.ORDERS,
                    idOrIds: orderValue,
                    transaction,
                });
                return { message: "Order deleted successfully" };
            });
        }
        catch (error) {
            console.error("Error in getOrderPendingAndReject:", error);
            if (error instanceof appError_1.AppError)
                throw error;
            throw appError_1.AppError.ServerError(error);
        }
    },
    //-------------------- PAPER CODE -----------------------
    //using for structure order
    getMasterDataForStructure: async () => {
        try {
            const cacheKey = order.paperCodes;
            const { isChanged } = await cacheManager_1.CacheManager.check([{ model: paperClassifications_1.PaperClassifications }, { model: supplierPaperCodes_1.SupplierPaperCodes }, { model: suppliers_1.Suppliers }], "paperCodes");
            if (isChanged) {
                await cacheManager_1.CacheManager.clear("paperCodes");
            }
            else {
                const cachedData = await redis_connect_1.safeRedis.get(cacheKey);
                if (cachedData) {
                    if (devEnvironment)
                        console.log("✅ Data paperCodes from Redis");
                    return JSON.parse(cachedData);
                }
            }
            const records = await orderRepository_1.orderRepository.getAllPaperClassifications();
            const papers = records.map((item) => ({
                classificationId: item.classificationId,
                paperCode: item.paperCode,
                layerType: item.supplierPaper?.layerType,
                supplierName: item.supplierPaper?.Supplier?.supplierName,
            }));
            const responseData = {
                message: "Successfully retrieved master data for structure",
                data: papers,
            };
            await redis_connect_1.safeRedis.set(cacheKey, JSON.stringify(responseData), "EX", 3600);
            return responseData;
        }
        catch (error) {
            console.error("get master data for structure failed:", error);
            throw appError_1.AppError.ServerError(error);
        }
    },
};
// Tạo thông báo gửi phòng Kế hoạch khi có đơn giao gấp.
const notifyPlanningForDeliveryConfirm = async ({ req, orderId, requestedShippingDate, minRequiredDays, transaction, }) => {
    const operationUsers = await user_1.User.findAll({
        where: { department: "Operation" },
        attributes: ["userId", "department", "role", "permissions"],
        transaction,
    });
    const recipients = operationUsers.filter((u) => Array.isArray(u.permissions) && u.permissions.includes("plan"));
    if (recipients.length === 0)
        return null;
    const type = requestType_1.RequestType.ORDER_DELIVERY_CONFIRM_REQUEST;
    const config = requestType_1.REQUEST_CONFIG[type];
    const notif = await notificationRepository_1.notificationRepository.createNotification({
        title: config.titleCreate(orderId),
        type,
        targetType: "department",
        senderId: req.user.userId,
        senderName: req.user.fullName,
        senderDept: req.user.department,
        status: "pending",
        payload: {
            orderId,
            requestedShippingDate: requestedShippingDate.toISOString(),
            minRequiredDays,
            action: requestType_1.RequestAction.REQUEST,
        },
        transaction,
    });
    await userNotifications_1.UserNotifications.bulkCreate(recipients.map((u) => ({
        notificationId: notif.notificationId,
        receiverId: u.userId,
        receiverDept: u.department,
    })), { transaction });
    return {
        notif,
        recipientIds: recipients.map((u) => u.userId),
    };
};
//# sourceMappingURL=orderService.js.map