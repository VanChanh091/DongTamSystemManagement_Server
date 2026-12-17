"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.deleteCustomerCreditRequest = exports.updateCustomerCreditRequestStatus = exports.updateCustomerCreditRequest = exports.createCustomerCreditRequest = exports.getCustomerCreditRequests = void 0;
const customerCreditService_1 = require("../../../../service/debt/customerCreditService");
const getCustomerCreditRequests = async (req, res, next) => {
    const { page, pageSize, status, customerId, userId } = req.query;
    try {
        const arrayStatus = Array.isArray(status) ? status : status ? [status] : [];
        const result = await customerCreditService_1.customerCreditService.getCreditRequests({
            page: Number(page),
            pageSize: Number(pageSize),
            status: arrayStatus,
            currentUser: req.user,
            targetUserId: userId ? Number(userId) : undefined,
            customerId: customerId || undefined,
        });
        return res.status(200).json(result);
    }
    catch (error) {
        next(error);
    }
};
exports.getCustomerCreditRequests = getCustomerCreditRequests;
const createCustomerCreditRequest = async (req, res, next) => {
    const { customerId, debtLimit, paymentType, closingDays, paymentTermDays, reason, images } = req.body;
    try {
        const result = await customerCreditService_1.customerCreditService.createCreditRequest({
            currentUser: req.user,
            customerId,
            debtLimit: Number(debtLimit ?? 0),
            paymentType,
            closingDays,
            paymentTermDays: Number(paymentTermDays ?? 0),
            reason,
            images,
        });
        return res.status(201).json(result);
    }
    catch (error) {
        next(error);
    }
};
exports.createCustomerCreditRequest = createCustomerCreditRequest;
const updateCustomerCreditRequest = async (req, res, next) => {
    const { requestId } = req.query;
    const { debtLimit, paymentType, closingDays, paymentTermDays, reason, images, deleteImageIds } = req.body;
    try {
        const result = await customerCreditService_1.customerCreditService.updateCreditRequest({
            currentUser: req.user,
            requestId: Number(requestId),
            debtLimit: debtLimit !== undefined ? Number(debtLimit) : undefined,
            paymentType,
            closingDays,
            paymentTermDays: paymentTermDays !== undefined ? Number(paymentTermDays) : undefined,
            reason,
            images,
            deleteImageIds,
        });
        return res.status(200).json(result);
    }
    catch (error) {
        next(error);
    }
};
exports.updateCustomerCreditRequest = updateCustomerCreditRequest;
const updateCustomerCreditRequestStatus = async (req, res, next) => {
    const { requestId } = req.query;
    const { status, rejectReason } = req.body;
    try {
        const result = await customerCreditService_1.customerCreditService.updateCreditRequestStatus({
            currentUser: req.user,
            requestId: Number(requestId),
            newStatus: status,
            rejectReason,
        });
        return res.status(200).json(result);
    }
    catch (error) {
        next(error);
    }
};
exports.updateCustomerCreditRequestStatus = updateCustomerCreditRequestStatus;
const deleteCustomerCreditRequest = async (req, res, next) => {
    const { requestId } = req.query;
    try {
        const result = await customerCreditService_1.customerCreditService.deleteCreditRequest({
            currentUser: req.user,
            requestId: Number(requestId),
        });
        return res.status(200).json(result);
    }
    catch (error) {
        next(error);
    }
};
exports.deleteCustomerCreditRequest = deleteCustomerCreditRequest;
//# sourceMappingURL=customerCreditController.js.map