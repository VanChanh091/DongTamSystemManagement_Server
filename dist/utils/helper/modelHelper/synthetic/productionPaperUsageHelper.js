"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.calculatePalletScrapAllocation = exports.getMachinePaperUsageByDay = exports.calcReportPaperUsedKg = exports.buildPaperReqMap = void 0;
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
 * Hàm dùng chung giữa productionReportService và scrapPalletService để đảm bảo số liệu khớp 100%.
 */
const calcReportPaperUsedKg = ({ report, paperReqMap, }) => {
    const runningPlan = Number(report.PlanningPaper?.runningPlan || 0);
    const reportQty = Number(report.qtyProduced || 0);
    const proRataRatio = runningPlan > 0 ? reportQty / runningPlan : 0;
    return (paperReqMap.get(report.planningId) || 0) * proRataRatio;
};
exports.calcReportPaperUsedKg = calcReportPaperUsedKg;
/**
 * Tính tổng khối lượng giấy sử dụng (kg) của từng máy trong 1 ngày sản xuất
 * theo khung giờ chuẩn (06:00:00 ngày dayCompleted -> 05:59:59.999 sáng hôm sau).
 * Chỉ trả về các máy có phát sinh giấy sử dụng > 0 (đã lọc theo PRODUCTION_ACTIVE_ORDER_STATUSES).
 */
const getMachinePaperUsageByDay = async (dayCompleted) => {
    const { startDateTime, endDateTime } = (0, productionReportHelper_1.getProductionDayBounds)(dayCompleted);
    // Tái sử dụng đúng query của Báo cáo Sản xuất để giữ nguyên bộ lọc đơn hàng hợp lệ
    const reportPapers = await productionReportRepository_1.productionReportRepository.getProductionReportPapers({
        startDateTime,
        endDateTime,
    });
    if (!reportPapers || reportPapers.length === 0) {
        return { machines: [], totalPaperUsedKg: 0 };
    }
    const planningIds = [...new Set(reportPapers.map((r) => r.planningId))];
    const paperReqs = await productionReportRepository_1.productionReportRepository.getPaperRequirementsByPlanningIds({
        planningIds,
    });
    const paperReqMap = (0, exports.buildPaperReqMap)(paperReqs);
    // Cộng dồn giấy sử dụng (kg) theo từng máy (chooseMachine)
    const usageMap = new Map();
    let totalPaperUsedKg = 0;
    for (const report of reportPapers) {
        const usedKg = (0, exports.calcReportPaperUsedKg)({ report, paperReqMap });
        if (usedKg <= 0)
            continue;
        const machineKey = report.PlanningPaper?.chooseMachine || "Chưa xác định";
        usageMap.set(machineKey, (usageMap.get(machineKey) || 0) + usedKg);
        totalPaperUsedKg += usedKg;
    }
    const machines = [...usageMap.entries()]
        .filter(([, kg]) => kg > 0)
        .sort(([a], [b]) => a.localeCompare(b, "vi"))
        .map(([machine, paperUsedKg]) => ({
        machine,
        paperUsedKg: Math.round(paperUsedKg * 100) / 100,
    }));
    return {
        machines,
        totalPaperUsedKg: Math.round(totalPaperUsedKg * 100) / 100,
    };
};
exports.getMachinePaperUsageByDay = getMachinePaperUsageByDay;
/**
 * Tính bảng phân bổ phế liệu pallet về từng máy theo tỷ lệ giấy sử dụng trong ngày:
 *   allocationRatio (%)  = (W_m / W_total) * 100
 *   allocatedScrapKg (kg) = S_pallet * (W_m / W_total)
 * Sau khi làm tròn 2 chữ số thập phân, chạy reconcileRoundedTotal cho cả kg và %
 * để đảm bảo tổng phân bổ khớp tuyệt đối (SUM(S_m) = S_pallet và SUM(R_m) = 100.00%).
 */
const calculatePalletScrapAllocation = ({ qtyPalletScrap, machineUsages, }) => {
    const validMachines = machineUsages.filter((m) => Number(m.paperUsedKg) > 0);
    const totalPaperUsedKg = validMachines.reduce((sum, m) => sum + Number(m.paperUsedKg), 0);
    // Chặn bẫy chia 0: ngày chưa có máy nào chạy giấy
    if (validMachines.length === 0 || totalPaperUsedKg <= 0) {
        return {
            allocations: [],
            totalPaperUsedKg: 0,
            totalAllocationRatio: 0,
            totalAllocatedScrapKg: 0,
        };
    }
    const round2 = (v) => Math.round(v * 100) / 100;
    const targetScrap = round2(Number(qtyPalletScrap));
    const allocations = validMachines.map((m) => {
        const used = Number(m.paperUsedKg);
        const share = used / totalPaperUsedKg;
        return {
            machine: m.machine,
            paperUsedKg: round2(used),
            allocationRatio: round2(share * 100),
            allocatedScrapKg: round2(targetScrap * share),
        };
    });
    // Cân bằng sai số làm tròn (VD: 100 kg / 3 máy -> 33.34 + 33.33 + 33.33 = 100.00)
    (0, productionRevenueRule_1.reconcileRoundedTotal)(allocations, (r) => r.allocatedScrapKg, (r, val) => {
        r.allocatedScrapKg = val;
    }, targetScrap, 100);
    (0, productionRevenueRule_1.reconcileRoundedTotal)(allocations, (r) => r.allocationRatio, (r, val) => {
        r.allocationRatio = val;
    }, 100, 100);
    return {
        allocations,
        totalPaperUsedKg: round2(totalPaperUsedKg),
        totalAllocationRatio: round2(allocations.reduce((sum, r) => sum + r.allocationRatio, 0)),
        totalAllocatedScrapKg: round2(allocations.reduce((sum, r) => sum + r.allocatedScrapKg, 0)),
    };
};
exports.calculatePalletScrapAllocation = calculatePalletScrapAllocation;
//# sourceMappingURL=productionPaperUsageHelper.js.map