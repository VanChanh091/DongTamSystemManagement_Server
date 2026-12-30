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
        replaceAllocations: globals_1.jest.fn(),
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
(0, globals_1.describe)("productionPaperUsageHelper & calculatePalletScrapAllocation", () => {
    (0, globals_1.beforeEach)(() => {
        globals_1.jest.clearAllMocks();
    });
    (0, globals_1.it)("chia tỷ lệ chính xác theo sản lượng giấy sử dụng của từng máy", () => {
        const result = (0, productionPaperUsageHelper_1.calculatePalletScrapAllocation)({
            qtyPalletScrap: 200,
            machineUsages: [
                { machine: "Máy 1350", paperUsedKg: 1000 },
                { machine: "Máy 1800", paperUsedKg: 3000 },
            ],
        });
        (0, globals_1.expect)(result.totalPaperUsedKg).toBe(4000);
        (0, globals_1.expect)(result.totalAllocatedScrapKg).toBe(200);
        (0, globals_1.expect)(result.totalAllocationRatio).toBe(100);
        (0, globals_1.expect)(result.allocations).toEqual([
            { machine: "Máy 1350", paperUsedKg: 1000, allocationRatio: 25, allocatedScrapKg: 50 },
            { machine: "Máy 1800", paperUsedKg: 3000, allocationRatio: 75, allocatedScrapKg: 150 },
        ]);
    });
    (0, globals_1.it)("cân bằng làm tròn (reconcileRoundedTotal): 100kg chia 3 máy bằng nhau khớp đúng 100.00kg & 100.00%", () => {
        const result = (0, productionPaperUsageHelper_1.calculatePalletScrapAllocation)({
            qtyPalletScrap: 100,
            machineUsages: [
                { machine: "Máy 1350", paperUsedKg: 1000 },
                { machine: "Máy 1800", paperUsedKg: 1000 },
                { machine: "Máy 1900", paperUsedKg: 1000 },
            ],
        });
        (0, globals_1.expect)(result.totalAllocatedScrapKg).toBe(100);
        (0, globals_1.expect)(result.totalAllocationRatio).toBe(100);
        (0, globals_1.expect)(result.allocations.map((a) => a.allocatedScrapKg)).toEqual([33.34, 33.33, 33.33]);
        (0, globals_1.expect)(result.allocations.map((a) => a.allocationRatio)).toEqual([33.34, 33.33, 33.33]);
    });
    (0, globals_1.it)("xử lý edge case totalPaperUsedKg = 0 hoặc danh sách rỗng không phát sinh NaN/Infinity", () => {
        const empty = (0, productionPaperUsageHelper_1.calculatePalletScrapAllocation)({
            qtyPalletScrap: 150,
            machineUsages: [],
        });
        (0, globals_1.expect)(empty).toEqual({
            allocations: [],
            totalPaperUsedKg: 0,
            totalAllocationRatio: 0,
            totalAllocatedScrapKg: 0,
        });
        const zeroUsage = (0, productionPaperUsageHelper_1.calculatePalletScrapAllocation)({
            qtyPalletScrap: 150,
            machineUsages: [{ machine: "Máy 1350", paperUsedKg: 0 }],
        });
        (0, globals_1.expect)(zeroUsage.allocations).toEqual([]);
        (0, globals_1.expect)(zeroUsage.totalAllocatedScrapKg).toBe(0);
    });
    (0, globals_1.it)("getMachinePaperUsageByDay tính giấy sử dụng pro-rata và loại bỏ máy có sản lượng 0", async () => {
        globals_1.jest.mocked(productionReportRepository_1.productionReportRepository.getProductionReportPapers).mockResolvedValueOnce([
            {
                reportPaperId: 1,
                planningId: 10,
                qtyProduced: 50,
                PlanningPaper: { chooseMachine: "Máy 1800", runningPlan: 100 },
            },
            {
                reportPaperId: 2,
                planningId: 20,
                qtyProduced: 100,
                PlanningPaper: { chooseMachine: "Máy 1350", runningPlan: 100 },
            },
            {
                reportPaperId: 3,
                planningId: 30,
                qtyProduced: 0,
                PlanningPaper: { chooseMachine: "Máy 2 Lớp", runningPlan: 100 },
            },
        ]);
        globals_1.jest.mocked(productionReportRepository_1.productionReportRepository.getPaperRequirementsByPlanningIds).mockResolvedValueOnce([
            { planningId: 10, totalRequiredQty: "1000" },
            { planningId: 20, totalRequiredQty: "2000" },
            { planningId: 30, totalRequiredQty: "500" },
        ]);
        const res = await (0, productionPaperUsageHelper_1.getMachinePaperUsageByDay)("2026-12-01");
        (0, globals_1.expect)(res.totalPaperUsedKg).toBe(2500);
        (0, globals_1.expect)(res.machines).toEqual([
            { machine: "Máy 1350", paperUsedKg: 2000 },
            { machine: "Máy 1800", paperUsedKg: 500 },
        ]);
    });
});
(0, globals_1.describe)("scrapPalletService (CRUD, duyệt QC, phân bổ/re-allocate & cache)", () => {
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
    (0, globals_1.it)("update reset phiếu rejected về pending + xóa rejectReason và chặn sửa phiếu confirmed/allocated", async () => {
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
            .mockResolvedValueOnce({ palletScrapId: 3, status: "confirmed" });
        await (0, globals_1.expect)(scrapPalletService_1.scrapPalletService.update({
            palletScrapId: 3,
            dayCompleted: "2026-12-01",
            qtyPalletScrap: 80,
        })).rejects.toMatchObject({ statusCode: 400, errorCode: "INVALID_PALLET_SCRAP_STATUS" });
    });
    (0, globals_1.it)("delete chỉ cho phép xóa khi pending/rejected và CHẶN xóa khi confirmed/allocated", async () => {
        const pendingReport = { palletScrapId: 10, status: "pending" };
        globals_1.jest.mocked(scrapPalletRepository_1.scrapPalletRepository.findById).mockResolvedValueOnce(pendingReport);
        await scrapPalletService_1.scrapPalletService.delete({ palletScrapId: 10 });
        (0, globals_1.expect)(scrapPalletRepository_1.scrapPalletRepository.deleteReport).toHaveBeenCalledWith(pendingReport, globals_1.expect.anything());
        globals_1.jest
            .mocked(scrapPalletRepository_1.scrapPalletRepository.findById)
            .mockResolvedValueOnce({ palletScrapId: 11, status: "confirmed" });
        await (0, globals_1.expect)(scrapPalletService_1.scrapPalletService.delete({ palletScrapId: 11 })).rejects.toMatchObject({
            statusCode: 400,
            errorCode: "INVALID_PALLET_SCRAP_STATUS",
        });
        globals_1.jest
            .mocked(scrapPalletRepository_1.scrapPalletRepository.findById)
            .mockResolvedValueOnce({ palletScrapId: 12, status: "allocated" });
        await (0, globals_1.expect)(scrapPalletService_1.scrapPalletService.delete({ palletScrapId: 12 })).rejects.toMatchObject({
            statusCode: 400,
            errorCode: "INVALID_PALLET_SCRAP_STATUS",
        });
    });
    (0, globals_1.it)("reject bắt buộc nhập rejectReason và allocate trực tiếp từ pending thành công, chặn rejected", async () => {
        await (0, globals_1.expect)(scrapPalletService_1.scrapPalletService.reject({ palletScrapId: 5, rejectReason: "   " })).rejects.toMatchObject({ statusCode: 400, errorCode: "MISSING_REJECT_REASON" });
        globals_1.jest
            .mocked(scrapPalletRepository_1.scrapPalletRepository.findById)
            .mockResolvedValueOnce({ palletScrapId: 6, status: "rejected" });
        await (0, globals_1.expect)(scrapPalletService_1.scrapPalletService.allocate({ palletScrapId: 6, actorName: "QC 1" })).rejects.toMatchObject({ statusCode: 400, errorCode: "INVALID_PALLET_SCRAP_STATUS" });
        const pendingReport = {
            palletScrapId: 8,
            dayCompleted: "2026-12-10",
            qtyPalletScrap: 100,
            status: "pending",
        };
        globals_1.jest.mocked(scrapPalletRepository_1.scrapPalletRepository.findById).mockResolvedValueOnce(pendingReport);
        globals_1.jest.mocked(productionReportRepository_1.productionReportRepository.getProductionReportPapers).mockResolvedValueOnce([
            {
                reportPaperId: 1,
                planningId: 1,
                qtyProduced: 100,
                PlanningPaper: { chooseMachine: "Máy 1800", runningPlan: 100 },
            },
        ]);
        globals_1.jest
            .mocked(productionReportRepository_1.productionReportRepository.getPaperRequirementsByPlanningIds)
            .mockResolvedValueOnce([{ planningId: 1, totalRequiredQty: 1000 }]);
        globals_1.jest
            .mocked(scrapPalletRepository_1.scrapPalletRepository.replaceAllocations)
            .mockImplementation(async (_id, rows) => rows);
        globals_1.jest
            .mocked(scrapPalletRepository_1.scrapPalletRepository.updateReport)
            .mockResolvedValueOnce({ ...pendingReport, status: "allocated" });
        const res = await scrapPalletService_1.scrapPalletService.allocate({ palletScrapId: 8, actorName: "QC 1" });
        (0, globals_1.expect)(res.data.report.status).toBe("allocated");
        (0, globals_1.expect)(res.data.summary.totalAllocatedScrapKg).toBe(100);
    });
    (0, globals_1.it)("previewAllocate & allocate chặn ngày chưa có dữ liệu chạy giấy (400 NO_PRODUCTION_PAPER_USAGE)", async () => {
        globals_1.jest.mocked(scrapPalletRepository_1.scrapPalletRepository.findById).mockResolvedValueOnce({
            palletScrapId: 7,
            dayCompleted: "2026-12-01",
            qtyPalletScrap: 100,
            status: "pending",
        });
        globals_1.jest.mocked(productionReportRepository_1.productionReportRepository.getProductionReportPapers).mockResolvedValueOnce([]);
        await (0, globals_1.expect)(scrapPalletService_1.scrapPalletService.previewAllocate({ palletScrapId: 7 })).rejects.toMatchObject({
            statusCode: 400,
            errorCode: "NO_PRODUCTION_PAPER_USAGE",
        });
        globals_1.jest.mocked(scrapPalletRepository_1.scrapPalletRepository.findById).mockResolvedValueOnce({
            palletScrapId: 7,
            dayCompleted: "2026-12-01",
            qtyPalletScrap: 100,
            status: "pending",
        });
        globals_1.jest.mocked(productionReportRepository_1.productionReportRepository.getProductionReportPapers).mockResolvedValueOnce([]);
        await (0, globals_1.expect)(scrapPalletService_1.scrapPalletService.allocate({ palletScrapId: 7, actorName: "QC 1" })).rejects.toMatchObject({
            statusCode: 400,
            errorCode: "NO_PRODUCTION_PAPER_USAGE",
        });
        (0, globals_1.expect)(cacheManager_1.CacheManager.clearByPrefix).not.toHaveBeenCalled();
    });
    (0, globals_1.it)("allocate & re-allocate khóa dòng LOCK.UPDATE, thay thế allocations trong transaction và xóa đủ 3 nhóm cache Redis", async () => {
        const alreadyAllocatedReport = {
            palletScrapId: 9,
            dayCompleted: "2026-12-15",
            qtyPalletScrap: 100,
            status: "allocated",
        };
        globals_1.jest
            .mocked(scrapPalletRepository_1.scrapPalletRepository.findById)
            .mockResolvedValueOnce(alreadyAllocatedReport);
        globals_1.jest.mocked(productionReportRepository_1.productionReportRepository.getProductionReportPapers).mockResolvedValueOnce([
            {
                reportPaperId: 1,
                planningId: 1,
                qtyProduced: 100,
                PlanningPaper: { chooseMachine: "Máy 1350", runningPlan: 100 },
            },
            {
                reportPaperId: 2,
                planningId: 2,
                qtyProduced: 100,
                PlanningPaper: { chooseMachine: "Máy 1800", runningPlan: 100 },
            },
            {
                reportPaperId: 3,
                planningId: 3,
                qtyProduced: 100,
                PlanningPaper: { chooseMachine: "Máy 1900", runningPlan: 100 },
            },
        ]);
        globals_1.jest.mocked(productionReportRepository_1.productionReportRepository.getPaperRequirementsByPlanningIds).mockResolvedValueOnce([
            { planningId: 1, totalRequiredQty: 1000 },
            { planningId: 2, totalRequiredQty: 1000 },
            { planningId: 3, totalRequiredQty: 1000 },
        ]);
        globals_1.jest
            .mocked(scrapPalletRepository_1.scrapPalletRepository.replaceAllocations)
            .mockImplementation(async (_id, rows) => rows);
        globals_1.jest
            .mocked(scrapPalletRepository_1.scrapPalletRepository.updateReport)
            .mockResolvedValueOnce({ ...alreadyAllocatedReport, status: "allocated" });
        const res = await scrapPalletService_1.scrapPalletService.allocate({ palletScrapId: 9, actorName: "QC Lead" });
        (0, globals_1.expect)(scrapPalletRepository_1.scrapPalletRepository.findById).toHaveBeenCalledWith(9, globals_1.expect.objectContaining({ lock: "UPDATE" }));
        (0, globals_1.expect)(scrapPalletRepository_1.scrapPalletRepository.replaceAllocations).toHaveBeenCalledWith(9, [
            {
                palletScrapId: 9,
                dayCompleted: "2026-12-15",
                machine: "Máy 1350",
                paperUsedKg: 1000,
                allocationRatio: 33.34,
                allocatedScrapKg: 33.34,
            },
            {
                palletScrapId: 9,
                dayCompleted: "2026-12-15",
                machine: "Máy 1800",
                paperUsedKg: 1000,
                allocationRatio: 33.33,
                allocatedScrapKg: 33.33,
            },
            {
                palletScrapId: 9,
                dayCompleted: "2026-12-15",
                machine: "Máy 1900",
                paperUsedKg: 1000,
                allocationRatio: 33.33,
                allocatedScrapKg: 33.33,
            },
        ], globals_1.expect.anything());
        (0, globals_1.expect)(res.data.summary.totalAllocatedScrapKg).toBe(100);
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
    (0, globals_1.it)("badgeController.countWaitingCheck(type=scrap) cộng dồn phiếu theo ca + phiếu pallet pending", async () => {
        globals_1.jest.mocked(scrapReport_1.ScrapReport.count).mockResolvedValueOnce(4);
        globals_1.jest.mocked(scrapPalletReport_1.ScrapPalletReport.count).mockResolvedValueOnce(2);
        const json = globals_1.jest.fn();
        const status = globals_1.jest.fn(() => ({ json }));
        await (0, badgeController_1.countWaitingCheck)({ query: { type: "scrap" } }, { status }, globals_1.jest.fn());
        (0, globals_1.expect)(status).toHaveBeenCalledWith(201);
        (0, globals_1.expect)(json).toHaveBeenCalledWith(globals_1.expect.objectContaining({ data: 6 }));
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
});
//# sourceMappingURL=scrapPallet.test.js.map