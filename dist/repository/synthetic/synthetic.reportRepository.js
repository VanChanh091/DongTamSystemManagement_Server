"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.syntheticReportRepository = void 0;
const sequelize_1 = require("sequelize");
const order_1 = require("../../models/order/order");
const customer_1 = require("../../models/customer/customer");
const planningPaper_1 = require("../../models/planning/planningPaper");
const inboundHistory_1 = require("../../models/warehouse/inboundHistory");
const reportPlanningBox_1 = require("../../models/report/reportPlanningBox");
const employeeBasicInfo_1 = require("../../models/employee/employeeBasicInfo");
const reportPlanningPaper_1 = require("../../models/report/reportPlanningPaper");
const planningBoxMachineTime_1 = require("../../models/planning/planningBoxMachineTime");
const outboundHistory_1 = require("../../models/warehouse/outbound/outboundHistory");
const paperRequirements_1 = require("../../models/planning/requirement/paperRequirements");
const qcInspectionBox_1 = require("../../models/qualityControl/inspection/qcInspectionBox");
const qcInspectionPaper_1 = require("../../models/qualityControl/inspection/qcInspectionPaper");
const productionRevenueRule_1 = require("../../utils/helper/modelHelper/synthetic/productionRevenueRule");
const buildCustomerUserInclude = (userId) => userId
    ? {
        include: [
            {
                model: customer_1.Customer,
                attributes: [],
                required: true,
                where: { userId },
            },
        ],
    }
    : {};
exports.syntheticReportRepository = {
    //==================================== REVENUE DAY ========================================
    getRawOutboundByCustomer: async ({ startDate, endDate, userId, }) => {
        return outboundHistory_1.OutboundHistory.findAll({
            attributes: [
                "customerId",
                "dateOutbound",
                "totalPriceOrder",
                "totalPricePayment",
                "remainingAmount",
            ],
            where: { dateOutbound: { [sequelize_1.Op.between]: [startDate, endDate] } },
            include: [
                {
                    model: customer_1.Customer,
                    required: true,
                    attributes: ["customerId", "customerName", "companyName"],
                    where: userId ? { userId } : undefined,
                },
            ],
            raw: true,
            nest: true,
        });
    },
    //==================================== REVENUE MONTH ======================================
    // gom nhóm theo ngày duyệt đơn hàng
    getDailyApprovedOrders: async ({ startDate, endDate, userId, excludeCustomerIds, }) => {
        const dateExpr = (0, sequelize_1.fn)("DATE", (0, sequelize_1.col)("Order.dayApproved"));
        return (await order_1.Order.findAll({
            attributes: [
                [dateExpr, "dateKey"],
                [(0, sequelize_1.fn)("COALESCE", (0, sequelize_1.fn)("SUM", (0, sequelize_1.col)("Order.totalPrice")), 0), "totalAmount"],
            ],
            where: {
                dayApproved: { [sequelize_1.Op.between]: [startDate, endDate] },
                status: { [sequelize_1.Op.in]: [...productionRevenueRule_1.PRODUCTION_ACTIVE_ORDER_STATUSES] },
                ...(excludeCustomerIds?.length
                    ? { customerId: { [sequelize_1.Op.notIn]: [...excludeCustomerIds] } }
                    : {}),
            },
            ...buildCustomerUserInclude(userId),
            group: [dateExpr],
            raw: true,
        }));
    },
    // lấy doanh số sản xuất giấy tấm theo ca 6h
    getDailyPaperProduction: async ({ startDate, endDate, userId, }) => {
        return (await reportPlanningPaper_1.ReportPlanningPaper.findAll({
            attributes: ["dayReport", "qtyProduced", "totalPrice"],
            where: { dayReport: { [sequelize_1.Op.between]: [startDate, endDate] } },
            include: [
                {
                    model: planningPaper_1.PlanningPaper,
                    required: true,
                    attributes: ["runningPlan"],
                    include: [
                        {
                            model: order_1.Order,
                            required: true,
                            attributes: ["isBox", "totalPrice"],
                            where: {
                                status: { [sequelize_1.Op.in]: [...productionRevenueRule_1.PRODUCTION_ACTIVE_ORDER_STATUSES] },
                            },
                            ...buildCustomerUserInclude(userId),
                        },
                    ],
                },
            ],
            raw: true,
            nest: true,
        }));
    },
    // gom nhóm đơn làm thùng nhập kho theo ca 6h
    getDailyBoxProductionInbound: async ({ startDate, endDate, userId, }) => {
        return (await inboundHistory_1.InboundHistory.findAll({
            attributes: ["dateInbound", "totalPrice"],
            where: { dateInbound: { [sequelize_1.Op.between]: [startDate, endDate] } },
            include: [
                {
                    model: order_1.Order,
                    required: true,
                    attributes: [],
                    where: {
                        isBox: true,
                        status: { [sequelize_1.Op.in]: [...productionRevenueRule_1.PRODUCTION_ACTIVE_ORDER_STATUSES] },
                    },
                    ...buildCustomerUserInclude(userId),
                },
            ],
            raw: true,
        }));
    },
    // gom nhóm theo chi tiết xuất kho
    getDailyProductionOutbound: async ({ startDate, endDate, userId, }) => {
        const dateExpr = (0, sequelize_1.fn)("DATE", (0, sequelize_1.col)("OutboundHistory.dateOutbound"));
        return (await outboundHistory_1.OutboundHistory.findAll({
            attributes: [
                [dateExpr, "dateKey"],
                [(0, sequelize_1.fn)("COALESCE", (0, sequelize_1.fn)("SUM", (0, sequelize_1.col)("OutboundHistory.totalPriceOrder")), 0), "totalBeforeVat"],
                [(0, sequelize_1.fn)("COALESCE", (0, sequelize_1.fn)("SUM", (0, sequelize_1.col)("OutboundHistory.totalPriceVAT")), 0), "totalVat"],
                [(0, sequelize_1.fn)("COALESCE", (0, sequelize_1.fn)("SUM", (0, sequelize_1.col)("OutboundHistory.totalPricePayment")), 0), "totalPayment"],
            ],
            where: { dateOutbound: { [sequelize_1.Op.between]: [startDate, endDate] } },
            ...buildCustomerUserInclude(userId),
            group: [dateExpr],
            raw: true,
        }));
    },
    //==================================== REVENUE YEAR =======================================
    getRawOutboundMultiYear: async ({ startDate, endDate, userId, }) => {
        return outboundHistory_1.OutboundHistory.findAll({
            attributes: ["customerId", "dateOutbound", "totalPriceOrder", "totalPricePayment"],
            where: {
                dateOutbound: { [sequelize_1.Op.between]: [startDate, endDate] },
            },
            include: [
                {
                    model: customer_1.Customer,
                    required: true,
                    attributes: ["customerId", "customerName"],
                    where: userId ? { userId } : undefined,
                },
            ],
            raw: true,
            nest: true,
        });
    },
    getAggregatedOutboundMultiYear: async ({ startDate, endDate, userId, }) => {
        const yearExpr = (0, sequelize_1.fn)("YEAR", (0, sequelize_1.col)("OutboundHistory.dateOutbound"));
        const monthExpr = (0, sequelize_1.fn)("MONTH", (0, sequelize_1.col)("OutboundHistory.dateOutbound"));
        return (await outboundHistory_1.OutboundHistory.findAll({
            attributes: [
                [(0, sequelize_1.col)("Customer.customerId"), "customerId"],
                [(0, sequelize_1.col)("Customer.customerName"), "customerName"],
                [yearExpr, "reportYear"],
                [monthExpr, "reportMonth"],
                [(0, sequelize_1.fn)("COALESCE", (0, sequelize_1.fn)("SUM", (0, sequelize_1.col)("OutboundHistory.totalPriceOrder")), 0), "totalAmount"],
            ],
            where: {
                dateOutbound: { [sequelize_1.Op.between]: [startDate, endDate] },
            },
            include: [
                {
                    model: customer_1.Customer,
                    required: true,
                    attributes: [],
                    where: userId ? { userId } : undefined,
                },
            ],
            group: [(0, sequelize_1.col)("Customer.customerId"), (0, sequelize_1.col)("Customer.customerName"), yearExpr, monthExpr],
            raw: true,
        }));
    },
    //==================================== ERROR PRODUCTION =======================================
    getEmployeeErrorProduction: async (employeeId) => {
        return await employeeBasicInfo_1.EmployeeBasicInfo.findByPk(Number(employeeId), {
            attributes: ["fullName"],
            raw: true,
        });
    },
    getQcInspectionPaper: async ({ paperWhere, startDate, endDate, }) => {
        return await qcInspectionPaper_1.QcInspectionPaper.findAll({
            attributes: ["timeInspection", "checkList", "planningId"],
            where: {
                timeInspection: { [sequelize_1.Op.between]: [startDate, endDate] },
            },
            include: [
                {
                    model: planningPaper_1.PlanningPaper,
                    attributes: ["chooseMachine", "shiftManagement"],
                    where: paperWhere ?? {},
                    required: true,
                },
            ],
            raw: true,
            nest: true,
        });
    },
    getQcInspectionBox: async ({ boxWhere, startDate, endDate, }) => {
        return await qcInspectionBox_1.QcInspectionBox.findAll({
            attributes: ["timeInspection", "checkList"],
            where: { timeInspection: { [sequelize_1.Op.between]: [startDate, endDate] } },
            include: [
                {
                    model: planningBoxMachineTime_1.PlanningBoxTime,
                    as: "PlanningBoxTime",
                    attributes: ["machine", "shiftManagement", "planningBoxId"],
                    where: boxWhere,
                    required: true,
                },
            ],
            raw: true,
            nest: true,
        });
    },
    getReportPlanningPaper: async ({ startDate, endDate, paperWhere, attributes, }) => {
        const defaultAttributes = [
            "planningId",
            "shiftProduction",
            "shiftManagement",
            "dayReport",
            "qtyProduced",
        ];
        const options = {
            attributes: attributes ?? defaultAttributes,
            where: {
                dayReport: { [sequelize_1.Op.between]: [startDate, endDate] },
            },
            raw: true,
        };
        if (paperWhere) {
            options.include = [
                {
                    model: planningPaper_1.PlanningPaper,
                    attributes: ["chooseMachine"],
                    where: paperWhere,
                    required: true,
                },
            ];
            options.nest = true;
        }
        return await reportPlanningPaper_1.ReportPlanningPaper.findAll(options);
    },
    getReportPlanningBox: async ({ startDate, endDate, }) => {
        return await reportPlanningBox_1.ReportPlanningBox.findAll({
            attributes: ["planningBoxId", "dayReport", "machine", "shiftManagement", "qtyProduced"],
            where: { dayReport: { [sequelize_1.Op.between]: [startDate, endDate] } },
            raw: true,
        });
    },
    getPaperRequirement: async (planningIds) => {
        const whereCondition = {};
        if (planningIds && planningIds.length > 0) {
            whereCondition.planningId = { [sequelize_1.Op.in]: planningIds };
        }
        return await paperRequirements_1.PaperRequirements.findAll({
            attributes: ["planningId", [(0, sequelize_1.fn)("SUM", (0, sequelize_1.col)("totalRequiredQty")), "totalRequiredQty"]],
            where: whereCondition,
            group: ["planningId"],
            raw: true,
        });
    },
};
//# sourceMappingURL=synthetic.reportRepository.js.map