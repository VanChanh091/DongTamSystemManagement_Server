"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const globals_1 = require("@jest/globals");
globals_1.jest.mock("../assets/configs/connect/redis.connect", () => ({
    __esModule: true,
    default: {},
    execRedisOtp: globals_1.jest.fn(async (fn) => fn()),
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
globals_1.jest.mock("../utils/helper/export/excelExporter", () => ({
    exportExcelStreamResponse: globals_1.jest.fn(),
}));
globals_1.jest.mock("../service/inventory/inventoryLogService", () => ({
    inventoryLogService: { followInventoryChange: globals_1.jest.fn(async () => ({ message: "ok" })) },
}));
globals_1.jest.mock("../service/delivery/deliveryScheduleService", () => ({
    deliveryScheduleService: { _syncOrderForMeili: globals_1.jest.fn() },
}));
globals_1.jest.mock("../utils/helper/export/exportPDF", () => ({
    exportWarehouse: globals_1.jest.fn(),
}));
globals_1.jest.mock("../utils/socket/socket", () => ({
    getIO: globals_1.jest.fn(() => ({ to: globals_1.jest.fn(() => ({ emit: globals_1.jest.fn() })) })),
}));
globals_1.jest.mock("../utils/telegram/telegramSendAlert", () => ({
    sendTelegramAlertOtp: globals_1.jest.fn(async () => undefined),
}));
globals_1.jest.mock("../models/user/user", () => ({ User: { findAll: globals_1.jest.fn(), findOne: globals_1.jest.fn() } }));
globals_1.jest.mock("../models/order/order", () => ({
    Order: { findAll: globals_1.jest.fn(), findOne: globals_1.jest.fn(), update: globals_1.jest.fn() },
}));
globals_1.jest.mock("../models/product/product", () => ({ Product: {} }));
globals_1.jest.mock("../models/customer/customer", () => ({ Customer: { findByPk: globals_1.jest.fn() } }));
globals_1.jest.mock("../models/customer/customerPayment", () => ({
    CustomerPayment: { findOne: globals_1.jest.fn(), findOrCreate: globals_1.jest.fn() },
}));
globals_1.jest.mock("../models/customer/customerSurplus", () => ({
    CustomerSurplus: {
        create: globals_1.jest.fn(),
        findAll: globals_1.jest.fn(),
        findAndCountAll: globals_1.jest.fn(),
        count: globals_1.jest.fn(),
    },
}));
globals_1.jest.mock("../models/debt/debtDeductionRequest", () => ({
    DebtDeductionRequest: { findAll: globals_1.jest.fn(), findAndCountAll: globals_1.jest.fn(), create: globals_1.jest.fn() },
}));
globals_1.jest.mock("../models/planning/planningPaper", () => ({
    PlanningPaper: { findAll: globals_1.jest.fn(), findByPk: globals_1.jest.fn(), update: globals_1.jest.fn() },
}));
globals_1.jest.mock("../models/planning/planningBox", () => ({
    PlanningBox: { findAll: globals_1.jest.fn(), update: globals_1.jest.fn() },
}));
globals_1.jest.mock("../models/planning/planningBoxMachineTime", () => ({ PlanningBoxTime: {} }));
globals_1.jest.mock("../models/qualityControl/qcSession", () => ({ QcSession: { update: globals_1.jest.fn() } }));
globals_1.jest.mock("../models/warehouse/inventory/inventory", () => ({
    Inventory: { findAll: globals_1.jest.fn(), update: globals_1.jest.fn(), bulkCreate: globals_1.jest.fn() },
}));
globals_1.jest.mock("../models/warehouse/outbound/outboundHistory", () => ({
    OutboundHistory: { findOne: globals_1.jest.fn(), findByPk: globals_1.jest.fn(), create: globals_1.jest.fn(), update: globals_1.jest.fn() },
}));
globals_1.jest.mock("../models/warehouse/outbound/outboundDetail", () => ({
    OutboundDetail: { bulkCreate: globals_1.jest.fn(), destroy: globals_1.jest.fn() },
}));
globals_1.jest.mock("../models/warehouse/payment/paymentAllocation", () => ({
    PaymentAllocation: { bulkCreate: globals_1.jest.fn(), create: globals_1.jest.fn(), count: globals_1.jest.fn() },
}));
globals_1.jest.mock("../models/delivery/deliveryItem", () => ({
    DeliveryItem: { findByPk: globals_1.jest.fn(), update: globals_1.jest.fn() },
}));
globals_1.jest.mock("../models/delivery/deliveryRequest", () => ({ DeliveryRequest: {} }));
globals_1.jest.mock("../models/notification/notification", () => ({ NotificationModel: { create: globals_1.jest.fn() } }));
globals_1.jest.mock("../models/notification/userNotifications", () => ({
    UserNotifications: { create: globals_1.jest.fn(), bulkCreate: globals_1.jest.fn() },
}));
globals_1.jest.mock("../repository/warehouse/warehouseRepository", () => ({
    warehouseRepository: {
        sumOutboundQty: globals_1.jest.fn(async () => 0),
        syncOutboundForMeili: globals_1.jest.fn(async () => null),
        getInboundSumByPlanning: globals_1.jest.fn(async () => []),
    },
}));
globals_1.jest.mock("../repository/warehouse/inventoryRepository", () => ({
    inventoryRepository: {
        findInvByOrderId: globals_1.jest.fn(),
        syncAllInventoryToMeili: globals_1.jest.fn(async () => []),
    },
}));
globals_1.jest.mock("../repository/planning/planningPaperRepository", () => ({
    planningPaperRepository: { syncAllPaperToMeili: globals_1.jest.fn(async () => []) },
}));
globals_1.jest.mock("../repository/deliveryRepository", () => ({ deliveryRepository: {} }));
globals_1.jest.mock("../repository/orderRepository", () => ({ orderRepository: {} }));
globals_1.jest.mock("../repository/synthetic/syntheticRepository", () => ({ syntheticRepository: {} }));
globals_1.jest.mock("../repository/debt/debtRepository", () => ({ debtRepository: {} }));
globals_1.jest.mock("../repository/debt/debtDeductionRepository", () => ({
    debtDeductionRepository: {
        getDebtDeductionByOrderGroup: globals_1.jest.fn(async () => []),
        getDepositRequestIdsByIds: globals_1.jest.fn(async () => []),
    },
}));
globals_1.jest.mock("../repository/debt/paymentAllocationRepository", () => ({
    paymentAllocationRepository: {
        getPaymentAllocationById: globals_1.jest.fn(async () => []),
        getAllocationsByOutboundId: globals_1.jest.fn(async () => []),
        deleteAllocationsByIds: globals_1.jest.fn(),
    },
}));
globals_1.jest.mock("../repository/debt/customerSurplusRepository", () => ({
    customerSurplusRepo: {
        getAvailableByCustomer: globals_1.jest.fn(async () => []),
        getSurplusByIds: globals_1.jest.fn(async () => []),
        sumReleasedByRequestIds: globals_1.jest.fn(async () => new Map()),
        getSurplusBalancesByCustomers: globals_1.jest.fn(async () => new Map()),
        buldSurplusOptions: globals_1.jest.fn(),
    },
}));
globals_1.jest.mock("../repository/helper/crud.helper.repository", () => ({
    CrudHelper: { findOne: globals_1.jest.fn(), createData: globals_1.jest.fn(), updateData: globals_1.jest.fn() },
}));
globals_1.jest.mock("../utils/helper/modelHelper/surplusHelper", () => ({
    applyCustomerSurplusToOutbound: globals_1.jest.fn(async () => 0),
    restoreSurplusAllocations: globals_1.jest.fn(async () => undefined),
    releaseOrderDepositSurplusForGroups: globals_1.jest.fn(async () => []),
    saveCustomerSurplus: globals_1.jest.fn(),
}));
const inventory_1 = require("../models/warehouse/inventory/inventory");
const order_1 = require("../models/order/order");
const outboundHistory_1 = require("../models/warehouse/outbound/outboundHistory");
const planningPaper_1 = require("../models/planning/planningPaper");
const crud_helper_repository_1 = require("../repository/helper/crud.helper.repository");
const debtDeductionRepository_1 = require("../repository/debt/debtDeductionRepository");
const paymentAllocationRepository_1 = require("../repository/debt/paymentAllocationRepository");
const warehouseRepository_1 = require("../repository/warehouse/warehouseRepository");
const outboundService_1 = require("../service/warehouse/outboundService");
const synthetic_orderService_1 = require("../service/synthetic/synthetic.orderService");
const deliveryEstimateService_1 = require("../service/delivery/deliveryEstimateService");
const debtManagementService_1 = require("../service/debt/debtManagementService");
const debtDeductionService_1 = require("../service/debt/debtDeductionService");
const debtManagementController_1 = require("../controller/user/warehouse/debt/debtManagementController");
const debtDeductionController_1 = require("../controller/user/warehouse/debt/debtDeductionController");
const surplusHelper_1 = require("../utils/helper/modelHelper/surplusHelper");
const mockTx = { LOCK: { UPDATE: "UPDATE" } };
(0, globals_1.describe)("Steps 10-14 Integration: outbound, order completion & surplus controllers", () => {
    (0, globals_1.beforeEach)(() => {
        globals_1.jest.clearAllMocks();
    });
    (0, globals_1.it)("createOutbound áp dụng ORDER_DEPOSIT trước rồi gọi applyCustomerSurplusToOutbound khi vẫn còn phải thu", async () => {
        globals_1.jest.mocked(inventory_1.Inventory.findAll).mockResolvedValueOnce([
            { orderId: "100/26/12/D001", inventoryId: 1, qtyInventory: 100, totalQtyOutbound: 0 },
        ]);
        globals_1.jest
            .mocked(order_1.Order.findAll)
            .mockResolvedValueOnce([
            {
                orderId: "100/26/12/D001",
                customerId: "KH01",
                pricePaper: 100_000,
                vat: 0,
                Product: { typeProduct: "Thùng" },
            },
        ])
            .mockResolvedValueOnce([]);
        globals_1.jest.mocked(outboundHistory_1.OutboundHistory.findOne).mockResolvedValueOnce(null);
        const outboundMock = {
            outboundId: 501,
            customerId: "KH01",
            totalPricePayment: 8_000_000,
            paidAmount: 0,
            remainingAmount: 8_000_000,
            status: "unpaid",
        };
        outboundMock.update = globals_1.jest.fn(async (vals) => {
            Object.assign(outboundMock, vals);
            return outboundMock;
        });
        globals_1.jest.mocked(crud_helper_repository_1.CrudHelper.createData).mockResolvedValueOnce(outboundMock);
        // Có cọc 2tr -> sau Tầng 1 PXK còn phải thu 6tr >= 1 -> gọi Tầng 2 (CustomerSurplus)
        globals_1.jest.mocked(debtDeductionRepository_1.debtDeductionRepository.getDebtDeductionByOrderGroup).mockResolvedValueOnce([
            { requestId: 50, orderGroupCode: "100/26/12/D", amountRequested: 2_000_000 },
        ]);
        globals_1.jest.mocked(paymentAllocationRepository_1.paymentAllocationRepository.getPaymentAllocationById).mockResolvedValueOnce([]);
        await outboundService_1.outboundService.createOutbound({
            outboundBy: "Kho",
            outboundDetails: [{ orderId: "100/26/12/D001", outboundQty: 80 }],
        });
        (0, globals_1.expect)(outboundMock.paidAmount).toBe(2_000_000);
        (0, globals_1.expect)(outboundMock.remainingAmount).toBe(6_000_000);
        (0, globals_1.expect)(surplusHelper_1.applyCustomerSurplusToOutbound).toHaveBeenCalledWith({
            outbound: outboundMock,
            customerId: "KH01",
            transaction: mockTx,
        });
    });
    (0, globals_1.it)("createOutbound bỏ qua applyCustomerSurplusToOutbound khi cọc đã thanh toán hết 100% PXK", async () => {
        globals_1.jest.mocked(inventory_1.Inventory.findAll).mockResolvedValueOnce([
            { orderId: "100/26/12/D001", inventoryId: 1, qtyInventory: 100, totalQtyOutbound: 0 },
        ]);
        globals_1.jest
            .mocked(order_1.Order.findAll)
            .mockResolvedValueOnce([
            {
                orderId: "100/26/12/D001",
                customerId: "KH01",
                pricePaper: 100_000,
                vat: 0,
                Product: { typeProduct: "Thùng" },
            },
        ])
            .mockResolvedValueOnce([]);
        globals_1.jest.mocked(outboundHistory_1.OutboundHistory.findOne).mockResolvedValueOnce(null);
        const outboundMock = {
            outboundId: 502,
            customerId: "KH01",
            totalPricePayment: 5_000_000,
            paidAmount: 0,
            remainingAmount: 5_000_000,
            status: "unpaid",
        };
        outboundMock.update = globals_1.jest.fn(async (vals) => {
            Object.assign(outboundMock, vals);
            return outboundMock;
        });
        globals_1.jest.mocked(crud_helper_repository_1.CrudHelper.createData).mockResolvedValueOnce(outboundMock);
        globals_1.jest.mocked(debtDeductionRepository_1.debtDeductionRepository.getDebtDeductionByOrderGroup).mockResolvedValueOnce([
            { requestId: 51, orderGroupCode: "100/26/12/D", amountRequested: 5_000_000 },
        ]);
        globals_1.jest.mocked(paymentAllocationRepository_1.paymentAllocationRepository.getPaymentAllocationById).mockResolvedValueOnce([]);
        await outboundService_1.outboundService.createOutbound({
            outboundBy: "Kho",
            outboundDetails: [{ orderId: "100/26/12/D001", outboundQty: 50 }],
        });
        (0, globals_1.expect)(outboundMock.remainingAmount).toBe(0);
        (0, globals_1.expect)(surplusHelper_1.applyCustomerSurplusToOutbound).not.toHaveBeenCalled();
    });
    (0, globals_1.it)("syntheticOrderService.completeOrder gọi releaseOrderDepositSurplusForGroups (force=false) sau khi hoàn thành đơn", async () => {
        globals_1.jest.mocked(order_1.Order.findAll).mockResolvedValueOnce([
            {
                orderId: "100/26/11/D001",
                orderSortValue: 100,
                status: "planning",
                quantityManufacture: 500,
                Product: { typeProduct: "Thùng" },
            },
        ]);
        globals_1.jest.mocked(planningPaper_1.PlanningPaper.findAll).mockResolvedValueOnce([
            { planningId: 10, orderId: "100/26/11/D001", qtyProduced: 500 },
        ]);
        globals_1.jest.mocked(inventory_1.Inventory.findAll).mockResolvedValueOnce([]);
        await synthetic_orderService_1.syntheticOrderService.completeOrder(["100/26/11/D001"]);
        (0, globals_1.expect)(order_1.Order.update).toHaveBeenCalledWith({ status: "completed" }, { where: { orderId: globals_1.expect.anything() }, transaction: mockTx });
        (0, globals_1.expect)(surplusHelper_1.releaseOrderDepositSurplusForGroups).toHaveBeenCalledWith({
            orderIds: ["100/26/11/D001"],
            force: false,
            transaction: mockTx,
        });
    });
    (0, globals_1.it)("deliveryEstimateService.closePlanning gọi releaseOrderDepositSurplusForGroups (force=false) sau khi đóng đơn", async () => {
        globals_1.jest.mocked(planningPaper_1.PlanningPaper.findAll).mockResolvedValueOnce([
            { planningId: 20, orderId: "200/26/11/D001", qtyProduced: 300 },
        ]);
        globals_1.jest
            .mocked(warehouseRepository_1.warehouseRepository.getInboundSumByPlanning)
            .mockResolvedValueOnce([{ planningId: 20, totalInbound: 300 }]);
        await deliveryEstimateService_1.deliveryEstimateService.closePlanning({ planningIds: [20], isPaper: true });
        (0, globals_1.expect)(order_1.Order.update).toHaveBeenCalledWith({ status: "completed" }, { where: { orderId: ["200/26/11/D001"] }, transaction: mockTx });
        (0, globals_1.expect)(surplusHelper_1.releaseOrderDepositSurplusForGroups).toHaveBeenCalledWith({
            orderIds: ["200/26/11/D001"],
            force: false,
            transaction: mockTx,
        });
    });
    (0, globals_1.it)("debtManagementController.getCustomerSurpluses & debtDeductionController.releaseOrderDepositSurplus", async () => {
        const res1 = { status: globals_1.jest.fn().mockReturnThis(), json: globals_1.jest.fn() };
        const next1 = globals_1.jest.fn();
        const spyGet = globals_1.jest
            .spyOn(debtManagementService_1.debtManagementService, "getCustomerSurpluses")
            .mockResolvedValueOnce({ message: "ok", data: [], totalRecords: 0, totalPages: 1, currentPage: 1 });
        await (0, debtManagementController_1.getCustomerSurpluses)({ query: { page: "2", pageSize: "10", customerId: "KH01", status: "available" } }, res1, next1);
        (0, globals_1.expect)(spyGet).toHaveBeenCalledWith({
            page: 2,
            pageSize: 10,
            customerId: "KH01",
            status: "available",
            sourceType: undefined,
        });
        (0, globals_1.expect)(res1.status).toHaveBeenCalledWith(200);
        // Invalid requestId -> next(INVALID_REQUEST_ID)
        const res2 = { status: globals_1.jest.fn().mockReturnThis(), json: globals_1.jest.fn() };
        const next2 = globals_1.jest.fn();
        await (0, debtDeductionController_1.releaseOrderDepositSurplus)({ body: {}, query: { requestId: "abc" }, user: { userId: 1 } }, res2, next2);
        (0, globals_1.expect)(next2).toHaveBeenCalledWith(globals_1.expect.objectContaining({ statusCode: 400, errorCode: "INVALID_REQUEST_ID" }));
        // Valid requestId -> 200
        const res3 = { status: globals_1.jest.fn().mockReturnThis(), json: globals_1.jest.fn() };
        const next3 = globals_1.jest.fn();
        const spyRelease = globals_1.jest
            .spyOn(debtDeductionService_1.debtDeductionService, "releaseDepositSurplus")
            .mockResolvedValueOnce({ message: "ok", requestId: 205, releasedAmount: 2_000_000, data: {} });
        await (0, debtDeductionController_1.releaseOrderDepositSurplus)({ body: { requestId: 205 }, query: {}, user: { userId: 1, role: "admin", fullName: "Admin" } }, res3, next3);
        (0, globals_1.expect)(spyRelease).toHaveBeenCalledWith({
            currentUser: { userId: 1, role: "admin", fullName: "Admin" },
            requestId: 205,
        });
        (0, globals_1.expect)(res3.status).toHaveBeenCalledWith(200);
    });
});
//# sourceMappingURL=outboundSurplusIntegration.test.js.map