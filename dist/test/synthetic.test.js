"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const redis_connect_1 = require("../assets/configs/connect/redis.connect");
const cacheManager_1 = require("../utils/helper/cache/cacheManager");
const order_1 = require("../models/order/order");
const customer_1 = require("../models/customer/customer");
const planningPaper_1 = require("../models/planning/planningPaper");
const reportPlanningPaper_1 = require("../models/report/reportPlanningPaper");
const inboundHistory_1 = require("../models/warehouse/inboundHistory");
const outboundHistory_1 = require("../models/warehouse/outbound/outboundHistory");
const inventory_1 = require("../models/warehouse/inventory/inventory");
const inventoryTransfers_1 = require("../models/warehouse/inventory/inventoryTransfers");
const masterDictionary_1 = require("../models/admin/masterDictionary");
const syntheticRepository_1 = require("../repository/synthetic/syntheticRepository");
const synthetic_reportRepository_1 = require("../repository/synthetic/synthetic.reportRepository");
const productionReportRepository_1 = require("../repository/synthetic/productionReportRepository");
const inventoryLogService_1 = require("../service/inventory/inventoryLogService");
const synthetic_orderService_1 = require("../service/synthetic/synthetic.orderService");
const synthetic_planningService_1 = require("../service/synthetic/synthetic.planningService");
const revenueService_1 = require("../service/synthetic/statistic/revenueService");
const revenueHelper_1 = require("../utils/helper/modelHelper/synthetic/revenueHelper");
const productionReportService_1 = require("../service/synthetic/statistic/productionReportService");
const productionReportHelper_1 = require("../utils/helper/modelHelper/synthetic/productionReportHelper");
const errProductionService_1 = require("../service/synthetic/statistic/errProductionService");
const globals_1 = require("@jest/globals");
const { syntheticReportRepository: actualSyntheticReportRepository } = globals_1.jest.requireActual("../repository/synthetic/synthetic.reportRepository");
globals_1.jest.mock("../assets/configs/connect/redis.connect", () => ({
    __esModule: true,
    default: {},
    safeRedis: { get: globals_1.jest.fn(), set: globals_1.jest.fn(), del: globals_1.jest.fn() },
}));
globals_1.jest.mock("../assets/configs/connect/meilisearch.connect", () => ({
    meiliClient: { index: globals_1.jest.fn() },
}));
globals_1.jest.mock("../utils/helper/transactionHelper", () => ({
    runInTransaction: globals_1.jest.fn(async (cb) => cb({ LOCK: { UPDATE: "UPDATE" } })),
}));
globals_1.jest.mock("../utils/helper/cache/cacheManager", () => ({
    CacheManager: { check: globals_1.jest.fn(), clear: globals_1.jest.fn() },
}));
globals_1.jest.mock("../service/system/meiliService", () => ({
    meiliService: { syncOrUpdateMeiliData: globals_1.jest.fn(), deleteMeiliData: globals_1.jest.fn() },
}));
globals_1.jest.mock("../service/inventory/inventoryLogService", () => ({
    inventoryLogService: { followInventoryChange: globals_1.jest.fn() },
}));
globals_1.jest.mock("../models/order/order", () => ({ Order: { findAll: globals_1.jest.fn(), update: globals_1.jest.fn() } }));
globals_1.jest.mock("../models/product/product", () => ({ Product: {} }));
globals_1.jest.mock("../models/planning/planningPaper", () => ({
    PlanningPaper: { findAll: globals_1.jest.fn(), update: globals_1.jest.fn() },
}));
globals_1.jest.mock("../models/warehouse/inventory/inventory", () => ({
    Inventory: { findAll: globals_1.jest.fn(), bulkCreate: globals_1.jest.fn() },
}));
globals_1.jest.mock("../models/warehouse/inventory/inventoryTransfers", () => ({
    InventoryTransfers: { findAll: globals_1.jest.fn(async () => []) },
}));
globals_1.jest.mock("../models/admin/masterDictionary", () => ({
    MasterDictionary: { findAll: globals_1.jest.fn(() => Promise.resolve([])) },
}));
globals_1.jest.mock("../repository/synthetic/syntheticRepository", () => ({
    syntheticRepository: {
        getAllOrderByStatus: globals_1.jest.fn(),
        getPlanningBoxDetail: globals_1.jest.fn(),
        getAllSyntheticPlanning: globals_1.jest.fn(),
        getSyntheticPlanningDetail: globals_1.jest.fn(),
    },
}));
globals_1.jest.mock("../repository/synthetic/synthetic.reportRepository", () => ({
    syntheticReportRepository: {
        getDailyOutboundRevenue: globals_1.jest.fn(),
        getDailyApprovedOrders: globals_1.jest.fn(),
        getDailyPaperProduction: globals_1.jest.fn(),
        getDailyBoxProductionInbound: globals_1.jest.fn(),
        getDailyProductionOutbound: globals_1.jest.fn(),
        getAggregatedOutboundMultiYear: globals_1.jest.fn(),
        getEmployeeErrorProduction: globals_1.jest.fn(),
        getQcInspectionPaper: globals_1.jest.fn(),
        getQcInspectionBox: globals_1.jest.fn(),
        getReportPlanningPaper: globals_1.jest.fn(),
        getReportPlanningBox: globals_1.jest.fn(),
        getPaperRequirement: globals_1.jest.fn(),
    },
}));
globals_1.jest.mock("../repository/synthetic/productionReportRepository", () => ({
    productionReportRepository: {
        getProductionReportPapers: globals_1.jest.fn(),
        getReportPapersByDayRange: globals_1.jest.fn(),
        getPaperRequirementsByPlanningIds: globals_1.jest.fn(),
        getScrapDataByDayRange: globals_1.jest.fn(),
        getScrapReportsByDateRange: globals_1.jest.fn(),
        getAllocatedPalletScrapReportsByDateRange: globals_1.jest.fn(),
        getQcErrorsByDayRange: globals_1.jest.fn(),
        getQcErrorsByPlanningIds: globals_1.jest.fn(),
        getDayPlanningsByDayRange: globals_1.jest.fn(),
        getMachinePlannedDurations: globals_1.jest.fn(),
        getProductionYearlyRaw: globals_1.jest.fn(),
    },
}));
globals_1.jest.mock("../repository/debt/debtRepository", () => ({
    debtRepository: { sumOutboundUnpaidByCustomer: globals_1.jest.fn(async () => []) },
}));
globals_1.jest.mock("../repository/orderRepository", () => ({
    orderRepository: { syncOrdersForMeili: globals_1.jest.fn(async () => []) },
}));
globals_1.jest.mock("../repository/planning/planningPaperRepository", () => ({
    planningPaperRepository: { syncAllPaperToMeili: globals_1.jest.fn(async () => []) },
}));
(0, globals_1.describe)("syntheticOrderService & syntheticPlanningService", () => {
    (0, globals_1.beforeEach)(() => {
        globals_1.jest.clearAllMocks();
        globals_1.jest.mocked(cacheManager_1.CacheManager.check).mockResolvedValue({ isChanged: false });
        globals_1.jest.mocked(redis_connect_1.safeRedis.get).mockResolvedValue(null);
    });
    (0, globals_1.it)("getAllOrderByStatus bỏ qua cache với trạng thái biến động 'accept'/'planning', dùng cache cho 'all'/'completed' và phân quyền đúng theo role", async () => {
        const saleManagerUser = { userId: 1, role: "manager", department: "Sale" };
        const accountantUser = { userId: 5, role: "user", department: "Accountant" };
        const saleUser = { userId: 10, role: "user", department: "Sale" };
        globals_1.jest
            .mocked(syntheticRepository_1.syntheticRepository.getAllOrderByStatus)
            .mockResolvedValueOnce({ rows: [], count: 0 });
        await synthetic_orderService_1.syntheticOrderService.getAllOrderByStatus({
            page: 1,
            pageSize: 20,
            status: "accept",
            user: saleManagerUser,
        });
        (0, globals_1.expect)(cacheManager_1.CacheManager.check).not.toHaveBeenCalled();
        (0, globals_1.expect)(syntheticRepository_1.syntheticRepository.getAllOrderByStatus).toHaveBeenLastCalledWith(globals_1.expect.objectContaining({ condition: {} }));
        // allOrders = "all" dùng cache với key theo saleUserId cho Sale Manager
        globals_1.jest
            .mocked(syntheticRepository_1.syntheticRepository.getAllOrderByStatus)
            .mockResolvedValueOnce({ rows: [], count: 0 });
        await synthetic_orderService_1.syntheticOrderService.getAllOrderByStatus({
            page: 1,
            pageSize: 20,
            status: [],
            allOrders: "all",
            user: saleManagerUser,
            saleUserId: 10,
        });
        (0, globals_1.expect)(cacheManager_1.CacheManager.check).toHaveBeenCalled();
        (0, globals_1.expect)(syntheticRepository_1.syntheticRepository.getAllOrderByStatus).toHaveBeenLastCalledWith(globals_1.expect.objectContaining({ condition: { userId: 10 } }));
        (0, globals_1.expect)(redis_connect_1.safeRedis.set).toHaveBeenLastCalledWith("syntheticOrder:all:userId:10:page:1", globals_1.expect.any(String), "EX", 1800);
        // Sale thường luôn bị ép về userId của chính mình dù truyền saleUserId khác
        globals_1.jest
            .mocked(syntheticRepository_1.syntheticRepository.getAllOrderByStatus)
            .mockResolvedValueOnce({ rows: [], count: 0 });
        await synthetic_orderService_1.syntheticOrderService.getAllOrderByStatus({
            page: 1,
            pageSize: 20,
            status: "completed",
            user: saleUser,
            saleUserId: 999,
        });
        (0, globals_1.expect)(cacheManager_1.CacheManager.check).toHaveBeenCalled();
        (0, globals_1.expect)(syntheticRepository_1.syntheticRepository.getAllOrderByStatus).toHaveBeenLastCalledWith(globals_1.expect.objectContaining({ condition: { userId: 10 } }));
        (0, globals_1.expect)(redis_connect_1.safeRedis.set).toHaveBeenLastCalledWith("syntheticOrder:completed:userId:10:page:1", globals_1.expect.any(String), "EX", 1800);
        // Kế toán (role = user, department = Accountant): xem tất cả và bỏ qua saleUserId
        globals_1.jest
            .mocked(syntheticRepository_1.syntheticRepository.getAllOrderByStatus)
            .mockResolvedValueOnce({ rows: [], count: 0 });
        await synthetic_orderService_1.syntheticOrderService.getAllOrderByStatus({
            page: 1,
            pageSize: 20,
            status: "completed",
            user: accountantUser,
            saleUserId: 10,
        });
        (0, globals_1.expect)(syntheticRepository_1.syntheticRepository.getAllOrderByStatus).toHaveBeenLastCalledWith(globals_1.expect.objectContaining({ condition: {} }));
        (0, globals_1.expect)(redis_connect_1.safeRedis.set).toHaveBeenLastCalledWith("syntheticOrder:completed:userId:all:page:1", globals_1.expect.any(String), "EX", 1800);
    });
    (0, globals_1.it)("completeOrder kiểm tra 404, chưa xếp kế hoạch (400), qtyProduced = 0 (400), miễn trừ Phí Khác & reset tồn âm", async () => {
        globals_1.jest.mocked(order_1.Order.findAll).mockResolvedValueOnce([]);
        await (0, globals_1.expect)(synthetic_orderService_1.syntheticOrderService.completeOrder(["DH1"])).rejects.toMatchObject({
            statusCode: 404,
            errorCode: "ORDERS_NOT_FOUND",
        });
        globals_1.jest.mocked(order_1.Order.findAll).mockResolvedValueOnce([
            {
                orderId: "DH1",
                status: "accept",
                quantityManufacture: 100,
                Product: { typeProduct: "Thùng" },
            },
        ]);
        globals_1.jest.mocked(inventoryTransfers_1.InventoryTransfers.findAll).mockResolvedValueOnce([]);
        await (0, globals_1.expect)(synthetic_orderService_1.syntheticOrderService.completeOrder(["DH1"])).rejects.toMatchObject({
            statusCode: 400,
            errorCode: "INVALID_ORDER_STATUS",
        });
        globals_1.jest.mocked(order_1.Order.findAll).mockResolvedValueOnce([
            {
                orderId: "DH1",
                status: "planning",
                quantityManufacture: 100,
                Product: { typeProduct: "Thùng" },
            },
        ]);
        globals_1.jest
            .mocked(planningPaper_1.PlanningPaper.findAll)
            .mockResolvedValueOnce([
            { planningId: 1, runningPlan: 100, qtyProduced: 0, Order: { quantityManufacture: 100 } },
        ]);
        await (0, globals_1.expect)(synthetic_orderService_1.syntheticOrderService.completeOrder(["DH1"])).rejects.toMatchObject({
            statusCode: 400,
            errorCode: "ZERO_QTY_PRODUCED",
        });
        globals_1.jest.mocked(order_1.Order.findAll).mockResolvedValueOnce([
            {
                orderId: "DH1",
                status: "planning",
                quantityManufacture: 100,
                Product: { typeProduct: "Thùng" },
            },
            {
                orderId: "DH_TRANSFERRED",
                status: "accept",
                quantityManufacture: 50,
                Product: { typeProduct: "Thùng" },
            },
            {
                orderId: "DH_FEE",
                status: "accept",
                quantityManufacture: 1,
                Product: { typeProduct: "Phí Khác" },
            },
        ]);
        globals_1.jest
            .mocked(inventoryTransfers_1.InventoryTransfers.findAll)
            .mockResolvedValueOnce([{ targetId: "DH_TRANSFERRED", totalTransferred: 50 }]);
        globals_1.jest
            .mocked(planningPaper_1.PlanningPaper.findAll)
            .mockResolvedValueOnce([
            { planningId: 1, runningPlan: 100, qtyProduced: 100, Order: { quantityManufacture: 100 } },
            { planningId: 2, runningPlan: 0, qtyProduced: 0, Order: { quantityManufacture: 50 } },
        ]);
        globals_1.jest
            .mocked(inventory_1.Inventory.findAll)
            .mockResolvedValueOnce([
            { inventoryId: 9, orderId: "DH1", qtyInventory: -5, qtyVariance: 0 },
        ]);
        await synthetic_orderService_1.syntheticOrderService.completeOrder(["DH1", "DH_TRANSFERRED", "DH_FEE"]);
        (0, globals_1.expect)(inventory_1.Inventory.bulkCreate).toHaveBeenCalledWith([globals_1.expect.objectContaining({ inventoryId: 9, qtyInventory: 0, qtyVariance: -5 })], globals_1.expect.any(Object));
        (0, globals_1.expect)(inventoryLogService_1.inventoryLogService.followInventoryChange).toHaveBeenCalledWith(globals_1.expect.objectContaining({ type: "ADJUSTMENT_OUTBOUND" }));
    });
    (0, globals_1.it)("syntheticPlanningService chặn INVALID_FIELD và trả rỗng khi không có PlanningBox", async () => {
        await (0, globals_1.expect)(synthetic_planningService_1.syntheticPlanningService.getSyntheticPlanningByFields({
            field: "bad",
            keyword: "a",
            page: 1,
            pageSize: 10,
        })).rejects.toMatchObject({ statusCode: 400, errorCode: "INVALID_FIELD" });
        globals_1.jest
            .mocked(syntheticRepository_1.syntheticRepository.getSyntheticPlanningDetail)
            .mockResolvedValueOnce({ planningId: 1, PlanningBox: null });
        (0, globals_1.expect)((await synthetic_planningService_1.syntheticPlanningService.getSyntheticPlanningDetail(1)).data).toEqual([]);
    });
});
(0, globals_1.describe)("statisticRevenueService, productionReportService & statisticErrProductionService", () => {
    (0, globals_1.beforeEach)(() => {
        globals_1.jest.clearAllMocks();
        globals_1.jest.mocked(redis_connect_1.safeRedis.get).mockResolvedValue(null);
    });
    (0, globals_1.it)("revenueHelper.getPaperShiftDate dịch biên 05:59 vs 06:00 và reportEffectiveUserId phân quyền đúng", () => {
        (0, globals_1.expect)((0, revenueHelper_1.getPaperShiftDate)(new Date("2026-12-10T05:59:00+07:00"))).toBe("2026-12-09");
        (0, globals_1.expect)((0, revenueHelper_1.getPaperShiftDate)(new Date("2026-12-10T06:00:00+07:00"))).toBe("2026-12-10");
        (0, globals_1.expect)((0, revenueHelper_1.reportEffectiveUserId)({ userId: 5, role: "user", department: "Sale" })).toBe(5);
        (0, globals_1.expect)((0, revenueHelper_1.reportEffectiveUserId)({ userId: 5, role: "manager", department: "Production" }, 10)).toBeNull();
    });
    (0, globals_1.it)("getMultiYearRevenueReport chặn fromYear > toYear, khoảng > 3 năm và cho phép biên đúng 3 năm", async () => {
        await (0, globals_1.expect)(revenueService_1.statisticRevenueService.getMultiYearRevenueReport({
            fromYear: 2027,
            toYear: 2026,
            currentUser: { userId: 1, role: "admin" },
        })).rejects.toMatchObject({ statusCode: 400 });
        await (0, globals_1.expect)(revenueService_1.statisticRevenueService.getMultiYearRevenueReport({
            fromYear: 2023,
            toYear: 2026,
            currentUser: { userId: 1, role: "admin" },
        })).rejects.toMatchObject({ statusCode: 400 });
        globals_1.jest.mocked(synthetic_reportRepository_1.syntheticReportRepository.getAggregatedOutboundMultiYear).mockResolvedValueOnce([]);
        const ok = await revenueService_1.statisticRevenueService.getMultiYearRevenueReport({
            fromYear: 2024,
            toYear: 2026,
            currentUser: { userId: 1, role: "admin" },
        });
        (0, globals_1.expect)(ok.years).toEqual([2024, 2025, 2026]);
    });
    (0, globals_1.it)("getMonthlyRevenueReport áp dụng tỉ lệ 80% máy sóng + 20% nhập kho thùng", async () => {
        globals_1.jest.mocked(synthetic_reportRepository_1.syntheticReportRepository.getDailyApprovedOrders).mockResolvedValueOnce([]);
        globals_1.jest.mocked(synthetic_reportRepository_1.syntheticReportRepository.getDailyPaperProduction).mockResolvedValueOnce([
            {
                dayReport: "2026-12-10T08:00:00+07:00",
                totalPrice: 10_000_000,
                qtyProduced: 100,
                PlanningPaper: { runningPlan: 100, Order: { isBox: true, totalPrice: 10_000_000 } },
            },
        ]);
        globals_1.jest
            .mocked(synthetic_reportRepository_1.syntheticReportRepository.getDailyBoxProductionInbound)
            .mockResolvedValueOnce([
            { dateInbound: "2026-12-10T10:00:00+07:00", totalPrice: 10_000_000 },
        ]);
        globals_1.jest.mocked(synthetic_reportRepository_1.syntheticReportRepository.getDailyProductionOutbound).mockResolvedValueOnce([]);
        const res = await revenueService_1.statisticRevenueService.getMonthlyRevenueReport({
            year: 2026,
            month: 12,
            currentUser: { userId: 1, role: "admin" },
        });
        (0, globals_1.expect)(res.summary.totalProduction).toBe(10_000_000);
        (0, globals_1.expect)(synthetic_reportRepository_1.syntheticReportRepository.getDailyApprovedOrders).toHaveBeenCalledWith(globals_1.expect.objectContaining({
            excludeCustomerIds: ["TONQUANCUO0682", "DONGTAMXXX0776"],
        }));
        (0, globals_1.expect)(redis_connect_1.safeRedis.get).toHaveBeenCalledWith("report:v3:revenue_monthly:2026-12:all");
        (0, globals_1.expect)(redis_connect_1.safeRedis.set).toHaveBeenCalledWith("report:v3:revenue_monthly:2026-12:all", globals_1.expect.any(String), "EX", globals_1.expect.any(Number));
    });
    (0, globals_1.it)("getMonthlyRevenueReport truyền đúng effectiveUserId cho cả 4 hàm repository và dùng cache key v3", async () => {
        globals_1.jest.mocked(synthetic_reportRepository_1.syntheticReportRepository.getDailyApprovedOrders).mockResolvedValueOnce([]);
        globals_1.jest.mocked(synthetic_reportRepository_1.syntheticReportRepository.getDailyPaperProduction).mockResolvedValueOnce([]);
        globals_1.jest.mocked(synthetic_reportRepository_1.syntheticReportRepository.getDailyBoxProductionInbound).mockResolvedValueOnce([]);
        globals_1.jest.mocked(synthetic_reportRepository_1.syntheticReportRepository.getDailyProductionOutbound).mockResolvedValueOnce([]);
        await revenueService_1.statisticRevenueService.getMonthlyRevenueReport({
            year: 2026,
            month: 12,
            targetUserId: 42,
            currentUser: { userId: 1, role: "admin" },
        });
        (0, globals_1.expect)(synthetic_reportRepository_1.syntheticReportRepository.getDailyApprovedOrders).toHaveBeenCalledWith(globals_1.expect.objectContaining({ userId: 42 }));
        (0, globals_1.expect)(synthetic_reportRepository_1.syntheticReportRepository.getDailyPaperProduction).toHaveBeenCalledWith(globals_1.expect.objectContaining({ userId: 42 }));
        (0, globals_1.expect)(synthetic_reportRepository_1.syntheticReportRepository.getDailyBoxProductionInbound).toHaveBeenCalledWith(globals_1.expect.objectContaining({ userId: 42 }));
        (0, globals_1.expect)(synthetic_reportRepository_1.syntheticReportRepository.getDailyProductionOutbound).toHaveBeenCalledWith(globals_1.expect.objectContaining({ userId: 42 }));
        (0, globals_1.expect)(redis_connect_1.safeRedis.get).toHaveBeenCalledWith("report:v3:revenue_monthly:2026-12:42");
        (0, globals_1.expect)(redis_connect_1.safeRedis.set).toHaveBeenCalledWith("report:v3:revenue_monthly:2026-12:42", globals_1.expect.any(String), "EX", globals_1.expect.any(Number));
    });
    (0, globals_1.it)("productionReportHelper, productionReportService & statisticErrProductionService (Ca 1/Ca 2 & bẫy chia 0)", async () => {
        (0, globals_1.expect)((0, productionReportHelper_1.calculateEarnedMinutes)({ reportQty: 0, runningPlan: 100, plannedDuration: 60 })).toBe(0);
        const row = (0, productionReportHelper_1.finalizeReportRow)((0, productionReportHelper_1.createReportAccumulator)("Máy 1800"), 0, 0);
        (0, globals_1.expect)(row.scrapRate).toBe(0);
        (0, globals_1.expect)(row.qcErrorPerTon).toBe(0);
        globals_1.jest.mocked(productionReportRepository_1.productionReportRepository.getProductionReportPapers).mockResolvedValueOnce([]);
        (0, globals_1.expect)((await productionReportService_1.productionReportService.getReportProduction({ startDate: "2026-12-10" })).data).toEqual({ machines: [], workers: [] });
        (0, globals_1.expect)(redis_connect_1.safeRedis.set).not.toHaveBeenCalled();
        (0, globals_1.expect)((0, errProductionService_1.calculateMetric)(5, 0)).toEqual({ errorCount: 5, tonnage: 0, errorRate: 0 });
        (0, globals_1.expect)((0, errProductionService_1.calculateMetric)(2, 4)).toEqual({ errorCount: 2, tonnage: 4, errorRate: 50 });
        globals_1.jest.mocked(synthetic_reportRepository_1.syntheticReportRepository.getEmployeeErrorProduction).mockResolvedValueOnce(null);
        const notFoundEmp = await errProductionService_1.statisticErrProductionService.getMonthlyErrorReport({
            year: 2026,
            month: 12,
            type: "paper",
            employeeId: 999,
            currentUser: { userId: 1, role: "admin", fullName: "Admin" },
        });
        (0, globals_1.expect)(notFoundEmp.data).toEqual([]);
        globals_1.jest.mocked(masterDictionary_1.MasterDictionary.findAll).mockResolvedValueOnce([]);
    });
    (0, globals_1.it)("productionReportService tính phế liệu pallet theo tỷ lệ tháng (trọn tháng, ngày lẻ, lọc 1 máy đa năm & so sánh máy) và giữ chuẩn TTL cache", async () => {
        // 1. Kiểm tra finalizeReportRow: 10 tấn giấy, 100kg phế ca + 50kg phế pallet => % phế = 150 / (10 * 10) = 1.5%
        const acc = (0, productionReportHelper_1.createReportAccumulator)("Máy 1800");
        acc.totalPaperKg = 10000;
        const machineRowDirect = (0, productionReportHelper_1.finalizeReportRow)(acc, 100, 60, 50);
        (0, globals_1.expect)(machineRowDirect.totalScrapKg).toBe(100);
        (0, globals_1.expect)(machineRowDirect.palletScrapKg).toBe(50);
        (0, globals_1.expect)(machineRowDirect.scrapRate).toBe(1.5);
        const workerRowDirect = (0, productionReportHelper_1.finalizeReportRow)(acc, 100, undefined, undefined);
        (0, globals_1.expect)(workerRowDirect.totalScrapKg).toBe(100);
        (0, globals_1.expect)(workerRowDirect.palletScrapKg).toBeUndefined();
        (0, globals_1.expect)(workerRowDirect.scrapRate).toBe(1);
        // 2A. getReportProduction trọn tháng (2025-11-01..2025-11-30): 0 query phụ + chia tỷ lệ tháng chính xác + TTL 7 ngày
        const fullMonthReports = [
            {
                reportPaperId: 1,
                planningId: 101,
                qtyProduced: 100,
                totalPrice: 10_000_000,
                totalLength: 500,
                durations: 10,
                averageSpeed: 50,
                shiftProduction: "Ca 1",
                shiftManagement: "NGUYỄN VĂN A",
                reportedBy: "NGUYỄN VĂN A",
                dayReport: "2025-11-05T08:00:00+07:00",
                PlanningPaper: {
                    planningId: 101,
                    chooseMachine: "Máy 1800",
                    runningPlan: 100,
                    plannedDuration: 10,
                    Order: { isBox: false, status: "completed", totalPrice: 10_000_000 },
                },
            },
            {
                reportPaperId: 2,
                planningId: 102,
                qtyProduced: 100,
                totalPrice: 20_000_000,
                totalLength: 1000,
                durations: 20,
                averageSpeed: 50,
                shiftProduction: "Ca 1",
                shiftManagement: "NGUYỄN VĂN A",
                reportedBy: "NGUYỄN VĂN A",
                dayReport: "2025-11-12T08:00:00+07:00",
                PlanningPaper: {
                    planningId: 102,
                    chooseMachine: "Máy 1900",
                    runningPlan: 100,
                    plannedDuration: 20,
                    Order: { isBox: false, status: "completed", totalPrice: 20_000_000 },
                },
            },
        ];
        globals_1.jest
            .mocked(productionReportRepository_1.productionReportRepository.getProductionReportPapers)
            .mockResolvedValueOnce(fullMonthReports);
        globals_1.jest.mocked(productionReportRepository_1.productionReportRepository.getPaperRequirementsByPlanningIds).mockResolvedValueOnce([
            { planningId: 101, totalRequiredQty: 10000 }, // 10 tấn (25%)
            { planningId: 102, totalRequiredQty: 30000 }, // 30 tấn (75%)
        ]);
        globals_1.jest.mocked(productionReportRepository_1.productionReportRepository.getScrapReportsByDateRange).mockResolvedValueOnce([
            {
                machine: "Máy 1800",
                reportedBy: "NGUYỄN VĂN A",
                totalQtyScrap: 100,
                dayCompleted: "2025-11-05T10:00:00+07:00",
            },
        ]);
        // Tổng phế pallet đã phân bổ trong tháng 11 = 80 + 120 = 200kg
        globals_1.jest
            .mocked(productionReportRepository_1.productionReportRepository.getAllocatedPalletScrapReportsByDateRange)
            .mockResolvedValueOnce([
            { palletScrapId: 1, qtyPalletScrap: "80.00", dayCompleted: "2025-11-10" },
            { palletScrapId: 2, qtyPalletScrap: "120.00", dayCompleted: "2025-11-28" },
        ]);
        globals_1.jest.mocked(productionReportRepository_1.productionReportRepository.getQcErrorsByPlanningIds).mockResolvedValueOnce([]);
        globals_1.jest
            .mocked(productionReportRepository_1.productionReportRepository.getMachinePlannedDurations)
            .mockResolvedValueOnce([{ chooseMachine: "Máy 1800", plannedDuration: 10 }]);
        const fullMonthRes = await productionReportService_1.productionReportService.getReportProduction({
            startDate: "2025-11-01",
            endDate: "2025-11-30",
        });
        // Trọn tháng -> không query lại reportPapers lần 2
        (0, globals_1.expect)(productionReportRepository_1.productionReportRepository.getProductionReportPapers).toHaveBeenCalledTimes(1);
        (0, globals_1.expect)(fullMonthRes.data.machines).toEqual(globals_1.expect.arrayContaining([
            globals_1.expect.objectContaining({
                dimensionKey: "Máy 1800",
                totalScrapKg: 100,
                palletScrapKg: 50, // 200 * 10,000 / 40,000
                scrapRate: 1.5,
            }),
            globals_1.expect.objectContaining({
                dimensionKey: "Máy 1900",
                totalScrapKg: 0,
                palletScrapKg: 150, // 200 * 30,000 / 40,000
                scrapRate: 0.5,
            }),
        ]));
        (0, globals_1.expect)(fullMonthRes.data.workers[0].palletScrapKg).toBeUndefined();
        // Tháng 2025-11 đã đóng -> TTL 7 ngày
        (0, globals_1.expect)(redis_connect_1.safeRedis.set).toHaveBeenLastCalledWith(globals_1.expect.any(String), globals_1.expect.any(String), "EX", 7 * 24 * 60 * 60);
        // 2B. getReportProduction 1 ngày lẻ trong tháng hiện tại chưa đóng: áp hệ số cả tháng & TTL 300s
        globals_1.jest.clearAllMocks();
        globals_1.jest.mocked(redis_connect_1.safeRedis.get).mockResolvedValue(null);
        const futureYear = new Date().getFullYear() + 1;
        const partialDay = `${futureYear}-05-05`;
        globals_1.jest
            .mocked(productionReportRepository_1.productionReportRepository.getProductionReportPapers)
            .mockResolvedValueOnce([
            // Lần 1: ngày lẻ 05/05 -> Máy 1800 chạy 2,000kg
            {
                reportPaperId: 10,
                planningId: 110,
                qtyProduced: 100,
                totalPrice: 2_000_000,
                totalLength: 100,
                durations: 10,
                averageSpeed: 10,
                shiftProduction: "Ca 1",
                shiftManagement: "THỢ A",
                reportedBy: "THỢ A",
                dayReport: `${partialDay}T08:00:00+07:00`,
                PlanningPaper: {
                    planningId: 110,
                    chooseMachine: "Máy 1800",
                    runningPlan: 100,
                    plannedDuration: 10,
                    Order: { isBox: false, status: "completed", totalPrice: 2_000_000 },
                },
            },
        ])
            .mockResolvedValueOnce([
            // Lần 2: tổng cả tháng 05 -> toàn xưởng chạy 20,000kg
            {
                reportPaperId: 10,
                planningId: 110,
                qtyProduced: 100,
                dayReport: `${partialDay}T08:00:00+07:00`,
                PlanningPaper: { chooseMachine: "Máy 1800", runningPlan: 100 },
            },
            {
                reportPaperId: 11,
                planningId: 111,
                qtyProduced: 100,
                dayReport: `${futureYear}-05-20T08:00:00+07:00`,
                PlanningPaper: { chooseMachine: "Máy 1900", runningPlan: 100 },
            },
        ]);
        globals_1.jest
            .mocked(productionReportRepository_1.productionReportRepository.getPaperRequirementsByPlanningIds)
            .mockResolvedValueOnce([{ planningId: 110, totalRequiredQty: 2000 }])
            .mockResolvedValueOnce([
            { planningId: 110, totalRequiredQty: 2000 },
            { planningId: 111, totalRequiredQty: 18000 },
        ]);
        globals_1.jest.mocked(productionReportRepository_1.productionReportRepository.getScrapReportsByDateRange).mockResolvedValueOnce([]);
        // Cả tháng 05 có 400kg pallet -> hệ số tháng = 400 / 20,000 = 0.02
        globals_1.jest
            .mocked(productionReportRepository_1.productionReportRepository.getAllocatedPalletScrapReportsByDateRange)
            .mockResolvedValueOnce([
            { palletScrapId: 5, qtyPalletScrap: "400.00", dayCompleted: `${futureYear}-05-28` },
        ]);
        globals_1.jest.mocked(productionReportRepository_1.productionReportRepository.getQcErrorsByPlanningIds).mockResolvedValueOnce([]);
        globals_1.jest.mocked(productionReportRepository_1.productionReportRepository.getMachinePlannedDurations).mockResolvedValueOnce([]);
        const partialDayRes = await productionReportService_1.productionReportService.getReportProduction({
            startDate: partialDay,
            endDate: partialDay,
        });
        // Ngày 05/05 Máy 1800 chạy 2,000kg * 0.02 = 40kg (không gánh cả 400kg)
        (0, globals_1.expect)(partialDayRes.data.machines[0].palletScrapKg).toBe(40);
        // Tháng chưa đóng -> TTL ngắn 300s
        (0, globals_1.expect)(redis_connect_1.safeRedis.set).toHaveBeenLastCalledWith(globals_1.expect.any(String), globals_1.expect.any(String), "EX", 300);
        // 3. getProductionMultiYearComparison khi lọc 1 máy cụ thể ("Máy 1350"): mẫu số phải là tổng giấy TOÀN XƯỞNG
        globals_1.jest.clearAllMocks();
        globals_1.jest.mocked(redis_connect_1.safeRedis.get).mockResolvedValue(null);
        const machine1350Rows = [
            {
                reportPaperId: 20,
                planningId: 201,
                qtyProduced: 100,
                totalPrice: 2_000_000,
                totalLength: 100,
                durations: 10,
                averageSpeed: 10,
                shiftProduction: "Ca 1",
                shiftManagement: "THỢ B",
                reportedBy: "THỢ B",
                dayReport: "2026-03-05T08:00:00+07:00",
                PlanningPaper: {
                    planningId: 201,
                    chooseMachine: "Máy 1350",
                    runningPlan: 100,
                    plannedDuration: 10,
                    Order: { isBox: false, status: "completed", totalPrice: 2_000_000 },
                },
            },
        ];
        const allMachinesMarchRows = [
            ...machine1350Rows,
            {
                reportPaperId: 21,
                planningId: 202,
                qtyProduced: 100,
                totalPrice: 8_000_000,
                totalLength: 400,
                durations: 20,
                averageSpeed: 20,
                shiftProduction: "Ca 1",
                shiftManagement: "THỢ C",
                reportedBy: "THỢ C",
                dayReport: "2026-03-10T08:00:00+07:00",
                PlanningPaper: {
                    planningId: 202,
                    chooseMachine: "Máy 1900",
                    runningPlan: 100,
                    plannedDuration: 20,
                    Order: { isBox: false, status: "completed", totalPrice: 8_000_000 },
                },
            },
        ];
        globals_1.jest
            .mocked(productionReportRepository_1.productionReportRepository.getProductionReportPapers)
            .mockResolvedValueOnce(machine1350Rows) // Lần 1: lọc riêng Máy 1350
            .mockResolvedValueOnce(allMachinesMarchRows) // Lần 2: lấy mẫu số toàn xưởng cho tháng 03
            .mockResolvedValueOnce(allMachinesMarchRows); // Lần 3: getProductionEntityComparison
        globals_1.jest
            .mocked(productionReportRepository_1.productionReportRepository.getPaperRequirementsByPlanningIds)
            .mockResolvedValueOnce([{ planningId: 201, totalRequiredQty: 2000 }])
            .mockResolvedValueOnce([
            { planningId: 201, totalRequiredQty: 2000 },
            { planningId: 202, totalRequiredQty: 8000 },
        ])
            .mockResolvedValueOnce([
            { planningId: 201, totalRequiredQty: 2000 },
            { planningId: 202, totalRequiredQty: 8000 },
        ]);
        globals_1.jest.mocked(productionReportRepository_1.productionReportRepository.getScrapReportsByDateRange).mockResolvedValue([]);
        globals_1.jest
            .mocked(productionReportRepository_1.productionReportRepository.getAllocatedPalletScrapReportsByDateRange)
            .mockResolvedValue([
            { palletScrapId: 9, qtyPalletScrap: "100.00", dayCompleted: "2026-03-25" },
        ]);
        globals_1.jest.mocked(productionReportRepository_1.productionReportRepository.getQcErrorsByPlanningIds).mockResolvedValue([]);
        globals_1.jest.mocked(productionReportRepository_1.productionReportRepository.getMachinePlannedDurations).mockResolvedValue([]);
        const filteredMultiYearRes = await productionReportService_1.productionReportService.getProductionMultiYearComparison({
            years: [2026],
            target: "machine",
            dimensionKey: "Máy 1350",
        });
        // Máy 1350 chạy 2,000 / 10,000 = 20% toàn xưởng -> nhận 20kg (không phải 100kg!)
        const march1350 = filteredMultiYearRes.data.data[2026][2];
        (0, globals_1.expect)(march1350.palletScrapKg).toBe(20);
        (0, globals_1.expect)(march1350.scrapRate).toBe(1); // 20 / (2 * 10) = 1%
        // 4. getProductionEntityComparison: chia đúng tỷ lệ cho từng máy (20kg & 80kg) không cần query phụ
        const entityRes = await productionReportService_1.productionReportService.getProductionEntityComparison({
            year: 2026,
            target: "machine",
        });
        const entity1350 = entityRes.data.entities.find((e) => e.dimensionKey === "Máy 1350");
        const entity1900 = entityRes.data.entities.find((e) => e.dimensionKey === "Máy 1900");
        (0, globals_1.expect)(entity1350.months[2].palletScrapKg).toBe(20);
        (0, globals_1.expect)(entity1900.months[2].palletScrapKg).toBe(80);
    });
});
(0, globals_1.describe)("syntheticReportRepository (lọc doanh số tháng theo Customer.userId)", () => {
    const range = {
        startDate: "2026-12-01 00:00:00",
        endDate: "2026-12-31 23:59:59",
    };
    (0, globals_1.beforeEach)(() => {
        globals_1.jest.clearAllMocks();
    });
    (0, globals_1.afterEach)(() => {
        globals_1.jest.restoreAllMocks();
    });
    (0, globals_1.it)("lọc theo Customer.userId (không lọc Order.userId) khi truyền userId", async () => {
        globals_1.jest.mocked(order_1.Order.findAll).mockResolvedValueOnce([]);
        const paperSpy = globals_1.jest
            .spyOn(reportPlanningPaper_1.ReportPlanningPaper, "findAll")
            .mockResolvedValueOnce([]);
        const inboundSpy = globals_1.jest
            .spyOn(inboundHistory_1.InboundHistory, "findAll")
            .mockResolvedValueOnce([]);
        const outboundSpy = globals_1.jest
            .spyOn(outboundHistory_1.OutboundHistory, "findAll")
            .mockResolvedValueOnce([]);
        const expectedCustomerInclude = [
            {
                model: customer_1.Customer,
                attributes: [],
                required: true,
                where: { userId: 7 },
            },
        ];
        await actualSyntheticReportRepository.getDailyApprovedOrders({ ...range, userId: 7 });
        const approvedOpts = globals_1.jest.mocked(order_1.Order.findAll).mock.calls[0][0];
        (0, globals_1.expect)(approvedOpts.where).not.toHaveProperty("userId");
        (0, globals_1.expect)(approvedOpts.include).toEqual(expectedCustomerInclude);
        await actualSyntheticReportRepository.getDailyPaperProduction({ ...range, userId: 7 });
        const paperOpts = paperSpy.mock.calls[0][0];
        const paperOrderInclude = paperOpts.include[0].include[0];
        (0, globals_1.expect)(paperOrderInclude.where).not.toHaveProperty("userId");
        (0, globals_1.expect)(paperOrderInclude.include).toEqual(expectedCustomerInclude);
        await actualSyntheticReportRepository.getDailyBoxProductionInbound({ ...range, userId: 7 });
        const inboundOpts = inboundSpy.mock.calls[0][0];
        const inboundOrderInclude = inboundOpts.include[0];
        (0, globals_1.expect)(inboundOrderInclude.where).not.toHaveProperty("userId");
        (0, globals_1.expect)(inboundOrderInclude.include).toEqual(expectedCustomerInclude);
        await actualSyntheticReportRepository.getDailyProductionOutbound({ ...range, userId: 7 });
        const outboundOpts = outboundSpy.mock.calls[0][0];
        (0, globals_1.expect)(outboundOpts.include).toEqual(expectedCustomerInclude);
    });
    (0, globals_1.it)("không join bảng Customer khi không truyền userId (chế độ Tất cả)", async () => {
        globals_1.jest.mocked(order_1.Order.findAll).mockResolvedValueOnce([]);
        const paperSpy = globals_1.jest
            .spyOn(reportPlanningPaper_1.ReportPlanningPaper, "findAll")
            .mockResolvedValueOnce([]);
        const inboundSpy = globals_1.jest
            .spyOn(inboundHistory_1.InboundHistory, "findAll")
            .mockResolvedValueOnce([]);
        const outboundSpy = globals_1.jest
            .spyOn(outboundHistory_1.OutboundHistory, "findAll")
            .mockResolvedValueOnce([]);
        await actualSyntheticReportRepository.getDailyApprovedOrders(range);
        const approvedOpts = globals_1.jest.mocked(order_1.Order.findAll).mock.calls[0][0];
        (0, globals_1.expect)(approvedOpts.where).not.toHaveProperty("userId");
        (0, globals_1.expect)(approvedOpts.include).toBeUndefined();
        await actualSyntheticReportRepository.getDailyPaperProduction(range);
        const paperOpts = paperSpy.mock.calls[0][0];
        const paperOrderInclude = paperOpts.include[0].include[0];
        (0, globals_1.expect)(paperOrderInclude.where).not.toHaveProperty("userId");
        (0, globals_1.expect)(paperOrderInclude.include).toBeUndefined();
        await actualSyntheticReportRepository.getDailyBoxProductionInbound(range);
        const inboundOpts = inboundSpy.mock.calls[0][0];
        const inboundOrderInclude = inboundOpts.include[0];
        (0, globals_1.expect)(inboundOrderInclude.where).not.toHaveProperty("userId");
        (0, globals_1.expect)(inboundOrderInclude.include).toBeUndefined();
        await actualSyntheticReportRepository.getDailyProductionOutbound(range);
        const outboundOpts = outboundSpy.mock.calls[0][0];
        (0, globals_1.expect)(outboundOpts.include).toBeUndefined();
    });
});
//# sourceMappingURL=synthetic.test.js.map