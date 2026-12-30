import {
  productionReportRepository,
  RawProductionReportPaperRow,
} from "../../../../repository/synthetic/productionReportRepository";
import { getProductionDayBounds } from "./productionReportHelper";
import { reconcileRoundedTotal } from "./productionRevenueRule";

export interface MachinePaperUsageItem {
  machine: string;
  paperUsedKg: number;
}

export interface CalculatedPalletAllocationItem {
  machine: string;
  paperUsedKg: number;
  allocationRatio: number;
  allocatedScrapKg: number;
}

/**
 * Gom tổng định mức giấy (totalRequiredQty) theo từng planningId
 * để tra cứu O(1) khi tính khối lượng giấy sử dụng pro-rata.
 */
export const buildPaperReqMap = (
  paperReqs: ReadonlyArray<{ planningId: number; totalRequiredQty: number | string }>,
): Map<number, number> => {
  const paperReqMap = new Map<number, number>();
  for (const item of paperReqs) {
    const cur = paperReqMap.get(item.planningId) || 0;
    paperReqMap.set(item.planningId, cur + Number(item.totalRequiredQty || 0));
  }
  return paperReqMap;
};

/**
 * Tính khối lượng giấy sử dụng (kg) cho 1 dòng báo cáo vận hành theo công thức pro-rata:
 *   usedKg = totalRequiredQty * (qtyProduced / runningPlan)
 * Hàm dùng chung giữa productionReportService và scrapPalletService để đảm bảo số liệu khớp 100%.
 */
export const calcReportPaperUsedKg = ({
  report,
  paperReqMap,
}: {
  report: Pick<RawProductionReportPaperRow, "planningId" | "qtyProduced" | "PlanningPaper">;
  paperReqMap: Map<number, number>;
}): number => {
  const runningPlan = Number(report.PlanningPaper?.runningPlan || 0);
  const reportQty = Number(report.qtyProduced || 0);
  const proRataRatio = runningPlan > 0 ? reportQty / runningPlan : 0;

  return (paperReqMap.get(report.planningId) || 0) * proRataRatio;
};

/**
 * Tính tổng khối lượng giấy sử dụng (kg) của từng máy trong 1 ngày sản xuất
 * theo khung giờ chuẩn (06:00:00 ngày dayCompleted -> 05:59:59.999 sáng hôm sau).
 * Chỉ trả về các máy có phát sinh giấy sử dụng > 0 (đã lọc theo PRODUCTION_ACTIVE_ORDER_STATUSES).
 */
export const getMachinePaperUsageByDay = async (dayCompleted: string) => {
  const { startDateTime, endDateTime } = getProductionDayBounds(dayCompleted);

  // Tái sử dụng đúng query của Báo cáo Sản xuất để giữ nguyên bộ lọc đơn hàng hợp lệ
  const reportPapers = await productionReportRepository.getProductionReportPapers({
    startDateTime,
    endDateTime,
  });

  if (!reportPapers || reportPapers.length === 0) {
    return { machines: [] as MachinePaperUsageItem[], totalPaperUsedKg: 0 };
  }

  const planningIds = [...new Set(reportPapers.map((r) => r.planningId))];
  const paperReqs = await productionReportRepository.getPaperRequirementsByPlanningIds({
    planningIds,
  });
  const paperReqMap = buildPaperReqMap(paperReqs);

  // Cộng dồn giấy sử dụng (kg) theo từng máy (chooseMachine)
  const usageMap = new Map<string, number>();
  let totalPaperUsedKg = 0;

  for (const report of reportPapers) {
    const usedKg = calcReportPaperUsedKg({ report, paperReqMap });
    if (usedKg <= 0) continue;

    const machineKey = report.PlanningPaper?.chooseMachine || "Chưa xác định";
    usageMap.set(machineKey, (usageMap.get(machineKey) || 0) + usedKg);
    totalPaperUsedKg += usedKg;
  }

  const machines: MachinePaperUsageItem[] = [...usageMap.entries()]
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

/**
 * Tính bảng phân bổ phế liệu pallet về từng máy theo tỷ lệ giấy sử dụng trong ngày:
 *   allocationRatio (%)  = (W_m / W_total) * 100
 *   allocatedScrapKg (kg) = S_pallet * (W_m / W_total)
 * Sau khi làm tròn 2 chữ số thập phân, chạy reconcileRoundedTotal cho cả kg và %
 * để đảm bảo tổng phân bổ khớp tuyệt đối (SUM(S_m) = S_pallet và SUM(R_m) = 100.00%).
 */
export const calculatePalletScrapAllocation = ({
  qtyPalletScrap,
  machineUsages,
}: {
  qtyPalletScrap: number;
  machineUsages: MachinePaperUsageItem[];
}) => {
  const validMachines = machineUsages.filter((m) => Number(m.paperUsedKg) > 0);
  const totalPaperUsedKg = validMachines.reduce((sum, m) => sum + Number(m.paperUsedKg), 0);

  // Chặn bẫy chia 0: ngày chưa có máy nào chạy giấy
  if (validMachines.length === 0 || totalPaperUsedKg <= 0) {
    return {
      allocations: [] as CalculatedPalletAllocationItem[],
      totalPaperUsedKg: 0,
      totalAllocationRatio: 0,
      totalAllocatedScrapKg: 0,
    };
  }

  const round2 = (v: number) => Math.round(v * 100) / 100;
  const targetScrap = round2(Number(qtyPalletScrap));

  const allocations: CalculatedPalletAllocationItem[] = validMachines.map((m) => {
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
  reconcileRoundedTotal(
    allocations,
    (r) => r.allocatedScrapKg,
    (r, val) => {
      r.allocatedScrapKg = val;
    },
    targetScrap,
    100,
  );
  reconcileRoundedTotal(
    allocations,
    (r) => r.allocationRatio,
    (r, val) => {
      r.allocationRatio = val;
    },
    100,
    100,
  );

  return {
    allocations,
    totalPaperUsedKg: round2(totalPaperUsedKg),
    totalAllocationRatio: round2(allocations.reduce((sum, r) => sum + r.allocationRatio, 0)),
    totalAllocatedScrapKg: round2(allocations.reduce((sum, r) => sum + r.allocatedScrapKg, 0)),
  };
};
