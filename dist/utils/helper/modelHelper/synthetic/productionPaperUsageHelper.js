"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.calculateMachinesPalletScrapByMonth = exports.getMonthlyTotalPaperUsedKg = exports.calculateMonthlyPalletRate = exports.getCalendarMonthDateRange = exports.extractYearMonthFromDateOnly = exports.getShiftYearMonth = exports.calcReportPaperUsedKg = exports.buildPaperReqMap = void 0;
const dayjs_config_1 = require("../../../../assets/configs/dayjs/dayjs.config");
const productionReportRepository_1 = require("../../../../repository/synthetic/productionReportRepository");
const productionReportHelper_1 = require("./productionReportHelper");
const productionRevenueRule_1 = require("./productionRevenueRule");
/**
 * Gom tổng định mức giấy (totalRequiredQty) theo từng planningId
 * để tra cứu O(1) khi tính khối lượng giấy sử dụng pro-rata.
 */
const buildPaperReqMap = (paperReqs) => {
    const paperReqMap = new Map();
    for (const item of paperReqs) {
        const cur = paperReqMap.get(item.planningId) || 0;
        paperReqMap.set(item.planningId, cur + Number(item.totalRequiredQty || 0));
    }
    return paperReqMap;
};
exports.buildPaperReqMap = buildPaperReqMap;
/**
 * Tính khối lượng giấy sử dụng (kg) cho 1 dòng báo cáo vận hành theo công thức pro-rata:
 *   usedKg = totalRequiredQty * (qtyProduced / runningPlan)
 * Hàm dùng chung để đảm bảo số liệu giấy sử dụng khớp 100% giữa mọi báo cáo.
 */
const calcReportPaperUsedKg = ({ report, paperReqMap, }) => {
    const runningPlan = Number(report.PlanningPaper?.runningPlan || 0);
    const reportQty = Number(report.qtyProduced || 0);
    const proRataRatio = runningPlan > 0 ? reportQty / runningPlan : 0;
    return (paperReqMap.get(report.planningId) || 0) * proRataRatio;
};
exports.calcReportPaperUsedKg = calcReportPaperUsedKg;
/**
 * Trích chuỗi "YYYY-MM" theo khung ca sản xuất (06:00 hôm nay -> 05:59:59 sáng hôm sau).
 * Cộng thêm +1h vì UTC+7 trừ 6h = UTC+1.
 */
const getShiftYearMonth = (dateValue) => {
    const shifted = new Date(new Date(dateValue).getTime() + 3600000);
    const year = shifted.getUTCFullYear();
    const month = String(shifted.getUTCMonth() + 1).padStart(2, "0");
    return `${year}-${month}`;
};
exports.getShiftYearMonth = getShiftYearMonth;
/**
 * Trích chuỗi "YYYY-MM" trực tiếp từ cột DATEONLY (YYYY-MM-DD), tránh lệch múi giờ.
 */
const extractYearMonthFromDateOnly = (dateValue) => {
    if (!dateValue)
        return null;
    if (typeof dateValue === "string") {
        const match = dateValue.match(/^(\d{4}-\d{2})-\d{2}/);
        if (match)
            return match[1];
    }
    const d = new Date(dateValue);
    if (Number.isNaN(d.getTime()))
        return null;
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
};
exports.extractYearMonthFromDateOnly = extractYearMonthFromDateOnly;
/**
 * Trả về ngày đầu tháng và ngày cuối tháng (YYYY-MM-DD) của một tháng "YYYY-MM".
 */
const getCalendarMonthDateRange = (yearMonth) => {
    const start = dayjs_config_1.dayjsUtc.tz(`${yearMonth}-01`, dayjs_config_1.VN_TZ);
    return {
        startDate: start.startOf("month").format("YYYY-MM-DD"),
        endDate: start.endOf("month").format("YYYY-MM-DD"),
    };
};
exports.getCalendarMonthDateRange = getCalendarMonthDateRange;
/**
 * Tính hệ số phế liệu pallet theo tháng:
 *   rate = totalPalletScrapKg / totalPaperUsedKg
 * An toàn với trường hợp chia 0 hoặc giá trị không hợp lệ.
 */
const calculateMonthlyPalletRate = ({ totalPalletScrapKg, totalPaperUsedKg, }) => {
    if (!Number.isFinite(totalPalletScrapKg) || !Number.isFinite(totalPaperUsedKg))
        return 0;
    if (totalPalletScrapKg <= 0 || totalPaperUsedKg <= 0)
        return 0;
    return totalPalletScrapKg / totalPaperUsedKg;
};
exports.calculateMonthlyPalletRate = calculateMonthlyPalletRate;
/**
 * Lấy tổng khối lượng giấy sử dụng (kg) của TOÀN XƯỞNG gom theo từng tháng "YYYY-MM"
 * trong khoảng [startYearMonth, endYearMonth] bằng 1 lượt query (không N+1).
 */
const getMonthlyTotalPaperUsedKg = async ({ startYearMonth, endYearMonth, }) => {
    const { startDate } = (0, exports.getCalendarMonthDateRange)(startYearMonth);
    const { endDate } = (0, exports.getCalendarMonthDateRange)(endYearMonth);
    const { startDateTime } = (0, productionReportHelper_1.getProductionDayBounds)(startDate);
    const { endDateTime } = (0, productionReportHelper_1.getProductionDayBounds)(endDate);
    const reportPapers = await productionReportRepository_1.productionReportRepository.getProductionReportPapers({
        startDateTime,
        endDateTime,
    });
    const monthlyPaperMap = new Map();
    if (!reportPapers || reportPapers.length === 0)
        return monthlyPaperMap;
    const planningIds = [...new Set(reportPapers.map((r) => r.planningId))];
    const paperReqs = await productionReportRepository_1.productionReportRepository.getPaperRequirementsByPlanningIds({
        planningIds,
    });
    const paperReqMap = (0, exports.buildPaperReqMap)(paperReqs);
    for (const report of reportPapers) {
        const usedKg = (0, exports.calcReportPaperUsedKg)({ report, paperReqMap });
        if (usedKg <= 0)
            continue;
        const ym = (0, exports.getShiftYearMonth)(report.dayReport);
        monthlyPaperMap.set(ym, (monthlyPaperMap.get(ym) || 0) + usedKg);
    }
    return monthlyPaperMap;
};
exports.getMonthlyTotalPaperUsedKg = getMonthlyTotalPaperUsedKg;
/**
 * Phân bổ phế liệu pallet về từng máy theo tỷ lệ tháng:
 *   palletScrapKg_m = SUM_M( paperUsedKg_{m,M} * (totalPalletScrapKg_M / totalPaperUsedKg_M) )
 * Khi reconcileFullRange = true (xem trọn tháng), chạy reconcileRoundedTotal để tổng
 * phân bổ các máy khớp tuyệt đối tổng phế pallet của các tháng có phát sinh sản lượng giấy.
 */
const calculateMachinesPalletScrapByMonth = ({ machineMonthlyPaperKg, monthlyTotalPaperKg, monthlyTotalPalletScrapKg, reconcileFullRange = false, }) => {
    const round2 = (v) => Math.round(v * 100) / 100;
    const rows = [];
    for (const [machine, monthPaperMap] of machineMonthlyPaperKg.entries()) {
        let rawScrapKg = 0;
        for (const [ym, machinePaperKg] of monthPaperMap.entries()) {
            if (machinePaperKg <= 0)
                continue;
            const rate = (0, exports.calculateMonthlyPalletRate)({
                totalPalletScrapKg: monthlyTotalPalletScrapKg.get(ym) || 0,
                totalPaperUsedKg: monthlyTotalPaperKg.get(ym) || 0,
            });
            rawScrapKg += machinePaperKg * rate;
        }
        rows.push({ machine, palletScrapKg: round2(rawScrapKg) });
    }
    if (reconcileFullRange) {
        let targetTotal = 0;
        for (const [ym, palletKg] of monthlyTotalPalletScrapKg.entries()) {
            if (palletKg > 0 && (monthlyTotalPaperKg.get(ym) || 0) > 0) {
                targetTotal += palletKg;
            }
        }
        const nonZeroRows = rows
            .filter((r) => r.palletScrapKg > 0)
            .sort((a, b) => a.machine.localeCompare(b.machine, "vi"));
        if (nonZeroRows.length > 0 && targetTotal > 0) {
            (0, productionRevenueRule_1.reconcileRoundedTotal)(nonZeroRows, (r) => r.palletScrapKg, (r, val) => {
                r.palletScrapKg = val;
            }, round2(targetTotal), 100);
        }
    }
    const result = new Map();
    for (const row of rows) {
        result.set(row.machine, row.palletScrapKg);
    }
    return result;
};
exports.calculateMachinesPalletScrapByMonth = calculateMachinesPalletScrapByMonth;
//# sourceMappingURL=productionPaperUsageHelper.js.map