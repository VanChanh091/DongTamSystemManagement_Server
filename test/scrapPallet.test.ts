import { jest, describe, it, expect, beforeEach } from "@jest/globals";
import { CacheManager } from "../utils/helper/cache/cacheManager";
import { productionReportRepository } from "../repository/synthetic/productionReportRepository";
import { scrapPalletRepository } from "../repository/production/scrapPalletRepository";
import {
  calculatePalletScrapAllocation,
  getMachinePaperUsageByDay,
} from "../utils/helper/modelHelper/synthetic/productionPaperUsageHelper";
import {
  invalidateProductionReportCache,
  scrapPalletService,
} from "../service/manufacture/scrapPalletService";
import { ScrapReport } from "../models/scrap/scrapReport";
import { ScrapPalletReport } from "../models/scrap/scrapPalletReport";
import { countWaitingCheck } from "../controller/badge/badgeController";

jest.mock("../assets/configs/connect/database.connect", () => ({
  sequelize: { transaction: jest.fn() },
}));
jest.mock("../assets/configs/connect/redis.connect", () => ({
  __esModule: true,
  default: {},
  safeRedis: { get: jest.fn(), set: jest.fn(), del: jest.fn() },
}));
jest.mock("../utils/helper/transactionHelper", () => ({
  runInTransaction: jest.fn(async (cb: any) => cb({ LOCK: { UPDATE: "UPDATE" } })),
}));
jest.mock("../utils/helper/cache/cacheManager", () => ({
  CacheManager: {
    clearByPrefix: jest.fn(async () => undefined),
    clear: jest.fn(),
    check: jest.fn(),
  },
}));
jest.mock("../repository/synthetic/productionReportRepository", () => ({
  productionReportRepository: {
    getProductionReportPapers: jest.fn(),
    getPaperRequirementsByPlanningIds: jest.fn(),
  },
}));
jest.mock("../repository/production/scrapPalletRepository", () => ({
  scrapPalletRepository: {
    findAndCountReports: jest.fn(),
    findById: jest.fn(),
    createReport: jest.fn(),
    updateReport: jest.fn(),
    deleteReport: jest.fn(),
    replaceAllocations: jest.fn(),
  },
}));
jest.mock("../models/scrap/scrapReport", () => ({
  ScrapReport: { count: jest.fn() },
}));
jest.mock("../models/scrap/scrapPalletReport", () => ({
  ScrapPalletReport: { count: jest.fn() },
}));
jest.mock("../models/order/order", () => ({ Order: {} }));
jest.mock("../models/delivery/deliveryItem", () => ({ DeliveryItem: {} }));
jest.mock("../models/planning/planningPaper", () => ({ PlanningPaper: {} }));
jest.mock("../models/delivery/deliveryRequest", () => ({ DeliveryRequest: {} }));
jest.mock("../models/debt/debtDeductionRequest", () => ({ DebtDeductionRequest: {} }));
jest.mock("../models/debt/customerCreditRequest", () => ({ CustomerCreditRequest: {} }));
jest.mock("../repository/warehouse/warehouseRepository", () => ({
  warehouseRepository: {
    countPaperWaitingChecked: jest.fn(),
    countBoxWaitingChecked: jest.fn(),
  },
}));

describe("productionPaperUsageHelper & calculatePalletScrapAllocation", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("chia tỷ lệ chính xác theo sản lượng giấy sử dụng của từng máy", () => {
    const result = calculatePalletScrapAllocation({
      qtyPalletScrap: 200,
      machineUsages: [
        { machine: "Máy 1350", paperUsedKg: 1000 },
        { machine: "Máy 1800", paperUsedKg: 3000 },
      ],
    });

    expect(result.totalPaperUsedKg).toBe(4000);
    expect(result.totalAllocatedScrapKg).toBe(200);
    expect(result.totalAllocationRatio).toBe(100);
    expect(result.allocations).toEqual([
      { machine: "Máy 1350", paperUsedKg: 1000, allocationRatio: 25, allocatedScrapKg: 50 },
      { machine: "Máy 1800", paperUsedKg: 3000, allocationRatio: 75, allocatedScrapKg: 150 },
    ]);
  });

  it("cân bằng làm tròn (reconcileRoundedTotal): 100kg chia 3 máy bằng nhau khớp đúng 100.00kg & 100.00%", () => {
    const result = calculatePalletScrapAllocation({
      qtyPalletScrap: 100,
      machineUsages: [
        { machine: "Máy 1350", paperUsedKg: 1000 },
        { machine: "Máy 1800", paperUsedKg: 1000 },
        { machine: "Máy 1900", paperUsedKg: 1000 },
      ],
    });

    expect(result.totalAllocatedScrapKg).toBe(100);
    expect(result.totalAllocationRatio).toBe(100);
    expect(result.allocations.map((a) => a.allocatedScrapKg)).toEqual([33.34, 33.33, 33.33]);
    expect(result.allocations.map((a) => a.allocationRatio)).toEqual([33.34, 33.33, 33.33]);
  });

  it("xử lý edge case totalPaperUsedKg = 0 hoặc danh sách rỗng không phát sinh NaN/Infinity", () => {
    const empty = calculatePalletScrapAllocation({
      qtyPalletScrap: 150,
      machineUsages: [],
    });
    expect(empty).toEqual({
      allocations: [],
      totalPaperUsedKg: 0,
      totalAllocationRatio: 0,
      totalAllocatedScrapKg: 0,
    });

    const zeroUsage = calculatePalletScrapAllocation({
      qtyPalletScrap: 150,
      machineUsages: [{ machine: "Máy 1350", paperUsedKg: 0 }],
    });
    expect(zeroUsage.allocations).toEqual([]);
    expect(zeroUsage.totalAllocatedScrapKg).toBe(0);
  });

  it("getMachinePaperUsageByDay tính giấy sử dụng pro-rata và loại bỏ máy có sản lượng 0", async () => {
    jest.mocked(productionReportRepository.getProductionReportPapers).mockResolvedValueOnce([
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
    ] as any);
    jest.mocked(productionReportRepository.getPaperRequirementsByPlanningIds).mockResolvedValueOnce([
      { planningId: 10, totalRequiredQty: "1000" },
      { planningId: 20, totalRequiredQty: "2000" },
      { planningId: 30, totalRequiredQty: "500" },
    ] as any);

    const res = await getMachinePaperUsageByDay("2026-12-01");
    expect(res.totalPaperUsedKg).toBe(2500);
    expect(res.machines).toEqual([
      { machine: "Máy 1350", paperUsedKg: 2000 },
      { machine: "Máy 1800", paperUsedKg: 500 },
    ]);
  });
});

describe("scrapPalletService (CRUD, duyệt QC, phân bổ/re-allocate & cache)", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("create validate ngày/khối lượng > 0 và tự gán reportedBy từ tài khoản đăng nhập", async () => {
    await expect(
      scrapPalletService.create({
        dayCompleted: "2026/12/01",
        qtyPalletScrap: 50,
        actorName: "Nguyễn Văn A",
      }),
    ).rejects.toMatchObject({ statusCode: 400, errorCode: "INVALID_DAY_COMPLETED" });

    await expect(
      scrapPalletService.create({
        dayCompleted: "2026-12-01",
        qtyPalletScrap: 0,
        actorName: "Nguyễn Văn A",
      }),
    ).rejects.toMatchObject({ statusCode: 400, errorCode: "INVALID_QTY_PALLET_SCRAP" });

    jest.mocked(scrapPalletRepository.createReport).mockResolvedValueOnce({
      palletScrapId: 1,
      dayCompleted: "2026-12-01",
      qtyPalletScrap: 120.5,
      status: "pending",
      reportedBy: "Nguyễn Văn A",
    } as any);

    const created = await scrapPalletService.create({
      dayCompleted: "2026-12-01",
      qtyPalletScrap: 120.5,
      note: "  Cân cuối ngày  ",
      actorName: "Nguyễn Văn A",
    });

    expect(scrapPalletRepository.createReport).toHaveBeenCalledWith(
      expect.objectContaining({
        dayCompleted: "2026-12-01",
        qtyPalletScrap: 120.5,
        status: "pending",
        reportedBy: "Nguyễn Văn A",
        note: "Cân cuối ngày",
      }),
      expect.anything(),
    );
    expect(created.data.status).toBe("pending");
  });

  it("update reset phiếu rejected về pending + xóa rejectReason và chặn sửa phiếu confirmed/allocated", async () => {
    const rejectedReport = { palletScrapId: 2, status: "rejected", rejectReason: "Sai số cân" };
    jest.mocked(scrapPalletRepository.findById).mockResolvedValueOnce(rejectedReport as any);
    jest.mocked(scrapPalletRepository.updateReport).mockResolvedValueOnce({
      ...rejectedReport,
      status: "pending",
      rejectReason: null,
    } as any);

    await scrapPalletService.update({
      palletScrapId: 2,
      dayCompleted: "2026-12-01",
      qtyPalletScrap: 80,
    });
    expect(scrapPalletRepository.updateReport).toHaveBeenCalledWith(
      rejectedReport as any,
      expect.objectContaining({
        status: "pending",
        rejectReason: null,
        qtyPalletScrap: 80,
      }),
      expect.anything(),
    );

    jest
      .mocked(scrapPalletRepository.findById)
      .mockResolvedValueOnce({ palletScrapId: 3, status: "confirmed" } as any);
    await expect(
      scrapPalletService.update({
        palletScrapId: 3,
        dayCompleted: "2026-12-01",
        qtyPalletScrap: 80,
      }),
    ).rejects.toMatchObject({ statusCode: 400, errorCode: "INVALID_PALLET_SCRAP_STATUS" });
  });

  it("delete chỉ cho phép xóa khi pending/rejected và CHẶN xóa khi confirmed/allocated", async () => {
    const pendingReport = { palletScrapId: 10, status: "pending" };
    jest.mocked(scrapPalletRepository.findById).mockResolvedValueOnce(pendingReport as any);
    await scrapPalletService.delete({ palletScrapId: 10 });
    expect(scrapPalletRepository.deleteReport).toHaveBeenCalledWith(
      pendingReport as any,
      expect.anything(),
    );

    jest
      .mocked(scrapPalletRepository.findById)
      .mockResolvedValueOnce({ palletScrapId: 11, status: "confirmed" } as any);
    await expect(scrapPalletService.delete({ palletScrapId: 11 })).rejects.toMatchObject({
      statusCode: 400,
      errorCode: "INVALID_PALLET_SCRAP_STATUS",
    });

    jest
      .mocked(scrapPalletRepository.findById)
      .mockResolvedValueOnce({ palletScrapId: 12, status: "allocated" } as any);
    await expect(scrapPalletService.delete({ palletScrapId: 12 })).rejects.toMatchObject({
      statusCode: 400,
      errorCode: "INVALID_PALLET_SCRAP_STATUS",
    });
  });

  it("reject bắt buộc nhập rejectReason và allocate trực tiếp từ pending thành công, chặn rejected", async () => {
    await expect(
      scrapPalletService.reject({ palletScrapId: 5, rejectReason: "   " }),
    ).rejects.toMatchObject({ statusCode: 400, errorCode: "MISSING_REJECT_REASON" });

    jest
      .mocked(scrapPalletRepository.findById)
      .mockResolvedValueOnce({ palletScrapId: 6, status: "rejected" } as any);
    await expect(
      scrapPalletService.allocate({ palletScrapId: 6, actorName: "QC 1" }),
    ).rejects.toMatchObject({ statusCode: 400, errorCode: "INVALID_PALLET_SCRAP_STATUS" });

    const pendingReport = {
      palletScrapId: 8,
      dayCompleted: "2026-12-10",
      qtyPalletScrap: 100,
      status: "pending",
    };
    jest.mocked(scrapPalletRepository.findById).mockResolvedValueOnce(pendingReport as any);
    jest.mocked(productionReportRepository.getProductionReportPapers).mockResolvedValueOnce([
      {
        reportPaperId: 1,
        planningId: 1,
        qtyProduced: 100,
        PlanningPaper: { chooseMachine: "Máy 1800", runningPlan: 100 },
      },
    ] as any);
    jest
      .mocked(productionReportRepository.getPaperRequirementsByPlanningIds)
      .mockResolvedValueOnce([{ planningId: 1, totalRequiredQty: 1000 }] as any);
    jest
      .mocked(scrapPalletRepository.replaceAllocations)
      .mockImplementation(async (_id, rows) => rows as any);
    jest
      .mocked(scrapPalletRepository.updateReport)
      .mockResolvedValueOnce({ ...pendingReport, status: "allocated" } as any);

    const res = await scrapPalletService.allocate({ palletScrapId: 8, actorName: "QC 1" });
    expect(res.data.report.status).toBe("allocated");
    expect(res.data.summary.totalAllocatedScrapKg).toBe(100);
  });

  it("previewAllocate & allocate chặn ngày chưa có dữ liệu chạy giấy (400 NO_PRODUCTION_PAPER_USAGE)", async () => {
    jest.mocked(scrapPalletRepository.findById).mockResolvedValueOnce({
      palletScrapId: 7,
      dayCompleted: "2026-12-01",
      qtyPalletScrap: 100,
      status: "pending",
    } as any);
    jest.mocked(productionReportRepository.getProductionReportPapers).mockResolvedValueOnce([]);

    await expect(scrapPalletService.previewAllocate({ palletScrapId: 7 })).rejects.toMatchObject({
      statusCode: 400,
      errorCode: "NO_PRODUCTION_PAPER_USAGE",
    });

    jest.mocked(scrapPalletRepository.findById).mockResolvedValueOnce({
      palletScrapId: 7,
      dayCompleted: "2026-12-01",
      qtyPalletScrap: 100,
      status: "pending",
    } as any);
    jest.mocked(productionReportRepository.getProductionReportPapers).mockResolvedValueOnce([]);

    await expect(
      scrapPalletService.allocate({ palletScrapId: 7, actorName: "QC 1" }),
    ).rejects.toMatchObject({
      statusCode: 400,
      errorCode: "NO_PRODUCTION_PAPER_USAGE",
    });
    expect(CacheManager.clearByPrefix).not.toHaveBeenCalled();
  });

  it("allocate & re-allocate khóa dòng LOCK.UPDATE, thay thế allocations trong transaction và xóa đủ 3 nhóm cache Redis", async () => {
    const alreadyAllocatedReport = {
      palletScrapId: 9,
      dayCompleted: "2026-12-15",
      qtyPalletScrap: 100,
      status: "allocated",
    };
    jest
      .mocked(scrapPalletRepository.findById)
      .mockResolvedValueOnce(alreadyAllocatedReport as any);
    jest.mocked(productionReportRepository.getProductionReportPapers).mockResolvedValueOnce([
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
    ] as any);
    jest.mocked(productionReportRepository.getPaperRequirementsByPlanningIds).mockResolvedValueOnce([
      { planningId: 1, totalRequiredQty: 1000 },
      { planningId: 2, totalRequiredQty: 1000 },
      { planningId: 3, totalRequiredQty: 1000 },
    ] as any);
    jest
      .mocked(scrapPalletRepository.replaceAllocations)
      .mockImplementation(async (_id, rows) => rows as any);
    jest
      .mocked(scrapPalletRepository.updateReport)
      .mockResolvedValueOnce({ ...alreadyAllocatedReport, status: "allocated" } as any);

    const res = await scrapPalletService.allocate({ palletScrapId: 9, actorName: "QC Lead" });

    expect(scrapPalletRepository.findById).toHaveBeenCalledWith(
      9,
      expect.objectContaining({ lock: "UPDATE" }),
    );
    expect(scrapPalletRepository.replaceAllocations).toHaveBeenCalledWith(
      9,
      [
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
      ],
      expect.anything(),
    );
    expect(res.data.summary.totalAllocatedScrapKg).toBe(100);
    expect(CacheManager.clearByPrefix).toHaveBeenCalledWith("report:v2:production:");
    expect(CacheManager.clearByPrefix).toHaveBeenCalledWith("report:v3:prod_compare:2026:machine:");
    expect(CacheManager.clearByPrefix).toHaveBeenCalledWith("report:pe:2026:machine");
  });

  it("invalidateProductionReportCache xóa đúng 3 prefix cho năm tương ứng", async () => {
    await invalidateProductionReportCache("2025-08-20");
    expect(CacheManager.clearByPrefix).toHaveBeenCalledTimes(3);
    expect(CacheManager.clearByPrefix).toHaveBeenCalledWith("report:v2:production:");
    expect(CacheManager.clearByPrefix).toHaveBeenCalledWith("report:v3:prod_compare:2025:machine:");
    expect(CacheManager.clearByPrefix).toHaveBeenCalledWith("report:pe:2025:machine");
  });

  it("badgeController.countWaitingCheck(type=scrap) cộng dồn phiếu theo ca + phiếu pallet pending", async () => {
    jest.mocked(ScrapReport.count).mockResolvedValueOnce(4);
    jest.mocked(ScrapPalletReport.count).mockResolvedValueOnce(2);

    const json = jest.fn<any>();
    const status = jest.fn<any>(() => ({ json }));
    await countWaitingCheck(
      { query: { type: "scrap" } } as any,
      { status } as any,
      jest.fn(),
    );

    expect(status).toHaveBeenCalledWith(201);
    expect(json).toHaveBeenCalledWith(expect.objectContaining({ data: 6 }));
  });

  it("list hỗ trợ lọc nhiều trạng thái (pending,rejected) và chặn status lỗi trong chuỗi", async () => {
    jest.mocked(scrapPalletRepository.findAndCountReports).mockResolvedValueOnce({
      rows: [],
      count: 0,
    } as any);

    await scrapPalletService.list({ status: "pending, rejected", page: 1, pageSize: 35 });
    expect(scrapPalletRepository.findAndCountReports).toHaveBeenCalledWith(
      expect.objectContaining({ status: ["pending", "rejected"] }),
    );

    await expect(
      scrapPalletService.list({ status: "pending,bad_status", page: 1, pageSize: 35 }),
    ).rejects.toMatchObject({ statusCode: 400, errorCode: "INVALID_PALLET_SCRAP_STATUS" });
  });
});
