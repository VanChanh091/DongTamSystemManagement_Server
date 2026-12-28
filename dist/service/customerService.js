"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.customerService = void 0;
const dotenv_1 = __importDefault(require("dotenv"));
dotenv_1.default.config();
const sequelize_1 = require("sequelize");
const appError_1 = require("../utils/appError");
const order_1 = require("../models/order/order");
const meiliService_1 = require("./system/meiliService");
const labelFields_1 = require("../assets/labelFields");
const customer_1 = require("../models/customer/customer");
const cacheKey_1 = require("../utils/helper/cache/cacheKey");
const dayjs_config_1 = require("../assets/configs/dayjs/dayjs.config");
const redis_connect_1 = require("../assets/configs/connect/redis.connect");
const cacheManager_1 = require("../utils/helper/cache/cacheManager");
const customerPayment_1 = require("../models/customer/customerPayment");
const transactionHelper_1 = require("../utils/helper/transactionHelper");
const customerRepository_1 = require("../repository/customerRepository");
const excelExporter_1 = require("../utils/helper/export/excelExporter");
const exportPDF_1 = require("../utils/helper/export/exportPDF");
const meiliSearchHelper_1 = require("../utils/helper/meiliSearchHelper");
const meiliTransformer_1 = require("../assets/configs/meilisearch/meiliTransformer");
const customerRowAndColumn_1 = require("../utils/mapping/customerRowAndColumn");
const orderHelpers_1 = require("../utils/helper/modelHelper/order/orderHelpers");
const user_1 = require("../models/user/user");
const debtRepository_1 = require("../repository/debt/debtRepository");
const paymentConfigValidator_1 = require("../utils/helper/paymentConfigValidator");
const devEnvironment = process.env.NODE_ENV !== "production";
const { customer } = cacheKey_1.CacheKey;
exports.customerService = {
    getAllCustomers: async ({ page = 1, pageSize = 20, noPaging = false, }) => {
        const noPagingMode = noPaging === "true";
        const cacheKey = noPaging === "true" ? customer.all : customer.page(page);
        try {
            const { isChanged } = await cacheManager_1.CacheManager.check([{ model: customer_1.Customer }, { model: customerPayment_1.CustomerPayment }], "customer");
            if (isChanged) {
                await cacheManager_1.CacheManager.clear("customer");
            }
            else {
                const cachedData = await redis_connect_1.safeRedis.get(cacheKey);
                if (cachedData) {
                    if (devEnvironment)
                        console.log("✅ Data Customer from Redis");
                    return { ...JSON.parse(cachedData), message: `Get all customers from cache` };
                }
            }
            let data, totalPages, totalCustomers;
            if (noPagingMode) {
                data = await customerRepository_1.customerRepository.findAllCustomer();
                totalCustomers = data.length;
                totalPages = 1;
            }
            else {
                const options = customerRepository_1.customerRepository.buildCustomersOptions({ page, pageSize });
                const { rows, count } = await customer_1.Customer.findAndCountAll(options);
                data = rows;
                totalCustomers = count;
                totalPages = Math.ceil(totalCustomers / pageSize);
            }
            // Gắn nợ động từ debtRepository
            const customerIds = data.map((c) => c.customerId).filter(Boolean);
            if (customerIds.length > 0) {
                const debtMap = await debtRepository_1.debtRepository.getCustomersCurrentDebt(customerIds);
                for (const cust of data) {
                    if (cust.payment) {
                        const currentDebt = debtMap.get(cust.customerId) || 0;
                        cust.payment.setDataValue("debtCurrent", currentDebt);
                    }
                }
            }
            const responseData = {
                message: "Get all customers successfully",
                data,
                totalCustomers,
                totalPages,
                currentPage: noPagingMode ? 1 : page,
            };
            await redis_connect_1.safeRedis.set(cacheKey, JSON.stringify(responseData), "EX", 3600);
            return responseData;
        }
        catch (error) {
            console.error("❌ get all customer failed:", error);
            throw appError_1.AppError.ServerError(error);
        }
    },
    getCustomerByFields: async ({ field, keyword, page, pageSize, startDate, endDate, }) => {
        try {
            const validFields = ["customerId", "customerName", "cskh", "phone", "createdAt"];
            if (!validFields.includes(field)) {
                throw appError_1.AppError.BadRequest(`Field '${field}' is not supported for search`, "INVALID_FIELD");
            }
            // Lọc theo ngày nếu có
            let searchKeyword = keyword;
            let filters = [];
            if (field === "createdAt") {
                searchKeyword = "";
                if (startDate && endDate) {
                    const startTimestamp = dayjs_config_1.dayjsUtc.tz(startDate, dayjs_config_1.VN_TZ).startOf("day").unix();
                    filters.push(`createdAt >= ${startTimestamp}`);
                    const endTimestamp = dayjs_config_1.dayjsUtc.tz(endDate, dayjs_config_1.VN_TZ).endOf("day").unix();
                    filters.push(`createdAt <= ${endTimestamp}`);
                }
            }
            const safePage = Math.max(1, Number(page) || 1);
            const safePageSize = Math.min(100, Math.max(1, Number(pageSize) || 25));
            let finalData = [];
            let totalCustomers = 0;
            let totalPages = 0;
            let currentPage = safePage;
            let isDegraded = false;
            try {
                const searchResult = await (0, meiliSearchHelper_1.safeMeiliSearch)("customers", searchKeyword, {
                    filter: filters.join(" AND "),
                    attributesToRetrieve: ["customerId"],
                    attributesToSearchOn: searchKeyword ? [field] : [],
                    sort: ["customerSeq:desc"],
                    page: safePage,
                    hitsPerPage: safePageSize,
                });
                const customerIds = searchResult.hits.map((hit) => hit.customerId);
                if (customerIds.length === 0) {
                    return {
                        message: "No customers found",
                        data: [],
                        totalCustomers: 0,
                        totalPages: 0,
                        currentPage: safePage,
                    };
                }
                //query db
                const options = customerRepository_1.customerRepository.buildCustomersOptions({
                    whereCondition: { customerId: { [sequelize_1.Op.in]: customerIds } },
                });
                const customers = await customer_1.Customer.findAll(options);
                // Sắp xếp lại thứ tự của SQL theo đúng thứ tự của Meilisearch
                finalData = customerIds
                    .map((id) => customers.find((customer) => customer.customerId === id))
                    .filter((customer) => Boolean(customer));
                totalCustomers = searchResult.totalHits ?? finalData.length;
                totalPages = searchResult.totalPages ?? 1;
                currentPage = searchResult.page ?? safePage;
            }
            catch (err) {
                // Fallback sang MySQL bằng kỹ thuật limit + 1 khi Meilisearch lỗi
                if (!(0, meiliSearchHelper_1.isMeiliUnavailableError)(err))
                    throw err;
                isDegraded = true;
                const trimmed = (keyword || "").trim();
                const escaped = (0, meiliSearchHelper_1.escapeLike)(trimmed);
                const whereCondition = {};
                if (field === "customerId" || field === "phone") {
                    whereCondition[field] = { [sequelize_1.Op.like]: `${escaped}%` };
                }
                else if (field === "customerName" || field === "cskh") {
                    whereCondition[field] = { [sequelize_1.Op.like]: `%${escaped}%` };
                }
                else if (field === "createdAt" && !startDate && !endDate) {
                    return {
                        message: "No customers found",
                        data: [],
                        totalCustomers: 0,
                        totalPages: 0,
                        currentPage: safePage,
                        isDegraded: true,
                    };
                }
                // Lọc theo ngày độc lập (hỗ trợ cả lọc 1 đầu ngày hoặc kết hợp với field khác)
                if (startDate || endDate) {
                    const createdAtRange = {};
                    if (startDate) {
                        createdAtRange[sequelize_1.Op.gte] = dayjs_config_1.dayjsUtc.tz(startDate, dayjs_config_1.VN_TZ).startOf("day").toDate();
                    }
                    if (endDate) {
                        createdAtRange[sequelize_1.Op.lte] = dayjs_config_1.dayjsUtc.tz(endDate, dayjs_config_1.VN_TZ).endOf("day").toDate();
                    }
                    whereCondition.createdAt = createdAtRange;
                }
                const fallbackOptions = customerRepository_1.customerRepository.buildCustomersOptions({ whereCondition });
                fallbackOptions.offset = (safePage - 1) * safePageSize;
                fallbackOptions.limit = safePageSize + 1;
                fallbackOptions.order = [["customerSeq", "DESC"]];
                const rows = await customer_1.Customer.findAll(fallbackOptions);
                const hasMore = rows.length > safePageSize;
                finalData = hasMore ? rows.slice(0, safePageSize) : rows;
                if (finalData.length === 0) {
                    return {
                        message: "No customers found",
                        data: [],
                        totalCustomers: 0,
                        totalPages: 0,
                        currentPage: safePage,
                        isDegraded: true,
                    };
                }
                totalCustomers = (safePage - 1) * safePageSize + finalData.length + (hasMore ? 1 : 0);
                totalPages = hasMore ? safePage + 1 : safePage;
            }
            // Gắn nợ động từ debtRepository (giống luồng duyệt đơn)
            const validCustomerIds = finalData.map((c) => c.customerId).filter(Boolean);
            const minDepositRate = (0, paymentConfigValidator_1.getMinDepositRate)();
            const [debtMap, pendingOutboundDebtMap, overdueSummaryMap] = validCustomerIds.length > 0
                ? await Promise.all([
                    debtRepository_1.debtRepository.getCustomersCurrentDebt(validCustomerIds),
                    debtRepository_1.debtRepository.getCustomersPendingOutboundDebt(validCustomerIds),
                    debtRepository_1.debtRepository.getCustomersOverdueSummary(validCustomerIds),
                ])
                : [new Map(), new Map(), new Map()];
            const enrichedData = finalData.map((cust) => {
                const overdueInfo = overdueSummaryMap.get(cust.customerId);
                return {
                    ...cust.toJSON(),
                    payment: cust.payment
                        ? {
                            ...cust.payment.toJSON(),
                            debtCurrent: Math.round(debtMap.get(cust.customerId) ?? 0),
                            pendingOutboundDebt: pendingOutboundDebtMap.get(cust.customerId) ?? 0,
                        }
                        : null,
                    hasOverdueDebt: overdueInfo?.hasOverdueDebt ?? false,
                    maxOverdueDays: overdueInfo?.maxOverdueDays ?? 0,
                    totalOverdueAmount: overdueInfo?.totalOverdueAmount ?? 0,
                    minDepositRate,
                };
            });
            return {
                message: isDegraded
                    ? "Get customers from MySQL fallback successfully"
                    : "Get customers from Meilisearch & DB successfully",
                data: enrichedData,
                totalCustomers,
                totalPages,
                currentPage,
                ...(isDegraded ? { isDegraded: true } : {}),
            };
        }
        catch (error) {
            console.error(`Failed to get customers by ${field}`, error);
            if (error instanceof appError_1.AppError)
                throw error;
            throw appError_1.AppError.ServerError(error);
        }
    },
    //auto generate username and userId
    getUserSales: async () => {
        try {
            return await user_1.User.findAll({
                where: sequelize_1.Sequelize.where(sequelize_1.Sequelize.fn("JSON_CONTAINS", sequelize_1.Sequelize.col("permissions"), JSON.stringify("sale")), 1),
                attributes: ["userId", "fullName"],
                raw: true,
            });
        }
        catch (error) {
            console.error("Failed to get all user sale", error);
            if (error instanceof appError_1.AppError)
                throw error;
            throw appError_1.AppError.ServerError(error);
        }
    },
    createCustomer: async (data, currentUser) => {
        const { prefix = "CUSTOM", payment, userId, isAllowedToSell: _ignoredAllowSell, reason: _ignoredReason, ...rawCustomerData } = data;
        const isAdmin = currentUser?.role === "admin";
        const extraCustomerFields = normalizeCustomerExtraFields(rawCustomerData);
        const customerData = { ...rawCustomerData, ...extraCustomerFields };
        let initialPayment = {
            debtLimit: 0,
            paymentType: "daily",
            closingDays: [],
            paymentTermDays: 0,
            hasCredit: false,
            isAllowedToSell: true,
            reason: null,
        };
        if (isAdmin && payment) {
            initialPayment = buildAdminPaymentPayload(payment);
        }
        try {
            return await (0, transactionHelper_1.runInTransaction)(async (transaction) => {
                const sanitizedPrefix = prefix.trim().replace(/\s+/g, "").toUpperCase();
                const existedCustomers = await customerRepository_1.customerRepository.findByIdOrMst(sanitizedPrefix, customerData.mst, transaction);
                const prefixExists = existedCustomers.some((c) => c.customerId.startsWith(sanitizedPrefix));
                const mstExists = customerData.mst && customerData.mst.trim() !== ""
                    ? existedCustomers.some((c) => c.mst === customerData.mst)
                    : false;
                if (prefixExists) {
                    throw appError_1.AppError.Conflict(`Prefix '${sanitizedPrefix}' đã tồn tại, vui lòng chọn prefix khác`, "PREFIX_ALREADY_EXISTS");
                }
                if (mstExists) {
                    throw appError_1.AppError.Conflict(`MST '${customerData.mst}' đã tồn tại`, "MST_ALREADY_EXISTS");
                }
                const maxSeq = (await customer_1.Customer.max("customerSeq", { transaction })) ?? 0;
                //create next id
                const nextId = Number(maxSeq) + 1;
                const newCustomerId = `${prefix}${String(nextId).padStart(4, "0")}`;
                const newCustomer = await customer_1.Customer.create({ customerId: newCustomerId, customerSeq: nextId, userId, ...customerData }, { transaction });
                //create customer payment
                await (0, orderHelpers_1.createDataTable)({
                    model: customerPayment_1.CustomerPayment,
                    data: { customerId: newCustomerId, ...initialPayment },
                    transaction,
                });
                //--------------------MEILISEARCH-----------------------
                await exports.customerService.syncCustomerForMeili(newCustomerId, transaction);
                return { message: "Customer created successfully", data: newCustomer };
            });
        }
        catch (error) {
            console.error("❌ Failed to create customer:", error);
            if (error instanceof appError_1.AppError)
                throw error;
            throw appError_1.AppError.ServerError(error);
        }
    },
    updateCustomer: async (customerId, customerData, currentUser) => {
        const { payment, userId, isAllowedToSell: _ignoredAllowSell, reason: _ignoredReason, ...rawCustomerData } = customerData;
        const isAdmin = currentUser?.role === "admin";
        const extraCustomerFields = normalizeCustomerExtraFields(rawCustomerData);
        const restCustomerData = { ...rawCustomerData, ...extraCustomerFields };
        try {
            return await (0, transactionHelper_1.runInTransaction)(async (transaction) => {
                const customer = await customerRepository_1.customerRepository.findCustomerByPk({
                    customerId,
                    options: { transaction, includePayment: true },
                });
                if (!customer) {
                    throw appError_1.AppError.NotFound("Customer not found", "CUSTOMER_NOT_FOUND");
                }
                await customer.update({ userId, ...restCustomerData }, { transaction });
                // Sale/Manager bị khóa sửa trực tiếp CustomerPayment; Admin sửa qua validate & cập nhật hasCredit, isAllowedToSell, reason
                if (isAdmin && payment) {
                    const adminPaymentData = buildAdminPaymentPayload(payment, customer.payment);
                    await (0, orderHelpers_1.updateChildTable)({
                        model: customerPayment_1.CustomerPayment,
                        where: { customerId },
                        data: { customerId, ...adminPaymentData },
                        transaction,
                    });
                }
                //--------------------MEILISEARCH-----------------------
                const customerUpdated = await exports.customerService.syncCustomerForMeili(customerId, transaction);
                return { message: "Customer updated successfully", data: customerUpdated };
            });
        }
        catch (error) {
            console.error("❌ Update customer failed:", error);
            if (error instanceof appError_1.AppError)
                throw error;
            throw appError_1.AppError.ServerError(error);
        }
    },
    syncCustomerForMeili: async (customerId, transaction) => {
        try {
            const customer = await customerRepository_1.customerRepository.syncCustomerForMeili(customerId, transaction);
            if (customer) {
                const flattenData = meiliTransformer_1.meiliTransformer.customer(customer);
                await meiliService_1.meiliService.syncOrUpdateMeiliData({
                    indexKey: labelFields_1.MEILI_INDEX.CUSTOMERS,
                    data: flattenData,
                    transaction,
                });
            }
        }
        catch (error) {
            console.error("❌ sync customer failed:", error);
            if (error instanceof appError_1.AppError)
                throw error;
            throw appError_1.AppError.ServerError(error);
        }
    },
    deleteCustomer: async (customerId, role) => {
        try {
            return await (0, transactionHelper_1.runInTransaction)(async (transaction) => {
                const customer = await customer_1.Customer.findByPk(customerId, {
                    attributes: ["customerId"],
                    transaction,
                });
                if (!customer) {
                    throw appError_1.AppError.NotFound("Customer not found", "CUSTOMER_NOT_FOUND");
                }
                const orderCount = await order_1.Order.count({ where: { customerId }, transaction });
                if (orderCount > 0) {
                    if (role != "admin") {
                        throw appError_1.AppError.Conflict(`Khách hàng: ${customer.customerName} có ${orderCount} đơn hàng, không thể xóa`, "CUSTOMER_HAS_ORDERS");
                    }
                }
                await customer.destroy({ transaction });
                //--------------------MEILISEARCH-----------------------
                await meiliService_1.meiliService.deleteMeiliData({
                    indexKey: labelFields_1.MEILI_INDEX.CUSTOMERS,
                    idOrIds: customerId,
                    transaction,
                });
                return { message: "Customer deleted successfully" };
            });
        }
        catch (error) {
            console.error("❌ Delete customer failed:", error);
            if (error instanceof appError_1.AppError)
                throw error;
            throw appError_1.AppError.ServerError(error);
        }
    },
    exportExcelCustomer: async (res, { fromDate, toDate, all = false }) => {
        try {
            let whereCondition = {};
            if (all === "true") {
                // xuất toàn bộ -> để whereCondition = {}
            }
            else if (fromDate && toDate) {
                const start = new Date(fromDate);
                start.setHours(0, 0, 0, 0);
                const end = new Date(toDate);
                end.setHours(23, 59, 59, 999);
                whereCondition.timePayment = { [sequelize_1.Op.between]: [start, end] };
            }
            const baseQuery = customerRepository_1.customerRepository.buildCustomersOptions({
                whereCondition,
                isExport: true,
            });
            await (0, excelExporter_1.exportExcelStreamResponse)(res, {
                baseQuery: baseQuery,
                model: customer_1.Customer,
                sheetName: "Danh sách khách hàng",
                fileName: "customer",
                columns: customerRowAndColumn_1.customerColumns,
                rows: customerRowAndColumn_1.mappingCustomerRow,
            });
        }
        catch (error) {
            console.error("❌ Export Excel error:", error);
            throw appError_1.AppError.ServerError(error);
        }
    },
    exportFilePDFCustomer: async (res, customerId) => {
        try {
            await (0, exportPDF_1.exportCustomerInfoPDF)(res, customerId);
        }
        catch (error) {
            console.error("❌ Export Customer PDF error:", error);
            if (error instanceof appError_1.AppError)
                throw error;
            throw appError_1.AppError.ServerError(error);
        }
    },
};
const normalizeCustomerExtraFields = (data) => {
    const result = {};
    if (data.email !== undefined) {
        const trimmed = String(data.email ?? "").trim();
        if (trimmed !== "" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
            throw appError_1.AppError.BadRequest("Email không hợp lệ", "INVALID_EMAIL");
        }
        result.email = trimmed !== "" ? trimmed : null;
    }
    if (data.legalRepresentative !== undefined) {
        const trimmed = String(data.legalRepresentative ?? "").trim();
        result.legalRepresentative = trimmed !== "" ? trimmed : null;
    }
    if (data.invoiceRate !== undefined && data.invoiceRate !== null && data.invoiceRate !== "") {
        const rate = Number(data.invoiceRate);
        if (!Number.isFinite(rate) || rate < 0 || rate > 100) {
            throw appError_1.AppError.BadRequest("Tỷ lệ xuất hóa đơn phải nằm trong khoảng 0 - 100%", "INVALID_INVOICE_RATE");
        }
        result.invoiceRate = rate;
    }
    else if (data.invoiceRate === null || data.invoiceRate === "") {
        result.invoiceRate = 0;
    }
    return result;
};
const buildAdminPaymentPayload = (payment, existingPayment) => {
    const normalized = (0, paymentConfigValidator_1.validateAndNormalizePaymentConfig)({
        debtLimit: payment.debtLimit,
        paymentType: payment.paymentType || "daily",
        closingDays: payment.closingDays,
        paymentTermDays: payment.paymentTermDays,
    });
    const hasCredit = payment.hasCredit !== undefined
        ? Boolean(payment.hasCredit)
        : Boolean(existingPayment?.hasCredit) || (0, paymentConfigValidator_1.hasCreditPaymentConfig)(normalized);
    const isAllowedToSell = payment.isAllowedToSell !== undefined
        ? Boolean(payment.isAllowedToSell)
        : (existingPayment?.isAllowedToSell ?? true);
    const reason = payment.reason !== undefined
        ? typeof payment.reason === "string" && payment.reason.trim() !== ""
            ? payment.reason.trim()
            : null
        : (existingPayment?.reason ?? null);
    return {
        ...normalized,
        hasCredit,
        isAllowedToSell,
        reason,
    };
};
//# sourceMappingURL=customerService.js.map