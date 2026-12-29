"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.deleteCompanyPosition = exports.updateCompanyPosition = exports.createCompanyPosition = exports.getCompanyPositions = exports.deleteDeliveryLeadTime = exports.handleDeliveryLeadTime = exports.getDeliveryLeadTimes = void 0;
const adminConfigService_1 = require("../../service/admin/adminConfigService");
const adminPositionService_1 = require("../../service/admin/adminPositionService");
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
// ======================= COMPANY POSITION =======================
const getCompanyPositions = async (_req, res, next) => {
    try {
        const response = await adminPositionService_1.adminPositionService.getPositions();
        return res.status(200).json(response);
    }
    catch (error) {
        next(error);
    }
};
exports.getCompanyPositions = getCompanyPositions;
const createCompanyPosition = async (req, res, next) => {
    const { positionName, department, isMachineLeader } = req.body;
    try {
        const response = await adminPositionService_1.adminPositionService.createPosition({
            positionName,
            department,
            isMachineLeader,
            updatedBy: req.user?.userId,
        });
        return res.status(201).json(response);
    }
    catch (error) {
        next(error);
    }
};
exports.createCompanyPosition = createCompanyPosition;
const updateCompanyPosition = async (req, res, next) => {
    const { positionId } = req.query;
    const { positionName, department, isMachineLeader, isActive } = req.body;
    try {
        const response = await adminPositionService_1.adminPositionService.updatePosition({
            positionId: Number(positionId),
            positionName,
            department,
            isMachineLeader,
            isActive,
            updatedBy: req.user?.userId,
        });
        return res.status(200).json(response);
    }
    catch (error) {
        next(error);
    }
};
exports.updateCompanyPosition = updateCompanyPosition;
const deleteCompanyPosition = async (req, res, next) => {
    const { positionId } = req.query;
    const { positionIds } = (req.body ?? {});
    try {
        const response = await adminPositionService_1.adminPositionService.deletePositions({
            positionId: positionId !== undefined ? Number(positionId) : undefined,
            positionIds,
        });
        return res.status(200).json(response);
    }
    catch (error) {
        next(error);
    }
};
exports.deleteCompanyPosition = deleteCompanyPosition;
//# sourceMappingURL=adminConfigController.js.map