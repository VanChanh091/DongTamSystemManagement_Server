import { safeRedis } from "../assets/configs/connect/redis.connect";
import { CacheManager } from "../utils/helper/cache/cacheManager";
import { Order } from "../models/order/order";
import { Customer } from "../models/customer/customer";
import { PlanningPaper } from "../models/planning/planningPaper";
import { ReportPlanningPaper } from "../models/report/reportPlanningPaper";
import { InboundHistory } from "../models/warehouse/inboundHistory";
import { OutboundHistory } from "../models/warehouse/outbound/outboundHistory";
import { Inventory } from "../models/warehouse/inventory/inventory";
import { InventoryTransfers } from "../models/warehouse/inventory/inventoryTransfers";
import { MasterDictionary } from "../models/admin/masterDictionary";
import { syntheticRepository } from "../repository/synthetic/syntheticRepository";
import { syntheticReportRepository } from "../repository/synthetic/synthetic.reportRepository";
import { productionReportRepository } from "../repository/synthetic/productionReportRepository";
import { inventoryLogService } from "../service/inventory/inventoryLogService";
import { syntheticOrderService } from "../service/synthetic/synthetic.orderService";
import { syntheticPlanningService } from "../service/synthetic/synthetic.planningService";
import { statisticRevenueService } from "../service/synthetic/statistic/revenueService";
import {
  getPaperShiftDate,
  reportEffectiveUserId,
} from "../utils/helper/modelHelper/synthetic/revenueHelper";
import { productionReportService } from "../service/synthetic/statistic/productionReportService";
import {
  calculateEarnedMinutes,
  finalizeReportRow,
  createReportAccumulator,
} from "../utils/helper/modelHelper/synthetic/productionReportHelper";
import {
  calculateMetric,
  statisticErrProductionService,
} from "../service/synthetic/statistic/errProductionService";
import { jest, describe, it, expect, beforeEach, afterEach } from "@jest/globals";

const { syntheticReportRepository: actualSyntheticReportRepository } = jest.requireActual<
  typeof import("../repository/synthetic/synthetic.reportRepository")
>("../repository/synthetic/synthetic.reportRepository");

jest.mock("../assets/configs/connect/redis.connect", () => ({
  __esModule: true,
  default: {},
  safeRedis: { get: jest.fn(), set: jest.fn(), del: jest.fn() },
}));
jest.mock("../assets/configs/connect/meilisearch.connect", () => ({
  meiliClient: { index: jest.fn() },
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
jest.mock("../service/inventory/inventoryLogService", () => ({
  inventoryLogService: { followInventoryChange: jest.fn() },
}));

jest.mock("../models/order/order", () => ({ Order: { findAll: jest.fn(), update: jest.fn() } }));
jest.mock("../models/product/product", () => ({ Product: {} }));
jest.mock("../models/planning/planningPaper", () => ({
  PlanningPaper: { findAll: jest.fn(), update: jest.fn() },
}));
jest.mock("../models/warehouse/inventory/inventory", () => ({
  Inventory: { findAll: jest.fn(), bulkCreate: jest.fn() },
}));
jest.mock("../models/warehouse/inventory/inventoryTransfers", () => ({
  InventoryTransfers: { findAll: jest.fn(async () => []) },
}));
jest.mock("../models/admin/masterDictionary", () => ({
  MasterDictionary: { findAll: jest.fn(() => Promise.resolve([])) },
}));

jest.mock("../repository/synthetic/syntheticRepository", () => ({
  syntheticRepository: {
    getAllOrderByStatus: jest.fn(),
    getPlanningBoxDetail: jest.fn(),
    getAllSyntheticPlanning: jest.fn(),
    getSyntheticPlanningDetail: jest.fn(),
  },
}));
jest.mock("../repository/synthetic/synthetic.reportRepository", () => ({
  syntheticReportRepository: {
    getDailyOutboundRevenue: jest.fn(),
    getDailyApprovedOrders: jest.fn(),
    getDailyPaperProduction: jest.fn(),
    getDailyBoxProductionInbound: jest.fn(),
    getDailyProductionOutbound: jest.fn(),
    getAggregatedOutboundMultiYear: jest.fn(),
    getEmployeeErrorProduction: jest.fn(),
    getQcInspectionPaper: jest.fn(),
    getQcInspectionBox: jest.fn(),
    getReportPlanningPaper: jest.fn(),
    getReportPlanningBox: jest.fn(),
    getPaperRequirement: jest.fn(),
  },
}));
jest.mock("../repository/synthetic/productionReportRepository", () => ({
  productionReportRepository: {
    getProductionReportPapers: jest.fn(),
    getReportPapersByDayRange: jest.fn(),
    getPaperRequirementsByPlanningIds: jest.fn(),
    getScrapDataByDayRange: jest.fn(),
    getScrapReportsByDateRange: jest.fn(),
    getPalletScrapAllocationsByDateRange: jest.fn(),
    getQcErrorsByDayRange: jest.fn(),
    getQcErrorsByPlanningIds: jest.fn(),
    getDayPlanningsByDayRange: jest.fn(),
    getMachinePlannedDurations: jest.fn(),
    getProductionYearlyRaw: jest.fn(),
  },
}));
jest.mock("../repository/debt/debtRepository", () => ({
  debtRepository: { sumOutboundUnpaidByCustomer: jest.fn(async () => []) },
}));
jest.mock("../repository/orderRepository", () => ({
  orderRepository: { syncOrdersForMeili: jest.fn(async () => []) },
}));
jest.mock("../repository/planning/planningPaperRepository", () => ({
  planningPaperRepository: { syncAllPaperToMeili: jest.fn(async () => []) },
}));

describe("syntheticOrderService & syntheticPlanningService", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.mocked(CacheManager.check).mockResolvedValue({ isChanged: false } as any);
    jest.mocked(safeRedis.get).mockResolvedValue(null);
  });

  it("getAllOrderByStatus bỏ qua cache với trạng thái biến động 'accept'/'planning', dùng cache cho 'all'/'completed' và phân quyền đúng theo role", async () => {
    const saleManagerUser = { userId: 1, role: "manager", department: "Sale" };
    const accountantUser = { userId: 5, role: "user", department: "Accountant" };
    const saleUser = { userId: 10, role: "user", department: "Sale" };

    jest
      .mocked(syntheticRepository.getAllOrderByStatus)
      .mockResolvedValueOnce({ rows: [], count: 0 } as any);
    await syntheticOrderService.getAllOrderByStatus({
      page: 1,
      pageSize: 20,
      status: "accept",
      user: saleManagerUser,
    });
    expect(CacheManager.check).not.toHaveBeenCalled();
    expect(syntheticRepository.getAllOrderByStatus).toHaveBeenLastCalledWith(
      expect.objectContaining({ condition: {} }),
    );

    // allOrders = "all" dùng cache với key theo saleUserId cho Sale Manager
    jest
      .mocked(syntheticRepository.getAllOrderByStatus)
      .mockResolvedValueOnce({ rows: [], count: 0 } as any);
    await syntheticOrderService.getAllOrderByStatus({
      page: 1,
      pageSize: 20,
      status: [],
      allOrders: "all",
      user: saleManagerUser,
      saleUserId: 10,
    });
    expect(CacheManager.check).toHaveBeenCalled();
    expect(syntheticRepository.getAllOrderByStatus).toHaveBeenLastCalledWith(
      expect.objectContaining({ condition: { userId: 10 } }),
    );
    expect(safeRedis.set).toHaveBeenLastCalledWith(
      "syntheticOrder:all:userId:10:page:1",
      expect.any(String),
      "EX",
      1800,
    );

    // Sale thường luôn bị ép về userId của chính mình dù truyền saleUserId khác
    jest
      .mocked(syntheticRepository.getAllOrderByStatus)
      .mockResolvedValueOnce({ rows: [], count: 0 } as any);
    await syntheticOrderService.getAllOrderByStatus({
      page: 1,
      pageSize: 20,
      status: "completed",
      user: saleUser,
      saleUserId: 999,
    });
    expect(CacheManager.check).toHaveBeenCalled();
    expect(syntheticRepository.getAllOrderByStatus).toHaveBeenLastCalledWith(
      expect.objectContaining({ condition: { userId: 10 } }),
    );
    expect(safeRedis.set).toHaveBeenLastCalledWith(
      "syntheticOrder:completed:userId:10:page:1",
      expect.any(String),
      "EX",
      1800,
    );

    // Kế toán (role = user, department = Accountant): xem tất cả và bỏ qua saleUserId
    jest
      .mocked(syntheticRepository.getAllOrderByStatus)
      .mockResolvedValueOnce({ rows: [], count: 0 } as any);
    await syntheticOrderService.getAllOrderByStatus({
      page: 1,
      pageSize: 20,
      status: "completed",
      user: accountantUser,
      saleUserId: 10,
    });
    expect(syntheticRepository.getAllOrderByStatus).toHaveBeenLastCalledWith(
      expect.objectContaining({ condition: {} }),
    );
    expect(safeRedis.set).toHaveBeenLastCalledWith(
      "syntheticOrder:completed:userId:all:page:1",
      expect.any(String),
      "EX",
      1800,
    );
  });

  it("completeOrder kiểm tra 404, chưa xếp kế hoạch (400), qtyProduced = 0 (400), miễn trừ Phí Khác & reset tồn âm", async () => {
    jest.mocked(Order.findAll).mockResolvedValueOnce([]);
    await expect(syntheticOrderService.completeOrder(["DH1"])).rejects.toMatchObject({
      statusCode: 404,
      errorCode: "ORDERS_NOT_FOUND",
    });

    jest.mocked(Order.findAll).mockResolvedValueOnce([
      {
        orderId: "DH1",
        status: "accept",
        quantityManufacture: 100,
        Product: { typeProduct: "Thùng" },
      },
    ] as any);
    jest.mocked(InventoryTransfers.findAll).mockResolvedValueOnce([] as any);
    await expect(syntheticOrderService.completeOrder(["DH1"])).rejects.toMatchObject({
      statusCode: 400,
      errorCode: "INVALID_ORDER_STATUS",
    });

    jest.mocked(Order.findAll).mockResolvedValueOnce([
      {
        orderId: "DH1",
        status: "planning",
        quantityManufacture: 100,
        Product: { typeProduct: "Thùng" },
      },
    ] as any);
    jest
      .mocked(PlanningPaper.findAll)
      .mockResolvedValueOnce([
        { planningId: 1, runningPlan: 100, qtyProduced: 0, Order: { quantityManufacture: 100 } },
      ] as any);
    await expect(syntheticOrderService.completeOrder(["DH1"])).rejects.toMatchObject({
      statusCode: 400,
      errorCode: "ZERO_QTY_PRODUCED",
    });

    jest.mocked(Order.findAll).mockResolvedValueOnce([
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
    ] as any);
    jest
      .mocked(InventoryTransfers.findAll)
      .mockResolvedValueOnce([{ targetId: "DH_TRANSFERRED", totalTransferred: 50 }] as any);
    jest
      .mocked(PlanningPaper.findAll)
      .mockResolvedValueOnce([
        { planningId: 1, runningPlan: 100, qtyProduced: 100, Order: { quantityManufacture: 100 } },
        { planningId: 2, runningPlan: 0, qtyProduced: 0, Order: { quantityManufacture: 50 } },
      ] as any);
    jest
      .mocked(Inventory.findAll)
      .mockResolvedValueOnce([
        { inventoryId: 9, orderId: "DH1", qtyInventory: -5, qtyVariance: 0 },
      ] as any);

    await syntheticOrderService.completeOrder(["DH1", "DH_TRANSFERRED", "DH_FEE"]);
    expect(Inventory.bulkCreate).toHaveBeenCalledWith(
      [expect.objectContaining({ inventoryId: 9, qtyInventory: 0, qtyVariance: -5 })],
      expect.any(Object),
    );
    expect(inventoryLogService.followInventoryChange).toHaveBeenCalledWith(
      expect.objectContaining({ type: "ADJUSTMENT_OUTBOUND" }),
    );
  });

  it("syntheticPlanningService chặn INVALID_FIELD và trả rỗng khi không có PlanningBox", async () => {
    await expect(
      syntheticPlanningService.getSyntheticPlanningByFields({
        field: "bad",
        keyword: "a",
        page: 1,
        pageSize: 10,
      }),
    ).rejects.toMatchObject({ statusCode: 400, errorCode: "INVALID_FIELD" });

    jest
      .mocked(syntheticRepository.getSyntheticPlanningDetail)
      .mockResolvedValueOnce({ planningId: 1, PlanningBox: null } as any);
    expect((await syntheticPlanningService.getSyntheticPlanningDetail(1)).data).toEqual([]);
  });
});

describe("statisticRevenueService, productionReportService & statisticErrProductionService", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.mocked(safeRedis.get).mockResolvedValue(null);
  });

  it("revenueHelper.getPaperShiftDate dịch biên 05:59 vs 06:00 và reportEffectiveUserId phân quyền đúng", () => {
    expect(getPaperShiftDate(new Date("2026-12-10T05:59:00+07:00"))).toBe("2026-12-09");
    expect(getPaperShiftDate(new Date("2026-12-10T06:00:00+07:00"))).toBe("2026-12-10");
    expect(reportEffectiveUserId({ userId: 5, role: "user", department: "Sale" })).toBe(5);
    expect(
      reportEffectiveUserId({ userId: 5, role: "manager", department: "Production" }, 10),
    ).toBeNull();
  });

  it("getMultiYearRevenueReport chặn fromYear > toYear, khoảng > 3 năm và cho phép biên đúng 3 năm", async () => {
    await expect(
      statisticRevenueService.getMultiYearRevenueReport({
        fromYear: 2027,
        toYear: 2026,
        currentUser: { userId: 1, role: "admin" },
      } as any),
    ).rejects.toMatchObject({ statusCode: 400 });
    await expect(
      statisticRevenueService.getMultiYearRevenueReport({
        fromYear: 2023,
        toYear: 2026,
        currentUser: { userId: 1, role: "admin" },
      } as any),
    ).rejects.toMatchObject({ statusCode: 400 });

    jest.mocked(syntheticReportRepository.getAggregatedOutboundMultiYear).mockResolvedValueOnce([]);
    const ok = await statisticRevenueService.getMultiYearRevenueReport({
      fromYear: 2024,
      toYear: 2026,
      currentUser: { userId: 1, role: "admin" },
    } as any);
    expect(ok.years).toEqual([2024, 2025, 2026]);
  });

  it("getMonthlyRevenueReport áp dụng tỉ lệ 80% máy sóng + 20% nhập kho thùng", async () => {
    jest.mocked(syntheticReportRepository.getDailyApprovedOrders).mockResolvedValueOnce([]);
    jest.mocked(syntheticReportRepository.getDailyPaperProduction).mockResolvedValueOnce([
      {
        dayReport: "2026-12-10T08:00:00+07:00",
        totalPrice: 10_000_000,
        qtyProduced: 100,
        PlanningPaper: { runningPlan: 100, Order: { isBox: true, totalPrice: 10_000_000 } },
      },
    ] as any);
    jest
      .mocked(syntheticReportRepository.getDailyBoxProductionInbound)
      .mockResolvedValueOnce([
        { dateInbound: "2026-12-10T10:00:00+07:00", totalPrice: 10_000_000 },
      ] as any);
    jest.mocked(syntheticReportRepository.getDailyProductionOutbound).mockResolvedValueOnce([]);

    const res = await statisticRevenueService.getMonthlyRevenueReport({
      year: 2026,
      month: 12,
      currentUser: { userId: 1, role: "admin" },
    } as any);
    expect(res.summary.totalProduction).toBe(10_000_000);
    expect(syntheticReportRepository.getDailyApprovedOrders).toHaveBeenCalledWith(
      expect.objectContaining({
        excludeCustomerIds: ["TONQUANCUO0682", "DONGTAMXXX0776"],
      }),
    );
    expect(safeRedis.get).toHaveBeenCalledWith("report:v3:revenue_monthly:2026-12:all");
    expect(safeRedis.set).toHaveBeenCalledWith(
      "report:v3:revenue_monthly:2026-12:all",
      expect.any(String),
      "EX",
      expect.any(Number),
    );
  });

  it("getMonthlyRevenueReport truyền đúng effectiveUserId cho cả 4 hàm repository và dùng cache key v3", async () => {
    jest.mocked(syntheticReportRepository.getDailyApprovedOrders).mockResolvedValueOnce([]);
    jest.mocked(syntheticReportRepository.getDailyPaperProduction).mockResolvedValueOnce([]);
    jest.mocked(syntheticReportRepository.getDailyBoxProductionInbound).mockResolvedValueOnce([]);
    jest.mocked(syntheticReportRepository.getDailyProductionOutbound).mockResolvedValueOnce([]);

    await statisticRevenueService.getMonthlyRevenueReport({
      year: 2026,
      month: 12,
      targetUserId: 42,
      currentUser: { userId: 1, role: "admin" },
    } as any);

    expect(syntheticReportRepository.getDailyApprovedOrders).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 42 }),
    );
    expect(syntheticReportRepository.getDailyPaperProduction).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 42 }),
    );
    expect(syntheticReportRepository.getDailyBoxProductionInbound).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 42 }),
    );
    expect(syntheticReportRepository.getDailyProductionOutbound).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 42 }),
    );
    expect(safeRedis.get).toHaveBeenCalledWith("report:v3:revenue_monthly:2026-12:42");
    expect(safeRedis.set).toHaveBeenCalledWith(
      "report:v3:revenue_monthly:2026-12:42",
      expect.any(String),
      "EX",
      expect.any(Number),
    );
  });

  it("productionReportHelper, productionReportService & statisticErrProductionService (Ca 1/Ca 2 & bẫy chia 0)", async () => {
    expect(calculateEarnedMinutes({ reportQty: 0, runningPlan: 100, plannedDuration: 60 })).toBe(0);
    const row = finalizeReportRow(createReportAccumulator("Máy 1800"), 0, 0);
    expect(row.scrapRate).toBe(0);
    expect(row.qcErrorPerTon).toBe(0);

    jest.mocked(productionReportRepository.getProductionReportPapers).mockResolvedValueOnce([]);
    expect(
      (await productionReportService.getReportProduction({ startDate: "2026-12-10" })).data,
    ).toEqual({ machines: [], workers: [] });
    expect(safeRedis.set).not.toHaveBeenCalled();

    expect(calculateMetric(5, 0)).toEqual({ errorCount: 5, tonnage: 0, errorRate: 0 });
    expect(calculateMetric(2, 4)).toEqual({ errorCount: 2, tonnage: 4, errorRate: 50 });

    jest.mocked(syntheticReportRepository.getEmployeeErrorProduction).mockResolvedValueOnce(null);
    const notFoundEmp = await statisticErrProductionService.getMonthlyErrorReport({
      year: 2026,
      month: 12,
      type: "paper",
      employeeId: 999,
      currentUser: { userId: 1, role: "admin", fullName: "Admin" },
    });
    expect(notFoundEmp.data).toEqual([]);

    jest.mocked(MasterDictionary.findAll).mockResolvedValueOnce([]);
  });

  it("productionReportService tách 2 cột totalScrapKg + palletScrapKg cho Bảng Máy, tính chung % phế liệu và không ảnh hưởng Bảng Thợ", async () => {
    // 1. Kiểm tra finalizeReportRow: 10 tấn giấy, 100kg phế ca + 50kg phế pallet => % phế = 150 / (10 * 10) = 1.5%
    const acc = createReportAccumulator("Máy 1800");
    acc.totalPaperKg = 10000;
    const machineRowDirect = finalizeReportRow(acc, 100, 60, 50);
    expect(machineRowDirect.totalScrapKg).toBe(100);
    expect(machineRowDirect.palletScrapKg).toBe(50);
    expect(machineRowDirect.scrapRate).toBe(1.5);

    const workerRowDirect = finalizeReportRow(acc, 100, undefined, undefined);
    expect(workerRowDirect.totalScrapKg).toBe(100);
    expect(workerRowDirect.palletScrapKg).toBeUndefined();
    expect(workerRowDirect.scrapRate).toBe(1);

    // 2. Kiểm tra getReportProduction end-to-end với mock repository
    jest.mocked(productionReportRepository.getProductionReportPapers).mockResolvedValueOnce([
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
        dayReport: "2026-12-01T08:00:00+07:00",
        PlanningPaper: {
          planningId: 101,
          chooseMachine: "Máy 1800",
          runningPlan: 100,
          plannedDuration: 10,
          Order: { isBox: false, status: "completed", totalPrice: 10_000_000 },
        },
      },
    ] as any);
    jest
      .mocked(productionReportRepository.getPaperRequirementsByPlanningIds)
      .mockResolvedValueOnce([{ planningId: 101, totalRequiredQty: 10000 }] as any);
    jest.mocked(productionReportRepository.getScrapReportsByDateRange).mockResolvedValueOnce([
      {
        machine: "Máy 1800",
        reportedBy: "NGUYỄN VĂN A",
        totalQtyScrap: 100,
        dayCompleted: "2026-12-01T10:00:00+07:00",
      },
    ] as any);
    jest
      .mocked(productionReportRepository.getPalletScrapAllocationsByDateRange)
      .mockResolvedValueOnce([
        { machine: "Máy 1800", allocatedScrapKg: "50.00", dayCompleted: "2026-12-01" },
      ] as any);
    jest.mocked(productionReportRepository.getQcErrorsByPlanningIds).mockResolvedValueOnce([]);
    jest
      .mocked(productionReportRepository.getMachinePlannedDurations)
      .mockResolvedValueOnce([{ chooseMachine: "Máy 1800", plannedDuration: 10 }] as any);

    const dailyRes = await productionReportService.getReportProduction({
      startDate: "2026-12-01",
      endDate: "2026-12-01",
    });

    expect(dailyRes.data.machines).toHaveLength(1);
    expect(dailyRes.data.machines[0]).toMatchObject({
      dimensionKey: "Máy 1800",
      totalScrapKg: 100,
      palletScrapKg: 50,
      scrapRate: 1.5,
    });
    expect(dailyRes.data.workers).toHaveLength(1);
    expect(dailyRes.data.workers[0]).toMatchObject({
      dimensionKey: "NGUYỄN VĂN A",
      totalScrapKg: 100,
      scrapRate: 1,
    });
    expect(dailyRes.data.workers[0].palletScrapKg).toBeUndefined();

    // 3. Kiểm tra getProductionMultiYearComparison & getProductionEntityComparison gom tháng từ DATEONLY
    const yearlyPaperRows = [
      {
        reportPaperId: 2,
        planningId: 201,
        qtyProduced: 100,
        totalPrice: 5_000_000,
        totalLength: 200,
        durations: 10,
        averageSpeed: 20,
        shiftProduction: "Ca 1",
        shiftManagement: "THỢ B",
        reportedBy: "THỢ B",
        dayReport: "2026-03-01T08:00:00+07:00",
        PlanningPaper: {
          planningId: 201,
          chooseMachine: "Máy 1900",
          runningPlan: 100,
          plannedDuration: 10,
          Order: { isBox: false, status: "completed", totalPrice: 5_000_000 },
        },
      },
    ];
    jest
      .mocked(productionReportRepository.getProductionReportPapers)
      .mockResolvedValueOnce(yearlyPaperRows as any)
      .mockResolvedValueOnce(yearlyPaperRows as any);
    jest
      .mocked(productionReportRepository.getPaperRequirementsByPlanningIds)
      .mockResolvedValue([{ planningId: 201, totalRequiredQty: 5000 }] as any);
    jest.mocked(productionReportRepository.getScrapReportsByDateRange).mockResolvedValue([
      {
        machine: "Máy 1900",
        reportedBy: "THỢ B",
        totalQtyScrap: 40,
        dayCompleted: "2026-03-01T12:00:00+07:00",
      },
    ] as any);
    jest.mocked(productionReportRepository.getPalletScrapAllocationsByDateRange).mockResolvedValue([
      { machine: "Máy 1900", allocatedScrapKg: "35.00", dayCompleted: "2026-03-01" },
    ] as any);
    jest.mocked(productionReportRepository.getQcErrorsByPlanningIds).mockResolvedValue([]);
    jest.mocked(productionReportRepository.getMachinePlannedDurations).mockResolvedValue([]);

    const multiYearRes = await productionReportService.getProductionMultiYearComparison({
      years: [2026],
      target: "machine",
    });
    const marchMultiYear = multiYearRes.data.data[2026][2]; // Tháng 03 (index 2)
    expect(marchMultiYear.totalScrapKg).toBe(40);
    expect(marchMultiYear.palletScrapKg).toBe(35);
    expect(marchMultiYear.scrapRate).toBe(1.5); // (40 + 35) / (5 * 10) = 1.5

    const entityRes = await productionReportService.getProductionEntityComparison({
      year: 2026,
      target: "machine",
    });
    const m1900March = entityRes.data.entities[0].months[2];
    expect(m1900March.totalScrapKg).toBe(40);
    expect(m1900March.palletScrapKg).toBe(35);
    expect(m1900March.scrapRate).toBe(1.5);
  });
});

describe("syntheticReportRepository (lọc doanh số tháng theo Customer.userId)", () => {
  const range = {
    startDate: "2026-12-01 00:00:00",
    endDate: "2026-12-31 23:59:59",
  };

  beforeEach(() => {
    jest.clearAllMocks();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("lọc theo Customer.userId (không lọc Order.userId) khi truyền userId", async () => {
    jest.mocked(Order.findAll).mockResolvedValueOnce([] as any);
    const paperSpy = jest
      .spyOn(ReportPlanningPaper, "findAll")
      .mockResolvedValueOnce([] as any);
    const inboundSpy = jest
      .spyOn(InboundHistory, "findAll")
      .mockResolvedValueOnce([] as any);
    const outboundSpy = jest
      .spyOn(OutboundHistory, "findAll")
      .mockResolvedValueOnce([] as any);

    const expectedCustomerInclude = [
      {
        model: Customer,
        attributes: [],
        required: true,
        where: { userId: 7 },
      },
    ];

    await actualSyntheticReportRepository.getDailyApprovedOrders({ ...range, userId: 7 });
    const approvedOpts = jest.mocked(Order.findAll).mock.calls[0][0] as any;
    expect(approvedOpts.where).not.toHaveProperty("userId");
    expect(approvedOpts.include).toEqual(expectedCustomerInclude);

    await actualSyntheticReportRepository.getDailyPaperProduction({ ...range, userId: 7 });
    const paperOpts = paperSpy.mock.calls[0][0] as any;
    const paperOrderInclude = paperOpts.include[0].include[0];
    expect(paperOrderInclude.where).not.toHaveProperty("userId");
    expect(paperOrderInclude.include).toEqual(expectedCustomerInclude);

    await actualSyntheticReportRepository.getDailyBoxProductionInbound({ ...range, userId: 7 });
    const inboundOpts = inboundSpy.mock.calls[0][0] as any;
    const inboundOrderInclude = inboundOpts.include[0];
    expect(inboundOrderInclude.where).not.toHaveProperty("userId");
    expect(inboundOrderInclude.include).toEqual(expectedCustomerInclude);

    await actualSyntheticReportRepository.getDailyProductionOutbound({ ...range, userId: 7 });
    const outboundOpts = outboundSpy.mock.calls[0][0] as any;
    expect(outboundOpts.include).toEqual(expectedCustomerInclude);
  });

  it("không join bảng Customer khi không truyền userId (chế độ Tất cả)", async () => {
    jest.mocked(Order.findAll).mockResolvedValueOnce([] as any);
    const paperSpy = jest
      .spyOn(ReportPlanningPaper, "findAll")
      .mockResolvedValueOnce([] as any);
    const inboundSpy = jest
      .spyOn(InboundHistory, "findAll")
      .mockResolvedValueOnce([] as any);
    const outboundSpy = jest
      .spyOn(OutboundHistory, "findAll")
      .mockResolvedValueOnce([] as any);

    await actualSyntheticReportRepository.getDailyApprovedOrders(range);
    const approvedOpts = jest.mocked(Order.findAll).mock.calls[0][0] as any;
    expect(approvedOpts.where).not.toHaveProperty("userId");
    expect(approvedOpts.include).toBeUndefined();

    await actualSyntheticReportRepository.getDailyPaperProduction(range);
    const paperOpts = paperSpy.mock.calls[0][0] as any;
    const paperOrderInclude = paperOpts.include[0].include[0];
    expect(paperOrderInclude.where).not.toHaveProperty("userId");
    expect(paperOrderInclude.include).toBeUndefined();

    await actualSyntheticReportRepository.getDailyBoxProductionInbound(range);
    const inboundOpts = inboundSpy.mock.calls[0][0] as any;
    const inboundOrderInclude = inboundOpts.include[0];
    expect(inboundOrderInclude.where).not.toHaveProperty("userId");
    expect(inboundOrderInclude.include).toBeUndefined();

    await actualSyntheticReportRepository.getDailyProductionOutbound(range);
    const outboundOpts = outboundSpy.mock.calls[0][0] as any;
    expect(outboundOpts.include).toBeUndefined();
  });
});
