"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const globals_1 = require("@jest/globals");
globals_1.jest.mock("../assets/configs/connect/redis.connect", () => ({
    __esModule: true,
    default: {},
    safeRedis: { get: globals_1.jest.fn(), set: globals_1.jest.fn(), del: globals_1.jest.fn() },
}));
globals_1.jest.mock("../assets/configs/connect/meilisearch.connect", () => ({ meiliClient: { index: globals_1.jest.fn() } }));
globals_1.jest.mock("../utils/helper/transactionHelper", () => ({
    runInTransaction: globals_1.jest.fn(async (cb) => cb({ LOCK: { UPDATE: "UPDATE" } })),
}));
globals_1.jest.mock("../utils/helper/cache/cacheManager", () => ({ CacheManager: { check: globals_1.jest.fn(), clear: globals_1.jest.fn() } }));
globals_1.jest.mock("../service/system/meiliService", () => ({
    meiliService: { syncOrUpdateMeiliData: globals_1.jest.fn(), deleteMeiliData: globals_1.jest.fn() },
}));
globals_1.jest.mock("../models/user/user", () => ({ User: { findOne: globals_1.jest.fn() } }));
globals_1.jest.mock("../models/order/order", () => ({ Order: { findAll: globals_1.jest.fn(), findOne: globals_1.jest.fn() } }));
globals_1.jest.mock("../models/product/product", () => ({ Product: {} }));
globals_1.jest.mock("../models/customer/customer", () => ({ Customer: {} }));
globals_1.jest.mock("../models/planning/planningPaper", () => ({ PlanningPaper: { update: globals_1.jest.fn() } }));
globals_1.jest.mock("../models/planning/planningBox", () => ({ PlanningBox: { findByPk: globals_1.jest.fn() } }));
globals_1.jest.mock("../models/planning/planningBoxMachineTime", () => ({ PlanningBoxTime: {} }));
globals_1.jest.mock("../models/warehouse/inboundHistory", () => ({ InboundHistory: { sum: globals_1.jest.fn(), create: globals_1.jest.fn(), findAndCountAll: globals_1.jest.fn() } }));
globals_1.jest.mock("../models/warehouse/inventory/inventory", () => ({
    Inventory: { findOne: globals_1.jest.fn(), findAll: globals_1.jest.fn(), create: globals_1.jest.fn(), update: globals_1.jest.fn(), increment: globals_1.jest.fn(), decrement: globals_1.jest.fn() },
}));
globals_1.jest.mock("../models/warehouse/inventory/inventory_wip_sheets", () => ({ InventoryWipSheets: { findOne: globals_1.jest.fn(), findAll: globals_1.jest.fn(), update: globals_1.jest.fn() } }));
globals_1.jest.mock("../models/warehouse/inventory/inventoryLog", () => ({ InventoryLog: { findOne: globals_1.jest.fn(), bulkCreate: globals_1.jest.fn() } }));
globals_1.jest.mock("../models/warehouse/inventory/inventoryTransfers", () => ({ InventoryTransfers: { create: globals_1.jest.fn() } }));
globals_1.jest.mock("../models/warehouse/inventory/liquidationInventory", () => ({ LiquidationInventory: { findOne: globals_1.jest.fn(), create: globals_1.jest.fn(), increment: globals_1.jest.fn() } }));
globals_1.jest.mock("../models/warehouse/outbound/outboundHistory", () => ({ OutboundHistory: { findOne: globals_1.jest.fn(), findByPk: globals_1.jest.fn(), create: globals_1.jest.fn(), update: globals_1.jest.fn() } }));
globals_1.jest.mock("../models/warehouse/outbound/outboundDetail", () => ({ OutboundDetail: { bulkCreate: globals_1.jest.fn(), destroy: globals_1.jest.fn() } }));
globals_1.jest.mock("../models/warehouse/payment/paymentAllocation", () => ({ PaymentAllocation: { bulkCreate: globals_1.jest.fn() } }));
globals_1.jest.mock("../models/debt/debtDeductionRequest", () => ({ DebtDeductionRequest: {} }));
globals_1.jest.mock("../models/delivery/deliveryItem", () => ({ DeliveryItem: { findByPk: globals_1.jest.fn(), update: globals_1.jest.fn() } }));
globals_1.jest.mock("../repository/warehouse/warehouseRepository", () => ({
    warehouseRepository: {
        getBoxCheckedDetail: globals_1.jest.fn(),
        syncInboundForMeili: globals_1.jest.fn(),
        getOutboundDetailById: globals_1.jest.fn(),
        getOrderInboundQty: globals_1.jest.fn(),
        sumOutboundQty: globals_1.jest.fn(async () => 0),
        syncOutboundForMeili: globals_1.jest.fn(),
        getTotalPriceByDateRanges: globals_1.jest.fn(async () => []),
        getTotalPriceGrandTotal: globals_1.jest.fn(async () => ({})),
    },
}));
globals_1.jest.mock("../repository/warehouse/inventoryRepository", () => ({
    inventoryRepository: {
        findInvByOrderId: globals_1.jest.fn(),
        syncInventoryForMeili: globals_1.jest.fn(),
        syncAllInventoryToMeili: globals_1.jest.fn(async () => []),
        getTargetOrder: globals_1.jest.fn(),
        getLiquidationInvByPage: globals_1.jest.fn(),
        liquidationInvTotals: globals_1.jest.fn(),
    },
}));
globals_1.jest.mock("../repository/production/manufactureRepository", () => ({ manufactureRepo: { getPapersById: globals_1.jest.fn() } }));
globals_1.jest.mock("../repository/debt/debtDeductionRepository", () => ({ debtDeductionRepository: { getDebtDeductionByOrderGroup: globals_1.jest.fn(async () => []) } }));
globals_1.jest.mock("../repository/debt/paymentAllocationRepository", () => ({
    paymentAllocationRepository: { getAllocationsByOutboundId: globals_1.jest.fn(async () => []), deleteAllocationsByIds: globals_1.jest.fn() },
}));
globals_1.jest.mock("../repository/helper/crud.helper.repository", () => ({ CrudHelper: { findOne: globals_1.jest.fn(), createData: globals_1.jest.fn(), updateData: globals_1.jest.fn() } }));
const user_1 = require("../models/user/user");
const order_1 = require("../models/order/order");
const inboundHistory_1 = require("../models/warehouse/inboundHistory");
const inventory_1 = require("../models/warehouse/inventory/inventory");
const inventory_wip_sheets_1 = require("../models/warehouse/inventory/inventory_wip_sheets");
const inventoryLog_1 = require("../models/warehouse/inventory/inventoryLog");
const outboundHistory_1 = require("../models/warehouse/outbound/outboundHistory");
const deliveryItem_1 = require("../models/delivery/deliveryItem");
const manufactureRepository_1 = require("../repository/production/manufactureRepository");
const inventoryRepository_1 = require("../repository/warehouse/inventoryRepository");
const crud_helper_repository_1 = require("../repository/helper/crud.helper.repository");
const meiliService_1 = require("../service/system/meiliService");
const inboundService_1 = require("../service/warehouse/inboundService");
const outboundService_1 = require("../service/warehouse/outboundService");
const inventoryService_1 = require("../service/inventory/inventoryService");
const inventoryLogService_1 = require("../service/inventory/inventoryLogService");
const liquidationInvService_1 = require("../service/inventory/liquidationInvService");
(0, globals_1.describe)("inboundService", () => {
    (0, globals_1.beforeEach)(() => {
        globals_1.jest.clearAllMocks();
        globals_1.jest.spyOn(inboundService_1.inboundService, "syncInboundAndInventoryToMeili").mockResolvedValue(undefined);
        globals_1.jest.spyOn(inventoryLogService_1.inventoryLogService, "followInventoryChange").mockResolvedValue({ message: "ok" });
    });
    (0, globals_1.it)("inboundQtyPaper chặn vượt SL SX (400) và hoàn tất WIP sheet ở biên bằng qtyProduced", async () => {
        globals_1.jest.mocked(manufactureRepository_1.manufactureRepo.getPapersById).mockResolvedValueOnce(null);
        await (0, globals_1.expect)(inboundService_1.inboundService.inboundQtyPaper({ planningId: 1, inboundQty: 10, qcSessionId: 1 })).rejects.toMatchObject({ statusCode: 404 });
        const planningMock = { planningId: 1, orderId: "DH1", qtyProduced: 100, statusRequest: "none", Order: { pricePaper: 1000 }, update: globals_1.jest.fn() };
        globals_1.jest.mocked(manufactureRepository_1.manufactureRepo.getPapersById).mockResolvedValue(planningMock);
        globals_1.jest.mocked(inboundHistory_1.InboundHistory.sum).mockResolvedValueOnce(60);
        await (0, globals_1.expect)(inboundService_1.inboundService.inboundQtyPaper({ planningId: 1, inboundQty: 41, qcSessionId: 1 })).rejects.toMatchObject({
            statusCode: 400,
            errorCode: "INBOUND_EXCEED_PRODUCED",
        });
        globals_1.jest.mocked(inboundHistory_1.InboundHistory.sum).mockResolvedValueOnce(60);
        globals_1.jest.mocked(inventoryRepository_1.inventoryRepository.findInvByOrderId).mockResolvedValueOnce({ inventoryId: 5, orderId: "DH1", totalQtyInbound: 60, qtyInventory: 60 });
        globals_1.jest.mocked(crud_helper_repository_1.CrudHelper.createData).mockResolvedValueOnce({ inboundId: 20 });
        const wipMock = { wipId: 3, qtyRemaining: 40, unitPrice: 1000, update: globals_1.jest.fn() };
        globals_1.jest.mocked(inventory_wip_sheets_1.InventoryWipSheets.findOne).mockResolvedValueOnce(wipMock);
        await inboundService_1.inboundService.inboundQtyPaper({ planningId: 1, inboundQty: 40, qcSessionId: 1 });
        (0, globals_1.expect)(planningMock.update).toHaveBeenCalledWith({ statusRequest: "finalize" }, globals_1.expect.any(Object));
        (0, globals_1.expect)(wipMock.update).toHaveBeenCalledWith(globals_1.expect.objectContaining({ status: "completed", qtyRemaining: 0 }), globals_1.expect.any(Object));
    });
    (0, globals_1.it)("inboundQtyBox hoàn tất khi isFinal = true", async () => {
        const boxMock = {
            planningBoxId: 2, orderId: "DH2", statusRequest: "none", boxTimes: [{ qtyProduced: 50 }],
            Order: { quantityCustomer: 100, pricePaper: 2000 }, update: globals_1.jest.fn(),
        };
        globals_1.jest.mocked(crud_helper_repository_1.CrudHelper.findOne).mockResolvedValueOnce(boxMock);
        globals_1.jest.mocked(inboundHistory_1.InboundHistory.sum).mockResolvedValueOnce(0);
        globals_1.jest.mocked(inventoryRepository_1.inventoryRepository.findInvByOrderId).mockResolvedValueOnce({ inventoryId: 6, orderId: "DH2", totalQtyInbound: 0, qtyInventory: 0 });
        globals_1.jest.mocked(crud_helper_repository_1.CrudHelper.createData).mockResolvedValueOnce({ inboundId: 21 });
        globals_1.jest.mocked(inventory_wip_sheets_1.InventoryWipSheets.findAll).mockResolvedValueOnce([]);
        await inboundService_1.inboundService.inboundQtyBox({ planningBoxId: 2, inboundQty: 50, qcSessionId: 2, isFinal: true });
        (0, globals_1.expect)(boxMock.update).toHaveBeenCalledWith({ statusRequest: "finalize" }, globals_1.expect.any(Object));
    });
});
(0, globals_1.describe)("outboundService", () => {
    (0, globals_1.beforeEach)(() => {
        globals_1.jest.clearAllMocks();
        globals_1.jest.spyOn(inventoryLogService_1.inventoryLogService, "followInventoryChange").mockResolvedValue({ message: "ok" });
    });
    (0, globals_1.it)("createOutbound chặn rỗng, khác KH, thiếu đơn Phí Khác, và clamp tồn âm về 0 cho khuyến mãi", async () => {
        await (0, globals_1.expect)(outboundService_1.outboundService.createOutbound({ outboundBy: "Kho", outboundDetails: [] })).rejects.toMatchObject({ errorCode: "EMPTY_ORDER_LIST" });
        globals_1.jest.mocked(inventory_1.Inventory.findAll).mockResolvedValueOnce([{ orderId: "100/26/12/D001", inventoryId: 1, qtyInventory: 10, totalQtyOutbound: 0 }]);
        globals_1.jest.mocked(order_1.Order.findAll)
            .mockResolvedValueOnce([{ orderId: "100/26/12/D001", customerId: "KH1", Product: { typeProduct: "Thùng" } }])
            .mockResolvedValueOnce([{ orderId: "100/26/12/D002", Product: { typeProduct: "Phí Khác" } }]);
        globals_1.jest.mocked(inventoryRepository_1.inventoryRepository.findInvByOrderId).mockResolvedValueOnce({ orderId: "100/26/12/D002", qtyInventory: 1 });
        await (0, globals_1.expect)(outboundService_1.outboundService.createOutbound({ outboundBy: "Kho", outboundDetails: [{ orderId: "100/26/12/D001", outboundQty: 5 }] })).rejects.toMatchObject({ statusCode: 400, errorCode: "FEE_ORDER_NOT_INCLUDED" });
        globals_1.jest.mocked(inventory_1.Inventory.findAll).mockResolvedValueOnce([{ orderId: "100/26/12/D001", inventoryId: 1, qtyInventory: 5, totalQtyOutbound: 0 }]);
        globals_1.jest.mocked(order_1.Order.findAll)
            .mockResolvedValueOnce([{ orderId: "100/26/12/D001", customerId: "KH1", pricePaper: 10000, vat: 10, Product: { typeProduct: "Thùng" } }])
            .mockResolvedValueOnce([]);
        globals_1.jest.mocked(outboundHistory_1.OutboundHistory.findOne).mockResolvedValueOnce(null);
        globals_1.jest.mocked(crud_helper_repository_1.CrudHelper.createData).mockResolvedValueOnce({ outboundId: 50, paidAmount: 0, remainingAmount: 0 });
        globals_1.jest.mocked(deliveryItem_1.DeliveryItem.findByPk).mockResolvedValueOnce({ deliveryItemId: 9, update: globals_1.jest.fn() });
        await outboundService_1.outboundService.createOutbound({
            outboundBy: "Kho",
            outboundDetails: [{ orderId: "100/26/12/D001", outboundQty: 10, deliveryItemId: 9, isPromotion: true }],
        });
        (0, globals_1.expect)(crud_helper_repository_1.CrudHelper.createData).toHaveBeenCalledWith(globals_1.expect.objectContaining({
            model: outboundHistory_1.OutboundHistory,
            data: globals_1.expect.objectContaining({ totalPriceOrder: 0, totalPriceVAT: 0 }),
        }));
        (0, globals_1.expect)(inventory_1.Inventory.update).toHaveBeenCalledWith(globals_1.expect.objectContaining({ qtyInventory: -5, valueInventory: 0 }), globals_1.expect.any(Object));
    });
    (0, globals_1.it)("deleteOutbound chặn hủy phiếu đã thanh toán (400) và hoàn kho khi unpaid", async () => {
        globals_1.jest.mocked(outboundHistory_1.OutboundHistory.findByPk).mockResolvedValueOnce({ status: "partial", paidAmount: 1000 });
        await (0, globals_1.expect)(outboundService_1.outboundService.deleteOutbound(1)).rejects.toMatchObject({ statusCode: 400, errorCode: "OUTBOUND_ALREADY_PAID" });
        const destroyOutbound = globals_1.jest.fn(async () => undefined);
        globals_1.jest.mocked(outboundHistory_1.OutboundHistory.findByPk).mockResolvedValueOnce({
            outboundId: 2, status: "unpaid", paidAmount: 0, detail: [{ orderId: "DH1", outboundQty: 20, price: 1000, deliveryItemId: 3 }], destroy: destroyOutbound,
        });
        globals_1.jest.mocked(inventoryRepository_1.inventoryRepository.findInvByOrderId).mockResolvedValueOnce({ inventoryId: 11, qtyInventory: 5, totalQtyOutbound: 20 });
        await outboundService_1.outboundService.deleteOutbound(2);
        (0, globals_1.expect)(inventory_1.Inventory.update).toHaveBeenCalledWith({ totalQtyOutbound: 0, qtyInventory: 25, valueInventory: 25000 }, globals_1.expect.any(Object));
        (0, globals_1.expect)(destroyOutbound).toHaveBeenCalled();
    });
});
(0, globals_1.describe)("inventoryService, inventoryLogService & liquidationInvService", () => {
    (0, globals_1.beforeEach)(() => {
        globals_1.jest.clearAllMocks();
        globals_1.jest.spyOn(inventoryLogService_1.inventoryLogService, "followInventoryChange").mockResolvedValue({ message: "ok" });
    });
    (0, globals_1.it)("transferOrderQty chặn thiếu tồn (400), chuyển hết xóa Meili nguồn & update target planning", async () => {
        globals_1.jest.mocked(inventoryRepository_1.inventoryRepository.findInvByOrderId).mockResolvedValueOnce({ qtyInventory: 5 });
        await (0, globals_1.expect)(inventoryService_1.inventoryService.transferOrderQty({}, { sourceOrderId: "A", targetOrderId: "B", qtyTransfer: 10 })).rejects.toMatchObject({
            errorCode: "INSUFFICIENT_QUANTITY",
        });
        const sourceInv = { inventoryId: 1, orderId: "A", qtyInventory: 10, valueInventory: 10000, Order: { pricePaper: 1000 }, decrement: globals_1.jest.fn(), reload: globals_1.jest.fn(async () => ({ qtyInventory: 0 })) };
        const targetOrder = { orderId: "B", pricePaper: 1000, quantityManufacture: 10, status: "accept", update: globals_1.jest.fn() };
        globals_1.jest.mocked(inventoryRepository_1.inventoryRepository.findInvByOrderId).mockResolvedValueOnce(sourceInv).mockResolvedValueOnce(null);
        globals_1.jest.mocked(inventoryRepository_1.inventoryRepository.getTargetOrder).mockResolvedValueOnce(targetOrder);
        globals_1.jest.mocked(inventory_1.Inventory.create).mockResolvedValueOnce({ inventoryId: 2, orderId: "B", qtyInventory: 10 });
        globals_1.jest.mocked(user_1.User.findOne).mockResolvedValueOnce({ fullName: "Kho" });
        const res = await inventoryService_1.inventoryService.transferOrderQty({ user: { userId: 1, fullName: "Kho" } }, { sourceOrderId: "A", targetOrderId: "B", qtyTransfer: 10 });
        (0, globals_1.expect)(res.status).toBe("planning");
        (0, globals_1.expect)(meiliService_1.meiliService.deleteMeiliData).toHaveBeenCalled();
    });
    (0, globals_1.it)("inventoryLogService & liquidationInvService", async () => {
        globals_1.jest.mocked(inventoryLog_1.InventoryLog.findOne).mockResolvedValueOnce({ inventoryLogId: 1 });
        await (0, globals_1.expect)(inventoryLogService_1.inventoryLogService.migrateInitialInventoryLogs()).rejects.toMatchObject({ statusCode: 400, errorCode: "INITIAL_LOGS_EXIST" });
        globals_1.jest.mocked(inventoryRepository_1.inventoryRepository.getLiquidationInvByPage).mockResolvedValueOnce({ rows: [{ id: 1 }], count: 21 });
        globals_1.jest.mocked(inventoryRepository_1.inventoryRepository.liquidationInvTotals).mockResolvedValueOnce(null);
        const liq = await liquidationInvService_1.liquidationInvService.getAllLiquidationInv(1, 10);
        (0, globals_1.expect)(liq.totalPages).toBe(3);
        (0, globals_1.expect)(liq.totalValueInventory).toBe(0);
    });
});
//# sourceMappingURL=warehouseAndInventory.test.js.map