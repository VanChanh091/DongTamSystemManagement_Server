import { CacheManager } from "../utils/helper/cache/cacheManager";
import { cancelInspectionTimers } from "../assets/configs/queue/inspection.queue";
import { Order } from "../models/order/order";
import { Inventory } from "../models/warehouse/inventory/inventory";
import { MachinePaper } from "../models/admin/machine/machinePaper";
import { PlanningPaper } from "../models/planning/planningPaper";
import { timeOverflowPlanning } from "../models/planning/timeOverflowPlanning";
import { PaperRequirementLayers } from "../models/planning/requirement/paper_requirement_layers";
import { InspectionRequest } from "../models/qualityControl/inspection/inspection_request";
import { planningPaperRepository } from "../repository/planning/planningPaperRepository";
import { planningBoxRepository } from "../repository/planning/planningBoxRepository";
import { planningStatusRepository } from "../repository/planning/planningStatusRepository";
import { systemConfigService } from "../service/admin/systemConfigService";
import { CrudHelper } from "../repository/helper/crud.helper.repository";
import { planningPaperService } from "../service/planning/planningPaperService";
import { planningBoxService } from "../service/planning/planningBoxService";
import { planningStatusService } from "../service/planning/planningStatusService";
import {
  calculateRequirementsSummary,
  paperRequirementService,
} from "../service/planning/paperRequirementService";
import { calculateTimeRunning } from "../service/planning/helper/timeRunningPaper";
import { addMinutes } from "../utils/helper/modelHelper/planning.timeRunning.helper";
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

jest.mock("../models/order/order", () => ({
  Order: { findOne: jest.fn(), update: jest.fn(), count: jest.fn() },
}));
jest.mock("../models/order/orderApproved", () => ({ OrderApproved: {} }));
jest.mock("../models/user/user", () => ({ User: {} }));
jest.mock("../models/warehouse/inventory/inventory", () => ({ Inventory: { findOne: jest.fn() } }));
jest.mock("../models/planning/planningPaper", () => ({
  PlanningPaper: { findAll: jest.fn(), findByPk: jest.fn(), update: jest.fn(), destroy: jest.fn() },
}));
jest.mock("../models/planning/planningBox", () => ({ PlanningBox: { destroy: jest.fn() } }));
jest.mock("../models/planning/planningBoxMachineTime", () => ({
  PlanningBoxTime: { findAll: jest.fn(), update: jest.fn(), destroy: jest.fn() },
}));
jest.mock("../models/planning/timeOverflowPlanning", () => ({
  timeOverflowPlanning: { findAll: jest.fn(), create: jest.fn(), destroy: jest.fn() },
}));
jest.mock("../models/planning/requirement/paperRequirements", () => ({
  PaperRequirements: { findAll: jest.fn(), findOne: jest.fn(), update: jest.fn() },
}));
jest.mock("../models/planning/requirement/paper_requirement_layers", () => ({
  PaperRequirementLayers: { bulkCreate: jest.fn() },
}));
jest.mock("../models/admin/machine/machinePaper", () => ({
  MachinePaper: { findOne: jest.fn(), findAll: jest.fn() },
}));
jest.mock("../models/admin/machine/machineBox", () => ({ MachineBox: { findOne: jest.fn() } }));
jest.mock("../service/admin/systemConfigService", () => ({
  systemConfigService: {
    getValue: jest.fn(),
  },
}));
jest.mock("../models/qualityControl/inspection/inspection_request", () => ({
  InspectionRequest: { findAll: jest.fn(), update: jest.fn() },
}));

jest.mock("../repository/planning/planningPaperRepository", () => ({
  planningPaperRepository: {
    getPlanningPaper: jest.fn(),
    planningPaperTotals: jest.fn(),
    getPapersById: jest.fn(),
    getPapersByUpdateIndex: jest.fn(),
    syncAllPaperToMeili: jest.fn(),
    syncPaperFromOrderToMeili: jest.fn(),
    countObDetailByPlanningId: jest.fn(),
  },
}));
jest.mock("../repository/planning/planningBoxRepository", () => ({
  planningBoxRepository: {
    getPlanningBox: jest.fn(),
    getAllPlanningBox: jest.fn(),
    getBoxsById: jest.fn(),
    getBoxTimeByIds: jest.fn(),
    getBoxByPlanningBoxIds: jest.fn(),
    getBoxTimeToUpdateIndex: jest.fn(),
    syncAllBoxToMeili: jest.fn(),
    getLastPlanning: jest.fn(),
  },
}));
jest.mock("../repository/planning/planningStatusRepository", () => ({
  planningStatusRepository: {
    getOrderAccept: jest.fn(),
    findOrderById: jest.fn(),
    getStopByIds: jest.fn(),
  },
}));
jest.mock("../repository/planning/paperRequirementRepository", () => ({
  paperRequirementRepo: {
    getAllPaperRequirements: jest.fn(),
    getLayersByRequirementId: jest.fn(),
    sumTotalRequiredRequirement: jest.fn(),
  },
}));
jest.mock("../repository/helper/crud.helper.repository", () => ({
  CrudHelper: {
    findOne: jest.fn(),
    createData: jest.fn(),
    bulkCreate: jest.fn(),
    updateData: jest.fn(),
    destroyData: jest.fn(),
  },
}));

describe("planningPaperService", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.mocked(CacheManager.check).mockResolvedValue({ isChanged: false } as any);
  });

  it("applyPlanningSortAndOverflow tách sorted/unsorted, nhân bản overflow và ẩn trường nhạy cảm", () => {
    const raw = [
      {
        planningId: 1,
        sortPlanning: null,
        ghepKho: 120,
        runningPlan: 500,
        quantityManufacture: 500,
        Order: { quantityManufacture: 500, totalPrice: 1e6, totalPriceVAT: 1.1e6 },
        timeOverFlow: null,
        toJSON() {
          return { ...this };
        },
      },
      {
        planningId: 2,
        sortPlanning: 1,
        ghepKho: 100,
        runningPlan: 200,
        quantityManufacture: 200,
        Order: { quantityManufacture: 200, totalPrice: 5e5, totalPriceVAT: 5.5e5 },
        timeOverFlow: {
          overflowDayStart: "2026-12-02",
          overflowTimeRunning: "08:00",
          overflowDayCompleted: null,
        },
        toJSON() {
          return { ...this };
        },
      },
    ];
    const result = planningPaperService.applyPlanningSortAndOverflow(raw);
    expect(result).toHaveLength(3);
    expect(result[0].planningId).toBe(2);
    expect(result[1].isOverflow).toBe(true);
    expect(result[1]).not.toHaveProperty("runningPlan");
    expect(result[2].planningId).toBe(1);
  });

  it("changeMachinePlanning chặn thiếu máy, máy sai và đơn 1 lớp chạy máy tấm", async () => {
    await expect(planningPaperService.changeMachinePlanning([1], "  ")).rejects.toMatchObject({
      statusCode: 400,
      errorCode: "INVALID_MACHINE",
    });
    jest.mocked(MachinePaper.findOne).mockResolvedValueOnce(null);
    await expect(planningPaperService.changeMachinePlanning([1], "Máy Ảo")).rejects.toMatchObject({
      statusCode: 400,
      errorCode: "INVALID_MACHINE",
    });

    jest.mocked(MachinePaper.findOne).mockResolvedValueOnce({ machineName: "Máy 1800" } as any);
    jest
      .mocked(planningPaperRepository.getPapersById)
      .mockResolvedValueOnce([{ planningId: 1, Order: { flute: "1E" } }] as any);
    await expect(planningPaperService.changeMachinePlanning([1], "Máy 1800")).rejects.toMatchObject(
      {
        statusCode: 400,
        errorCode: "INVALID_MACHINE_FOR_FLUTE",
      },
    );
  });

  it("completePlanningPaper kiểm tra biên qtyProduced == runningPlan, LACK_QUANTITY và hủy timer QC", async () => {
    jest
      .mocked(planningPaperRepository.getPapersById)
      .mockResolvedValueOnce([
        {
          planningId: 1,
          orderId: "DH1",
          status: "requested",
          runningPlan: 100,
          qtyProduced: 99,
          Order: { quantityManufacture: 1 },
        },
      ] as any);
    await expect(planningPaperService.completePlanningPaper(1, false)).rejects.toMatchObject({
      statusCode: 400,
      errorCode: "LACK_QUANTITY",
    });

    jest
      .mocked(planningPaperRepository.getPapersById)
      .mockResolvedValueOnce([
        {
          planningId: 1,
          orderId: "DH1",
          status: "requested",
          runningPlan: 100,
          qtyProduced: 100,
          Order: { quantityManufacture: 0 },
        },
      ] as any);
    jest.mocked(timeOverflowPlanning.findAll).mockResolvedValueOnce([]);
    jest.mocked(InspectionRequest.findAll).mockResolvedValueOnce([{ inspectionId: 77 }] as any);
    await planningPaperService.completePlanningPaper(1, false);
    expect(cancelInspectionTimers).toHaveBeenCalledWith(77);

    jest
      .mocked(planningPaperRepository.getPapersById)
      .mockResolvedValueOnce([
        {
          planningId: 2,
          orderId: "DH2",
          status: "planning",
          runningPlan: 50,
          qtyProduced: 0,
          Order: { quantityManufacture: 0 },
        },
      ] as any);
    await expect(planningPaperService.completePlanningPaper(2, true)).rejects.toMatchObject({
      statusCode: 400,
      errorCode: "PLANNING_NOT_PRODUCED",
    });

    jest
      .mocked(planningPaperRepository.getPapersById)
      .mockResolvedValueOnce([
        {
          planningId: 2,
          orderId: "DH2",
          status: "planning",
          runningPlan: 0,
          qtyProduced: 0,
          Order: { quantityManufacture: 50 },
        },
      ] as any);
    jest.mocked(timeOverflowPlanning.findAll).mockResolvedValueOnce([]);
    jest.mocked(InspectionRequest.findAll).mockResolvedValueOnce([]);
    await planningPaperService.completePlanningPaper(2, true);
  });

  it("pauseOrAcceptLackQtyPLanning chặn reject có sản lượng (409) và stop đã xuất kho (409)", async () => {
    jest
      .mocked(planningPaperRepository.getPapersById)
      .mockResolvedValueOnce([{ planningId: 1, orderId: "DH1", qtyProduced: 10 }] as any);
    jest.mocked(CrudHelper.findOne).mockResolvedValueOnce({ orderId: "DH1" } as any);
    await expect(
      planningPaperService.pauseOrAcceptLackQtyPLanning({
        planningIds: [1],
        newStatus: "reject",
        username: "a",
      }),
    ).rejects.toMatchObject({ statusCode: 409, errorCode: "CANNOT_REJECT_PRODUCED_PLANNING" });

    jest
      .mocked(planningPaperRepository.getPapersById)
      .mockResolvedValueOnce([{ planningId: 1, orderId: "DH1", qtyProduced: 0 }] as any);
    jest.mocked(CrudHelper.findOne).mockResolvedValueOnce({ orderId: "DH1" } as any);
    jest.mocked(planningPaperRepository.countObDetailByPlanningId).mockResolvedValueOnce(1);
    await expect(
      planningPaperService.pauseOrAcceptLackQtyPLanning({
        planningIds: [1],
        newStatus: "stop",
        username: "a",
      }),
    ).rejects.toMatchObject({ statusCode: 409, errorCode: "PLANNING_HAS_OUTBOUND_DETAILS" });
  });
});

describe("planningBoxService, planningStatusService, paperRequirementService & timeRunning", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("planningBoxService: completePlanningBox & acceptLackQtyBox kiểm tra thiếu SL và chưa sắp xếp", async () => {
    jest
      .mocked(planningBoxRepository.getBoxsById)
      .mockResolvedValueOnce([
        {
          planningBoxId: 1,
          qtyProduced: 50,
          runningPlan: 100,
          status: "requested",
          PlanningBox: { orderId: "DH1" },
        },
      ] as any);
    await expect(planningBoxService.completePlanningBox(1, "Máy In")).rejects.toMatchObject({
      statusCode: 400,
      errorCode: "LACK_QUANTITY",
    });

    jest
      .mocked(planningBoxRepository.getBoxsById)
      .mockResolvedValueOnce([
        { planningBoxId: 1, sortPlanning: null, status: "requested" },
      ] as any);
    await expect(
      planningBoxService.acceptLackQtyBox([1], "lackOfQty", "Máy In"),
    ).rejects.toMatchObject({
      statusCode: 409,
      errorCode: "CANNOT_PAUSE_NO_SORT",
    });
  });

  it("planningBoxService.getPlanningBoxSorted: đặt qtyPaper, runningPlan và totalPrice bằng 0 cho phần tràn giờ", async () => {
    const bt = {
      boxTimeId: 10,
      machine: "Máy Dán",
      sortPlanning: 1,
      runningPlan: 35200,
      qtyProduced: 0,
      dayStart: "2026-12-21",
      dayCompleted: null,
      timeRunning: "22:00:00",
      toJSON() {
        return { ...this };
      },
    };
    const planningRecord = {
      planningBoxId: 1,
      orderId: "176/12/26/D001",
      qtyPaper: 35200,
      Order: { flute: "3B", totalPrice: 5000000 },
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
          Order: { ...this.Order },
          boxTimes: [bt.toJSON()],
          timeOverFlow: this.timeOverFlow,
        };
      },
    };

    jest.mocked(planningBoxRepository.getAllPlanningBox).mockResolvedValueOnce([planningRecord] as any);

    const result = await planningBoxService.getPlanningBoxSorted("Máy Dán");
    expect(result).toHaveLength(2);
    expect(result[0].qtyPaper).toBe(35200);
    expect(result[0].boxTimes[0].runningPlan).toBe(35200);
    expect(result[0].Order.totalPrice).toBe(5000000);
    expect(result[1].isOverflow).toBe(true);
    expect(result[1].qtyPaper).toBe(0);
    expect(result[1].boxTimes[0].runningPlan).toBe(0);
    expect(result[1].Order.totalPrice).toBe(0);
  });

  it("planningStatusService: planningOrder tính định mức giấy và backOrderToReject chặn tồn kho != 0", async () => {
    jest
      .mocked(planningStatusRepository.findOrderById)
      .mockResolvedValueOnce({ orderId: "DH1", flute: "1E" } as any);
    await expect(
      planningStatusService.planningOrder("DH1", {
        chooseMachine: "Máy 1800",
        runningPlan: 100,
        ghepKho: 100,
      } as any),
    ).rejects.toMatchObject({ statusCode: 400, errorCode: "INVALID_MACHINE_FOR_FLUTE" });

    jest.mocked(planningStatusRepository.findOrderById).mockResolvedValueOnce({
      orderId: "DH2",
      flute: "3E",
      numberChild: 1,
      pricePaper: 2000,
      isBox: false,
    } as any);
    jest.mocked(MachinePaper.findOne).mockResolvedValueOnce({ machineId: 1 } as any);
    jest
      .mocked(systemConfigService.getValue)
      .mockResolvedValueOnce([
        {
          machineName: "Máy 1800",
          waveCrest: 1,
          waveCrestSoft: 1,
          lossInProcess: 2,
          lossInSheetingAndSlitting: 1,
        },
      ] as any)
      .mockResolvedValueOnce([
        {
          machineName: "Máy 1800",
          fluteE_1: 1.4,
          fluteE_2: 1.4,
          fluteB: 1.3,
          fluteC: 1.45,
          fluteA: 1.5,
        },
      ] as any);
    jest
      .mocked(CrudHelper.createData)
      .mockResolvedValueOnce({
        planningId: 10,
        chooseMachine: "Máy 1800",
        lengthPaperPlanning: 100,
        sizePaperPLaning: 50,
        runningPlan: 100,
      } as any)
      .mockResolvedValueOnce({ requirementId: 20 } as any);
    jest
      .mocked(planningPaperRepository.syncPaperFromOrderToMeili)
      .mockResolvedValueOnce(null as any);

    await planningStatusService.planningOrder("DH2", {
      chooseMachine: "Máy 1800",
      runningPlan: 100,
      ghepKho: 50,
      lengthPaperPlanning: 100,
      sizePaperPLaning: 50,
      day: "N120",
      songE: "X110",
      matE: "M120",
    } as any);
    expect(CrudHelper.bulkCreate).toHaveBeenCalled();

    jest.mocked(planningStatusRepository.findOrderById).mockResolvedValueOnce({
      orderId: "DH_2E",
      flute: "2E",
      numberChild: 1,
      pricePaper: 2000,
      isBox: false,
    } as any);
    jest.mocked(MachinePaper.findOne).mockResolvedValueOnce({ machineId: 2 } as any);
    jest
      .mocked(systemConfigService.getValue)
      .mockResolvedValueOnce([
        {
          machineName: "Máy 2 Lớp",
          lossInProcess: 2,
          lossInSheetingAndSlitting: 1,
          waveCrest: 1,
          waveCrestSoft: 1,
        },
      ] as any)
      .mockResolvedValueOnce([
        {
          machineName: "Máy 2 Lớp",
          fluteE_1: 1.3,
          fluteE_2: 1.3,
          fluteB: 1.35,
          fluteC: 1.45,
          fluteA: 1.5,
        },
      ] as any);
    jest
      .mocked(CrudHelper.createData)
      .mockResolvedValueOnce({
        planningId: 11,
        chooseMachine: "Máy 2 Lớp",
        lengthPaperPlanning: 100,
        sizePaperPLaning: 50,
        runningPlan: 100,
      } as any)
      .mockResolvedValueOnce({ requirementId: 21 } as any);
    jest
      .mocked(planningPaperRepository.syncPaperFromOrderToMeili)
      .mockResolvedValueOnce(null as any);

    await planningStatusService.planningOrder("DH_2E", {
      chooseMachine: "Máy 2 Lớp",
      runningPlan: 100,
      ghepKho: 150,
      lengthPaperPlanning: 100,
      sizePaperPLaning: 50,
      dayReplace: "",
      songEReplace: "EMDP100",
      matEReplace: "MDP100",
    } as any);
    expect(CrudHelper.bulkCreate).toHaveBeenLastCalledWith(
      expect.objectContaining({
        model: PaperRequirementLayers,
        data: [
          expect.objectContaining({
            layerIndex: 1,
            layerRole: "FLUTE_1",
            paperCode: "MDP100",
            weightGsm: 100,
            fluteType: "E",
          }),
          expect.objectContaining({
            layerIndex: 2,
            layerRole: "TOP",
            paperCode: "MDP100",
            weightGsm: 100,
            fluteType: null,
          }),
        ],
      }),
    );

    jest.mocked(Order.findOne).mockResolvedValueOnce({ orderId: "DH1", userId: 1 } as any);
    jest.mocked(PlanningPaper.findAll).mockResolvedValueOnce([{ qtyProduced: 0 }] as any);
    jest.mocked(Inventory.findOne).mockResolvedValueOnce({ valueInventory: 50000 } as any);
    await expect(
      planningStatusService.backOrderToReject({ user: {} } as any, "DH1"),
    ).rejects.toMatchObject({
      statusCode: 400,
      errorCode: "INVENTORY_VALUE_NOT_ZERO",
    });
  });

  it("paperRequirementService & addMinutes / calculateTimeRunning", async () => {
    expect(
      (
        await paperRequirementService.getPaperRequirementByField({
          machine: "M1",
          field: "orderId",
          keyword: "   ",
        })
      ).data,
    ).toEqual([]);
    const summary = calculateRequirementsSummary([
      { totalRequiredQty: 10.125, totalPrice: 100.4, ghepKho: 120 },
      { totalRequiredQty: 5.125, totalPrice: 200.6, ghepKho: 120 },
    ]);
    expect(summary.totalRequiredQty).toBe(15.25);

    const end = addMinutes(new Date(2026, 11, 1, 11, 20, 0), 20);
    expect(end.getHours()).toBe(12);
    expect(end.getMinutes()).toBe(10);

    await expect(
      calculateTimeRunning({
        plannings: [
          {
            planningId: 1,
            status: "planning",
            ghepKho: 100,
            runningPlan: 100,
            lengthPaperPlanning: 100,
            Order: { dvt: "Tấm", flute: "3E" },
          },
        ],
        machineMap: {
          m2: { speed3Layer: 0, machinePerformance: 100, timeChangeSize: 5, timeChangeSameSize: 2 },
        },
        machine: "Máy 1800",
        dayStart: "2026-12-01",
        timeStart: "08:00",
        totalTimeWorking: 8,
        transaction: {} as any,
      }),
    ).rejects.toMatchObject({ statusCode: 400, errorCode: "INVALID_MACHINE_CONFIG" });
  });
});
