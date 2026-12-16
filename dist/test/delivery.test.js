"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const redis_connect_1 = require("../assets/configs/connect/redis.connect");
const cacheManager_1 = require("../utils/helper/cache/cacheManager");
const outboundDetail_1 = require("../models/warehouse/outbound/outboundDetail");
const planningPaper_1 = require("../models/planning/planningPaper");
const deliveryRequest_1 = require("../models/delivery/deliveryRequest");
const deliveryPlan_1 = require("../models/delivery/deliveryPlan");
const deliveryItem_1 = require("../models/delivery/deliveryItem");
const deliveryRepository_1 = require("../repository/deliveryRepository");
const inventoryRepository_1 = require("../repository/warehouse/inventoryRepository");
const orderRepository_1 = require("../repository/orderRepository");
const warehouseRepository_1 = require("../repository/warehouse/warehouseRepository");
const manufactureRepository_1 = require("../repository/production/manufactureRepository");
const planningPaperRepository_1 = require("../repository/planning/planningPaperRepository");
const meiliService_1 = require("../service/system/meiliService");
const deliveryRequestService_1 = require("../service/delivery/deliveryRequestService");
const deliveryScheduleService_1 = require("../service/delivery/deliveryScheduleService");
const deliveryEstimateService_1 = require("../service/delivery/deliveryEstimateService");
const globals_1 = require("@jest/globals");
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
globals_1.jest.mock("../utils/helper/modelHelper/surplusHelper", () => ({
    releaseOrderDepositSurplusForGroups: globals_1.jest.fn(async () => []),
}));
globals_1.jest.mock("../utils/helper/modelHelper/orderHelpers", () => ({
    calculateVolume: globals_1.jest.fn(async () => 1.25),
}));
globals_1.jest.mock("../models/order/order", () => ({ Order: { update: globals_1.jest.fn() } }));
globals_1.jest.mock("../models/planning/planningPaper", () => ({
    PlanningPaper: { findAll: globals_1.jest.fn(), findByPk: globals_1.jest.fn(), update: globals_1.jest.fn() },
}));
globals_1.jest.mock("../models/planning/planningBox", () => ({
    PlanningBox: { findAll: globals_1.jest.fn(), update: globals_1.jest.fn() },
}));
globals_1.jest.mock("../models/planning/planningBoxMachineTime", () => ({ PlanningBoxTime: {} }));
globals_1.jest.mock("../models/qualityControl/qcSession", () => ({ QcSession: { update: globals_1.jest.fn() } }));
globals_1.jest.mock("../models/warehouse/outbound/outboundDetail", () => ({
    OutboundDetail: { findOne: globals_1.jest.fn() },
}));
globals_1.jest.mock("../models/delivery/deliveryRequest", () => ({
    DeliveryRequest: {
        findAll: globals_1.jest.fn(),
        create: globals_1.jest.fn(),
        update: globals_1.jest.fn(),
        destroy: globals_1.jest.fn(),
        count: globals_1.jest.fn(),
    },
}));
globals_1.jest.mock("../models/delivery/deliveryPlan", () => ({ DeliveryPlan: { update: globals_1.jest.fn() } }));
globals_1.jest.mock("../models/delivery/deliveryItem", () => ({
    DeliveryItem: { findAll: globals_1.jest.fn(), findByPk: globals_1.jest.fn(), update: globals_1.jest.fn() },
}));
globals_1.jest.mock("../repository/deliveryRepository", () => ({
    deliveryRepository: {
        getDeliveryRequest: globals_1.jest.fn(),
        getDeliveryPlanByDate: globals_1.jest.fn(),
        findOrCreateDeliveryPlan: globals_1.jest.fn(),
        destroyItemById: globals_1.jest.fn(),
        updateRequestStatus: globals_1.jest.fn(),
        bulkUpsert: globals_1.jest.fn(),
        findOneDeliveryPlanByDate: globals_1.jest.fn(),
        updateDeliveryItemById: globals_1.jest.fn(),
        getDeliveryPlanByIds: globals_1.jest.fn(),
        getAllDeliveryPlanByDate: globals_1.jest.fn(),
        searchOrderIdInDeliveryItem: globals_1.jest.fn(),
        getDeliveryItemsById: globals_1.jest.fn(),
        getDeliveryItemToUpdateStatus: globals_1.jest.fn(),
        getDeliveryItemByIds: globals_1.jest.fn(),
        deliveryCount: globals_1.jest.fn(),
        syncManyDeliveryRequestForMeili: globals_1.jest.fn(async () => []),
        getPlanningEstimateTime: globals_1.jest.fn(),
        getPlanningEstimateByField: globals_1.jest.fn(),
        getPaperWaitingRegister: globals_1.jest.fn(),
        syncDeliveryRequestForMeili: globals_1.jest.fn(),
    },
}));
globals_1.jest.mock("../repository/warehouse/inventoryRepository", () => ({
    inventoryRepository: { findByOrderIds: globals_1.jest.fn() },
}));
globals_1.jest.mock("../repository/warehouse/warehouseRepository", () => ({
    warehouseRepository: { getInboundSumByPlanning: globals_1.jest.fn() },
}));
globals_1.jest.mock("../repository/orderRepository", () => ({
    orderRepository: { getOrdersByIds: globals_1.jest.fn(), syncOrdersForMeili: globals_1.jest.fn(async () => []) },
}));
globals_1.jest.mock("../repository/production/manufactureRepository", () => ({
    manufactureRepo: { getEmployeeByCode: globals_1.jest.fn() },
}));
globals_1.jest.mock("../repository/planning/planningPaperRepository", () => ({
    planningPaperRepository: {
        syncPaperFromOrderToMeili: globals_1.jest.fn(),
        syncAllPaperToMeili: globals_1.jest.fn(async () => []),
    },
}));
(0, globals_1.describe)("deliveryRequestService, deliveryScheduleService & deliveryEstimateService", () => {
    (0, globals_1.beforeEach)(() => {
        globals_1.jest.clearAllMocks();
        globals_1.jest.mocked(cacheManager_1.CacheManager.check).mockResolvedValue({ isChanged: false });
        globals_1.jest.mocked(redis_connect_1.safeRedis.get).mockResolvedValue(null);
    });
    (0, globals_1.it)("createDeliveryPlan chặn item đã xuất kho (400) & backDeliveryRequest reset về none", async () => {
        globals_1.jest
            .mocked(deliveryRepository_1.deliveryRepository.findOrCreateDeliveryPlan)
            .mockResolvedValueOnce([
            {
                deliveryId: 1,
                DeliveryItems: [
                    { deliveryItemId: 10, requestId: 100, DeliveryRequest: { planningId: 5 } },
                ],
            },
        ]);
        globals_1.jest.mocked(outboundDetail_1.OutboundDetail.findOne).mockResolvedValueOnce({ outboundDetailId: 99 });
        await (0, globals_1.expect)(deliveryRequestService_1.deliveryRequestService.createDeliveryPlan({
            deliveryDate: new Date("2026-12-10"),
            items: [],
        })).rejects.toMatchObject({
            errorCode: "HAS_DELIVERY_ITEM_OUTBOUND",
        });
        globals_1.jest
            .mocked(deliveryRepository_1.deliveryRepository.getDeliveryPlanByIds)
            .mockResolvedValueOnce([{ requestId: 1, planningId: 5 }]);
        globals_1.jest.mocked(deliveryRequest_1.DeliveryRequest.count).mockResolvedValueOnce(0);
        await deliveryRequestService_1.deliveryRequestService.backDeliveryRequest(1);
        (0, globals_1.expect)(planningPaper_1.PlanningPaper.update).toHaveBeenCalledWith({ deliveryPlanned: "none" }, globals_1.expect.any(Object));
    });
    (0, globals_1.it)("deliveryScheduleService: sort tên xe theo tấn & biên totalQtyOutbound >= quantityManufacture", async () => {
        globals_1.jest.mocked(deliveryRepository_1.deliveryRepository.getAllDeliveryPlanByDate).mockResolvedValueOnce([
            {
                deliveryId: 1,
                DeliveryItems: [
                    { sequence: "1", Vehicle: { vehicleName: "Xe D 5 Tấn 2" }, idxOrder: 1 },
                    { sequence: "1", Vehicle: { vehicleName: "Xe D 1.9 Tấn" }, idxOrder: 2 },
                    { sequence: "1", Vehicle: { vehicleName: "Xe D 5 Tấn 1" }, idxOrder: 1 },
                ],
            },
        ]);
        const sorted = await deliveryScheduleService_1.deliveryScheduleService.getAllScheduleDelivery(new Date("2026-12-10"));
        (0, globals_1.expect)(sorted.data[0].DeliveryItems.map((i) => i.Vehicle.vehicleName)).toEqual([
            "Xe D 1.9 Tấn",
            "Xe D 5 Tấn 1",
            "Xe D 5 Tấn 2",
        ]);
        globals_1.jest
            .mocked(deliveryRepository_1.deliveryRepository.getDeliveryItemToUpdateStatus)
            .mockResolvedValueOnce([
            {
                deliveryItemId: 1,
                requestId: 10,
                status: "prepared",
                DeliveryRequest: { PlanningPaper: { planningId: 5, orderId: "DH1", hasBox: false } },
            },
        ]);
        globals_1.jest
            .mocked(inventoryRepository_1.inventoryRepository.findByOrderIds)
            .mockResolvedValueOnce([{ orderId: "DH1", totalQtyOutbound: 100 }]);
        globals_1.jest
            .mocked(orderRepository_1.orderRepository.getOrdersByIds)
            .mockResolvedValueOnce([{ orderId: "DH1", quantityManufacture: 100 }]);
        globals_1.jest
            .mocked(planningPaper_1.PlanningPaper.findByPk)
            .mockResolvedValueOnce({ planningId: 5, orderId: "DH1" });
        globals_1.jest.mocked(deliveryRepository_1.deliveryRepository.deliveryCount).mockResolvedValueOnce(0);
        await deliveryScheduleService_1.deliveryScheduleService.cancelOrCompleteDeliveryPlan({
            deliveryId: 1,
            itemIds: [1],
            action: "complete",
        });
        (0, globals_1.expect)(planningPaper_1.PlanningPaper.update).toHaveBeenCalledWith({ deliveryPlanned: "delivered" }, globals_1.expect.any(Object));
        (0, globals_1.expect)(deliveryPlan_1.DeliveryPlan.update).toHaveBeenCalledWith({ status: "completed" }, globals_1.expect.any(Object));
        globals_1.jest
            .mocked(deliveryItem_1.DeliveryItem.findAll)
            .mockResolvedValueOnce([{ deliveryItemId: 1, status: "requested" }]);
        globals_1.jest.mocked(manufactureRepository_1.manufactureRepo.getEmployeeByCode).mockResolvedValueOnce(null);
        await (0, globals_1.expect)(deliveryScheduleService_1.deliveryScheduleService.requestOrPreparedGoods({
            deliveryItemIds: [1],
            isRequest: false,
            empCode: "NONE",
        })).rejects.toMatchObject({ statusCode: 404, errorCode: "EMPLOYEE_NOT_FOUND" });
    });
    (0, globals_1.it)("deliveryEstimateService: lọc ca đêm 05:59, registerQtyDelivery & closePlanning", async () => {
        const filtered = deliveryEstimateService_1.deliveryEstimateService.filterPlanningEstimateTime({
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
        (0, globals_1.expect)(filtered.map((p) => p.planningId)).toEqual([1, 2]);
        await (0, globals_1.expect)(deliveryEstimateService_1.deliveryEstimateService.registerQtyDelivery({ planningId: 1, qtyRegistered: 0, userId: 1 })).rejects.toMatchObject({
            errorCode: "MISSING_PARAMETERS",
        });
        globals_1.jest.mocked(deliveryRepository_1.deliveryRepository.getPaperWaitingRegister).mockResolvedValueOnce({
            planningId: 1,
            orderId: "DH1",
            Order: { flute: "B", lengthPaperCustomer: 100, paperSizeCustomer: 50 },
        });
        globals_1.jest.mocked(deliveryRequest_1.DeliveryRequest.create).mockResolvedValueOnce({ requestId: 10 });
        globals_1.jest.mocked(deliveryRepository_1.deliveryRepository.syncDeliveryRequestForMeili).mockResolvedValueOnce({
            requestId: 10,
            status: "requested",
            PlanningPaper: {
                planningId: 1,
                Order: { orderId: "DH1", Customer: { customerName: "KH A" } },
            },
            User: { fullName: "Nguyen Van A" },
        });
        globals_1.jest
            .mocked(planningPaperRepository_1.planningPaperRepository.syncPaperFromOrderToMeili)
            .mockResolvedValueOnce({ planningId: 1 });
        const registerRes = await deliveryEstimateService_1.deliveryEstimateService.registerQtyDelivery({
            planningId: 1,
            qtyRegistered: 100,
            userId: 2,
            note: "test",
        });
        (0, globals_1.expect)(registerRes).toEqual({ message: "Xác nhận đăng ký giao hàng thành công" });
        (0, globals_1.expect)(meiliService_1.meiliService.syncOrUpdateMeiliData).toHaveBeenCalledWith(globals_1.expect.objectContaining({
            data: {
                requestId: 10,
                status: "requested",
                orderId: "DH1",
                customerName: "KH A",
                fullName: "Nguyen Van A",
            },
        }));
        globals_1.jest
            .mocked(planningPaper_1.PlanningPaper.findAll)
            .mockResolvedValueOnce([{ planningId: 1, orderId: "DH1", qtyProduced: 0 }]);
        globals_1.jest.mocked(warehouseRepository_1.warehouseRepository.getInboundSumByPlanning).mockResolvedValueOnce([]);
        await (0, globals_1.expect)(deliveryEstimateService_1.deliveryEstimateService.closePlanning({ planningIds: [1], isPaper: true })).rejects.toMatchObject({
            errorCode: "CANNOT_CLOSE_EMPTY_PAPER",
        });
    });
    (0, globals_1.it)("getPlanningEstimateTime: sort theo dateRequestShipping và gom trọn ngày không tách qua 2 trang", async () => {
        globals_1.jest.mocked(deliveryRepository_1.deliveryRepository.getPlanningEstimateTime).mockResolvedValueOnce([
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
        ]);
        const page1 = await deliveryEstimateService_1.deliveryEstimateService.getPlanningEstimateTime({
            page: 1,
            pageSize: 3,
            dayStart: new Date("2026-12-12"),
            estimateTime: "17:00",
            userId: 1,
            all: "false",
        });
        (0, globals_1.expect)(page1.totalPlannings).toBe(4);
        (0, globals_1.expect)(page1.totalPages).toBe(2);
        (0, globals_1.expect)(page1.startIndex).toBe(0);
        (0, globals_1.expect)(page1.data.map((p) => p.planningId)).toEqual([3, 2]);
    });
});
//# sourceMappingURL=delivery.test.js.map