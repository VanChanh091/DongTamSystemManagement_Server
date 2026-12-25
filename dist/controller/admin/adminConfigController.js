"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.deleteDeliveryLeadTime = exports.handleDeliveryLeadTime = exports.getDeliveryLeadTimes = void 0;
const adminConfigService_1 = require("../../service/admin/adminConfigService");
// ======================= DELIVERY LEAD TIME =======================
const getDeliveryLeadTimes = async (req, res, next) => {
    try {
        const response = await adminConfigService_1.adminConfigService.getDeliveryLeadTimes();
        return res.status(200).json(response);
    }
    catch (error) {
        next(error);
    }
};
exports.getDeliveryLeadTimes = getDeliveryLeadTimes;
const handleDeliveryLeadTime = async (req, res, next) => {
    const { leadTimeId } = req.query;
    const { category, layerCount, minDays, isActive } = req.body;
    try {
        let response;
        const data = { category, layerCount, minDays, isActive };
        if (leadTimeId) {
            response = await adminConfigService_1.adminConfigService.updateDeliveryLeadTime({
                leadTimeId: Number(leadTimeId),
                ...data,
            });
        }
        else {
            response = await adminConfigService_1.adminConfigService.createDeliveryLeadTime({ ...data });
        }
        return res.status(201).json(response);
    }
    catch (error) {
        next(error);
    }
};
exports.handleDeliveryLeadTime = handleDeliveryLeadTime;
const deleteDeliveryLeadTime = async (req, res, next) => {
    const { leadTimeId } = req.query;
    try {
        const response = await adminConfigService_1.adminConfigService.deleteDeliveryLeadTime(Number(leadTimeId));
        return res.status(200).json(response);
    }
    catch (error) {
        next(error);
    }
};
exports.deleteDeliveryLeadTime = deleteDeliveryLeadTime;
//# sourceMappingURL=adminConfigController.js.map