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
            // gọi song song các query
            const [paperReqs, scrapData, palletScrapData, qcErrors, dayPlannings] = await Promise.all([
                productionReportRepository_1.productionReportRepository.getPaperRequirementsByPlanningIds({ planningIds }),
                productionReportRepository_1.productionReportRepository.getScrapReportsByDateRange({ startDateTime, endDateTime }),
                productionReportRepository_1.productionReportRepository.getPalletScrapAllocationsByDateRange({
                    startDate,
                    endDate: finalEndDate,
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
            const machinePalletScrapMap = new Map();
            scrapData.forEach((s) => {
                const qty = Number(s.totalQtyScrap || 0);
                if (s.machine) {
                    machineScrapMap.set(s.machine, (machineScrapMap.get(s.machine) || 0) + qty);
                }
                if (s.reportedBy) {
                    workerScrapMap.set(s.reportedBy, (workerScrapMap.get(s.reportedBy) || 0) + qty);
                }
            });
            // Phế liệu pallet chỉ cộng riêng cho Bảng Máy
            (palletScrapData || []).forEach((p) => {
                const qty = Number(p.allocatedScrapKg || 0);
                if (p.machine && qty > 0) {
                    machinePalletScrapMap.set(p.machine, (machinePalletScrapMap.get(p.machine) || 0) + qty);
                }
            });
            const machinePlannedMinutesMap = new Map();
            dayPlannings.forEach((p) => {
                const m = p.chooseMachine;
                machinePlannedMinutesMap.set(m, (machinePlannedMinutesMap.get(m) || 0) + (Number(p.plannedDuration) || 0));
            });
            // Gom nhóm dữ liệu đồng thời cho Máy và Thợ
            const machineGroupMap = new Map();
            const workerGroupMap = new Map();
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
                // 2. Gom theo Thợ
                const workerKey = report.shiftManagement || "Chưa xác định";
                if (!workerGroupMap.has(workerKey)) {
                    workerGroupMap.set(workerKey, (0, productionReportHelper_1.createReportAccumulator)(workerKey));
                }
                (0, productionReportHelper_1.accumulateReportData)(workerGroupMap.get(workerKey), metrics);
            }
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
                // Gom phế liệu pallet theo tháng trực tiếp từ chuỗi DATEONLY (chỉ áp dụng cho chế độ Theo Máy)
                const monthlyPalletScrap = new Map();
                if (targetMode === "machine") {
                    (palletScrapData || []).forEach((p) => {
                        const m = extractMonthFromDateOnly(p.dayCompleted);
                        if (m >= 1 && m <= 12) {
                            monthlyPalletScrap.set(m, (monthlyPalletScrap.get(m) || 0) + Number(p.allocatedScrapKg || 0));
                        }
                    });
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
                // Phế liệu pallet theo từng máy và từng tháng (trích từ DATEONLY YYYY-MM-DD)
                for (const p of (palletScrapData || [])) {
                    if (!p.machine || !p.dayCompleted)
                        continue;
                    const monthIdx = extractMonthFromDateOnly(p.dayCompleted) - 1;
                    addMonthlyBucketValue(entityPalletScrapMap, p.machine, monthIdx, Number(p.allocatedScrapKg || 0));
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
            ? productionReportRepository_1.productionReportRepository.getPalletScrapAllocationsByDateRange({
                startDate: startOfYear,
                endDate: endOfYear,
                filterMachine: filterKey,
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
const getReportCacheTTL = (finalEndDate) => {
    const { endDateTime } = (0, productionReportHelper_1.getProductionDayBounds)(finalEndDate);
    const now = (0, dayjs_config_1.dayjsUtc)().tz(VN_TZ).toDate();
    // Đã đóng ca sản xuất hoàn toàn
    if (now > endDateTime)
        return TIMETTL;
    // Đang trong ngày sản xuất hiện tại
    return CACHETTL;
};
const getShiftMonth = (dateValue) => {
    const time = new Date(dateValue).getTime();
    return new Date(time + 3600000).getUTCMonth() + 1; // +1h vì: UTC+7 trừ 6h = UTC+1
};
// Trích số tháng (1..12) trực tiếp từ chuỗi DATEONLY (YYYY-MM-DD), tránh lệch múi giờ khi đi qua getShiftMonth
const extractMonthFromDateOnly = (dateValue) => {
    if (!dateValue)
        return 0;
    if (typeof dateValue === "string") {
        const match = dateValue.match(/^(\d{4})-(\d{2})-\d{2}/);
        if (match)
            return Number(match[2]);
    }
    const d = new Date(dateValue);
    return Number.isNaN(d.getTime()) ? 0 : d.getUTCMonth() + 1;
};
//# sourceMappingURL=productionReportService.js.map