"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.handlePlanDeliveryConfirmation = exports.getOrdersWaitingPlanConfirm = void 0;
const planDeliveryConfirmService_1 = require("../../../service/planning/planDeliveryConfirmService");
const getOrdersWaitingPlanConfirm = async (req, res, next) => {
    try {
        const response = await planDeliveryConfirmService_1.planDeliveryConfirmService.getOrdersWaitingPlanConfirm();
        return res.status(200).json(response);
    }
    catch (error) {
        next(error);
    }
};
exports.getOrdersWaitingPlanConfirm = getOrdersWaitingPlanConfirm;
const handlePlanDeliveryConfirmation = async (req, res, next) => {
    const { orderId } = req.query;
    const { action, rejectReason } = req.body;
    try {
        const response = await planDeliveryConfirmService_1.planDeliveryConfirmService.handlePlanDeliveryConfirmation({
            req,
            orderId,
            action,
            rejectReason,
        });
        return res.status(200).json(response);
    }
    catch (error) {
        next(error);
    }
};
exports.handlePlanDeliveryConfirmation = handlePlanDeliveryConfirmation;
//# sourceMappingURL=planDeliveryConfirmController.js.map