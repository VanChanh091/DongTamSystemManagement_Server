"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.endShift = exports.startShift = exports.getCurrentShiftActive = exports.submitQC = void 0;
const qcShiftService_1 = require("../../../service/qualityControl/qcShiftService");
const orchestratorService_1 = require("../../../service/qualityControl/orchestratorService");
//===============================QC SUBMIT=================================
const submitQC = async (req, res, next) => {
    try {
        const response = await orchestratorService_1.qcSubmitService.submitQC({
            ...req.body,
            user: req.user,
        });
        return res.status(200).json(response);
    }
    catch (error) {
        next(error);
    }
};
exports.submitQC = submitQC;
//===============================QC SHIFT=================================
const getCurrentShiftActive = async (req, res, next) => {
    try {
        const response = await qcShiftService_1.qcShiftService.getCurrentShiftActive(req.user.userId);
        return res.status(200).json(response);
    }
    catch (error) {
        next(error);
    }
};
exports.getCurrentShiftActive = getCurrentShiftActive;
const startShift = async (req, res, next) => {
    try {
        const response = await qcShiftService_1.qcShiftService.startShift(req.user);
        return res.status(200).json(response);
    }
    catch (error) {
        next(error);
    }
};
exports.startShift = startShift;
const endShift = async (req, res, next) => {
    try {
        const response = await qcShiftService_1.qcShiftService.endShift(req.user.userId);
        return res.status(200).json(response);
    }
    catch (error) {
        next(error);
    }
};
exports.endShift = endShift;
//# sourceMappingURL=qcController.js.map