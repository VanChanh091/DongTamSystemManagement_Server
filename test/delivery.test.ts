import { safeRedis } from "../assets/configs/connect/redis.connect";
import { CacheManager } from "../utils/helper/cache/cacheManager";
import { OutboundDetail } from "../models/warehouse/outbound/outboundDetail";
import { PlanningPaper } from "../models/planning/planningPaper";
import { DeliveryRequest } from "../models/delivery/deliveryRequest";
import { DeliveryPlan } from "../models/delivery/deliveryPlan";
import { DeliveryItem } from "../models/delivery/deliveryItem";
import { deliveryRepository } from "../repository/deliveryRepository";
import { inventoryRepository } from "../repository/warehouse/inventoryRepository";
import { orderRepository } from "../repository/orderRepository";
import { warehouseRepository } from "../repository/warehouse/warehouseRepository";
import { manufactureRepo } from "../repository/production/manufactureRepository";
import { planningPaperRepository } from "../repository/planning/planningPaperRepository";
import { meiliService } from "../service/system/meiliService";
import { deliveryRequestService } from "../service/delivery/deliveryRequestService";
import { deliveryScheduleService } from "../service/delivery/deliveryScheduleService";
import { deliveryEstimateService } from "../service/delivery/deliveryEstimateService";
import { jest, describe, it, expect, beforeEach } from "@jest/globals";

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
jest.mock("../utils/helper/modelHelper/order/orderHelpers", () => ({
  calculateVolume: jest.fn(async () => 1.25),
}));

jest.mock("../models/order/order", () => ({ Order: { update: jest.fn() } }));
jest.mock("../models/planning/planningPaper", () => ({
  PlanningPaper: { findAll: jest.fn(), findByPk: jest.fn(), update: jest.fn() },
}));
jest.mock("../models/planning/planningBox", () => ({
  PlanningBox: { findAll: jest.fn(), update: jest.fn() },
}));
jest.mock("../models/planning/planningBoxMachineTime", () => ({ PlanningBoxTime: {} }));
jest.mock("../models/qualityControl/qcSession", () => ({ QcSession: { update: jest.fn() } }));
jest.mock("../models/warehouse/outbound/outboundDetail", () => ({
  OutboundDetail: { findOne: jest.fn() },
}));
jest.mock("../models/delivery/deliveryRequest", () => ({
  DeliveryRequest: {
    findAll: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    destroy: jest.fn(),
    count: jest.fn(),
  },
}));
jest.mock("../models/delivery/deliveryPlan", () => ({ DeliveryPlan: { update: jest.fn() } }));
jest.mock("../models/delivery/deliveryItem", () => ({
  DeliveryItem: { findAll: jest.fn(), findByPk: jest.fn(), update: jest.fn() },
}));

jest.mock("../repository/deliveryRepository", () => ({
  deliveryRepository: {
    getDeliveryRequest: jest.fn(),
    getDeliveryPlanByDate: jest.fn(),
    findOrCreateDeliveryPlan: jest.fn(),
    destroyItemById: jest.fn(),
    updateRequestStatus: jest.fn(),
    bulkUpsert: jest.fn(),
    findOneDeliveryPlanByDate: jest.fn(),
    updateDeliveryItemById: jest.fn(),
    getDeliveryPlanByIds: jest.fn(),
    getAllDeliveryPlanByDate: jest.fn(),
    searchOrderIdInDeliveryItem: jest.fn(),
    getDeliveryItemsById: jest.fn(),
    getDeliveryItemToUpdateStatus: jest.fn(),
    getDeliveryItemByIds: jest.fn(),
    deliveryCount: jest.fn(),
    syncManyDeliveryRequestForMeili: jest.fn(async () => []),
    getPlanningEstimateTime: jest.fn(),
    getPlanningEstimateByField: jest.fn(),
    getPaperWaitingRegister: jest.fn(),
    syncDeliveryRequestForMeili: jest.fn(),
  },
}));
jest.mock("../repository/warehouse/inventoryRepository", () => ({
  inventoryRepository: { findByOrderIds: jest.fn() },
}));
jest.mock("../repository/warehouse/warehouseRepository", () => ({
  warehouseRepository: { getInboundSumByPlanning: jest.fn() },
}));
jest.mock("../repository/orderRepository", () => ({
  orderRepository: { getOrdersByIds: jest.fn(), syncOrdersForMeili: jest.fn(async () => []) },
}));
jest.mock("../repository/production/manufactureRepository", () => ({
  manufactureRepo: { getEmployeeByCode: jest.fn() },
}));
jest.mock("../repository/planning/planningPaperRepository", () => ({
  planningPaperRepository: {
    syncPaperFromOrderToMeili: jest.fn(),
    syncAllPaperToMeili: jest.fn(async () => []),
  },
}));

describe("deliveryRequestService, deliveryScheduleService & deliveryEstimateService", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.mocked(CacheManager.check).mockResolvedValue({ isChanged: false } as any);
    jest.mocked(safeRedis.get).mockResolvedValue(null);
  });

  it("createDeliveryPlan chặn item đã xuất kho (400) & backDeliveryRequest reset về none", async () => {
    jest
      .mocked(deliveryRepository.findOrCreateDeliveryPlan)
      .mockResolvedValueOnce([
        {
          deliveryId: 1,
          DeliveryItems: [
            { deliveryItemId: 10, requestId: 100, DeliveryRequest: { planningId: 5 } },
          ],
        },
      ] as any);
    jest.mocked(OutboundDetail.findOne).mockResolvedValueOnce({ outboundDetailId: 99 } as any);
    await expect(
      deliveryRequestService.createDeliveryPlan({
        deliveryDate: new Date("2026-12-10"),
        items: [],
      }),
    ).rejects.toMatchObject({
      errorCode: "HAS_DELIVERY_ITEM_OUTBOUND",
    });

    jest
      .mocked(deliveryRepository.getDeliveryPlanByIds)
      .mockResolvedValueOnce([{ requestId: 1, planningId: 5 }] as any);
    jest.mocked(DeliveryRequest.count).mockResolvedValueOnce(0);
    await deliveryRequestService.backDeliveryRequest(1);
    expect(PlanningPaper.update).toHaveBeenCalledWith(
      { deliveryPlanned: "none" },
      expect.any(Object),
    );
  });

  it("deliveryScheduleService: sort tên xe theo tấn & biên totalQtyOutbound >= quantityManufacture", async () => {
    jest.mocked(deliveryRepository.getAllDeliveryPlanByDate).mockResolvedValueOnce([
      {
        deliveryId: 1,
        DeliveryItems: [
          { sequence: "1", Vehicle: { vehicleName: "Xe D 5 Tấn 2" }, idxOrder: 1 },
          { sequence: "1", Vehicle: { vehicleName: "Xe D 1.9 Tấn" }, idxOrder: 2 },
          { sequence: "1", Vehicle: { vehicleName: "Xe D 5 Tấn 1" }, idxOrder: 1 },
        ],
      },
    ] as any);
    const sorted = await deliveryScheduleService.getAllScheduleDelivery(new Date("2026-12-10"));
    expect(sorted.data[0].DeliveryItems.map((i: any) => i.Vehicle.vehicleName)).toEqual([
      "Xe D 1.9 Tấn",
      "Xe D 5 Tấn 1",
      "Xe D 5 Tấn 2",
    ]);

    jest
      .mocked(deliveryRepository.getDeliveryItemToUpdateStatus)
      .mockResolvedValueOnce([
        {
          deliveryItemId: 1,
          requestId: 10,
          status: "prepared",
          DeliveryRequest: { PlanningPaper: { planningId: 5, orderId: "DH1", hasBox: false } },
        },
      ] as any);
    jest
      .mocked(inventoryRepository.findByOrderIds)
      .mockResolvedValueOnce([{ orderId: "DH1", totalQtyOutbound: 100 }] as any);
    jest
      .mocked(orderRepository.getOrdersByIds)
      .mockResolvedValueOnce([{ orderId: "DH1", quantityManufacture: 100 }] as any);
    jest
      .mocked(PlanningPaper.findByPk)
      .mockResolvedValueOnce({ planningId: 5, orderId: "DH1" } as any);
    jest.mocked(deliveryRepository.deliveryCount).mockResolvedValueOnce(0);
    await deliveryScheduleService.cancelOrCompleteDeliveryPlan({
      deliveryId: 1,
      itemIds: [1],
      action: "complete",
    });
    expect(PlanningPaper.update).toHaveBeenCalledWith(
      { deliveryPlanned: "delivered" },
      expect.any(Object),
    );
    expect(DeliveryPlan.update).toHaveBeenCalledWith({ status: "completed" }, expect.any(Object));

    jest
      .mocked(DeliveryItem.findAll)
      .mockResolvedValueOnce([{ deliveryItemId: 1, status: "requested" }] as any);
    jest.mocked(manufactureRepo.getEmployeeByCode).mockResolvedValueOnce(null);
    await expect(
      deliveryScheduleService.requestOrPreparedGoods({
        deliveryItemIds: [1],
        isRequest: false,
        empCode: "NONE",
      }),
    ).rejects.toMatchObject({ statusCode: 404, errorCode: "EMPLOYEE_NOT_FOUND" });
  });

  it("deliveryEstimateService: lọc ca đêm 05:59, registerQtyDelivery & closePlanning", async () => {
    const filtered = deliveryEstimateService.filterPlanningEstimateTime({
      plannings: [
        { planningId: 1, status: "complete" },
        {
          planningId: 2,
          status: "planning",
          dayStart: "2026-12-09",
          hasBox: false,
          timeRunning: "23:00",
        },
        {
          planningId: 3,
          status: "planning",
          dayStart: "2026-12-10",
          hasBox: false,
          timeRunning: "05:59",
        },
      ],
      dayStart: new Date("2026-12-10"),
      estimateTime: "16:00",
    });
    expect(filtered.map((p) => p.planningId)).toEqual([1, 2]);

    await expect(
      deliveryEstimateService.registerQtyDelivery({ planningId: 1, qtyRegistered: 0, userId: 1 }),
    ).rejects.toMatchObject({
      errorCode: "MISSING_PARAMETERS",
    });

    jest.mocked(deliveryRepository.getPaperWaitingRegister).mockResolvedValueOnce({
      planningId: 1,
      orderId: "DH1",
      Order: { flute: "B", lengthPaperCustomer: 100, paperSizeCustomer: 50 },
    } as any);
    jest.mocked(DeliveryRequest.create).mockResolvedValueOnce({ requestId: 10 } as any);
    jest.mocked(deliveryRepository.syncDeliveryRequestForMeili).mockResolvedValueOnce({
      requestId: 10,
      status: "requested",
      PlanningPaper: {
        planningId: 1,
        Order: { orderId: "DH1", Customer: { customerName: "KH A" } },
      },
      User: { fullName: "Nguyen Van A" },
    } as any);
    jest
      .mocked(planningPaperRepository.syncPaperFromOrderToMeili)
      .mockResolvedValueOnce({ planningId: 1 } as any);

    const registerRes = await deliveryEstimateService.registerQtyDelivery({
      planningId: 1,
      qtyRegistered: 100,
      userId: 2,
      note: "test",
    });
    expect(registerRes).toEqual({ message: "Xác nhận đăng ký giao hàng thành công" });
    expect(meiliService.syncOrUpdateMeiliData).toHaveBeenCalledWith(
      expect.objectContaining({
        data: {
          requestId: 10,
          status: "requested",
          orderId: "DH1",
          customerName: "KH A",
          fullName: "Nguyen Van A",
        },
      }),
    );

    jest
      .mocked(PlanningPaper.findAll)
      .mockResolvedValueOnce([{ planningId: 1, orderId: "DH1", qtyProduced: 0 }] as any);
    jest.mocked(warehouseRepository.getInboundSumByPlanning).mockResolvedValueOnce([]);
    await expect(
      deliveryEstimateService.closePlanning({ planningIds: [1], isPaper: true }),
    ).rejects.toMatchObject({
      errorCode: "CANNOT_CLOSE_EMPTY_PAPER",
    });
  });

  it("getPlanningEstimateTime: sort theo dateRequestShipping và gom trọn ngày không tách qua 2 trang", async () => {
    jest.mocked(deliveryRepository.getPlanningEstimateTime).mockResolvedValueOnce([
      {
        planningId: 1,
        status: "complete",
        Order: {
          dateRequestShipping: "2026-12-14T00:00:00Z",
          Customer: { customerName: "Z" },
          orderSortValue: 1,
        },
      },
      {
        planningId: 2,
        status: "complete",
        Order: {
          dateRequestShipping: "2026-12-13T00:00:00Z",
          Customer: { customerName: "B" },
          orderSortValue: 1,
        },
      },
      {
        planningId: 3,
        status: "complete",
        Order: {
          dateRequestShipping: "2026-12-13T00:00:00Z",
          Customer: { customerName: "A" },
          orderSortValue: 2,
        },
      },
      {
        planningId: 4,
        status: "complete",
        Order: {
          dateRequestShipping: "2026-12-14T00:00:00Z",
          Customer: { customerName: "A" },
          orderSortValue: 1,
        },
      },
    ] as any);

    const page1 = await deliveryEstimateService.getPlanningEstimateTime({
      page: 1,
      pageSize: 3,
      dayStart: new Date("2026-12-12"),
      estimateTime: "17:00",
      userId: 1,
      all: "false",
    });

    expect(page1.totalPlannings).toBe(4);
    expect(page1.totalPages).toBe(2);
    expect(page1.startIndex).toBe(0);
    expect(page1.data.map((p: any) => p.planningId)).toEqual([3, 2]);
  });
});
