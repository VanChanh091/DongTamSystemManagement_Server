"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.productionReportService = void 0;
const appError_1 = require("../../../utils/appError");
const productionReportRepository_1 = require("../../../repository/synthetic/productionReportRepository");
const productionReportHelper_1 = require("../../../utils/helper/modelHelper/synthetic/productionReportHelper");
const productionRevenueRule_1 = require("../../../utils/helper/modelHelper/synthetic/productionRevenueRule");
const productionPaperUsageHelper_1 = require("../../../utils/helper/modelHelper/synthetic/productionPaperUsageHelper");
const dayjs_config_1 = require("../../../assets/configs/dayjs/dayjs.config");
const cacheKey_1 = require("../../../utils/helper/cache/cacheKey");
const redis_connect_1 = require("../../../assets/configs/connect/redis.connect");
const devEnvironment = process.env.NODE_ENV !== "production";
const { reports } = cacheKey_1.CacheKey.synthetic;
const VN_TZ = "Asia/Ho_Chi_Minh";
const TIMETTL = 7 * 24 * 60 * 60; // 7 ngày
const CACHETTL = 300; // 5 phút
exports.productionReportService = {
    getReportProduction: async ({ startDate, endDate }) => {
        try {
            const finalEndDate = endDate || startDate;
            const { startDateTime } = (0, productionReportHelper_1.getProductionDayBounds)(startDate);
            const { endDateTime } = (0, productionReportHelper_1.getProductionDayBounds)(finalEndDate);
            const cacheKey = reports.report_production(startDate, finalEndDate);
            const cached = await redis_connect_1.safeRedis.get(cacheKey);
            if (cached) {
                if (devEnvironment)
                    console.log("✅ Data Report Paper Production from Redis");
                return {
                    message: "Lấy báo cáo sản xuất từ cache",
                    data: JSON.parse(cached),
                };
            }
            // Lấy dữ liệu báo cáo vận hành gốc
            const reportPapers = await productionReportRepository_1.productionReportRepository.getProductionReportPapers({
                startDateTime,
                endDateTime,
            });
            if (!reportPapers || reportPapers.length === 0) {
                const emptyData = {
                    machines: [],
                    workers: [],
                };
                return {
                    message: "Không có dữ liệu trong khoảng thời gian đã chọn",
                    data: emptyData,
                };
            }
            // map planningId để lấy định mức giấy, phế liệu, lỗi QC
            const planningIds = [...new Set(reportPapers.map((r) => r.planningId))];
            // Khoảng đầu tháng đầu -> cuối tháng cuối để gom tổng phế liệu pallet của (các) tháng liên quan
            const startYearMonth = startDate.slice(0, 7);
            const endYearMonth = finalEndDate.slice(0, 7);
            const { startDate: monthRangeStart } = (0, productionPaperUsageHelper_1.getCalendarMonthDateRange)(startYearMonth);
            const { endDate: monthRangeEnd } = (0, productionPaperUsageHelper_1.getCalendarMonthDateRange)(endYearMonth);
            const isFullMonthRange = startDate === monthRangeStart && finalEndDate === monthRangeEnd;
            // gọi song song các query
            const [paperReqs, scrapData, palletScrapData, qcErrors, dayPlannings] = await Promise.all([
                productionReportRepository_1.productionReportRepository.getPaperRequirementsByPlanningIds({ planningIds }),
                productionReportRepository_1.productionReportRepository.getScrapReportsByDateRange({ startDateTime, endDateTime }),
                productionReportRepository_1.productionReportRepository.getAllocatedPalletScrapReportsByDateRange({
                    startDate: monthRangeStart,
                    endDate: monthRangeEnd,
                }),
                productionReportRepository_1.productionReportRepository.getQcErrorsByPlanningIds({ planningIds }),
                productionReportRepository_1.productionReportRepository.getMachinePlannedDurations({
                    startDate,
                    endDate: finalEndDate,
                }),
            ]);
            // Mapping tra cứu định mức giấy
            const paperReqMap = (0, productionPaperUsageHelper_1.buildPaperReqMap)(paperReqs);
            // Phân bổ lỗi QC chính xác cho từng reportPaper
            // Mỗi lỗi QC chỉ thuộc về duy nhất 1 reportPaper
            const reportQcMap = mapQcErrorsToReports(reportPapers, qcErrors);
            const machineScrapMap = new Map();
            const workerScrapMap = new Map();
            scrapData.forEach((s) => {
                const qty = Number(s.totalQtyScrap || 0);
                if (s.machine) {
                    machineScrapMap.set(s.machine, (machineScrapMap.get(s.machine) || 0) + qty);
                }
                if (s.reportedBy) {
                    workerScrapMap.set(s.reportedBy, (workerScrapMap.get(s.reportedBy) || 0) + qty);
                }
            });
            // Gom tổng phế liệu pallet đã phân bổ theo từng tháng "YYYY-MM"
            const monthlyTotalPalletScrapKg = buildMonthlyPalletScrapMap(palletScrapData);
            const machinePlannedMinutesMap = new Map();
            dayPlannings.forEach((p) => {
                const m = p.chooseMachine;
                machinePlannedMinutesMap.set(m, (machinePlannedMinutesMap.get(m) || 0) + (Number(p.plannedDuration) || 0));
            });
            // Gom nhóm dữ liệu đồng thời cho Máy và Thợ (+ theo dõi sản lượng giấy từng máy theo tháng)
            const machineGroupMap = new Map();
            const workerGroupMap = new Map();
            const machineMonthlyPaperKg = new Map();
            const inRangeMonthlyPaperKg = new Map();
            let totalAllPaperKg = 0;
            let totalAllRevenue = 0;
            for (const report of reportPapers) {
                const planning = report.PlanningPaper;
                const metrics = computeSingleReportMetrics({ report, paperReqMap, reportQcMap });
                totalAllPaperKg += metrics.paperKg;
                totalAllRevenue += metrics.price;
                // 1. Gom theo Máy
                const machineKey = planning?.chooseMachine || "Chưa xác định";
                if (!machineGroupMap.has(machineKey)) {
                    machineGroupMap.set(machineKey, (0, productionReportHelper_1.createReportAccumulator)(machineKey));
                }
                (0, productionReportHelper_1.accumulateReportData)(machineGroupMap.get(machineKey), metrics);
                if (metrics.paperKg > 0) {
                    const shiftYm = (0, productionPaperUsageHelper_1.getShiftYearMonth)(report.dayReport);
                    inRangeMonthlyPaperKg.set(shiftYm, (inRangeMonthlyPaperKg.get(shiftYm) || 0) + metrics.paperKg);
                    let monthPaperMap = machineMonthlyPaperKg.get(machineKey);
                    if (!monthPaperMap) {
                        monthPaperMap = new Map();
                        machineMonthlyPaperKg.set(machineKey, monthPaperMap);
                    }
                    monthPaperMap.set(shiftYm, (monthPaperMap.get(shiftYm) || 0) + metrics.paperKg);
                }
                // 2. Gom theo Thợ
                const workerKey = report.shiftManagement || "Chưa xác định";
                if (!workerGroupMap.has(workerKey)) {
                    workerGroupMap.set(workerKey, (0, productionReportHelper_1.createReportAccumulator)(workerKey));
                }
                (0, productionReportHelper_1.accumulateReportData)(workerGroupMap.get(workerKey), metrics);
            }
            // Tính phế liệu pallet theo tỷ lệ tháng: (Tổng pallet tháng / Tổng giấy SD toàn xưởng tháng) * Giấy SD máy
            let monthlyTotalPaperKg = new Map();
            if (monthlyTotalPalletScrapKg.size > 0) {
                if (isFullMonthRange) {
                    // Xem trọn tháng: đã có đủ dữ liệu toàn xưởng trong bộ nhớ -> 0 query phụ
                    monthlyTotalPaperKg = inRangeMonthlyPaperKg;
                }
                else {
                    // Xem ngày lẻ/tuần: chỉ query tổng giấy cả tháng cho các tháng vừa có giấy vừa có pallet
                    const activePalletMonths = [...monthlyTotalPalletScrapKg.keys()]
                        .filter((ym) => (inRangeMonthlyPaperKg.get(ym) || 0) > 0)
                        .sort();
                    if (activePalletMonths.length > 0) {
                        monthlyTotalPaperKg = await (0, productionPaperUsageHelper_1.getMonthlyTotalPaperUsedKg)({
                            startYearMonth: activePalletMonths[0],
                            endYearMonth: activePalletMonths[activePalletMonths.length - 1],
                        });
                    }
                }
            }
            const machinePalletScrapMap = (0, productionPaperUsageHelper_1.calculateMachinesPalletScrapByMonth)({
                machineMonthlyPaperKg,
                monthlyTotalPaperKg,
                monthlyTotalPalletScrapKg,
                reconcileFullRange: isFullMonthRange,
            });
            // Tạo danh sách báo cáo Máy (tách 2 cột totalScrapKg + palletScrapKg, % phế liệu tính chung)
            const machineRows = [];
            for (const [key, data] of machineGroupMap.entries()) {
                const scrap = machineScrapMap.get(key) || 0;
                const palletScrap = machinePalletScrapMap.get(key) || 0;
                const plannedMin = machinePlannedMinutesMap.get(key) || 0;
                machineRows.push((0, productionReportHelper_1.finalizeReportRow)(data, scrap, plannedMin, palletScrap));
            }
            machineRows.sort((a, b) => a.dimensionKey.localeCompare(b.dimensionKey, "vi"));
            // Tạo danh sách báo cáo Thợ
            const workerRows = [];
            for (const [key, data] of workerGroupMap.entries()) {
                const scrap = workerScrapMap.get(key) || 0;
                workerRows.push((0, productionReportHelper_1.finalizeReportRow)(data, scrap, undefined));
            }
            // Cân bằng làm tròn tổng tấn giấy & doanh thu
            const totalTargetPaperTon = totalAllPaperKg / 1000;
            const reconcileReportMetrics = (rows) => {
                (0, productionRevenueRule_1.reconcileRoundedTotal)(rows, (r) => r.totalPaperTon, (r, val) => {
                    r.totalPaperTon = val;
                }, totalTargetPaperTon, 100);
                (0, productionRevenueRule_1.reconcileRoundedTotal)(rows, (r) => r.totalRevenue, (r, val) => {
                    r.totalRevenue = val;
                }, totalAllRevenue, 1);
            };
            reconcileReportMetrics(machineRows);
            reconcileReportMetrics(workerRows);
            const resultData = {
                machines: machineRows,
                workers: workerRows,
            };
            // Lưu vào cache
            const ttl = getReportCacheTTL(finalEndDate);
            await redis_connect_1.safeRedis.set(cacheKey, JSON.stringify(resultData), "EX", ttl);
            return {
                message: "Lấy báo cáo sản xuất công đoạn 1 thành công",
                data: resultData,
            };
        }
        catch (error) {
            if (error instanceof appError_1.AppError)
                throw error;
            console.error("❌ Lỗi tính báo cáo sản xuất công đoạn 1:", error);
            throw appError_1.AppError.ServerError(error);
        }
    },
    getProductionMultiYearComparison: async ({ years, target = "machine", dimensionKey, }) => {
        try {
            const currentYear = new Date().getFullYear();
            const validYears = (years && years.length > 0 ? years : [currentYear])
                .map((y) => Number(y))
                .filter((y) => !isNaN(y) && y > 2000 && y < 2100);
            const targetMode = target === "worker" ? "worker" : "machine";
            const filterKey = dimensionKey && dimensionKey !== "Tất cả" ? dimensionKey.trim() : undefined;
            const resultByYear = {};
            await Promise.all(validYears.map(async (year) => {
                const cacheKey = reports.report_production_compare(year, targetMode, filterKey);
                // Kiểm tra Cache Redis
                const cached = await redis_connect_1.safeRedis.get(cacheKey);
                if (cached) {
                    resultByYear[year] = JSON.parse(cached);
                    return;
                }
                // Khung giờ sản xuất cả năm (06:00 ngày 01/01 -> 05:59:59 sáng ngày 01/01 năm sau)
                const { startOfYear, endOfYear, startDateTime, endDateTime } = getYearProductionRange(year);
                const reportPapers = await productionReportRepository_1.productionReportRepository.getProductionReportPapers({
                    startDateTime,
                    endDateTime,
                    filterMachine: targetMode === "machine" ? filterKey : undefined,
                    filterWorker: targetMode === "worker" ? filterKey : undefined,
                    raw: true,
                    nest: true,
                });
                // Nếu năm chưa có dữ liệu sản xuất
                if (!reportPapers || reportPapers.length === 0) {
                    const emptyMonths = [];
                    for (let m = 1; m <= 12; m++) {
                        emptyMonths.push((0, productionReportHelper_1.finalizeReportRow)((0, productionReportHelper_1.createReportAccumulator)(`Tháng ${m.toString().padStart(2, "0")}`), 0, targetMode === "machine" ? 0 : undefined, targetMode === "machine" ? 0 : undefined));
                    }
                    resultByYear[year] = emptyMonths;
                    return;
                }
                const planningIds = [...new Set(reportPapers.map((r) => r.planningId))];
                const { paperReqs, scrapData, palletScrapData, qcErrors, dayPlannings } = await fetchYearlySupportData({
                    startDateTime,
                    endDateTime,
                    startOfYear,
                    endOfYear,
                    planningIds,
                    targetMode,
                    filterKey,
                });
                // Map định mức giấy
                const paperReqMap = (0, productionPaperUsageHelper_1.buildPaperReqMap)(paperReqs);
                // Khớp lỗi QC vào ca gần nhất
                const reportQcMap = mapQcErrorsToReports(reportPapers, qcErrors);
                // Khởi tạo accumulator cho 12 tháng
                const monthlyAccMap = new Map();
                for (let m = 1; m <= 12; m++) {
                    monthlyAccMap.set(m, (0, productionReportHelper_1.createReportAccumulator)(`Tháng ${m.toString().padStart(2, "0")}`));
                }
                // Tích lũy số liệu sản xuất theo tháng ca
                for (const report of reportPapers) {
                    const m = getShiftMonth(report.dayReport);
                    const acc = monthlyAccMap.get(m);
                    if (!acc)
                        continue;
                    const metrics = computeSingleReportMetrics({ report, paperReqMap, reportQcMap });
                    (0, productionReportHelper_1.accumulateReportData)(acc, metrics);
                }
                // Gom phế liệu theo tháng ca
                const monthlyScrap = new Map();
                scrapData.forEach((s) => {
                    if (s.dayCompleted) {
                        const m = getShiftMonth(s.dayCompleted);
                        monthlyScrap.set(m, (monthlyScrap.get(m) || 0) + Number(s.totalQtyScrap || 0));
                    }
                });
                // Tính phế liệu pallet theo tỷ lệ tháng (chỉ áp dụng cho chế độ Theo Máy)
                const monthlyPalletScrap = new Map();
                if (targetMode === "machine") {
                    const monthlyTotalPalletScrapKg = buildMonthlyPalletScrapMap(palletScrapData);
                    if (monthlyTotalPalletScrapKg.size > 0) {
                        let allMachinesMonthlyPaperKg = new Map();
                        if (filterKey) {
                            // Khi lọc 1 máy cụ thể, mẫu số PHẢI là tổng giấy sử dụng TOÀN XƯỞNG của tháng đó
                            const activeMonths = [];
                            for (let m = 1; m <= 12; m++) {
                                const ym = `${year}-${String(m).padStart(2, "0")}`;
                                if ((monthlyTotalPalletScrapKg.get(ym) || 0) > 0 &&
                                    (monthlyAccMap.get(m)?.totalPaperKg || 0) > 0) {
                                    activeMonths.push(ym);
                                }
                            }
                            if (activeMonths.length > 0) {
                                allMachinesMonthlyPaperKg = await (0, productionPaperUsageHelper_1.getMonthlyTotalPaperUsedKg)({
                                    startYearMonth: activeMonths[0],
                                    endYearMonth: activeMonths[activeMonths.length - 1],
                                });
                            }
                        }
                        else {
                            // Chế độ "Tất cả": monthlyAccMap đã là tổng giấy toàn xưởng
                            for (let m = 1; m <= 12; m++) {
                                const ym = `${year}-${String(m).padStart(2, "0")}`;
                                allMachinesMonthlyPaperKg.set(ym, monthlyAccMap.get(m)?.totalPaperKg || 0);
                            }
                        }
                        for (let m = 1; m <= 12; m++) {
                            const ym = `${year}-${String(m).padStart(2, "0")}`;
                            const accPaperKg = monthlyAccMap.get(m)?.totalPaperKg || 0;
                            const rate = (0, productionPaperUsageHelper_1.calculateMonthlyPalletRate)({
                                totalPalletScrapKg: monthlyTotalPalletScrapKg.get(ym) || 0,
                                totalPaperUsedKg: allMachinesMonthlyPaperKg.get(ym) || 0,
                            });
                            const allocatedKg = Math.round(accPaperKg * rate * 100) / 100;
                            if (allocatedKg > 0) {
                                monthlyPalletScrap.set(m, allocatedKg);
                            }
                        }
                    }
                }
                // Gom kế hoạch phút theo tháng ca (chuẩn hóa đồng nhất)
                const monthlyPlanned = new Map();
                if (targetMode === "machine") {
                    dayPlannings.forEach((p) => {
                        if (p.dayStart) {
                            const m = getShiftMonth(p.dayStart);
                            monthlyPlanned.set(m, (monthlyPlanned.get(m) || 0) + Number(p.plannedDuration || 0));
                        }
                    });
                }
                // Hoàn thiện kết quả 12 tháng
                const monthsData = [];
                for (let m = 1; m <= 12; m++) {
                    const acc = monthlyAccMap.get(m);
                    const scrap = monthlyScrap.get(m) || 0;
                    const palletScrap = targetMode === "machine" ? monthlyPalletScrap.get(m) || 0 : undefined;
                    const planned = targetMode === "machine" ? monthlyPlanned.get(m) : undefined;
                    monthsData.push((0, productionReportHelper_1.finalizeReportRow)(acc, scrap, planned, palletScrap));
                }
                resultByYear[year] = monthsData;
                // Cài đặt Cache: 30 ngày cho năm cũ, 5 phút (300s) cho năm hiện tại
                const isPastYear = year < currentYear;
                const cacheDuration = isPastYear ? 86400 * 30 : 300;
                await redis_connect_1.safeRedis.set(cacheKey, JSON.stringify(monthsData), "EX", cacheDuration);
            }));
            return {
                message: "Lấy báo cáo so sánh sản xuất thành công",
                data: {
                    years: validYears,
                    target: targetMode,
                    dimensionKey: filterKey || "Tất cả",
                    data: resultByYear,
                },
            };
        }
        catch (error) {
            if (error instanceof appError_1.AppError)
                throw error;
            console.error("❌ Lỗi tính báo cáo so sánh sản xuất đa năm:", error);
            throw appError_1.AppError.ServerError(error);
        }
    },
    getProductionEntityComparison: async ({ year, target = "machine", }) => {
        try {
            const currentYear = new Date().getFullYear();
            const validYear = year && !isNaN(year) && year > 2000 && year < 2100 ? Number(year) : currentYear;
            const targetMode = target === "worker" ? "worker" : "machine";
            const cacheKey = reports.prod_entity(validYear, targetMode);
            const cached = await redis_connect_1.safeRedis.get(cacheKey);
            if (cached) {
                if (devEnvironment)
                    console.log("✅ Data Entity Comparison from Redis");
                return {
                    message: "Lấy báo cáo so sánh theo máy/thợ từ cache",
                    data: JSON.parse(cached),
                };
            }
            const { startOfYear, endOfYear, startDateTime, endDateTime } = getYearProductionRange(validYear);
            const reportPapers = await productionReportRepository_1.productionReportRepository.getProductionReportPapers({
                startDateTime,
                endDateTime,
                raw: true,
                nest: true,
            });
            if (!reportPapers || reportPapers.length === 0) {
                const emptyResult = {
                    year: validYear,
                    target: targetMode,
                    entities: [],
                };
                return {
                    message: "Không có dữ liệu sản xuất trong năm đã chọn",
                    data: emptyResult,
                };
            }
            const planningIds = [...new Set(reportPapers.map((r) => r.planningId))];
            const { paperReqs, scrapData, palletScrapData, qcErrors, dayPlannings } = await fetchYearlySupportData({
                startDateTime,
                endDateTime,
                startOfYear,
                endOfYear,
                planningIds,
                targetMode,
            });
            const paperReqMap = (0, productionPaperUsageHelper_1.buildPaperReqMap)(paperReqs);
            const reportQcMap = mapQcErrorsToReports(reportPapers, qcErrors);
            const entityAccMap = new Map();
            const entityScrapMap = new Map();
            const entityPalletScrapMap = new Map();
            const entityPlannedMap = new Map();
            const getOrCreateEntityMonths = (key) => {
                let months = entityAccMap.get(key);
                if (!months) {
                    months = Array.from({ length: 12 }, (_, idx) => (0, productionReportHelper_1.createReportAccumulator)(`Tháng ${(idx + 1).toString().padStart(2, "0")}`));
                    entityAccMap.set(key, months);
                }
                return months;
            };
            const addMonthlyBucketValue = (map, key, monthIdx, value) => {
                if (monthIdx < 0 || monthIdx > 11)
                    return;
                let arr = map.get(key);
                if (!arr) {
                    arr = new Array(12).fill(0);
                    map.set(key, arr);
                }
                arr[monthIdx] += value;
            };
            for (const report of reportPapers) {
                const entityKey = targetMode === "machine"
                    ? report.PlanningPaper?.chooseMachine || "Chưa xác định"
                    : report.shiftManagement || "Chưa xác định";
                const monthIdx = getShiftMonth(report.dayReport) - 1;
                if (monthIdx < 0 || monthIdx > 11)
                    continue;
                const months = getOrCreateEntityMonths(entityKey);
                const metrics = computeSingleReportMetrics({ report, paperReqMap, reportQcMap });
                (0, productionReportHelper_1.accumulateReportData)(months[monthIdx], metrics);
            }
            for (const s of scrapData) {
                const entityKey = targetMode === "machine" ? s.machine : s.reportedBy;
                if (!entityKey || !s.dayCompleted)
                    continue;
                const monthIdx = getShiftMonth(s.dayCompleted) - 1;
                addMonthlyBucketValue(entityScrapMap, entityKey, monthIdx, Number(s.totalQtyScrap || 0));
            }
            if (targetMode === "machine") {
                // Phế liệu pallet theo tỷ lệ từng tháng từ dữ liệu mọi máy đã gom sẵn (0 query phụ)
                const monthlyTotalPalletScrapKg = buildMonthlyPalletScrapMap(palletScrapData);
                if (monthlyTotalPalletScrapKg.size > 0) {
                    for (let idx = 0; idx < 12; idx++) {
                        const ym = `${validYear}-${String(idx + 1).padStart(2, "0")}`;
                        const palletKg = monthlyTotalPalletScrapKg.get(ym) || 0;
                        if (palletKg <= 0)
                            continue;
                        const machineMonthlyPaperKg = new Map();
                        let totalMonthPaperKg = 0;
                        for (const [machineKey, accMonths] of entityAccMap.entries()) {
                            const paperKg = accMonths[idx].totalPaperKg;
                            if (paperKg <= 0)
                                continue;
                            machineMonthlyPaperKg.set(machineKey, new Map([[ym, paperKg]]));
                            totalMonthPaperKg += paperKg;
                        }
                        if (totalMonthPaperKg <= 0)
                            continue;
                        const allocatedMap = (0, productionPaperUsageHelper_1.calculateMachinesPalletScrapByMonth)({
                            machineMonthlyPaperKg,
                            monthlyTotalPaperKg: new Map([[ym, totalMonthPaperKg]]),
                            monthlyTotalPalletScrapKg: new Map([[ym, palletKg]]),
                            reconcileFullRange: true,
                        });
                        for (const [machineKey, allocatedKg] of allocatedMap.entries()) {
                            if (allocatedKg > 0) {
                                addMonthlyBucketValue(entityPalletScrapMap, machineKey, idx, allocatedKg);
                            }
                        }
                    }
                }
                for (const p of dayPlannings) {
                    if (!p.chooseMachine || !p.dayStart)
                        continue;
                    const monthIdx = getShiftMonth(p.dayStart) - 1;
                    addMonthlyBucketValue(entityPlannedMap, p.chooseMachine, monthIdx, Number(p.plannedDuration || 0));
                }
            }
            const sortedKeys = [...entityAccMap.keys()].sort((a, b) => a.localeCompare(b, "vi"));
            const entities = sortedKeys.map((key) => {
                const accMonths = entityAccMap.get(key);
                const scrapMonths = entityScrapMap.get(key);
                const palletScrapMonths = entityPalletScrapMap.get(key);
                const plannedMonths = entityPlannedMap.get(key);
                const months = accMonths.map((acc, idx) => (0, productionReportHelper_1.finalizeReportRow)(acc, scrapMonths ? scrapMonths[idx] : 0, targetMode === "machine" ? (plannedMonths ? plannedMonths[idx] : 0) : undefined, targetMode === "machine" ? (palletScrapMonths ? palletScrapMonths[idx] : 0) : undefined));
                return { dimensionKey: key, months };
            });
            const resultData = {
                year: validYear,
                target: targetMode,
                entities,
            };
            const isPastYear = validYear < currentYear;
            const cacheDuration = isPastYear ? 86400 * 30 : 300;
            await redis_connect_1.safeRedis.set(cacheKey, JSON.stringify(resultData), "EX", cacheDuration);
            return {
                message: "Lấy báo cáo so sánh theo máy/thợ thành công",
                data: resultData,
            };
        }
        catch (error) {
            if (error instanceof appError_1.AppError)
                throw error;
            console.error("❌ Lỗi tính báo cáo so sánh theo máy/thợ:", error);
            throw appError_1.AppError.ServerError(error);
        }
    },
};
const computeSingleReportMetrics = ({ report, paperReqMap, reportQcMap, }) => {
    const planning = report.PlanningPaper;
    const runningPlan = Number(planning?.runningPlan || 0);
    const reportQty = Number(report.qtyProduced || 0);
    // Tái sử dụng helper dùng chung để số tấn giấy sử dụng khớp 100% với luồng phân bổ phế liệu pallet
    const usedKg = (0, productionPaperUsageHelper_1.calcReportPaperUsedKg)({ report, paperReqMap });
    const earnedMinutes = (0, productionReportHelper_1.calculateEarnedMinutes)({
        reportQty,
        runningPlan,
        plannedDuration: planning?.plannedDuration,
        fallbackLength: Number(report.totalLength || 0),
        fallbackSpeed: Number(report.averageSpeed || 0),
    });
    const qcErrors = reportQcMap.get(report.reportPaperId) || 0;
    const paperStageRevenue = (0, productionRevenueRule_1.calcPaperStageRevenue)({
        rawTotalPrice: report.totalPrice,
        isBox: planning?.Order?.isBox,
        qtyProduced: report.qtyProduced,
        runningPlan: planning?.runningPlan,
        orderTotalPrice: planning?.Order?.totalPrice,
    });
    return {
        paperKg: usedKg,
        length: Number(report.totalLength || 0),
        price: paperStageRevenue,
        duration: Number(report.durations || 0),
        earnedMinutes,
        speed: Number(report.averageSpeed || 0),
        qcErrors,
    };
};
const getYearProductionRange = (year) => {
    const startOfYear = `${year}-01-01`;
    const endOfYear = `${year}-12-31`;
    const { startDateTime } = (0, productionReportHelper_1.getProductionDayBounds)(startOfYear);
    const endDateTime = dayjs_config_1.dayjsUtc.tz(`${endOfYear} 05:59:59`, VN_TZ).add(1, "day").toDate();
    return { startOfYear, endOfYear, startDateTime, endDateTime };
};
const fetchYearlySupportData = async ({ startDateTime, endDateTime, startOfYear, endOfYear, planningIds, targetMode, filterKey, }) => {
    const [paperReqs, scrapData, palletScrapData, qcErrors, dayPlannings] = await Promise.all([
        productionReportRepository_1.productionReportRepository.getPaperRequirementsByPlanningIds({ planningIds }),
        productionReportRepository_1.productionReportRepository.getScrapReportsByDateRange({
            startDateTime,
            endDateTime,
            filterMachine: targetMode === "machine" ? filterKey : undefined,
            filterWorker: targetMode === "worker" ? filterKey : undefined,
        }),
        targetMode === "machine"
            ? productionReportRepository_1.productionReportRepository.getAllocatedPalletScrapReportsByDateRange({
                startDate: startOfYear,
                endDate: endOfYear,
            })
            : Promise.resolve([]),
        productionReportRepository_1.productionReportRepository.getQcErrorsByPlanningIds({ planningIds }),
        targetMode === "machine"
            ? productionReportRepository_1.productionReportRepository.getMachinePlannedDurations({
                startDate: startOfYear,
                endDate: endOfYear,
                filterMachine: filterKey,
            })
            : Promise.resolve([]),
    ]);
    return { paperReqs, scrapData, palletScrapData, qcErrors, dayPlannings };
};
const mapQcErrorsToReports = (reportPapers, qcErrors) => {
    const reportByPlanningMap = new Map();
    for (const r of reportPapers) {
        let list = reportByPlanningMap.get(r.planningId);
        if (!list) {
            list = [];
            reportByPlanningMap.set(r.planningId, list);
        }
        list.push(r);
    }
    const reportQcMap = new Map();
    for (const qc of qcErrors) {
        const candidateReports = reportByPlanningMap.get(qc.planningId);
        if (!candidateReports || candidateReports.length === 0)
            continue;
        if (candidateReports.length === 1) {
            const repId = candidateReports[0].reportPaperId;
            reportQcMap.set(repId, (reportQcMap.get(repId) || 0) + 1);
            continue;
        }
        const qcTime = new Date(qc.timeInspection).getTime();
        let bestReport = candidateReports[0];
        let minDiff = Math.abs(new Date(bestReport.dayReport).getTime() - qcTime);
        for (let i = 1; i < candidateReports.length; i++) {
            const diff = Math.abs(new Date(candidateReports[i].dayReport).getTime() - qcTime);
            if (diff < minDiff) {
                minDiff = diff;
                bestReport = candidateReports[i];
            }
        }
        reportQcMap.set(bestReport.reportPaperId, (reportQcMap.get(bestReport.reportPaperId) || 0) + 1);
    }
    return reportQcMap;
};
const buildMonthlyPalletScrapMap = (palletReports) => {
    const map = new Map();
    for (const report of palletReports || []) {
        const ym = (0, productionPaperUsageHelper_1.extractYearMonthFromDateOnly)(report.dayCompleted);
        const qty = Number(report.qtyPalletScrap || 0);
        if (ym && qty > 0) {
            map.set(ym, (map.get(ym) || 0) + qty);
        }
    }
    return map;
};
const getReportCacheTTL = (finalEndDate) => {
    const { endDate: monthEndDate } = (0, productionPaperUsageHelper_1.getCalendarMonthDateRange)(finalEndDate.slice(0, 7));
    const { endDateTime } = (0, productionReportHelper_1.getProductionDayBounds)(monthEndDate);
    const now = (0, dayjs_config_1.dayjsUtc)().tz(VN_TZ).toDate();
    // Chỉ cache dài hạn (7 ngày) khi tháng sản xuất đã đóng hoàn toàn
    if (now > endDateTime)
        return TIMETTL;
    // Đang trong tháng sản xuất hiện tại (hệ số phế liệu pallet tháng có thể tiếp tục cập nhật)
    return CACHETTL;
};
const getShiftMonth = (dateValue) => {
    const time = new Date(dateValue).getTime();
    return new Date(time + 3600000).getUTCMonth() + 1; // +1h vì: UTC+7 trừ 6h = UTC+1
};
//# sourceMappingURL=productionReportService.js.map