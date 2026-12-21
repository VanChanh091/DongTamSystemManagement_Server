import {
  scheduleInspectionTimers,
  cancelInspectionTimers,
} from "../assets/configs/queue/inspection.queue";
import { PlanningPaper } from "../models/planning/planningPaper";
import { InspectionRequest } from "../models/qualityControl/inspection/inspection_request";
import { ScrapReport } from "../models/scrap/scrapReport";
import { ReportPlanningPaper } from "../models/report/reportPlanningPaper";
import { manufactureRepo } from "../repository/production/manufactureRepository";
import { CrudHelper } from "../repository/helper/crud.helper.repository";
import { manuPaperService } from "../service/manufacture/manufacturePaperService";
import { manuBoxService } from "../service/manufacture/manufactureBoxService";
import { inspectionRequestService } from "../service/manufacture/inspectionRequestService";
import { scrapReportService } from "../service/manufacture/scrapReportService";
import { jest, describe, it, expect, beforeEach } from "@jest/globals";

jest.mock("../assets/configs/connect/redis.connect", () => ({
  __esModule: true,
  default: {},
  safeRedis: { get: jest.fn(), set: jest.fn(), del: jest.fn() },
}));
jest.mock("../assets/configs/connect/meilisearch.connect", () => ({
  meiliClient: { index: jest.fn() },
}));
jest.mock("../assets/configs/queue/inspection.queue", () => ({
  cancelInspectionTimers: jest.fn(async () => undefined),
  scheduleInspectionTimers: jest.fn(async () => undefined),
}));
jest.mock("../utils/helper/transactionHelper", () => ({
  runInTransaction: jest.fn(async (cb: any) => cb({ LOCK: { UPDATE: "UPDATE" } })),
}));
jest.mock("../utils/helper/cache/cacheManager", () => ({
  CacheManager: { check: jest.fn(), clear: jest.fn() },
}));
jest.mock("../service/system/meiliService", () => ({
  meiliService: { syncOrUpdateMeiliData: jest.fn(), deleteMeiliData: jest.fn() },
}));
jest.mock("../utils/socket/socket", () => ({
  getIO: jest.fn(() => ({ to: jest.fn(() => ({ emit: jest.fn() })) })),
}));
jest.mock("../service/notification/notificationService", () => ({
  notificationService: { notiffyQcDepartment: jest.fn() },
}));
jest.mock("../service/planning/planningPaperService", () => ({
  planningPaperService: { notifyUpdatePlanning: jest.fn() },
}));
jest.mock("../service/planning/planningBoxService", () => ({
  planningBoxService: { _updateStatusBox: jest.fn() },
}));

jest.mock("../models/order/order", () => ({ Order: { update: jest.fn() } }));
jest.mock("../models/planning/planningPaper", () => ({
  PlanningPaper: { findByPk: jest.fn(), update: jest.fn() },
}));
jest.mock("../models/planning/planningBox", () => ({
  PlanningBox: { findOne: jest.fn(), update: jest.fn() },
}));
jest.mock("../models/planning/planningBoxMachineTime", () => ({
  PlanningBoxTime: { findAll: jest.fn(), update: jest.fn(), findOne: jest.fn() },
}));
jest.mock("../models/planning/timeOverflowPlanning", () => ({
  timeOverflowPlanning: { findOne: jest.fn(), update: jest.fn() },
}));
jest.mock("../models/report/reportPlanningPaper", () => ({
  ReportPlanningPaper: { findAll: jest.fn(), sum: jest.fn() },
}));
jest.mock("../models/report/reportPlanningBox", () => ({
  ReportPlanningBox: { findAll: jest.fn() },
}));
jest.mock("../models/admin/machine/machinePaper", () => ({ MachinePaper: { findOne: jest.fn() } }));
jest.mock("../models/warehouse/inventory/inventory_wip_sheets", () => ({
  InventoryWipSheets: { findOne: jest.fn(), create: jest.fn(), update: jest.fn() },
}));
jest.mock("../models/warehouse/inventory/inventoryTransfers", () => ({
  InventoryTransfers: { sum: jest.fn(async () => 0) },
}));
jest.mock("../models/qualityControl/inspection/inspection_request", () => ({
  InspectionRequest: {
    findOne: jest.fn(),
    findByPk: jest.fn(),
    findAll: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
  },
}));
jest.mock("../models/notification/notification", () => ({
  NotificationModel: { findAll: jest.fn() },
}));
jest.mock("../models/notification/userNotifications", () => ({
  UserNotifications: { update: jest.fn() },
}));
jest.mock("../models/scrap/scrapReport", () => ({
  ScrapReport: {
    findAll: jest.fn(),
    findOne: jest.fn(),
    findByPk: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
  },
}));

jest.mock("../repository/production/manufactureRepository", () => ({
  manufactureRepo: {
    getPlanningPaper: jest.fn(),
    getPaperByDateAndShift: jest.fn(),
    getPlanningByDateAndShift: jest.fn(),
    getEmployeeByCode: jest.fn(),
    getPapersById: jest.fn(),
    getReportPaperById: jest.fn(),
    getReportPaperByPlanningId: jest.fn(),
    getOldPlanningPaper: jest.fn(),
    getInvWipSheetByPlanningId: jest.fn(),
    getPlanningBox: jest.fn(),
    buildQueryManuBoxes: jest.fn(),
    getBoxById: jest.fn(),
    getBoxByPK: jest.fn(),
    getAllBoxTimeById: jest.fn(),
    getReportBoxById: jest.fn(),
    updatePlanningBoxTime: jest.fn(),
    getReportPaperByShift: jest.fn(),
  },
}));
jest.mock("../repository/production/reportRepository", () => ({
  reportRepository: { syncReportPaperForMeili: jest.fn(), syncReportBoxForMeili: jest.fn() },
}));
jest.mock("../repository/production/scrapReportRepository", () => ({
  scrapReportRepository: {
    getScrapReportWaitingCheck: jest.fn(),
    getScrapReportByStatus: jest.fn(),
    getScrapReportByIds: jest.fn(),
    syncScrapReportToMeili: jest.fn(),
    syncAllScrapReportForMeili: jest.fn(async () => []),
    syncScrapReportForMeili: jest.fn(),
  },
}));
jest.mock("../repository/planning/planningPaperRepository", () => ({
  planningPaperRepository: { getPapersById: jest.fn(), syncPaperFromOrderToMeili: jest.fn() },
}));
jest.mock("../repository/planning/planningBoxRepository", () => ({
  planningBoxRepository: { syncBoxFromOrderToMeili: jest.fn() },
}));
jest.mock("../repository/helper/crud.helper.repository", () => ({
  CrudHelper: { createData: jest.fn(), updateData: jest.fn(), findOne: jest.fn() },
}));

describe("manuPaperService & manuBoxService", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("manuPaperService: kiểm tra thiếu tham số (400), từ chối quyền máy (401) và INSUFFICIENT_INVENTORY (400)", async () => {
    await expect(
      manuPaperService.getPaperByDateAndShift({
        machine: "",
        dayCompleted: "" as any,
        shiftProduction: "" as any,
      }),
    ).rejects.toMatchObject({
      statusCode: 400,
      errorCode: "MISSING_PARAMETERS",
    });

    jest
      .mocked(manufactureRepo.getEmployeeByCode)
      .mockResolvedValueOnce({ fullName: "Thợ A" } as any);
    jest
      .mocked(manufactureRepo.getPapersById)
      .mockResolvedValueOnce({ planningId: 1, chooseMachine: "Máy 1800" } as any);
    await expect(
      manuPaperService.addReportPaper({
        planningId: 1,
        data: { qtyProduced: 100, dayCompleted: "2026-12-01", reportedBy: "NV1" },
        user: { role: "user", permissions: ["machine1350"] },
      }),
    ).rejects.toMatchObject({ statusCode: 401, errorCode: "ACCESS_DENIED" });

    jest
      .mocked(manufactureRepo.getEmployeeByCode)
      .mockResolvedValueOnce({ fullName: "Thợ A" } as any);
    jest.mocked(manufactureRepo.getReportPaperByPlanningId).mockResolvedValueOnce({
      reportPaperId: 1,
      qtyProduced: 100,
      planningId: 5,
      durations: 10,
      update: jest.fn(async () => ({})),
    } as any);
    jest.mocked(manufactureRepo.getOldPlanningPaper).mockResolvedValueOnce({
      planningId: 5,
      chooseMachine: "Máy 1800",
      runningPlan: 200,
      qtyProduced: 100,
      hasBox: false,
      Order: { quantityManufacture: 200, pricePaper: 1000, dvt: "Tấm" },
      update: jest.fn(async () => ({})),
    } as any);
    jest.mocked(ReportPlanningPaper.sum).mockResolvedValueOnce(0);
    jest
      .mocked(ReportPlanningPaper.findAll)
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
      ] as any);
    jest
      .mocked(manufactureRepo.getInvWipSheetByPlanningId)
      .mockResolvedValueOnce({ qtyProduced: 100, qtyRemaining: 10, unitPrice: 1000 } as any);

    await expect(
      manuPaperService.updateReportPaper({
        planningId: 5,
        updateData: { qtyProduced: 50, reportedBy: "NV1" },
        user: { role: "admin", permissions: [] },
      }),
    ).rejects.toMatchObject({ statusCode: 400, errorCode: "INSUFFICIENT_INVENTORY" });
  });

  it("manuBoxService: thiếu tham số (400), STEP_QUANTITY_EQUAL_ZERO (400), PLANNING_HAS_COMPLETED (400)", async () => {
    await expect(manuBoxService.addReportBox(0, "Máy In", {})).rejects.toMatchObject({
      statusCode: 400,
      errorCode: "MISSING_PARAMETERS",
    });

    jest.mocked(manufactureRepo.getBoxByPK).mockResolvedValueOnce({
      planningBoxId: 1,
      statusRequest: "none",
    } as any);
    jest
      .mocked(manufactureRepo.getAllBoxTimeById)
      .mockResolvedValueOnce([{ machine: "Máy In", qtyProduced: 0 }] as any);
    await expect(manuBoxService.updateRequestStockCheck(1, "Máy In")).rejects.toMatchObject({
      statusCode: 400,
      errorCode: "STEP_QUANTITY_EQUAL_ZERO",
    });

    jest
      .mocked(CrudHelper.findOne)
      .mockResolvedValueOnce({ planningBoxId: 1, status: "complete" } as any);
    await expect(
      manuBoxService.confirmProducingBox({} as any, 1, "Máy In", {} as any),
    ).rejects.toMatchObject({ statusCode: 400, errorCode: "PLANNING_HAS_COMPLETED" });
  });

  it("manuBoxService.getPlanningBox: đặt qtyPaper và runningPlan bằng 0 cho phần tràn giờ", async () => {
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

    jest.mocked(manufactureRepo.buildQueryManuBoxes).mockResolvedValueOnce([planningRecord] as any);

    const result = await manuBoxService.getPlanningBox("Máy Dán");
    expect(result.data).toHaveLength(2);
    expect(result.data[0].qtyPaper).toBe(35200);
    expect(result.data[0].boxTimes[0].runningPlan).toBe(35200);
    expect(result.data[1].isOverflow).toBe(true);
    expect(result.data[1].qtyPaper).toBe(0);
    expect(result.data[1].boxTimes[0].runningPlan).toBe(0);
    expect(result.data[1].boxTimes[0].dayStart).toBe("2026-12-22");
    expect(result.data[1].boxTimes[0].timeRunning).toBe("10:30:00");
  });
});

describe("inspectionRequestService & scrapReportService", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("inspectionRequestService: trùng pending (400), đặt timer và biên SLA 5 phút (300000ms vs 300001ms)", async () => {
    jest
      .mocked(PlanningPaper.findByPk)
      .mockResolvedValue({ planningId: 1, orderId: "DH1", chooseMachine: "Máy 1800" } as any);
    jest.mocked(InspectionRequest.findOne).mockResolvedValueOnce({ inspectionId: 9 } as any);
    await expect(
      inspectionRequestService.createInspectionRequest({
        planningId: 1,
        user: { role: "admin", fullName: "Admin" },
      }),
    ).rejects.toMatchObject({ statusCode: 400, errorCode: "INSPECTION_REQUEST_EXISTS" });

    jest.mocked(InspectionRequest.findOne).mockResolvedValueOnce(null);
    jest
      .mocked(InspectionRequest.create)
      .mockResolvedValueOnce({ inspectionId: 12, requestedAt: new Date() } as any);
    await inspectionRequestService.createInspectionRequest({
      planningId: 1,
      user: { role: "admin", fullName: "Admin" },
    });
    expect(scheduleInspectionTimers).toHaveBeenCalledWith(12);

    const requestedAt = new Date("2026-12-01T08:00:00Z");
    jest.useFakeTimers().setSystemTime(new Date("2026-12-01T08:05:00.000Z"));
    const reqOnTime: any = {
      inspectionId: 1,
      status: "pending",
      requestedAt,
      result: null,
      update: jest.fn(async (v: any) => Object.assign(reqOnTime, v)),
    };
    jest.mocked(InspectionRequest.findByPk).mockResolvedValueOnce(reqOnTime);
    await inspectionRequestService.qcReceivedRequest({ inspectionId: 1, userName: "QC 1" });
    expect(reqOnTime.result).toBe(true);
    expect(cancelInspectionTimers).toHaveBeenCalledWith(1);

    jest.setSystemTime(new Date("2026-12-01T08:05:00.001Z"));
    const reqLate: any = {
      inspectionId: 2,
      status: "pending",
      requestedAt,
      result: null,
      update: jest.fn(async (v: any) => Object.assign(reqLate, v)),
    };
    jest.mocked(InspectionRequest.findByPk).mockResolvedValueOnce(reqLate);
    await inspectionRequestService.qcReceivedRequest({ inspectionId: 2, userName: "QC 1" });
    expect(reqLate.result).toBe(false);
    jest.useRealTimers();
  });

  it("scrapReportService: tính tổng 5 loại phế liệu, chặn phân bổ thiếu batch và 404 reportWasteNormPaper", async () => {
    jest.mocked(ScrapReport.create).mockResolvedValueOnce({ scrapReportId: 1 } as any);
    await scrapReportService.createScrapReport({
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
    expect(ScrapReport.create).toHaveBeenCalledWith(
      expect.objectContaining({ totalQtyScrap: 21 }),
      expect.any(Object),
    );

    await expect(
      scrapReportService.createScrapReport({
        scrapData: { qtyProduction: 10 },
        wasteNormField: {
          shiftProduction: "Ca 1, Ca 2" as any,
          machine: "Máy 1800",
          shiftManagement: "An",
          dayCompleted: new Date(),
        },
      }),
    ).rejects.toMatchObject({ statusCode: 400, errorCode: "INVALID_SHIFT_PRODUCTION" });

    await expect(
      scrapReportService.updateScrapReport({
        scrapId: 1,
        updateData: { qtyProduction: 10 },
        wasteNormField: {
          shiftProduction: "Ca 1, Ca 2" as any,
          machine: "Máy 1800",
          shiftManagement: "An",
          dayCompleted: new Date(),
        },
      }),
    ).rejects.toMatchObject({ statusCode: 400, errorCode: "INVALID_SHIFT_PRODUCTION" });

    jest
      .mocked(ScrapReport.findAll)
      .mockResolvedValueOnce([{ scrapId: 1, status: "pending" }] as any);
    await expect(
      scrapReportService.confirmOrRejectScrapReport({ scrapId: [1], status: "confirmed" }),
    ).resolves.toMatchObject({ message: expect.stringContaining("confirmed") });

    jest
      .mocked(ScrapReport.findAll)
      .mockResolvedValueOnce([
        {
          scrapId: 1,
          status: "confirmed",
          machine: "Máy 1800",
          shiftProduction: "Ca 1",
          dayCompleted: new Date("2026-12-01T09:00:00+07:00"),
          qtyProduction: 50,
        },
      ] as any);
    jest.mocked(ScrapReport.findOne).mockResolvedValueOnce({ scrapId: 2 } as any);
    await expect(
      scrapReportService.allocateScrapReport({
        scrapId: [1],
        machine: "Máy 1800",
        dayCompleted: new Date("2026-12-01T09:00:00+07:00"),
        shiftProduction: "Ca 1",
      }),
    ).rejects.toMatchObject({
      statusCode: 400,
      errorCode: "MISSING_SCRAP_REPORTS_IN_BATCH",
    });

    jest.mocked(manufactureRepo.getPlanningByDateAndShift).mockResolvedValueOnce([]);
    await expect(
      scrapReportService.reportWasteNormPaper({
        qtyWasteNorm: 100,
        machine: "Máy 1800",
        shiftProduction: "Ca 1",
        dayCompleted: new Date(),
        transaction: {} as any,
      }),
    ).rejects.toMatchObject({ statusCode: 404, errorCode: "REPORTS_NOT_FOUND" });
  });
});
