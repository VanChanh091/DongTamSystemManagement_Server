"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.actionPlanRepository = void 0;
const sequelize_1 = require("sequelize");
const order_1 = require("../../models/order/order");
const planningPaper_1 = require("../../models/planning/planningPaper");
const reportPlanningPaper_1 = require("../../models/report/reportPlanningPaper");
const outboundHistory_1 = require("../../models/warehouse/outbound/outboundHistory");
const timeOverflowPlanning_1 = require("../../models/planning/timeOverflowPlanning");
const actionPlanTarget_1 = require("../../models/admin/actionPlan/actionPlanTarget");
const actionPlanDebtSnapshot_1 = require("../../models/admin/actionPlan/actionPlanDebtSnapshot");
exports.actionPlanRepository = {
    // Lấy danh sách mục tiêu năm đã cấu hình
    getTargetsByYear: async (year) => {
        return await actionPlanTarget_1.ActionPlanTarget.findAll({
            where: { year },
            attributes: [
                "month",
                "targetRevenue",
                "targetDebtOnTimeRate",
                "targetOrderOnTimeRate",
                "targetProductionCompletionRate",
                "note",
            ],
            order: [["month", "ASC"]],
            raw: true,
        });
    },
    // Lấy toàn bộ PXK xuất trong năm
    getOutboundsForYear: async (startDate, endDate) => {
        return await outboundHistory_1.OutboundHistory.findAll({
            attributes: [
                [(0, sequelize_1.fn)("MONTH", (0, sequelize_1.col)("dateOutbound")), "month"],
                [(0, sequelize_1.fn)("SUM", (0, sequelize_1.col)("totalPriceOrder")), "totalRevenue"],
            ],
            where: { dateOutbound: { [sequelize_1.Op.between]: [startDate, endDate] } },
            group: [(0, sequelize_1.fn)("MONTH", (0, sequelize_1.col)("dateOutbound"))],
            raw: true,
        });
    },
    // Lấy phiếu kế hoạch phát sinh hoặc hoàn thành trong năm
    getPlanningPapersForYear: async (startDate, endDate) => {
        return await planningPaper_1.PlanningPaper.findAll({
            attributes: [
                "planningId",
                "orderId",
                "dayStart",
                "dayCompleted",
                "timeStart",
                "timeRunning",
                "plannedDuration",
                "hasOverFlow",
                "status",
            ],
            include: [
                {
                    model: order_1.Order,
                    attributes: ["dateRequestShipping"],
                    required: true,
                },
                {
                    model: timeOverflowPlanning_1.timeOverflowPlanning,
                    as: "timeOverFlow",
                    attributes: ["overflowDayStart", "overflowTimeRunning", "overflowDayCompleted"],
                    required: false,
                },
            ],
            where: {
                status: { [sequelize_1.Op.ne]: "cancel" },
                [sequelize_1.Op.or]: [
                    { dayStart: { [sequelize_1.Op.between]: [startDate, endDate] } },
                    { dayCompleted: { [sequelize_1.Op.between]: [startDate, endDate] } },
                ],
            },
            raw: true,
        });
    },
    // Lấy tổng thời gian chạy thực tế theo khung giờ xưởng (06:00 hôm nay -> 05:59:59 hôm sau)
    getProductionHoursByShiftYear: async (shiftStartDate, shiftEndDate) => {
        const shiftMonthExpr = (0, sequelize_1.fn)("MONTH", (0, sequelize_1.literal)("DATE_SUB(dayReport, INTERVAL 6 HOUR)"));
        return await reportPlanningPaper_1.ReportPlanningPaper.findAll({
            attributes: [
                [shiftMonthExpr, "month"],
                [(0, sequelize_1.fn)("SUM", (0, sequelize_1.col)("durations")), "totalMinutes"],
            ],
            where: { dayReport: { [sequelize_1.Op.between]: [shiftStartDate, shiftEndDate] } },
            group: [shiftMonthExpr],
            raw: true,
        });
    },
    // Lấy toàn bộ snapshot công nợ đã chốt trong năm
    getDebtSnapshotsByYear: async (year) => {
        return await actionPlanDebtSnapshot_1.ActionPlanDebtSnapshot.findAll({
            where: { year },
            attributes: ["month", "closingDay", "totalDebt", "overdueDebt", "onTimeDebt", "onTimeRate"],
            order: [
                ["month", "ASC"],
                ["closingDay", "ASC"],
            ],
            raw: true,
        });
    },
};
//# sourceMappingURL=actionPlanRepository.js.map