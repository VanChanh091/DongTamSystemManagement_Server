import { col, fn, literal, Op } from "sequelize";
import { Order } from "../../models/order/order";
import { PlanningPaper } from "../../models/planning/planningPaper";
import { ReportPlanningPaper } from "../../models/report/reportPlanningPaper";
import { OutboundHistory } from "../../models/warehouse/outbound/outboundHistory";
import { timeOverflowPlanning } from "../../models/planning/timeOverflowPlanning";
import { ActionPlanTarget } from "../../models/admin/actionPlan/actionPlanTarget";
import { ActionPlanDebtSnapshot } from "../../models/admin/actionPlan/actionPlanDebtSnapshot";

export const actionPlanRepository = {
  // Lấy danh sách mục tiêu năm đã cấu hình
  getTargetsByYear: async (year: number) => {
    return await ActionPlanTarget.findAll({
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
  getOutboundsForYear: async (startDate: Date, endDate: Date) => {
    return await OutboundHistory.findAll({
      attributes: [
        [fn("MONTH", col("dateOutbound")), "month"],
        [fn("SUM", col("totalPriceOrder")), "totalRevenue"],
      ],
      where: { dateOutbound: { [Op.between]: [startDate, endDate] } },
      group: [fn("MONTH", col("dateOutbound"))],
      raw: true,
    });
  },

  // Lấy phiếu kế hoạch phát sinh hoặc hoàn thành trong năm
  getPlanningPapersForYear: async (startDate: Date, endDate: Date) => {
    return await PlanningPaper.findAll({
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
          model: Order,
          attributes: ["dateRequestShipping"],
          required: true,
        },
        {
          model: timeOverflowPlanning,
          as: "timeOverFlow",
          attributes: ["overflowDayStart", "overflowTimeRunning", "overflowDayCompleted"],
          required: false,
        },
      ],
      where: {
        status: { [Op.ne]: "cancel" },
        [Op.or]: [
          { dayStart: { [Op.between]: [startDate, endDate] } },
          { dayCompleted: { [Op.between]: [startDate, endDate] } },
        ],
      },
      raw: true,
    });
  },

  // Lấy tổng thời gian chạy thực tế theo khung giờ xưởng (06:00 hôm nay -> 05:59:59 hôm sau)
  getProductionHoursByShiftYear: async (shiftStartDate: Date, shiftEndDate: Date) => {
    const shiftMonthExpr = fn("MONTH", literal("DATE_SUB(dayReport, INTERVAL 6 HOUR)"));
    return await ReportPlanningPaper.findAll({
      attributes: [
        [shiftMonthExpr, "month"],
        [fn("SUM", col("durations")), "totalMinutes"],
      ],
      where: { dayReport: { [Op.between]: [shiftStartDate, shiftEndDate] } },
      group: [shiftMonthExpr],
      raw: true,
    });
  },

  // Lấy toàn bộ snapshot công nợ đã chốt trong năm
  getDebtSnapshotsByYear: async (year: number) => {
    return await ActionPlanDebtSnapshot.findAll({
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
