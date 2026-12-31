import { dayjsUtc, VN_TZ } from "../../../../assets/configs/dayjs/dayjs.config";
import {
  productionReportRepository,
  RawProductionReportPaperRow,
} from "../../../../repository/synthetic/productionReportRepository";
import { getProductionDayBounds } from "./productionReportHelper";
import { reconcileRoundedTotal } from "./productionRevenueRule";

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
 * Hàm dùng chung để đảm bảo số liệu giấy sử dụng khớp 100% giữa mọi báo cáo.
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
 * Trích chuỗi "YYYY-MM" theo khung ca sản xuất (06:00 hôm nay -> 05:59:59 sáng hôm sau).
 * Cộng thêm +1h vì UTC+7 trừ 6h = UTC+1.
 */
export const getShiftYearMonth = (dateValue: Date | string | number): string => {
  const shifted = new Date(new Date(dateValue).getTime() + 3600000);
  const year = shifted.getUTCFullYear();
  const month = String(shifted.getUTCMonth() + 1).padStart(2, "0");
  return `${year}-${month}`;
};

/**
 * Trích chuỗi "YYYY-MM" trực tiếp từ cột DATEONLY (YYYY-MM-DD), tránh lệch múi giờ.
 */
export const extractYearMonthFromDateOnly = (
  dateValue: Date | string | null | undefined,
): string | null => {
  if (!dateValue) return null;
  if (typeof dateValue === "string") {
    const match = dateValue.match(/^(\d{4}-\d{2})-\d{2}/);
    if (match) return match[1];
  }
  const d = new Date(dateValue);
  if (Number.isNaN(d.getTime())) return null;
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
};

/**
 * Trả về ngày đầu tháng và ngày cuối tháng (YYYY-MM-DD) của một tháng "YYYY-MM".
 */
export const getCalendarMonthDateRange = (yearMonth: string) => {
  const start = dayjsUtc.tz(`${yearMonth}-01`, VN_TZ);
  return {
    startDate: start.startOf("month").format("YYYY-MM-DD"),
    endDate: start.endOf("month").format("YYYY-MM-DD"),
  };
};

/**
 * Tính hệ số phế liệu pallet theo tháng:
 *   rate = totalPalletScrapKg / totalPaperUsedKg
 * An toàn với trường hợp chia 0 hoặc giá trị không hợp lệ.
 */
export const calculateMonthlyPalletRate = ({
  totalPalletScrapKg,
  totalPaperUsedKg,
}: {
  totalPalletScrapKg: number;
  totalPaperUsedKg: number;
}): number => {
  if (!Number.isFinite(totalPalletScrapKg) || !Number.isFinite(totalPaperUsedKg)) return 0;
  if (totalPalletScrapKg <= 0 || totalPaperUsedKg <= 0) return 0;
  return totalPalletScrapKg / totalPaperUsedKg;
};

/**
 * Lấy tổng khối lượng giấy sử dụng (kg) của TOÀN XƯỞNG gom theo từng tháng "YYYY-MM"
 * trong khoảng [startYearMonth, endYearMonth] bằng 1 lượt query (không N+1).
 */
export const getMonthlyTotalPaperUsedKg = async ({
  startYearMonth,
  endYearMonth,
}: {
  startYearMonth: string;
  endYearMonth: string;
}): Promise<Map<string, number>> => {
  const { startDate } = getCalendarMonthDateRange(startYearMonth);
  const { endDate } = getCalendarMonthDateRange(endYearMonth);
  const { startDateTime } = getProductionDayBounds(startDate);
  const { endDateTime } = getProductionDayBounds(endDate);

  const reportPapers = await productionReportRepository.getProductionReportPapers({
    startDateTime,
    endDateTime,
  });

  const monthlyPaperMap = new Map<string, number>();
  if (!reportPapers || reportPapers.length === 0) return monthlyPaperMap;

  const planningIds = [...new Set(reportPapers.map((r) => r.planningId))];
  const paperReqs = await productionReportRepository.getPaperRequirementsByPlanningIds({
    planningIds,
  });
  const paperReqMap = buildPaperReqMap(paperReqs);

  for (const report of reportPapers) {
    const usedKg = calcReportPaperUsedKg({ report, paperReqMap });
    if (usedKg <= 0) continue;

    const ym = getShiftYearMonth(report.dayReport);
    monthlyPaperMap.set(ym, (monthlyPaperMap.get(ym) || 0) + usedKg);
  }

  return monthlyPaperMap;
};

/**
 * Phân bổ phế liệu pallet về từng máy theo tỷ lệ tháng:
 *   palletScrapKg_m = SUM_M( paperUsedKg_{m,M} * (totalPalletScrapKg_M / totalPaperUsedKg_M) )
 * Khi reconcileFullRange = true (xem trọn tháng), chạy reconcileRoundedTotal để tổng
 * phân bổ các máy khớp tuyệt đối tổng phế pallet của các tháng có phát sinh sản lượng giấy.
 */
export const calculateMachinesPalletScrapByMonth = ({
  machineMonthlyPaperKg,
  monthlyTotalPaperKg,
  monthlyTotalPalletScrapKg,
  reconcileFullRange = false,
}: {
  machineMonthlyPaperKg: Map<string, Map<string, number>>;
  monthlyTotalPaperKg: Map<string, number>;
  monthlyTotalPalletScrapKg: Map<string, number>;
  reconcileFullRange?: boolean;
}): Map<string, number> => {
  const round2 = (v: number) => Math.round(v * 100) / 100;
  const rows: { machine: string; palletScrapKg: number }[] = [];

  for (const [machine, monthPaperMap] of machineMonthlyPaperKg.entries()) {
    let rawScrapKg = 0;
    for (const [ym, machinePaperKg] of monthPaperMap.entries()) {
      if (machinePaperKg <= 0) continue;
      const rate = calculateMonthlyPalletRate({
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
      reconcileRoundedTotal(
        nonZeroRows,
        (r) => r.palletScrapKg,
        (r, val) => {
          r.palletScrapKg = val;
        },
        round2(targetTotal),
        100,
      );
    }
  }

  const result = new Map<string, number>();
  for (const row of rows) {
    result.set(row.machine, row.palletScrapKg);
  }
  return result;
};
