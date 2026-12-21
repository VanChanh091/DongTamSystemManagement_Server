"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.exportFilePDFCustomer = exports.exportExcelCustomer = exports.deleteCustomer = exports.updateCustomer = exports.createCustomer = exports.getUserSales = exports.checkCustomerInOrders = exports.getCustomers = void 0;
const order_1 = require("../../../models/order/order");
const customerService_1 = require("../../../service/customerService");
const appError_1 = require("../../../utils/appError");
const meiliSearchHelper_1 = require("../../../utils/helper/meiliSearchHelper");
const getCustomers = async (req, res, next) => {
    const { field, keyword, page = 1, pageSize = 20, noPaging = false, startDate, endDate, } = req.query;
    try {
        let response;
        // 1. Nhánh tìm kiếm theo field
        if (field && keyword) {
            response = await customerService_1.customerService.getCustomerByFields({
                field,
                keyword,
                page: Number(page),
                pageSize: Number(pageSize),
                startDate,
                endDate,
            });
        }
        // 2. Nhánh lấy tất cả
        else {
            response = await customerService_1.customerService.getAllCustomers({
                page: Number(page),
                pageSize: Number(pageSize),
                noPaging,
            });
        }
        if (res.headersSent || req.abortSignal?.aborted)
            return;
        (0, meiliSearchHelper_1.setDegradedHeaderIfNeeded)(res, response);
        return res.status(200).json(response);
    }
    catch (error) {
        next(error);
    }
};
exports.getCustomers = getCustomers;
//get customerId in orders
const checkCustomerInOrders = async (req, res, next) => {
    const { customerId } = req.query;
    try {
        const orderCount = await order_1.Order.count({ where: { customerId: customerId } });
        return res.status(200).json({ hasOrders: orderCount > 0, orderCount });
    }
    catch (error) {
        next(error);
    }
};
exports.checkCustomerInOrders = checkCustomerInOrders;
const getUserSales = async (req, res, next) => {
    try {
        const users = await customerService_1.customerService.getUserSales();
        return res.status(200).json({ message: "Get user sales successfully", data: users });
    }
    catch (error) {
        next(error);
    }
};
exports.getUserSales = getUserSales;
//create customer
const createCustomer = async (req, res, next) => {
    try {
        const response = await customerService_1.customerService.createCustomer(req.body, req.user);
        return res.status(201).json(response);
    }
    catch (error) {
        next(error);
    }
};
exports.createCustomer = createCustomer;
// update
const updateCustomer = async (req, res, next) => {
    const { customerId } = req.query;
    try {
        const response = await customerService_1.customerService.updateCustomer(customerId, req.body, req.user);
        return res.status(201).json(response);
    }
    catch (error) {
        next(error);
    }
};
exports.updateCustomer = updateCustomer;
// delete
const deleteCustomer = async (req, res, next) => {
    const { customerId } = req.query;
    try {
        const response = await customerService_1.customerService.deleteCustomer(customerId, req.user.role);
        return res.status(200).json(response);
    }
    catch (error) {
        next(error);
    }
};
exports.deleteCustomer = deleteCustomer;
//export excel
const exportExcelCustomer = async (req, res, next) => {
    const { fromDate, toDate, all = false } = req.body;
    try {
        await customerService_1.customerService.exportExcelCustomer(res, { fromDate, toDate, all });
    }
    catch (error) {
        next(error);
    }
};
exports.exportExcelCustomer = exportExcelCustomer;
//export pdf
const exportFilePDFCustomer = async (req, res, next) => {
    const { customerId } = req.body;
    try {
        if (!customerId || !customerId.trim()) {
            throw appError_1.AppError.BadRequest("Thiếu mã khách hàng (customerId)", "MISSING_CUSTOMER_ID");
        }
        await customerService_1.customerService.exportFilePDFCustomer(res, customerId.trim());
    }
    catch (error) {
        next(error);
    }
};
exports.exportFilePDFCustomer = exportFilePDFCustomer;
//# sourceMappingURL=customerController.js.map