"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const inspection_queue_1 = require("../assets/configs/queue/inspection.queue");
const planningPaper_1 = require("../models/planning/planningPaper");
const inspection_request_1 = require("../models/qualityControl/inspection/inspection_request");
const scrapReport_1 = require("../models/scrap/scrapReport");
const reportPlanningPaper_1 = require("../models/report/reportPlanningPaper");
const manufactureRepository_1 = require("../repository/production/manufactureRepository");
const crud_helper_repository_1 = require("../repository/helper/crud.helper.repository");
const manufacturePaperService_1 = require("../service/manufacture/manufacturePaperService");
const manufactureBoxService_1 = require("../service/manufacture/manufactureBoxService");
const inspectionRequestService_1 = require("../service/manufacture/inspectionRequestService");
const scrapReportService_1 = require("../service/manufacture/scrapReportService");
const globals_1 = require("@jest/globals");
globals_1.jest.mock("../assets/configs/connect/redis.connect", () => ({
    __esModule: true,
    default: {},
    safeRedis: { get: globals_1.jest.fn(), set: globals_1.jest.fn(), del: globals_1.jest.fn() },
}));
globals_1.jest.mock("../assets/configs/connect/meilisearch.connect", () => ({
    meiliClient: { index: globals_1.jest.fn() },
}));
globals_1.jest.mock("../assets/configs/queue/inspection.queue", () => ({
    cancelInspectionTimers: globals_1.jest.fn(async () => undefined),
    scheduleInspectionTimers: globals_1.jest.fn(async () => undefined),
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
globals_1.jest.mock("../utils/socket/socket", () => ({
    getIO: globals_1.jest.fn(() => ({ to: globals_1.jest.fn(() => ({ emit: globals_1.jest.fn() })) })),
}));
globals_1.jest.mock("../service/notification/notificationService", () => ({
    notificationService: { notiffyQcDepartment: globals_1.jest.fn() },
}));
globals_1.jest.mock("../service/planning/planningPaperService", () => ({
    planningPaperService: { notifyUpdatePlanning: globals_1.jest.fn() },
}));
globals_1.jest.mock("../service/planning/planningBoxService", () => ({
    planningBoxService: { _updateStatusBox: globals_1.jest.fn() },
}));
globals_1.jest.mock("../models/order/order", () => ({ Order: { update: globals_1.jest.fn() } }));
globals_1.jest.mock("../models/planning/planningPaper", () => ({
    PlanningPaper: { findByPk: globals_1.jest.fn(), update: globals_1.jest.fn() },
}));
globals_1.jest.mock("../models/planning/planningBox", () => ({
    PlanningBox: { findOne: globals_1.jest.fn(), update: globals_1.jest.fn() },
}));
globals_1.jest.mock("../models/planning/planningBoxMachineTime", () => ({
    PlanningBoxTime: { findAll: globals_1.jest.fn(), update: globals_1.jest.fn(), findOne: globals_1.jest.fn() },
}));
globals_1.jest.mock("../models/planning/timeOverflowPlanning", () => ({
    timeOverflowPlanning: { findOne: globals_1.jest.fn(), update: globals_1.jest.fn() },
}));
globals_1.jest.mock("../models/report/reportPlanningPaper", () => ({
    ReportPlanningPaper: { findAll: globals_1.jest.fn(), sum: globals_1.jest.fn() },
}));
globals_1.jest.mock("../models/report/reportPlanningBox", () => ({
    ReportPlanningBox: { findAll: globals_1.jest.fn() },
}));
globals_1.jest.mock("../models/admin/machine/machinePaper", () => ({ MachinePaper: { findOne: globals_1.jest.fn() } }));
globals_1.jest.mock("../models/warehouse/inventory/inventory_wip_sheets", () => ({
    InventoryWipSheets: { findOne: globals_1.jest.fn(), create: globals_1.jest.fn(), update: globals_1.jest.fn() },
}));
globals_1.jest.mock("../models/warehouse/inventory/inventoryTransfers", () => ({
    InventoryTransfers: { sum: globals_1.jest.fn(async () => 0) },
}));
globals_1.jest.mock("../models/qualityControl/inspection/inspection_request", () => ({
    InspectionRequest: {
        findOne: globals_1.jest.fn(),
        findByPk: globals_1.jest.fn(),
        findAll: globals_1.jest.fn(),
        create: globals_1.jest.fn(),
        update: globals_1.jest.fn(),
    },
}));
globals_1.jest.mock("../models/notification/notification", () => ({
    NotificationModel: { findAll: globals_1.jest.fn() },
}));
globals_1.jest.mock("../models/notification/userNotifications", () => ({
    UserNotifications: { update: globals_1.jest.fn() },
}));
globals_1.jest.mock("../models/scrap/scrapReport", () => ({
    ScrapReport: {
        findAll: globals_1.jest.fn(),
        findOne: globals_1.jest.fn(),
        findByPk: globals_1.jest.fn(),
        create: globals_1.jest.fn(),
        update: globals_1.jest.fn(),
    },
}));
globals_1.jest.mock("../repository/production/manufactureRepository", () => ({
    manufactureRepo: {
        getPlanningPaper: globals_1.jest.fn(),
        getPaperByDateAndShift: globals_1.jest.fn(),
        getPlanningByDateAndShift: globals_1.jest.fn(),
        getEmployeeByCode: globals_1.jest.fn(),
        getPapersById: globals_1.jest.fn(),
        getReportPaperById: globals_1.jest.fn(),
        getReportPaperByPlanningId: globals_1.jest.fn(),
        getOldPlanningPaper: globals_1.jest.fn(),
        getInvWipSheetByPlanningId: globals_1.jest.fn(),
        getPlanningBox: globals_1.jest.fn(),
        buildQueryManuBoxes: globals_1.jest.fn(),
        getBoxById: globals_1.jest.fn(),
        getBoxByPK: globals_1.jest.fn(),
        getAllBoxTimeById: globals_1.jest.fn(),
        getReportBoxById: globals_1.jest.fn(),
        updatePlanningBoxTime: globals_1.jest.fn(),
        getReportPaperByShift: globals_1.jest.fn(),
    },
}));
globals_1.jest.mock("../repository/production/reportRepository", () => ({
    reportRepository: { syncReportPaperForMeili: globals_1.jest.fn(), syncReportBoxForMeili: globals_1.jest.fn() },
}));
globals_1.jest.mock("../repository/production/scrapReportRepository", () => ({
    scrapReportRepository: {
        getScrapReportWaitingCheck: globals_1.jest.fn(),
        getScrapReportByStatus: globals_1.jest.fn(),
        getScrapReportByIds: globals_1.jest.fn(),
        syncScrapReportToMeili: globals_1.jest.fn(),
        syncAllScrapReportForMeili: globals_1.jest.fn(async () => []),
        syncScrapReportForMeili: globals_1.jest.fn(),
    },
}));
globals_1.jest.mock("../repository/planning/planningPaperRepository", () => ({
    planningPaperRepository: { getPapersById: globals_1.jest.fn(), syncPaperFromOrderToMeili: globals_1.jest.fn() },
}));
globals_1.jest.mock("../repository/planning/planningBoxRepository", () => ({
    planningBoxRepository: { syncBoxFromOrderToMeili: globals_1.jest.fn() },
}));
globals_1.jest.mock("../repository/helper/crud.helper.repository", () => ({
    CrudHelper: { createData: globals_1.jest.fn(), updateData: globals_1.jest.fn(), findOne: globals_1.jest.fn() },
}));
(0, globals_1.describe)("manuPaperService & manuBoxService", () => {
    (0, globals_1.beforeEach)(() => {
        globals_1.jest.clearAllMocks();
    });
    (0, globals_1.it)("manuPaperService: kiểm tra thiếu tham số (400), từ chối quyền máy (401) và INSUFFICIENT_INVENTORY (400)", async () => {
        await (0, globals_1.expect)(manufacturePaperService_1.manuPaperService.getPaperByDateAndShift({
            machine: "",
            dayCompleted: "",
            shiftProduction: "",
        })).rejects.toMatchObject({
            statusCode: 400,
            errorCode: "MISSING_PARAMETERS",
        });
        globals_1.jest
            .mocked(manufactureRepository_1.manufactureRepo.getEmployeeByCode)
            .mockResolvedValueOnce({ fullName: "Thợ A" });
        globals_1.jest
            .mocked(manufactureRepository_1.manufactureRepo.getPapersById)
            .mockResolvedValueOnce({ planningId: 1, chooseMachine: "Máy 1800" });
        await (0, globals_1.expect)(manufacturePaperService_1.manuPaperService.addReportPaper({
            planningId: 1,
            data: { qtyProduced: 100, dayCompleted: "2026-12-01", reportedBy: "NV1" },
            user: { role: "user", permissions: ["machine1350"] },
        })).rejects.toMatchObject({ statusCode: 401, errorCode: "ACCESS_DENIED" });
        globals_1.jest
            .mocked(manufactureRepository_1.manufactureRepo.getEmployeeByCode)
            .mockResolvedValueOnce({ fullName: "Thợ A" });
        globals_1.jest.mocked(manufactureRepository_1.manufactureRepo.getReportPaperByPlanningId).mockResolvedValueOnce({
            reportPaperId: 1,
            qtyProduced: 100,
            planningId: 5,
            durations: 10,
            update: globals_1.jest.fn(async () => ({})),
        });
        globals_1.jest.mocked(manufactureRepository_1.manufactureRepo.getOldPlanningPaper).mockResolvedValueOnce({
            planningId: 5,
            chooseMachine: "Máy 1800",
            runningPlan: 200,
            qtyProduced: 100,
            hasBox: false,
            Order: { quantityManufacture: 200, pricePaper: 1000, dvt: "Tấm" },
            update: globals_1.jest.fn(async () => ({})),
        });
        globals_1.jest.mocked(reportPlanningPaper_1.ReportPlanningPaper.sum).mockResolvedValueOnce(0);
        globals_1.jest
            .mocked(reportPlanningPaper_1.ReportPlanningPaper.findAll)
            .mockResolvedValueOnce([
            {
                reportPaperId: 1,
                qtyProduced: 50,
                qtyWasteNorm: 0,
                totalLength: 10,
                speed: 50,
                shiftProduction: "Ca 1",
                shiftManagement: "A",
            },
        ]);
        globals_1.jest
            .mocked(manufactureRepository_1.manufactureRepo.getInvWipSheetByPlanningId)
            .mockResolvedValueOnce({ qtyProduced: 100, qtyRemaining: 10, unitPrice: 1000 });
        await (0, globals_1.expect)(manufacturePaperService_1.manuPaperService.updateReportPaper({
            planningId: 5,
            updateData: { qtyProduced: 50, reportedBy: "NV1" },
            user: { role: "admin", permissions: [] },
        })).rejects.toMatchObject({ statusCode: 400, errorCode: "INSUFFICIENT_INVENTORY" });
    });
    (0, globals_1.it)("manuBoxService: thiếu tham số (400), STEP_QUANTITY_EQUAL_ZERO (400), PLANNING_HAS_COMPLETED (400)", async () => {
        await (0, globals_1.expect)(manufactureBoxService_1.manuBoxService.addReportBox(0, "Máy In", {})).rejects.toMatchObject({
            statusCode: 400,
            errorCode: "MISSING_PARAMETERS",
        });
        globals_1.jest.mocked(manufactureRepository_1.manufactureRepo.getBoxByPK).mockResolvedValueOnce({
            planningBoxId: 1,
            statusRequest: "none",
        });
        globals_1.jest
            .mocked(manufactureRepository_1.manufactureRepo.getAllBoxTimeById)
            .mockResolvedValueOnce([{ machine: "Máy In", qtyProduced: 0 }]);
        await (0, globals_1.expect)(manufactureBoxService_1.manuBoxService.updateRequestStockCheck(1, "Máy In")).rejects.toMatchObject({
            statusCode: 400,
            errorCode: "STEP_QUANTITY_EQUAL_ZERO",
        });
        globals_1.jest
            .mocked(crud_helper_repository_1.CrudHelper.findOne)
            .mockResolvedValueOnce({ planningBoxId: 1, status: "complete" });
        await (0, globals_1.expect)(manufactureBoxService_1.manuBoxService.confirmProducingBox({}, 1, "Máy In", {})).rejects.toMatchObject({ statusCode: 400, errorCode: "PLANNING_HAS_COMPLETED" });
    });
    (0, globals_1.it)("manuBoxService.getPlanningBox: đặt qtyPaper và runningPlan bằng 0 cho phần tràn giờ", async () => {
        const bt = {
            boxTimeId: 10,
            machine: "Máy Dán",
            runningPlan: 35200,
            qtyProduced: 0,
            dayStart: "2026-12-21",
            dayCompleted: null,
            timeRunning: "22:00:00",
            dataValues: {
                boxTimeId: 10,
                machine: "Máy Dán",
                runningPlan: 35200,
                qtyProduced: 0,
                dayStart: "2026-12-21",
                dayCompleted: null,
                timeRunning: "22:00:00",
            },
        };
        const planningRecord = {
            planningBoxId: 1,
            orderId: "176/12/26/D001",
            qtyPaper: 35200,
            boxTimes: [bt],
            timeOverFlow: [
                {
                    overflowDayStart: "2026-12-22",
                    overflowDayCompleted: null,
                    overflowTimeRunning: "10:30:00",
                },
            ],
            toJSON() {
                return {
                    planningBoxId: this.planningBoxId,
                    orderId: this.orderId,
                    qtyPaper: this.qtyPaper,
                    boxTimes: [bt.dataValues],
                    timeOverFlow: this.timeOverFlow,
                };
            },
        };
        globals_1.jest.mocked(manufactureRepository_1.manufactureRepo.buildQueryManuBoxes).mockResolvedValueOnce([planningRecord]);
        const result = await manufactureBoxService_1.manuBoxService.getPlanningBox("Máy Dán");
        (0, globals_1.expect)(result.data).toHaveLength(2);
        (0, globals_1.expect)(result.data[0].qtyPaper).toBe(35200);
        (0, globals_1.expect)(result.data[0].boxTimes[0].runningPlan).toBe(35200);
        (0, globals_1.expect)(result.data[1].isOverflow).toBe(true);
        (0, globals_1.expect)(result.data[1].qtyPaper).toBe(0);
        (0, globals_1.expect)(result.data[1].boxTimes[0].runningPlan).toBe(0);
        (0, globals_1.expect)(result.data[1].boxTimes[0].dayStart).toBe("2026-12-22");
        (0, globals_1.expect)(result.data[1].boxTimes[0].timeRunning).toBe("10:30:00");
    });
});
(0, globals_1.describe)("inspectionRequestService & scrapReportService", () => {
    (0, globals_1.beforeEach)(() => {
        globals_1.jest.clearAllMocks();
    });
    (0, globals_1.it)("inspectionRequestService: trùng pending (400), đặt timer và biên SLA 5 phút (300000ms vs 300001ms)", async () => {
        globals_1.jest
            .mocked(planningPaper_1.PlanningPaper.findByPk)
            .mockResolvedValue({ planningId: 1, orderId: "DH1", chooseMachine: "Máy 1800" });
        globals_1.jest.mocked(inspection_request_1.InspectionRequest.findOne).mockResolvedValueOnce({ inspectionId: 9 });
        await (0, globals_1.expect)(inspectionRequestService_1.inspectionRequestService.createInspectionRequest({
            planningId: 1,
            user: { role: "admin", fullName: "Admin" },
        })).rejects.toMatchObject({ statusCode: 400, errorCode: "INSPECTION_REQUEST_EXISTS" });
        globals_1.jest.mocked(inspection_request_1.InspectionRequest.findOne).mockResolvedValueOnce(null);
        globals_1.jest
            .mocked(inspection_request_1.InspectionRequest.create)
            .mockResolvedValueOnce({ inspectionId: 12, requestedAt: new Date() });
        await inspectionRequestService_1.inspectionRequestService.createInspectionRequest({
            planningId: 1,
            user: { role: "admin", fullName: "Admin" },
        });
        (0, globals_1.expect)(inspection_queue_1.scheduleInspectionTimers).toHaveBeenCalledWith(12);
        const requestedAt = new Date("2026-12-01T08:00:00Z");
        globals_1.jest.useFakeTimers().setSystemTime(new Date("2026-12-01T08:05:00.000Z"));
        const reqOnTime = {
            inspectionId: 1,
            status: "pending",
            requestedAt,
            result: null,
            update: globals_1.jest.fn(async (v) => Object.assign(reqOnTime, v)),
        };
        globals_1.jest.mocked(inspection_request_1.InspectionRequest.findByPk).mockResolvedValueOnce(reqOnTime);
        await inspectionRequestService_1.inspectionRequestService.qcReceivedRequest({ inspectionId: 1, userName: "QC 1" });
        (0, globals_1.expect)(reqOnTime.result).toBe(true);
        (0, globals_1.expect)(inspection_queue_1.cancelInspectionTimers).toHaveBeenCalledWith(1);
        globals_1.jest.setSystemTime(new Date("2026-12-01T08:05:00.001Z"));
        const reqLate = {
            inspectionId: 2,
            status: "pending",
            requestedAt,
            result: null,
            update: globals_1.jest.fn(async (v) => Object.assign(reqLate, v)),
        };
        globals_1.jest.mocked(inspection_request_1.InspectionRequest.findByPk).mockResolvedValueOnce(reqLate);
        await inspectionRequestService_1.inspectionRequestService.qcReceivedRequest({ inspectionId: 2, userName: "QC 1" });
        (0, globals_1.expect)(reqLate.result).toBe(false);
        globals_1.jest.useRealTimers();
    });
    (0, globals_1.it)("scrapReportService: tính tổng 5 loại phế liệu, chặn phân bổ thiếu batch và 404 reportWasteNormPaper", async () => {
        globals_1.jest.mocked(scrapReport_1.ScrapReport.create).mockResolvedValueOnce({ scrapReportId: 1 });
        await scrapReportService_1.scrapReportService.createScrapReport({
            scrapData: {
                qtyProduction: 10,
                qtyForklift: 5,
                qtyInventory: 2,
                qtyCoreTube: 3,
                qtyOther: 1,
            },
            wasteNormField: {
                shiftProduction: "Ca 1",
                machine: "Máy 1800",
                shiftManagement: "An",
                dayCompleted: new Date(),
            },
        });
        (0, globals_1.expect)(scrapReport_1.ScrapReport.create).toHaveBeenCalledWith(globals_1.expect.objectContaining({ totalQtyScrap: 21 }), globals_1.expect.any(Object));
        await (0, globals_1.expect)(scrapReportService_1.scrapReportService.createScrapReport({
            scrapData: { qtyProduction: 10 },
            wasteNormField: {
                shiftProduction: "Ca 1, Ca 2",
                machine: "Máy 1800",
                shiftManagement: "An",
                dayCompleted: new Date(),
            },
        })).rejects.toMatchObject({ statusCode: 400, errorCode: "INVALID_SHIFT_PRODUCTION" });
        await (0, globals_1.expect)(scrapReportService_1.scrapReportService.updateScrapReport({
            scrapId: 1,
            updateData: { qtyProduction: 10 },
            wasteNormField: {
                shiftProduction: "Ca 1, Ca 2",
                machine: "Máy 1800",
                shiftManagement: "An",
                dayCompleted: new Date(),
            },
        })).rejects.toMatchObject({ statusCode: 400, errorCode: "INVALID_SHIFT_PRODUCTION" });
        globals_1.jest
            .mocked(scrapReport_1.ScrapReport.findAll)
            .mockResolvedValueOnce([{ scrapId: 1, status: "pending" }]);
        await (0, globals_1.expect)(scrapReportService_1.scrapReportService.confirmOrRejectScrapReport({ scrapId: [1], status: "confirmed" })).resolves.toMatchObject({ message: globals_1.expect.stringContaining("confirmed") });
        globals_1.jest
            .mocked(scrapReport_1.ScrapReport.findAll)
            .mockResolvedValueOnce([
            {
                scrapId: 1,
                status: "confirmed",
                machine: "Máy 1800",
                shiftProduction: "Ca 1",
                dayCompleted: new Date("2026-12-01T09:00:00+07:00"),
                qtyProduction: 50,
            },
        ]);
        globals_1.jest.mocked(scrapReport_1.ScrapReport.findOne).mockResolvedValueOnce({ scrapId: 2 });
        await (0, globals_1.expect)(scrapReportService_1.scrapReportService.allocateScrapReport({
            scrapId: [1],
            machine: "Máy 1800",
            dayCompleted: new Date("2026-12-01T09:00:00+07:00"),
            shiftProduction: "Ca 1",
        })).rejects.toMatchObject({
            statusCode: 400,
            errorCode: "MISSING_SCRAP_REPORTS_IN_BATCH",
        });
        globals_1.jest.mocked(manufactureRepository_1.manufactureRepo.getPlanningByDateAndShift).mockResolvedValueOnce([]);
        await (0, globals_1.expect)(scrapReportService_1.scrapReportService.reportWasteNormPaper({
            qtyWasteNorm: 100,
            machine: "Máy 1800",
            shiftProduction: "Ca 1",
            dayCompleted: new Date(),
            transaction: {},
        })).rejects.toMatchObject({ statusCode: 404, errorCode: "REPORTS_NOT_FOUND" });
    });
});
//# sourceMappingURL=manufacture.test.js.map