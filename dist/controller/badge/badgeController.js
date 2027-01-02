"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.countCreditRequest = exports.countDebtDeduction = exports.countRequestPrepareGoods = exports.countDeliveryRequest = exports.countScrapRejected = exports.countScrapPending = exports.countWaitingCheck = exports.countPlanningStop = exports.countOrderPendingPlanning = exports.countPlanDeliveryConfirm = exports.countOrderPending = void 0;
const appError_1 = require("../../utils/appError");
const order_1 = require("../../models/order/order");
const scrapReport_1 = require("../../models/scrap/scrapReport");
const deliveryItem_1 = require("../../models/delivery/deliveryItem");
const planningPaper_1 = require("../../models/planning/planningPaper");
const deliveryRequest_1 = require("../../models/delivery/deliveryRequest");
const warehouseRepository_1 = require("../../repository/warehouse/warehouseRepository");
const debtDeductionRequest_1 = require("../../models/debt/debtDeductionRequest");
const customerCreditRequest_1 = require("../../models/debt/customerCreditRequest");
const scrapPalletReport_1 = require("../../models/scrap/scrapPalletReport");
//pending order
const countOrderPending = async (req, res, next) => {
    try {
        const response = await order_1.Order.count({ where: { status: "pending" } });
        return res.status(201).json({ message: "Count order pending successfully", data: response });
    }
    catch (error) {
        next(error);
    }
};
exports.countOrderPending = countOrderPending;
//order waiting plan confirm delivery date
const countPlanDeliveryConfirm = async (req, res, next) => {
    try {
        const response = await order_1.Order.count({ where: { status: "waiting_plan_confirm" } });
        return res
            .status(200)
            .json({ message: "Count plan delivery confirm successfully", data: response });
    }
    catch (error) {
        next(error);
    }
};
exports.countPlanDeliveryConfirm = countPlanDeliveryConfirm;
//order pending planning
const countOrderPendingPlanning = async (req, res, next) => {
    try {
        const response = await order_1.Order.count({ where: { status: "accept" } });
        return res
            .status(201)
            .json({ message: "Count order pending planning successfully", data: response });
    }
    catch (error) {
        next(error);
    }
};
exports.countOrderPendingPlanning = countOrderPendingPlanning;
//planning stop
const countPlanningStop = async (req, res, next) => {
    try {
        const response = await planningPaper_1.PlanningPaper.count({ where: { status: "stop" } });
        return res.status(201).json({ message: "Count planning stop successfully", data: response });
    }
    catch (error) {
        next(error);
    }
};
exports.countPlanningStop = countPlanningStop;
//waiting check paper & box
const countWaitingCheck = async (req, res, next) => {
    const { type } = req.query;
    try {
        let response;
        if (type === "paper") {
            response = await warehouseRepository_1.warehouseRepository.countPaperWaitingChecked();
        }
        else if (type === "box") {
            response = await warehouseRepository_1.warehouseRepository.countBoxWaitingChecked();
        }
        else {
            throw appError_1.AppError.BadRequest("Invalid type query parameter. Must be 'paper' or 'box'.");
        }
        return res
            .status(201)
            .json({ message: `Count waiting check ${type} successfully`, data: response });
    }
    catch (error) {
        next(error);
    }
};
exports.countWaitingCheck = countWaitingCheck;
//scrap report pending waiting for production manager approval
const countScrapPending = async (req, res, next) => {
    try {
        const [shiftPendingCount, palletPendingCount] = await Promise.all([
            scrapReport_1.ScrapReport.count({ where: { status: "pending" } }),
            scrapPalletReport_1.ScrapPalletReport.count({ where: { status: "pending" } }),
        ]);
        const response = shiftPendingCount + palletPendingCount;
        return res.status(200).json({ message: "Count scrap pending successfully", data: response });
    }
    catch (error) {
        next(error);
    }
};
exports.countScrapPending = countScrapPending;
//scrap report rejected (shift + pallet) waiting for production re-submit
const countScrapRejected = async (req, res, next) => {
    try {
        const [shiftRejectedCount, palletRejectedCount] = await Promise.all([
            scrapReport_1.ScrapReport.count({ where: { status: "rejected" } }),
            scrapPalletReport_1.ScrapPalletReport.count({ where: { status: "rejected" } }),
        ]);
        const response = shiftRejectedCount + palletRejectedCount;
        return res.status(200).json({ message: "Count scrap rejected successfully", data: response });
    }
    catch (error) {
        next(error);
    }
};
exports.countScrapRejected = countScrapRejected;
//delivery request
const countDeliveryRequest = async (req, res, next) => {
    try {
        const response = await deliveryRequest_1.DeliveryRequest.count({ where: { status: "requested" } });
        return res.status(201).json({ message: "Count delivery request successfully", data: response });
    }
    catch (error) {
        next(error);
    }
};
exports.countDeliveryRequest = countDeliveryRequest;
//prepare goods
const countRequestPrepareGoods = async (req, res, next) => {
    try {
        const response = await deliveryItem_1.DeliveryItem.count({ where: { status: "requested" } });
        return res.status(201).json({ message: "Count prepare goods successfully", data: response });
    }
    catch (error) {
        next(error);
    }
};
exports.countRequestPrepareGoods = countRequestPrepareGoods;
const countDebtDeduction = async (req, res, next) => {
    try {
        const response = await debtDeductionRequest_1.DebtDeductionRequest.count({ where: { status: "pending" } });
        return res.status(201).json({ message: "Count debt deduction successfully", data: response });
    }
    catch (error) {
        next(error);
    }
};
exports.countDebtDeduction = countDebtDeduction;
const countCreditRequest = async (req, res, next) => {
    try {
        const { type } = req.query;
        const role = req.user?.role;
        const dept = (req.user?.department ?? "").toLowerCase();
        const isAdmin = role === "admin" || role === "auditor";
        const isSaleManager = role === "manager" && dept === "sale";
        let response = 0;
        if (type === "admin") {
            if (isAdmin) {
                response = await customerCreditRequest_1.CustomerCreditRequest.count({ where: { status: "pending_admin" } });
            }
        }
        else if (type === "manager") {
            if (isAdmin || isSaleManager) {
                response = await customerCreditRequest_1.CustomerCreditRequest.count({ where: { status: "pending" } });
            }
        }
        else if (isAdmin) {
            response = await customerCreditRequest_1.CustomerCreditRequest.count({ where: { status: "pending_admin" } });
        }
        else if (isSaleManager) {
            response = await customerCreditRequest_1.CustomerCreditRequest.count({ where: { status: "pending" } });
        }
        return res.status(201).json({ message: "Count credit request successfully", data: response });
    }
    catch (error) {
        next(error);
    }
};
exports.countCreditRequest = countCreditRequest;
//# sourceMappingURL=badgeController.js.map