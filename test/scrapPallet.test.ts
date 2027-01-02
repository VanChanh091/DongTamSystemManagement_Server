import { jest, describe, it, expect, beforeEach } from "@jest/globals";
import { CacheManager } from "../utils/helper/cache/cacheManager";
import { productionReportRepository } from "../repository/synthetic/productionReportRepository";
import { scrapPalletRepository } from "../repository/production/scrapPalletRepository";
import {
  calculateMachinesPalletScrapByMonth,
  calculateMonthlyPalletRate,
  extractYearMonthFromDateOnly,
  getCalendarMonthDateRange,
  getMonthlyTotalPaperUsedKg,
  getShiftYearMonth,
} from "../utils/helper/modelHelper/synthetic/productionPaperUsageHelper";
import {
  invalidateProductionReportCache,
  scrapPalletService,
} from "../service/manufacture/scrapPalletService";
import { ScrapReport } from "../models/scrap/scrapReport";
import { ScrapPalletReport } from "../models/scrap/scrapPalletReport";
import {
  countScrapPending,
  countScrapRejected,
  countWaitingCheck,
} from "../controller/badge/badgeController";
import { allocateScrapPalletReport } from "../controller/user/scrap/scrapPalletController";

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

describe("productionPaperUsageHelper (monthly pallet scrap allocation)", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("calculateMonthlyPalletRate chia chính xác và chặn chia 0 / số âm / NaN", () => {
    expect(calculateMonthlyPalletRate({ totalPalletScrapKg: 200, totalPaperUsedKg: 4000 })).toBe(
      0.05,
    );
    expect(calculateMonthlyPalletRate({ totalPalletScrapKg: 200, totalPaperUsedKg: 0 })).toBe(0);
    expect(calculateMonthlyPalletRate({ totalPalletScrapKg: 0, totalPaperUsedKg: 4000 })).toBe(0);
    expect(calculateMonthlyPalletRate({ totalPalletScrapKg: -10, totalPaperUsedKg: 4000 })).toBe(0);
    expect(
      calculateMonthlyPalletRate({ totalPalletScrapKg: Number.NaN, totalPaperUsedKg: 4000 }),
    ).toBe(0);
  });

  it("getShiftYearMonth & extractYearMonthFromDateOnly & getCalendarMonthDateRange xử lý chuẩn biên ca 06:00", () => {
    expect(getShiftYearMonth("2026-06-01T05:59:59+07:00")).toBe("2026-05");
    expect(getShiftYearMonth("2026-06-01T06:00:00+07:00")).toBe("2026-06");
    expect(getShiftYearMonth("2027-01-01T05:59:59+07:00")).toBe("2026-12");
    expect(extractYearMonthFromDateOnly("2026-05-31")).toBe("2026-05");
    expect(extractYearMonthFromDateOnly(null)).toBeNull();
    expect(getCalendarMonthDateRange("2026-02")).toEqual({
      startDate: "2026-02-01",
      endDate: "2026-02-28",
    });
  });

  it("calculateMachinesPalletScrapByMonth cân bằng làm tròn trọn tháng (100kg / 3 máy = 33.34 + 33.33 + 33.33)", () => {
    const machineMonthlyPaperKg = new Map<string, Map<string, number>>([
      ["Máy 1350", new Map([["2026-05", 1000]])],
      ["Máy 1800", new Map([["2026-05", 1000]])],
      ["Máy 1900", new Map([["2026-05", 1000]])],
    ]);
    const monthlyTotalPaperKg = new Map([["2026-05", 3000]]);
    const monthlyTotalPalletScrapKg = new Map([["2026-05", 100]]);

    const allocated = calculateMachinesPalletScrapByMonth({
      machineMonthlyPaperKg,
      monthlyTotalPaperKg,
      monthlyTotalPalletScrapKg,
      reconcileFullRange: true,
    });

    expect(allocated.get("Máy 1350")).toBe(33.34);
    expect(allocated.get("Máy 1800")).toBe(33.33);
    expect(allocated.get("Máy 1900")).toBe(33.33);
  });

  it("calculateMachinesPalletScrapByMonth xử lý khoảng ngày lẻ (không ép tổng) và khoảng vắt qua 2 tháng", () => {
    const machineMonthlyPaperKg = new Map<string, Map<string, number>>([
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

    const allocated = calculateMachinesPalletScrapByMonth({
      machineMonthlyPaperKg,
      monthlyTotalPaperKg,
      monthlyTotalPalletScrapKg,
      reconcileFullRange: false,
    });

    // Máy 1350: 1000*0.02 + 2000*0.01 = 40; Máy 1800: 500*0.02 = 10
    expect(allocated.get("Máy 1350")).toBe(40);
    expect(allocated.get("Máy 1800")).toBe(10);
  });

  it("calculateMachinesPalletScrapByMonth an toàn khi tháng không có pallet hoặc tổng giấy = 0", () => {
    const machineMonthlyPaperKg = new Map<string, Map<string, number>>([
      ["Máy 1350", new Map([["2026-05", 1000]])],
    ]);

    const noPallet = calculateMachinesPalletScrapByMonth({
      machineMonthlyPaperKg,
      monthlyTotalPaperKg: new Map([["2026-05", 1000]]),
      monthlyTotalPalletScrapKg: new Map(),
      reconcileFullRange: true,
    });
    expect(noPallet.get("Máy 1350")).toBe(0);

    const zeroPaper = calculateMachinesPalletScrapByMonth({
      machineMonthlyPaperKg,
      monthlyTotalPaperKg: new Map([["2026-05", 0]]),
      monthlyTotalPalletScrapKg: new Map([["2026-05", 150]]),
      reconcileFullRange: true,
    });
    expect(zeroPaper.get("Máy 1350")).toBe(0);
  });

  it("getMonthlyTotalPaperUsedKg gom giấy sử dụng toàn xưởng pro-rata theo tháng ca sản xuất", async () => {
    jest.mocked(productionReportRepository.getProductionReportPapers).mockResolvedValueOnce([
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
    ] as any);
    jest.mocked(productionReportRepository.getPaperRequirementsByPlanningIds).mockResolvedValueOnce([
      { planningId: 10, totalRequiredQty: "1000" },
      { planningId: 20, totalRequiredQty: "2000" },
      { planningId: 30, totalRequiredQty: "1500" },
    ] as any);

    const res = await getMonthlyTotalPaperUsedKg({
      startYearMonth: "2026-05",
      endYearMonth: "2026-06",
    });
    expect(res.get("2026-05")).toBe(2500); // 500 + 2000
    expect(res.get("2026-06")).toBe(1500);
  });
});

describe("scrapPalletService (CRUD, duyệt QC phân bổ & xóa cache)", () => {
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

  it("update reset phiếu rejected về pending + xóa rejectReason và chặn sửa phiếu allocated", async () => {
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
      .mockResolvedValueOnce({ palletScrapId: 3, status: "allocated" } as any);
    await expect(
      scrapPalletService.update({
        palletScrapId: 3,
        dayCompleted: "2026-12-01",
        qtyPalletScrap: 80,
      }),
    ).rejects.toMatchObject({ statusCode: 400, errorCode: "INVALID_PALLET_SCRAP_STATUS" });
  });

  it("delete chỉ cho phép xóa khi pending/rejected và CHẶN xóa khi allocated", async () => {
    const pendingReport = { palletScrapId: 10, status: "pending" };
    jest.mocked(scrapPalletRepository.findById).mockResolvedValueOnce(pendingReport as any);
    await scrapPalletService.delete({ palletScrapId: 10 });
    expect(scrapPalletRepository.deleteReport).toHaveBeenCalledWith(
      pendingReport as any,
      expect.anything(),
    );

    jest
      .mocked(scrapPalletRepository.findById)
      .mockResolvedValueOnce({ palletScrapId: 12, status: "allocated" } as any);
    await expect(scrapPalletService.delete({ palletScrapId: 12 })).rejects.toMatchObject({
      statusCode: 400,
      errorCode: "INVALID_PALLET_SCRAP_STATUS",
    });
  });

  it("reject bắt buộc nhập rejectReason; allocate duyệt pending -> allocated kể cả khi ngày không có sản lượng giấy và chặn allocated/rejected", async () => {
    await expect(
      scrapPalletService.reject({ palletScrapId: 5, rejectReason: "   " }),
    ).rejects.toMatchObject({ statusCode: 400, errorCode: "MISSING_REJECT_REASON" });

    // Chặn rejected
    jest
      .mocked(scrapPalletRepository.findById)
      .mockResolvedValueOnce({ palletScrapId: 6, status: "rejected" } as any);
    await expect(
      scrapPalletService.allocate({ palletScrapId: 6, actorName: "QC 1" }),
    ).rejects.toMatchObject({ statusCode: 400, errorCode: "INVALID_PALLET_SCRAP_STATUS" });

    // Chặn phiếu đã allocated
    jest
      .mocked(scrapPalletRepository.findById)
      .mockResolvedValueOnce({ palletScrapId: 7, status: "allocated" } as any);
    await expect(
      scrapPalletService.allocate({ palletScrapId: 7, actorName: "QC 1" }),
    ).rejects.toMatchObject({ statusCode: 400, errorCode: "INVALID_PALLET_SCRAP_STATUS" });
    expect(CacheManager.clearByPrefix).not.toHaveBeenCalled();

    // Duyệt thành công từ pending mà KHÔNG cần query sản lượng giấy trong ngày
    const pendingReport = {
      palletScrapId: 8,
      dayCompleted: "2026-12-10",
      qtyPalletScrap: 100,
      status: "pending",
    };
    jest.mocked(scrapPalletRepository.findById).mockResolvedValueOnce(pendingReport as any);
    jest.mocked(scrapPalletRepository.updateReport).mockResolvedValueOnce({
      ...pendingReport,
      status: "allocated",
      allocatedBy: "QC 1",
    } as any);

    const res = await scrapPalletService.allocate({ palletScrapId: 8, actorName: "QC 1" });
    expect(scrapPalletRepository.findById).toHaveBeenLastCalledWith(
      8,
      expect.objectContaining({ lock: "UPDATE" }),
    );
    expect(productionReportRepository.getProductionReportPapers).not.toHaveBeenCalled();
    expect(res.data.status).toBe("allocated");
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

  it("badgeController.countScrapPending cộng dồn phiếu theo ca + phiếu pallet pending và countWaitingCheck chặn type=scrap", async () => {
    jest.mocked(ScrapReport.count).mockResolvedValueOnce(4);
    jest.mocked(ScrapPalletReport.count).mockResolvedValueOnce(2);

    const json = jest.fn<any>();
    const status = jest.fn<any>(() => ({ json }));
    await countScrapPending({} as any, { status } as any, jest.fn());

    expect(ScrapReport.count).toHaveBeenLastCalledWith({ where: { status: "pending" } });
    expect(ScrapPalletReport.count).toHaveBeenLastCalledWith({ where: { status: "pending" } });
    expect(status).toHaveBeenCalledWith(200);
    expect(json).toHaveBeenCalledWith(expect.objectContaining({ data: 6 }));

    const next = jest.fn();
    await countWaitingCheck({ query: { type: "scrap" } } as any, { status } as any, next);
    expect(next).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 400 }));
  });

  it("badgeController.countScrapRejected cộng dồn phiếu theo ca + phiếu pallet bị rejected", async () => {
    jest.mocked(ScrapReport.count).mockResolvedValueOnce(3);
    jest.mocked(ScrapPalletReport.count).mockResolvedValueOnce(2);

    const json = jest.fn<any>();
    const status = jest.fn<any>(() => ({ json }));
    await countScrapRejected({} as any, { status } as any, jest.fn());

    expect(ScrapReport.count).toHaveBeenLastCalledWith({ where: { status: "rejected" } });
    expect(ScrapPalletReport.count).toHaveBeenLastCalledWith({ where: { status: "rejected" } });
    expect(status).toHaveBeenCalledWith(200);
    expect(json).toHaveBeenCalledWith(expect.objectContaining({ data: 5 }));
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

  it("allocateScrapPalletReport đọc palletScrapId từ req.query (không đọc req.body)", async () => {
    const spy = jest.spyOn(scrapPalletService, "allocate").mockResolvedValueOnce({
      message: "Phân bổ phế liệu pallet thành công",
      data: { palletScrapId: 42, status: "allocated" } as any,
    });

    const json = jest.fn<any>();
    const status = jest.fn<any>(() => ({ json }));
    await allocateScrapPalletReport(
      {
        query: { palletScrapId: "42" },
        body: { palletScrapId: 999 },
        user: { fullName: "Quản Lý SX" },
      } as any,
      { status } as any,
      jest.fn(),
    );

    expect(spy).toHaveBeenCalledWith({ palletScrapId: 42, actorName: "Quản Lý SX" });
    expect(status).toHaveBeenCalledWith(200);
    spy.mockRestore();
  });
});
