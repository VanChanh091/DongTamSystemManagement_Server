"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.allocateScrapPalletReport = exports.rejectScrapPalletReport = exports.previewAllocateScrapPallet = exports.deleteScrapPalletReport = exports.updateScrapPalletReport = exports.createScrapPalletReport = exports.listScrapPalletReports = void 0;
const scrapPalletService_1 = require("../../../service/manufacture/scrapPalletService");
const getActorName = (req) => req.user?.fullName || req.user?.email || "Unknown";
const listScrapPalletReports = async (req, res, next) => {
    const { startDate, endDate, status, page, pageSize } = req.query;
    try {
        const response = await scrapPalletService_1.scrapPalletService.list({
            startDate,
            endDate,
            status,
            page: page ? Number(page) : 1,
            pageSize: pageSize ? Number(pageSize) : 35,
        });
        return res.status(200).json(response);
    }
    catch (error) {
        next(error);
    }
};
exports.listScrapPalletReports = listScrapPalletReports;
const createScrapPalletReport = async (req, res, next) => {
    const { dayCompleted, qtyPalletScrap, note } = req.body;
    try {
        const response = await scrapPalletService_1.scrapPalletService.create({
            dayCompleted,
            qtyPalletScrap,
            note,
            actorName: getActorName(req),
        });
        return res.status(201).json(response);
    }
    catch (error) {
        next(error);
    }
};
exports.createScrapPalletReport = createScrapPalletReport;
const updateScrapPalletReport = async (req, res, next) => {
    const { palletScrapId } = req.query;
    const { dayCompleted, qtyPalletScrap, note } = req.body;
    try {
        const response = await scrapPalletService_1.scrapPalletService.update({
            palletScrapId: Number(palletScrapId),
            dayCompleted,
            qtyPalletScrap,
            note,
        });
        return res.status(200).json(response);
    }
    catch (error) {
        next(error);
    }
};
exports.updateScrapPalletReport = updateScrapPalletReport;
const deleteScrapPalletReport = async (req, res, next) => {
    const { palletScrapId } = req.query;
    try {
        const response = await scrapPalletService_1.scrapPalletService.delete({
            palletScrapId: Number(palletScrapId),
        });
        return res.status(200).json(response);
    }
    catch (error) {
        next(error);
    }
};
exports.deleteScrapPalletReport = deleteScrapPalletReport;
// ================== QC Scrap Pallet ======================
const previewAllocateScrapPallet = async (req, res, next) => {
    const { palletScrapId } = req.query;
    try {
        const response = await scrapPalletService_1.scrapPalletService.previewAllocate({
            palletScrapId: Number(palletScrapId),
        });
        return res.status(200).json(response);
    }
    catch (error) {
        next(error);
    }
};
exports.previewAllocateScrapPallet = previewAllocateScrapPallet;
const rejectScrapPalletReport = async (req, res, next) => {
    const { palletScrapId, rejectReason } = req.body;
    try {
        const response = await scrapPalletService_1.scrapPalletService.reject({
            palletScrapId,
            rejectReason,
        });
        return res.status(200).json(response);
    }
    catch (error) {
        next(error);
    }
};
exports.rejectScrapPalletReport = rejectScrapPalletReport;
const allocateScrapPalletReport = async (req, res, next) => {
    const { palletScrapId } = req.body;
    try {
        const response = await scrapPalletService_1.scrapPalletService.allocate({
            palletScrapId,
            actorName: getActorName(req),
        });
        return res.status(200).json(response);
    }
    catch (error) {
        next(error);
    }
};
exports.allocateScrapPalletReport = allocateScrapPalletReport;
//# sourceMappingURL=scrapPalletController.js.map