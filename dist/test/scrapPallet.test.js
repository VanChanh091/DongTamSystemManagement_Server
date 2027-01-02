"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const globals_1 = require("@jest/globals");
const cacheManager_1 = require("../utils/helper/cache/cacheManager");
const productionReportRepository_1 = require("../repository/synthetic/productionReportRepository");
const scrapPalletRepository_1 = require("../repository/production/scrapPalletRepository");
const productionPaperUsageHelper_1 = require("../utils/helper/modelHelper/synthetic/productionPaperUsageHelper");
const scrapPalletService_1 = require("../service/manufacture/scrapPalletService");
const scrapReport_1 = require("../models/scrap/scrapReport");
const scrapPalletReport_1 = require("../models/scrap/scrapPalletReport");
const badgeController_1 = require("../controller/badge/badgeController");
const scrapPalletController_1 = require("../controller/user/scrap/scrapPalletController");
globals_1.jest.mock("../assets/configs/connect/database.connect", () => ({
    sequelize: { transaction: globals_1.jest.fn() },
}));
globals_1.jest.mock("../assets/configs/connect/redis.connect", () => ({
    __esModule: true,
    default: {},
    safeRedis: { get: globals_1.jest.fn(), set: globals_1.jest.fn(), del: globals_1.jest.fn() },
}));
globals_1.jest.mock("../utils/helper/transactionHelper", () => ({
    runInTransaction: globals_1.jest.fn(async (cb) => cb({ LOCK: { UPDATE: "UPDATE" } })),
}));
globals_1.jest.mock("../utils/helper/cache/cacheManager", () => ({
    CacheManager: {
        clearByPrefix: globals_1.jest.fn(async () => undefined),
        clear: globals_1.jest.fn(),
        check: globals_1.jest.fn(),
    },
}));
globals_1.jest.mock("../repository/synthetic/productionReportRepository", () => ({
    productionReportRepository: {
        getProductionReportPapers: globals_1.jest.fn(),
        getPaperRequirementsByPlanningIds: globals_1.jest.fn(),
    },
}));
globals_1.jest.mock("../repository/production/scrapPalletRepository", () => ({
    scrapPalletRepository: {
        findAndCountReports: globals_1.jest.fn(),
        findById: globals_1.jest.fn(),
        createReport: globals_1.jest.fn(),
        updateReport: globals_1.jest.fn(),
        deleteReport: globals_1.jest.fn(),
    },
}));
globals_1.jest.mock("../models/scrap/scrapReport", () => ({
    ScrapReport: { count: globals_1.jest.fn() },
}));
globals_1.jest.mock("../models/scrap/scrapPalletReport", () => ({
    ScrapPalletReport: { count: globals_1.jest.fn() },
}));
globals_1.jest.mock("../models/order/order", () => ({ Order: {} }));
globals_1.jest.mock("../models/delivery/deliveryItem", () => ({ DeliveryItem: {} }));
globals_1.jest.mock("../models/planning/planningPaper", () => ({ PlanningPaper: {} }));
globals_1.jest.mock("../models/delivery/deliveryRequest", () => ({ DeliveryRequest: {} }));
globals_1.jest.mock("../models/debt/debtDeductionRequest", () => ({ DebtDeductionRequest: {} }));
globals_1.jest.mock("../models/debt/customerCreditRequest", () => ({ CustomerCreditRequest: {} }));
globals_1.jest.mock("../repository/warehouse/warehouseRepository", () => ({
    warehouseRepository: {
        countPaperWaitingChecked: globals_1.jest.fn(),
        countBoxWaitingChecked: globals_1.jest.fn(),
    },
}));
(0, globals_1.describe)("productionPaperUsageHelper (monthly pallet scrap allocation)", () => {
    (0, globals_1.beforeEach)(() => {
        globals_1.jest.clearAllMocks();
    });
    (0, globals_1.it)("calculateMonthlyPalletRate chia chính xác và chặn chia 0 / số âm / NaN", () => {
        (0, globals_1.expect)((0, productionPaperUsageHelper_1.calculateMonthlyPalletRate)({ totalPalletScrapKg: 200, totalPaperUsedKg: 4000 })).toBe(0.05);
        (0, globals_1.expect)((0, productionPaperUsageHelper_1.calculateMonthlyPalletRate)({ totalPalletScrapKg: 200, totalPaperUsedKg: 0 })).toBe(0);
        (0, globals_1.expect)((0, productionPaperUsageHelper_1.calculateMonthlyPalletRate)({ totalPalletScrapKg: 0, totalPaperUsedKg: 4000 })).toBe(0);
        (0, globals_1.expect)((0, productionPaperUsageHelper_1.calculateMonthlyPalletRate)({ totalPalletScrapKg: -10, totalPaperUsedKg: 4000 })).toBe(0);
        (0, globals_1.expect)((0, productionPaperUsageHelper_1.calculateMonthlyPalletRate)({ totalPalletScrapKg: Number.NaN, totalPaperUsedKg: 4000 })).toBe(0);
    });
    (0, globals_1.it)("getShiftYearMonth & extractYearMonthFromDateOnly & getCalendarMonthDateRange xử lý chuẩn biên ca 06:00", () => {
        (0, globals_1.expect)((0, productionPaperUsageHelper_1.getShiftYearMonth)("2026-06-01T05:59:59+07:00")).toBe("2026-05");
        (0, globals_1.expect)((0, productionPaperUsageHelper_1.getShiftYearMonth)("2026-06-01T06:00:00+07:00")).toBe("2026-06");
        (0, globals_1.expect)((0, productionPaperUsageHelper_1.getShiftYearMonth)("2027-01-01T05:59:59+07:00")).toBe("2026-12");
        (0, globals_1.expect)((0, productionPaperUsageHelper_1.extractYearMonthFromDateOnly)("2026-05-31")).toBe("2026-05");
        (0, globals_1.expect)((0, productionPaperUsageHelper_1.extractYearMonthFromDateOnly)(null)).toBeNull();
        (0, globals_1.expect)((0, productionPaperUsageHelper_1.getCalendarMonthDateRange)("2026-02")).toEqual({
            startDate: "2026-02-01",
            endDate: "2026-02-28",
        });
    });
    (0, globals_1.it)("calculateMachinesPalletScrapByMonth cân bằng làm tròn trọn tháng (100kg / 3 máy = 33.34 + 33.33 + 33.33)", () => {
        const machineMonthlyPaperKg = new Map([
            ["Máy 1350", new Map([["2026-05", 1000]])],
            ["Máy 1800", new Map([["2026-05", 1000]])],
            ["Máy 1900", new Map([["2026-05", 1000]])],
        ]);
        const monthlyTotalPaperKg = new Map([["2026-05", 3000]]);
        const monthlyTotalPalletScrapKg = new Map([["2026-05", 100]]);
        const allocated = (0, productionPaperUsageHelper_1.calculateMachinesPalletScrapByMonth)({
            machineMonthlyPaperKg,
            monthlyTotalPaperKg,
            monthlyTotalPalletScrapKg,
            reconcileFullRange: true,
        });
        (0, globals_1.expect)(allocated.get("Máy 1350")).toBe(33.34);
        (0, globals_1.expect)(allocated.get("Máy 1800")).toBe(33.33);
        (0, globals_1.expect)(allocated.get("Máy 1900")).toBe(33.33);
    });
    (0, globals_1.it)("calculateMachinesPalletScrapByMonth xử lý khoảng ngày lẻ (không ép tổng) và khoảng vắt qua 2 tháng", () => {
        const machineMonthlyPaperKg = new Map([
            [
                "Máy 1350",
                new Map([
                    ["2026-05", 1000],
                    ["2026-06", 2000],
                ]),
            ],
            ["Máy 1800", new Map([["2026-05", 500]])],
        ]);
        // Toàn xưởng tháng 5: 10,000 kg (pallet 200 kg -> 0.02); tháng 6: 20,000 kg (pallet 200 kg -> 0.01)
        const monthlyTotalPaperKg = new Map([
            ["2026-05", 10000],
            ["2026-06", 20000],
        ]);
        const monthlyTotalPalletScrapKg = new Map([
            ["2026-05", 200],
            ["2026-06", 200],
        ]);
        const allocated = (0, productionPaperUsageHelper_1.calculateMachinesPalletScrapByMonth)({
            machineMonthlyPaperKg,
            monthlyTotalPaperKg,
            monthlyTotalPalletScrapKg,
            reconcileFullRange: false,
        });
        // Máy 1350: 1000*0.02 + 2000*0.01 = 40; Máy 1800: 500*0.02 = 10
        (0, globals_1.expect)(allocated.get("Máy 1350")).toBe(40);
        (0, globals_1.expect)(allocated.get("Máy 1800")).toBe(10);
    });
    (0, globals_1.it)("calculateMachinesPalletScrapByMonth an toàn khi tháng không có pallet hoặc tổng giấy = 0", () => {
        const machineMonthlyPaperKg = new Map([
            ["Máy 1350", new Map([["2026-05", 1000]])],
        ]);
        const noPallet = (0, productionPaperUsageHelper_1.calculateMachinesPalletScrapByMonth)({
            machineMonthlyPaperKg,
            monthlyTotalPaperKg: new Map([["2026-05", 1000]]),
            monthlyTotalPalletScrapKg: new Map(),
            reconcileFullRange: true,
        });
        (0, globals_1.expect)(noPallet.get("Máy 1350")).toBe(0);
        const zeroPaper = (0, productionPaperUsageHelper_1.calculateMachinesPalletScrapByMonth)({
            machineMonthlyPaperKg,
            monthlyTotalPaperKg: new Map([["2026-05", 0]]),
            monthlyTotalPalletScrapKg: new Map([["2026-05", 150]]),
            reconcileFullRange: true,
        });
        (0, globals_1.expect)(zeroPaper.get("Máy 1350")).toBe(0);
    });
    (0, globals_1.it)("getMonthlyTotalPaperUsedKg gom giấy sử dụng toàn xưởng pro-rata theo tháng ca sản xuất", async () => {
        globals_1.jest.mocked(productionReportRepository_1.productionReportRepository.getProductionReportPapers).mockResolvedValueOnce([
            {
                reportPaperId: 1,
                planningId: 10,
                qtyProduced: 50,
                dayReport: "2026-05-15T10:00:00+07:00",
                PlanningPaper: { chooseMachine: "Máy 1800", runningPlan: 100 },
            },
            {
                reportPaperId: 2,
                planningId: 20,
                qtyProduced: 100,
                // 05:30 ngày 01/06 vẫn thuộc ca tháng 05
                dayReport: "2026-06-01T05:30:00+07:00",
                PlanningPaper: { chooseMachine: "Máy 1350", runningPlan: 100 },
            },
            {
                reportPaperId: 3,
                planningId: 30,
                qtyProduced: 100,
                dayReport: "2026-06-01T06:30:00+07:00",
                PlanningPaper: { chooseMachine: "Máy 1350", runningPlan: 100 },
            },
        ]);
        globals_1.jest.mocked(productionReportRepository_1.productionReportRepository.getPaperRequirementsByPlanningIds).mockResolvedValueOnce([
            { planningId: 10, totalRequiredQty: "1000" },
            { planningId: 20, totalRequiredQty: "2000" },
            { planningId: 30, totalRequiredQty: "1500" },
        ]);
        const res = await (0, productionPaperUsageHelper_1.getMonthlyTotalPaperUsedKg)({
            startYearMonth: "2026-05",
            endYearMonth: "2026-06",
        });
        (0, globals_1.expect)(res.get("2026-05")).toBe(2500); // 500 + 2000
        (0, globals_1.expect)(res.get("2026-06")).toBe(1500);
    });
});
(0, globals_1.describe)("scrapPalletService (CRUD, duyệt QC phân bổ & xóa cache)", () => {
    (0, globals_1.beforeEach)(() => {
        globals_1.jest.clearAllMocks();
    });
    (0, globals_1.it)("create validate ngày/khối lượng > 0 và tự gán reportedBy từ tài khoản đăng nhập", async () => {
        await (0, globals_1.expect)(scrapPalletService_1.scrapPalletService.create({
            dayCompleted: "2026/12/01",
            qtyPalletScrap: 50,
            actorName: "Nguyễn Văn A",
        })).rejects.toMatchObject({ statusCode: 400, errorCode: "INVALID_DAY_COMPLETED" });
        await (0, globals_1.expect)(scrapPalletService_1.scrapPalletService.create({
            dayCompleted: "2026-12-01",
            qtyPalletScrap: 0,
            actorName: "Nguyễn Văn A",
        })).rejects.toMatchObject({ statusCode: 400, errorCode: "INVALID_QTY_PALLET_SCRAP" });
        globals_1.jest.mocked(scrapPalletRepository_1.scrapPalletRepository.createReport).mockResolvedValueOnce({
            palletScrapId: 1,
            dayCompleted: "2026-12-01",
            qtyPalletScrap: 120.5,
            status: "pending",
            reportedBy: "Nguyễn Văn A",
        });
        const created = await scrapPalletService_1.scrapPalletService.create({
            dayCompleted: "2026-12-01",
            qtyPalletScrap: 120.5,
            note: "  Cân cuối ngày  ",
            actorName: "Nguyễn Văn A",
        });
        (0, globals_1.expect)(scrapPalletRepository_1.scrapPalletRepository.createReport).toHaveBeenCalledWith(globals_1.expect.objectContaining({
            dayCompleted: "2026-12-01",
            qtyPalletScrap: 120.5,
            status: "pending",
            reportedBy: "Nguyễn Văn A",
            note: "Cân cuối ngày",
        }), globals_1.expect.anything());
        (0, globals_1.expect)(created.data.status).toBe("pending");
    });
    (0, globals_1.it)("update reset phiếu rejected về pending + xóa rejectReason và chặn sửa phiếu allocated", async () => {
        const rejectedReport = { palletScrapId: 2, status: "rejected", rejectReason: "Sai số cân" };
        globals_1.jest.mocked(scrapPalletRepository_1.scrapPalletRepository.findById).mockResolvedValueOnce(rejectedReport);
        globals_1.jest.mocked(scrapPalletRepository_1.scrapPalletRepository.updateReport).mockResolvedValueOnce({
            ...rejectedReport,
            status: "pending",
            rejectReason: null,
        });
        await scrapPalletService_1.scrapPalletService.update({
            palletScrapId: 2,
            dayCompleted: "2026-12-01",
            qtyPalletScrap: 80,
        });
        (0, globals_1.expect)(scrapPalletRepository_1.scrapPalletRepository.updateReport).toHaveBeenCalledWith(rejectedReport, globals_1.expect.objectContaining({
            status: "pending",
            rejectReason: null,
            qtyPalletScrap: 80,
        }), globals_1.expect.anything());
        globals_1.jest
            .mocked(scrapPalletRepository_1.scrapPalletRepository.findById)
            .mockResolvedValueOnce({ palletScrapId: 3, status: "allocated" });
        await (0, globals_1.expect)(scrapPalletService_1.scrapPalletService.update({
            palletScrapId: 3,
            dayCompleted: "2026-12-01",
            qtyPalletScrap: 80,
        })).rejects.toMatchObject({ statusCode: 400, errorCode: "INVALID_PALLET_SCRAP_STATUS" });
    });
    (0, globals_1.it)("delete chỉ cho phép xóa khi pending/rejected và CHẶN xóa khi allocated", async () => {
        const pendingReport = { palletScrapId: 10, status: "pending" };
        globals_1.jest.mocked(scrapPalletRepository_1.scrapPalletRepository.findById).mockResolvedValueOnce(pendingReport);
        await scrapPalletService_1.scrapPalletService.delete({ palletScrapId: 10 });
        (0, globals_1.expect)(scrapPalletRepository_1.scrapPalletRepository.deleteReport).toHaveBeenCalledWith(pendingReport, globals_1.expect.anything());
        globals_1.jest
            .mocked(scrapPalletRepository_1.scrapPalletRepository.findById)
            .mockResolvedValueOnce({ palletScrapId: 12, status: "allocated" });
        await (0, globals_1.expect)(scrapPalletService_1.scrapPalletService.delete({ palletScrapId: 12 })).rejects.toMatchObject({
            statusCode: 400,
            errorCode: "INVALID_PALLET_SCRAP_STATUS",
        });
    });
    (0, globals_1.it)("reject bắt buộc nhập rejectReason; allocate duyệt pending -> allocated kể cả khi ngày không có sản lượng giấy và chặn allocated/rejected", async () => {
        await (0, globals_1.expect)(scrapPalletService_1.scrapPalletService.reject({ palletScrapId: 5, rejectReason: "   " })).rejects.toMatchObject({ statusCode: 400, errorCode: "MISSING_REJECT_REASON" });
        // Chặn rejected
        globals_1.jest
            .mocked(scrapPalletRepository_1.scrapPalletRepository.findById)
            .mockResolvedValueOnce({ palletScrapId: 6, status: "rejected" });
        await (0, globals_1.expect)(scrapPalletService_1.scrapPalletService.allocate({ palletScrapId: 6, actorName: "QC 1" })).rejects.toMatchObject({ statusCode: 400, errorCode: "INVALID_PALLET_SCRAP_STATUS" });
        // Chặn phiếu đã allocated
        globals_1.jest
            .mocked(scrapPalletRepository_1.scrapPalletRepository.findById)
            .mockResolvedValueOnce({ palletScrapId: 7, status: "allocated" });
        await (0, globals_1.expect)(scrapPalletService_1.scrapPalletService.allocate({ palletScrapId: 7, actorName: "QC 1" })).rejects.toMatchObject({ statusCode: 400, errorCode: "INVALID_PALLET_SCRAP_STATUS" });
        (0, globals_1.expect)(cacheManager_1.CacheManager.clearByPrefix).not.toHaveBeenCalled();
        // Duyệt thành công từ pending mà KHÔNG cần query sản lượng giấy trong ngày
        const pendingReport = {
            palletScrapId: 8,
            dayCompleted: "2026-12-10",
            qtyPalletScrap: 100,
            status: "pending",
        };
        globals_1.jest.mocked(scrapPalletRepository_1.scrapPalletRepository.findById).mockResolvedValueOnce(pendingReport);
        globals_1.jest.mocked(scrapPalletRepository_1.scrapPalletRepository.updateReport).mockResolvedValueOnce({
            ...pendingReport,
            status: "allocated",
            allocatedBy: "QC 1",
        });
        const res = await scrapPalletService_1.scrapPalletService.allocate({ palletScrapId: 8, actorName: "QC 1" });
        (0, globals_1.expect)(scrapPalletRepository_1.scrapPalletRepository.findById).toHaveBeenLastCalledWith(8, globals_1.expect.objectContaining({ lock: "UPDATE" }));
        (0, globals_1.expect)(productionReportRepository_1.productionReportRepository.getProductionReportPapers).not.toHaveBeenCalled();
        (0, globals_1.expect)(res.data.status).toBe("allocated");
        (0, globals_1.expect)(cacheManager_1.CacheManager.clearByPrefix).toHaveBeenCalledWith("report:v2:production:");
        (0, globals_1.expect)(cacheManager_1.CacheManager.clearByPrefix).toHaveBeenCalledWith("report:v3:prod_compare:2026:machine:");
        (0, globals_1.expect)(cacheManager_1.CacheManager.clearByPrefix).toHaveBeenCalledWith("report:pe:2026:machine");
    });
    (0, globals_1.it)("invalidateProductionReportCache xóa đúng 3 prefix cho năm tương ứng", async () => {
        await (0, scrapPalletService_1.invalidateProductionReportCache)("2025-08-20");
        (0, globals_1.expect)(cacheManager_1.CacheManager.clearByPrefix).toHaveBeenCalledTimes(3);
        (0, globals_1.expect)(cacheManager_1.CacheManager.clearByPrefix).toHaveBeenCalledWith("report:v2:production:");
        (0, globals_1.expect)(cacheManager_1.CacheManager.clearByPrefix).toHaveBeenCalledWith("report:v3:prod_compare:2025:machine:");
        (0, globals_1.expect)(cacheManager_1.CacheManager.clearByPrefix).toHaveBeenCalledWith("report:pe:2025:machine");
    });
    (0, globals_1.it)("badgeController.countScrapPending cộng dồn phiếu theo ca + phiếu pallet pending và countWaitingCheck chặn type=scrap", async () => {
        globals_1.jest.mocked(scrapReport_1.ScrapReport.count).mockResolvedValueOnce(4);
        globals_1.jest.mocked(scrapPalletReport_1.ScrapPalletReport.count).mockResolvedValueOnce(2);
        const json = globals_1.jest.fn();
        const status = globals_1.jest.fn(() => ({ json }));
        await (0, badgeController_1.countScrapPending)({}, { status }, globals_1.jest.fn());
        (0, globals_1.expect)(scrapReport_1.ScrapReport.count).toHaveBeenLastCalledWith({ where: { status: "pending" } });
        (0, globals_1.expect)(scrapPalletReport_1.ScrapPalletReport.count).toHaveBeenLastCalledWith({ where: { status: "pending" } });
        (0, globals_1.expect)(status).toHaveBeenCalledWith(200);
        (0, globals_1.expect)(json).toHaveBeenCalledWith(globals_1.expect.objectContaining({ data: 6 }));
        const next = globals_1.jest.fn();
        await (0, badgeController_1.countWaitingCheck)({ query: { type: "scrap" } }, { status }, next);
        (0, globals_1.expect)(next).toHaveBeenCalledWith(globals_1.expect.objectContaining({ statusCode: 400 }));
    });
    (0, globals_1.it)("badgeController.countScrapRejected cộng dồn phiếu theo ca + phiếu pallet bị rejected", async () => {
        globals_1.jest.mocked(scrapReport_1.ScrapReport.count).mockResolvedValueOnce(3);
        globals_1.jest.mocked(scrapPalletReport_1.ScrapPalletReport.count).mockResolvedValueOnce(2);
        const json = globals_1.jest.fn();
        const status = globals_1.jest.fn(() => ({ json }));
        await (0, badgeController_1.countScrapRejected)({}, { status }, globals_1.jest.fn());
        (0, globals_1.expect)(scrapReport_1.ScrapReport.count).toHaveBeenLastCalledWith({ where: { status: "rejected" } });
        (0, globals_1.expect)(scrapPalletReport_1.ScrapPalletReport.count).toHaveBeenLastCalledWith({ where: { status: "rejected" } });
        (0, globals_1.expect)(status).toHaveBeenCalledWith(200);
        (0, globals_1.expect)(json).toHaveBeenCalledWith(globals_1.expect.objectContaining({ data: 5 }));
    });
    (0, globals_1.it)("list hỗ trợ lọc nhiều trạng thái (pending,rejected) và chặn status lỗi trong chuỗi", async () => {
        globals_1.jest.mocked(scrapPalletRepository_1.scrapPalletRepository.findAndCountReports).mockResolvedValueOnce({
            rows: [],
            count: 0,
        });
        await scrapPalletService_1.scrapPalletService.list({ status: "pending, rejected", page: 1, pageSize: 35 });
        (0, globals_1.expect)(scrapPalletRepository_1.scrapPalletRepository.findAndCountReports).toHaveBeenCalledWith(globals_1.expect.objectContaining({ status: ["pending", "rejected"] }));
        await (0, globals_1.expect)(scrapPalletService_1.scrapPalletService.list({ status: "pending,bad_status", page: 1, pageSize: 35 })).rejects.toMatchObject({ statusCode: 400, errorCode: "INVALID_PALLET_SCRAP_STATUS" });
    });
    (0, globals_1.it)("allocateScrapPalletReport đọc palletScrapId từ req.query (không đọc req.body)", async () => {
        const spy = globals_1.jest.spyOn(scrapPalletService_1.scrapPalletService, "allocate").mockResolvedValueOnce({
            message: "Phân bổ phế liệu pallet thành công",
            data: { palletScrapId: 42, status: "allocated" },
        });
        const json = globals_1.jest.fn();
        const status = globals_1.jest.fn(() => ({ json }));
        await (0, scrapPalletController_1.allocateScrapPalletReport)({
            query: { palletScrapId: "42" },
            body: { palletScrapId: 999 },
            user: { fullName: "Quản Lý SX" },
        }, { status }, globals_1.jest.fn());
        (0, globals_1.expect)(spy).toHaveBeenCalledWith({ palletScrapId: 42, actorName: "Quản Lý SX" });
        (0, globals_1.expect)(status).toHaveBeenCalledWith(200);
        spy.mockRestore();
    });
});
//# sourceMappingURL=scrapPallet.test.js.map