import { AppError } from "../../../utils/appError";
import { syntheticReportRepository } from "../../../repository/synthetic/synthetic.reportRepository";
import {
  CustomerDailySalesRow,
  CustomerMultiYearSales,
  DailyReportRow,
  DailyRevenueReportResponse,
  MonthlyRevenueReportResponse,
  RevenueReportFilterInput,
  YearlyReportFilterInput,
  YearlyRevenueReportResponse,
  YearSalesData,
} from "../../../interface/synthetic/revenue.type";
import { CacheKey } from "../../../utils/helper/cache/cacheKey";
import { safeRedis } from "../../../assets/configs/connect/redis.connect";
import { debtRepository } from "../../../repository/debt/debtRepository";
import { normalizeVN } from "../../../utils/helper/normalizeVN";
import {
  aggregateDailyAmounts,
  createEmptyYear,
  getPaperShiftDate,
  reportEffectiveUserId,
  roundInt,
  toVNDate,
} from "../../../utils/helper/modelHelper/revenueHelper";
import {
  calcBoxInboundStageRevenue,
  calcPaperStageRevenue,
  reconcileRoundedTotal,
} from "../../../utils/helper/modelHelper/productionRevenueRule";
import { dayjsUtc, VN_TZ } from "../../../assets/configs/dayjs/dayjs.config";

const normalizeAggDateKey = (value: string | Date): string =>
  value instanceof Date
    ? dayjsUtc(value).tz(VN_TZ).format("YYYY-MM-DD")
    : String(value).slice(0, 10);

const devEnvironment = process.env.NODE_ENV !== "production";
const { reports } = CacheKey.synthetic;

const VN_TIMEZONE_OFFSET_MS = 25_200_000; // 7 tiếng
const TIMETTL = 7 * 24 * 60 * 60; // 7 ngày
const CACHETTL = 300; // 5 phút

export const statisticRevenueService = {
  //revenue daily
  getDailyRevenueReport: async (
    dto: RevenueReportFilterInput & { page: number; pageSize: number; keyword?: string },
  ): Promise<DailyRevenueReportResponse> => {
    const now = new Date();
    const currentYear = now.getFullYear();
    const currentMonth = now.getMonth() + 1; // 1 - 12

    const year = dto.year || currentYear;
    const month = dto.month;

    const page = Math.max(1, Number(dto.page) || 1);
    const pageSize = Math.max(1, Number(dto.pageSize) || 30);
    const keyword = dto.keyword ? normalizeVN(dto.keyword) : "";

    try {
      // Phân quyền
      const effectiveUserId = reportEffectiveUserId(dto.currentUser, dto.targetUserId, dto.all);

      // Kiểm tra xem tháng được chọn có phải là tháng cũ không
      const cacheKey = reports.revenue_daily(year, month, effectiveUserId ?? "all");
      const isPastMonth = year < currentYear || (year === currentYear && month < currentMonth);

      // Biến chứa toàn bộ ma trận trước khi cắt trang
      let fullReportData: {
        summary: {
          totalMonthSales: number;
          totalMonthDebt: number;
          dailyTotals: Record<number, number>;
        };
        daysInMonth: number;
        allDetails: CustomerDailySalesRow[];
      } | null = null;

      let isFromCache = false;

      if (isPastMonth) {
        const cached = await safeRedis.get(cacheKey);
        if (cached) {
          if (devEnvironment) console.log("✅ Data Customer Matrix from Redis");
          fullReportData = JSON.parse(cached);
          isFromCache = true;
        }
      }

      if (!fullReportData) {
        // Xác định biên thời gian
        const paddedMonth = String(month).padStart(2, "0");
        const daysInMonth = new Date(year, month, 0).getDate();
        const startDate = `${year}-${paddedMonth}-01 00:00:00`;
        const endDate = `${year}-${paddedMonth}-${daysInMonth} 23:59:59`;

        const rawRecords = await syntheticReportRepository.getRawOutboundByCustomer({
          startDate,
          endDate,
          userId: effectiveUserId ?? undefined,
        });

        const customerMap = new Map<string, CustomerDailySalesRow>();

        // Khởi tạo dòng chân trang
        const dailyTotals: Record<number, number> = {};
        for (let d = 1; d <= daysInMonth; d++) dailyTotals[d] = 0;

        // Gom số thô từ DB vào Map
        for (const record of rawRecords) {
          const customer = record.Customer;
          if (!customer?.customerId) continue;

          const rawDate = record.dateOutbound;
          if (!rawDate) continue;

          const timestamp =
            rawDate instanceof Date ? rawDate.getTime() : new Date(rawDate).getTime();
          if (Number.isNaN(timestamp)) continue;

          const dayNumber = new Date(timestamp + VN_TIMEZONE_OFFSET_MS).getUTCDate();

          const amount = Number(record.totalPriceOrder) || 0;
          const debt = Number(record.remainingAmount) || 0;

          if (amount === 0 && debt === 0) continue;

          if (!customerMap.has(customer.customerId)) {
            const initialDays: Record<number, number> = {};
            for (let d = 1; d <= daysInMonth; d++) initialDays[d] = 0;

            customerMap.set(customer.customerId, {
              customerId: customer.customerId,
              customerName: customer.customerName,
              dailyAmounts: initialDays,
              totalCustomerSales: 0,
              totalCustomerDebt: 0,
            });
          }

          const customerRow = customerMap.get(customer.customerId)!;
          customerRow.dailyAmounts[dayNumber] += amount;
          customerRow.totalCustomerSales += amount;
          customerRow.totalCustomerDebt += debt;

          dailyTotals[dayNumber] += amount;
        }

        const allDetails: CustomerDailySalesRow[] = Array.from(customerMap.values()).map((row) => {
          // Round tổng từng ngày sau khi đã cộng xong tất cả raw
          for (const d of Object.keys(row.dailyAmounts)) {
            row.dailyAmounts[Number(d)] = roundInt(row.dailyAmounts[Number(d)]);
          }
          return {
            customerId: row.customerId,
            customerName: row.customerName,
            dailyAmounts: row.dailyAmounts,
            totalCustomerSales: roundInt(row.totalCustomerSales),
            totalCustomerDebt: roundInt(row.totalCustomerDebt),
          };
        });

        // Làm tròn footer và tính tổng từ allDetails
        let totalMonthSales = 0;
        for (let d = 1; d <= daysInMonth; d++) {
          const daySum = allDetails.reduce((sum, r) => sum + r.dailyAmounts[d], 0);
          dailyTotals[d] = daySum;
          totalMonthSales += daySum;
        }

        const totalMonthDebt = allDetails.reduce((sum, r) => sum + r.totalCustomerDebt, 0);

        // Sắp xếp khách theo tổng doanh số giảm dần
        allDetails.sort((a, b) => b.totalCustomerSales - a.totalCustomerSales);

        fullReportData = {
          summary: { totalMonthSales, totalMonthDebt, dailyTotals },
          daysInMonth,
          allDetails,
        };
        if (isPastMonth) {
          await safeRedis.set(cacheKey, JSON.stringify(fullReportData), "EX", TIMETTL);
        }
      }

      // Lọc theo tên khách hàng & Tính lại Summary tương ứng
      let filteredDetails = fullReportData.allDetails;
      let responseSummary = fullReportData.summary;

      if (keyword) {
        filteredDetails = fullReportData.allDetails.filter((item) =>
          normalizeVN(item.customerName).includes(keyword),
        );

        // Tính lại dòng footer cho danh sách đã lọc
        const filteredDailyTotals: Record<number, number> = {};
        let filteredTotalMonthSales = 0;

        for (let d = 1; d <= fullReportData.daysInMonth; d++) {
          const daySum = filteredDetails.reduce(
            (sum, item) => sum + (item.dailyAmounts[d] || 0),
            0,
          );
          filteredDailyTotals[d] = daySum;
          filteredTotalMonthSales += daySum;
        }

        responseSummary = {
          totalMonthSales: filteredTotalMonthSales,
          totalMonthDebt: filteredDetails.reduce((sum, item) => sum + item.totalCustomerDebt, 0),
          dailyTotals: filteredDailyTotals,
        };
      }

      // pagination
      const totalCustomers = filteredDetails.length;
      const totalPages = Math.ceil(totalCustomers / pageSize) || 1;
      const startIndex = (page - 1) * pageSize;
      const paginatedDetails = filteredDetails.slice(startIndex, startIndex + pageSize);

      return {
        message: isFromCache
          ? "Data revenue daily from Redis"
          : "Data revenue daily generated successfully",
        filter: { month, year, userId: effectiveUserId },
        summary: responseSummary,
        data: paginatedDetails,
        daysInMonth: fullReportData.daysInMonth,
        totalCustomers,
        totalPages,
        currentPage: page,
        pageSize,
      };
    } catch (error) {
      console.error("Error getting daily revenue report:", error);
      throw AppError.ServerError(error);
    }
  },

  //revenue monthly
  getMonthlyRevenueReport: async (
    dto: RevenueReportFilterInput,
  ): Promise<MonthlyRevenueReportResponse> => {
    const nowVn = dayjsUtc.tz(new Date(), VN_TZ);
    const currentYear = nowVn.year();

    const year = dto.year || currentYear;
    const month = dto.month;

    try {
      // Phân quyền
      const effectiveUserId = reportEffectiveUserId(dto.currentUser, dto.targetUserId, dto.all);
      const cacheKey = reports.revenue_monthly(year, month, effectiveUserId ?? "all");

      const cached = await safeRedis.get(cacheKey);
      if (cached) {
        if (devEnvironment) console.log("✅ Data Revenue monthly from Redis");
        const cachedData = JSON.parse(cached) as MonthlyRevenueReportResponse;

        return { ...cachedData, message: "Data Revenue monthly from Redis" };
      }

      // =============== Xác định biên thời gian ==============
      const paddedMonth = String(month).padStart(2, "0");
      const startOfMonth = dayjsUtc.tz(`${year}-${paddedMonth}-01`, VN_TZ);
      const daysInMonth = startOfMonth.daysInMonth(); // Đảm bảo luôn có biến cho vòng lặp phía dưới

      // Biên thời gian thông thường: 00:00:00 ngày 01 -> 23:59:59 ngày cuối tháng
      const startDate = startOfMonth.startOf("month").format("YYYY-MM-DD 00:00:00");
      const endDate = startOfMonth.endOf("month").format("YYYY-MM-DD 23:59:59");

      // Biên ca sản xuất (giấy tấm & nhập kho thùng): 06:00:00 ngày 01 -> 05:59:59 ngày 01 tháng kế tiếp
      const nextMonth = startOfMonth.add(1, "month");
      const productionStartDate = `${year}-${paddedMonth}-01 06:00:00`;
      const productionEndMoment = nextMonth.startOf("month").hour(5).minute(59).second(59);
      const productionEndDate = productionEndMoment.format("YYYY-MM-DD HH:mm:ss");
      const isClosedMonth = nowVn.isAfter(productionEndMoment);

      // Chạy 4 query gom nhóm song song (group ngay tại DB bằng Sequelize)
      const [ordersData, paperProdData, boxProdData, outboundData] = await Promise.all([
        syntheticReportRepository.getDailyApprovedOrders({
          startDate,
          endDate,
          userId: effectiveUserId ?? undefined,
        }),
        syntheticReportRepository.getDailyPaperProduction({
          startDate: productionStartDate,
          endDate: productionEndDate,
          userId: effectiveUserId ?? undefined,
        }),
        syntheticReportRepository.getDailyBoxProductionInbound({
          startDate: productionStartDate,
          endDate: productionEndDate,
          userId: effectiveUserId ?? undefined,
        }),
        syntheticReportRepository.getDailyProductionOutbound({
          startDate,
          endDate,
          userId: effectiveUserId ?? undefined,
        }),
      ]);

      // === Gom nhóm thành Map ===
      const orderMap = new Map<string, number>();
      for (const row of ordersData) {
        const key = normalizeAggDateKey(row.dateKey);
        orderMap.set(key, (orderMap.get(key) || 0) + Number(row.totalAmount || 0));
      }

      // Công đoạn 1 (giấy tấm): 100% đơn giấy tấm + 80% đơn làm thùng
      const paperProdMap = new Map<string, number>();
      for (const row of paperProdData) {
        const key = getPaperShiftDate(row.dayReport);
        const amount = calcPaperStageRevenue({
          rawTotalPrice: row.totalPrice,
          isBox: row.PlanningPaper?.Order?.isBox,
          qtyProduced: row.qtyProduced,
          runningPlan: row.PlanningPaper?.runningPlan,
          orderTotalPrice: row.PlanningPaper?.Order?.totalPrice,
        });
        paperProdMap.set(key, (paperProdMap.get(key) || 0) + amount);
      }

      // Công đoạn 2 (nhập kho thùng thành phẩm): 20% đơn làm thùng
      const boxProdMap = new Map<string, number>();
      for (const row of boxProdData) {
        const key = getPaperShiftDate(row.dateInbound);
        const amount = calcBoxInboundStageRevenue(row.totalPrice);
        boxProdMap.set(key, (boxProdMap.get(key) || 0) + amount);
      }

      // Doanh số bán hàng / xuất kho
      const salesBeforeVatMap = new Map<string, number>();
      const salesVatMap = new Map<string, number>();
      const salesMap = new Map<string, number>();
      for (const row of outboundData) {
        const key = normalizeAggDateKey(row.dateKey);
        salesBeforeVatMap.set(
          key,
          (salesBeforeVatMap.get(key) || 0) + Number(row.totalBeforeVat || 0),
        );
        salesVatMap.set(key, (salesVatMap.get(key) || 0) + Number(row.totalVat || 0));
        salesMap.set(key, (salesMap.get(key) || 0) + Number(row.totalPayment || 0));
      }

      // Khởi tạo danh sách đủ các ngày trong tháng
      const details: DailyReportRow[] = [];
      const summary = {
        totalOrderApproved: 0,
        totalPaperProduction: 0,
        totalBoxProduction: 0,
        totalProduction: 0,
        totalBeforeVat: 0,
        totalVat: 0,
        totalSales: 0,
        totalReturn: 0,
      };

      let rawPaperTotal = 0;
      let rawBoxTotal = 0;

      for (let day = 1; day <= daysInMonth; day++) {
        const paddedDay = String(day).padStart(2, "0");
        const dateKey = `${year}-${paddedMonth}-${paddedDay}`;

        const rawPaper = paperProdMap.get(dateKey) || 0;
        const rawBox = boxProdMap.get(dateKey) || 0;
        rawPaperTotal += rawPaper;
        rawBoxTotal += rawBox;

        const orderAmount = Math.round(orderMap.get(dateKey) || 0);
        const paperAmount = Math.round(rawPaper);
        const boxAmount = Math.round(rawBox);
        const prodAmount = paperAmount + boxAmount;

        const totalBeforeVat = Math.round(salesBeforeVatMap.get(dateKey) || 0);
        const totalVat = Math.round(salesVatMap.get(dateKey) || 0);
        const saleAmount = Math.round(salesMap.get(dateKey) || 0);
        const returnAmount = 0;

        details.push({
          date: dateKey,
          orderApprovedAmount: orderAmount,
          paperProductionAmount: paperAmount,
          boxProductionAmount: boxAmount,
          productionAmount: prodAmount,
          totalBeforeVat,
          totalVat,
          salesAmount: saleAmount,
          returnAmount,
        });

        summary.totalOrderApproved += orderAmount;
        summary.totalPaperProduction += paperAmount;
        summary.totalBoxProduction += boxAmount;
        summary.totalProduction += prodAmount;
        summary.totalBeforeVat += totalBeforeVat;
        summary.totalVat += totalVat;
        summary.totalSales += saleAmount;
      }

      // Cân bằng làm tròn theo tổng thô cả tháng để khớp tuyệt đối từng 1 đồng với productionReportService
      summary.totalPaperProduction = reconcileRoundedTotal(
        details,
        (r) => r.paperProductionAmount,
        (r, val) => {
          r.paperProductionAmount = val;
          r.productionAmount = val + r.boxProductionAmount;
        },
        rawPaperTotal,
      );
      summary.totalBoxProduction = reconcileRoundedTotal(
        details,
        (r) => r.boxProductionAmount,
        (r, val) => {
          r.boxProductionAmount = val;
          r.productionAmount = r.paperProductionAmount + val;
        },
        rawBoxTotal,
      );
      summary.totalProduction = summary.totalPaperProduction + summary.totalBoxProduction;

      const reportData: MonthlyRevenueReportResponse = {
        message: "Data Revenue monthly generated successfully",
        summary,
        data: details,
      };

      await safeRedis.set(
        cacheKey,
        JSON.stringify(reportData),
        "EX",
        isClosedMonth ? TIMETTL : CACHETTL,
      );

      return reportData;
    } catch (error) {
      console.error("Error getting monthly revenue report:", error);
      throw AppError.ServerError(error);
    }
  },

  //revenue year
  getMultiYearRevenueReport: async (
    dto: YearlyReportFilterInput & { keyword?: string },
  ): Promise<YearlyRevenueReportResponse> => {
    const currentYear = new Date().getFullYear();
    const fromYear = Number(dto.fromYear) || currentYear;
    const toYear = Number(dto.toYear) || currentYear;

    const page = Math.max(1, Number(dto.page) || 1);
    const pageSize = Math.max(1, Number(dto.pageSize) || 35);
    const keyword = dto.keyword ? normalizeVN(dto.keyword) : "";

    try {
      if (fromYear > toYear) {
        throw AppError.BadRequest("Năm bắt đầu không được lớn hơn năm kết thúc");
      }
      if (toYear - fromYear > 2) {
        throw AppError.BadRequest("Khoảng thời gian tra cứu tối đa là 3 năm");
      }

      // Phân quyền
      const effectiveUserId = reportEffectiveUserId(dto.currentUser, dto.targetUserId, dto.all);

      // Caching
      const isPastYears = toYear < currentYear;
      const cacheKey = reports.revenue_yearly(fromYear, toYear, effectiveUserId ?? "all");

      let fullReportData: {
        summary: {
          years: Record<number, YearSalesData>;
          grandTotal: number;
          totalCurrentDebt: number;
        };
        allDetails: CustomerMultiYearSales[];
        yearsList: number[];
      } | null = null;

      let isFromCache = false;
      const cached = await safeRedis.get(cacheKey);
      if (cached) {
        if (devEnvironment) console.log("✅ Data Multi-Year Matrix from Redis");
        fullReportData = JSON.parse(cached);
        isFromCache = true;
      }

      if (!fullReportData) {
        const startDate = `${fromYear}-01-01 00:00:00`;
        const endDate = `${toYear}-12-31 23:59:59`;

        const [rawRecords, unpaidOutbounds] = await Promise.all([
          syntheticReportRepository.getRawOutboundMultiYear({
            startDate,
            endDate,
            userId: effectiveUserId,
          }),
          debtRepository.findOutboundUnpaid({
            userId: effectiveUserId ?? undefined,
          }),
        ]);

        // Gom nhóm dư nợ theo từng customerId
        const debtMap = new Map<string, number>();
        for (const pxk of unpaidOutbounds) {
          const custId = String(pxk.customerId);
          const remaining = roundInt(pxk.remainingAmount);
          debtMap.set(custId, (debtMap.get(custId) || 0) + remaining);
        }

        // Danh sách các năm cần render: [fromYear, ..., toYear]
        const yearsList: number[] = [];
        for (let y = fromYear; y <= toYear; y++) yearsList.push(y);

        const customerMap = new Map<string, CustomerMultiYearSales>();

        // Gom số thô doanh số vào Map
        for (const record of rawRecords) {
          const customer = record.Customer;
          if (!customer?.customerId) continue;

          const custId = String(customer.customerId);
          const vnDate = toVNDate(record.dateOutbound, VN_TIMEZONE_OFFSET_MS);
          if (!vnDate) continue;

          const reportYear = vnDate.getUTCFullYear();
          const reportMonth = vnDate.getUTCMonth() + 1;
          const amount = Number(record.totalPriceOrder) || 0;

          if (!yearsList.includes(reportYear)) continue;

          if (!customerMap.has(custId)) {
            const initialYears: Record<number, YearSalesData> = {};
            for (const y of yearsList) initialYears[y] = createEmptyYear();

            customerMap.set(custId, {
              customerId: custId,
              customerName: customer.customerName,
              currentDebt: 0,
              years: initialYears,
              grandTotal: 0,
            });
          }

          const customerRow = customerMap.get(custId)!;
          customerRow.years[reportYear].months[reportMonth] += amount;
        }

        // Gán dư nợ, làm tròn từng tháng và tính tổng cho từng khách
        const allDetails = Array.from(customerMap.values()).map((customer) => {
          let customerGrandTotal = 0;
          customer.currentDebt = roundInt(debtMap.get(customer.customerId) || 0);

          for (const y of yearsList) {
            let yearTotal = 0;
            for (let m = 1; m <= 12; m++) {
              const roundedVal = roundInt(customer.years[y].months[m]);
              customer.years[y].months[m] = roundedVal;
              yearTotal += roundedVal;
            }
            customer.years[y].yearTotal = yearTotal;
            customerGrandTotal += yearTotal;
          }

          customer.grandTotal = customerGrandTotal;
          return customer;
        });

        // Khởi tạo và tính toán Footer chân trang từ allDetails đã làm tròn
        const summaryYears: Record<number, YearSalesData> = {};
        for (const y of yearsList) summaryYears[y] = createEmptyYear();

        let summaryGrandTotal = 0;
        for (const y of yearsList) {
          let yearSum = 0;
          for (let m = 1; m <= 12; m++) {
            const monthSum = allDetails.reduce((sum, c) => sum + c.years[y].months[m], 0);
            summaryYears[y].months[m] = monthSum;
            yearSum += monthSum;
          }
          summaryYears[y].yearTotal = yearSum;
          summaryGrandTotal += yearSum;
        }

        // Tổng nợ của các khách hàng có phát sinh doanh số trong danh sách
        const totalCurrentDebt = allDetails.reduce((sum, c) => sum + c.currentDebt, 0);
        allDetails.sort((a, b) => b.grandTotal - a.grandTotal);

        fullReportData = {
          summary: { years: summaryYears, grandTotal: summaryGrandTotal, totalCurrentDebt },
          allDetails,
          yearsList,
        };

        if (isPastYears) {
          await safeRedis.set(cacheKey, JSON.stringify(fullReportData), "EX", CACHETTL);
        }
      }

      // Lọc theo tên khách hàng & Tính lại Summary tương ứng
      let filteredDetails = fullReportData.allDetails;
      let responseSummary = fullReportData.summary;

      if (keyword) {
        filteredDetails = fullReportData.allDetails.filter((item) =>
          normalizeVN(item.customerName).includes(keyword),
        );

        const filteredSummaryYears: Record<number, YearSalesData> = {};
        for (const y of fullReportData.yearsList) filteredSummaryYears[y] = createEmptyYear();

        let filteredGrandTotal = 0;
        for (const y of fullReportData.yearsList) {
          let yearSum = 0;
          for (let m = 1; m <= 12; m++) {
            const monthSum = filteredDetails.reduce(
              (sum, c) => sum + (c.years[y]?.months[m] || 0),
              0,
            );
            filteredSummaryYears[y].months[m] = monthSum;
            yearSum += monthSum;
          }
          filteredSummaryYears[y].yearTotal = yearSum;
          filteredGrandTotal += yearSum;
        }

        responseSummary = {
          years: filteredSummaryYears,
          grandTotal: filteredGrandTotal,
          totalCurrentDebt: filteredDetails.reduce((sum, c) => sum + c.currentDebt, 0),
        };
      }

      // pagination
      const totalCustomers = filteredDetails.length;
      const totalPages = Math.ceil(totalCustomers / pageSize) || 1;
      const startIndex = (page - 1) * pageSize;
      const paginatedDetails = filteredDetails.slice(startIndex, startIndex + pageSize);

      return {
        message: isFromCache
          ? "Data multi-year revenue from Redis"
          : "Data multi-year revenue generated successfully",
        filter: { fromYear, toYear, userId: effectiveUserId },
        years: fullReportData.yearsList,
        summary: responseSummary,
        data: paginatedDetails,
        totalCustomers,
        totalPages,
        currentPage: page,
        pageSize,
      };
    } catch (error) {
      console.error("Error getting multi-year revenue report:", error);
      if (error instanceof AppError) throw error;
      throw AppError.ServerError(error);
    }
  },
};
