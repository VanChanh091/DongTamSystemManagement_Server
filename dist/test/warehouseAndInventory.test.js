"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const user_1 = require("../models/user/user");
const order_1 = require("../models/order/order");
const customer_1 = require("../models/customer/customer");
const meilisearch_connect_1 = require("../assets/configs/connect/meilisearch.connect");
const warehouseRepository_1 = require("../repository/warehouse/warehouseRepository");
const orderRepository_1 = require("../repository/orderRepository");
const productRepository_1 = require("../repository/productRepository");
const warehouseHelper_1 = require("../utils/helper/modelHelper/warehouseHelper");
const unicodeHelper_1 = require("../utils/helper/unicodeHelper");
const planningPaper_1 = require("../models/planning/planningPaper");
const inboundHistory_1 = require("../models/warehouse/inboundHistory");
const inventory_1 = require("../models/warehouse/inventory/inventory");
const inventoryTransfers_1 = require("../models/warehouse/inventory/inventoryTransfers");
const inventory_wip_sheets_1 = require("../models/warehouse/inventory/inventory_wip_sheets");
const inventoryLog_1 = require("../models/warehouse/inventory/inventoryLog");
const outboundHistory_1 = require("../models/warehouse/outbound/outboundHistory");
const paymentAllocationRepository_1 = require("../repository/debt/paymentAllocationRepository");
const deliveryItem_1 = require("../models/delivery/deliveryItem");
const manufactureRepository_1 = require("../repository/production/manufactureRepository");
const inventoryRepository_1 = require("../repository/warehouse/inventoryRepository");
const crud_helper_repository_1 = require("../repository/helper/crud.helper.repository");
const meiliService_1 = require("../service/system/meiliService");
const inboundService_1 = require("../service/warehouse/inboundService");
const outboundService_1 = require("../service/warehouse/outboundService");
const inventoryService_1 = require("../service/inventory/inventoryService");
const sequelize_1 = require("sequelize");
const dayjs_config_1 = require("../assets/configs/dayjs/dayjs.config");
const excelExporter_1 = require("../utils/helper/export/excelExporter");
const inventoryWipSheetService_1 = require("../service/inventory/inventoryWipSheetService");
const invWipSheetsRowAndColumn_1 = require("../utils/mapping/warehouse/invWipSheetsRowAndColumn");
const inventoryLogService_1 = require("../service/inventory/inventoryLogService");
const liquidationInvService_1 = require("../service/inventory/liquidationInvService");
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
globals_1.jest.mock("../models/user/user", () => ({ User: { findOne: globals_1.jest.fn() } }));
globals_1.jest.mock("../models/order/order", () => ({ Order: { findAll: globals_1.jest.fn(), findOne: globals_1.jest.fn() } }));
globals_1.jest.mock("../models/product/product", () => ({ Product: {} }));
globals_1.jest.mock("../models/customer/customer", () => ({ Customer: { findAll: globals_1.jest.fn() } }));
globals_1.jest.mock("../models/planning/planningPaper", () => ({
    PlanningPaper: { update: globals_1.jest.fn(), findAll: globals_1.jest.fn(), sum: globals_1.jest.fn() },
}));
globals_1.jest.mock("../models/planning/planningBox", () => ({ PlanningBox: { findByPk: globals_1.jest.fn() } }));
globals_1.jest.mock("../models/planning/planningBoxMachineTime", () => ({ PlanningBoxTime: {} }));
globals_1.jest.mock("../models/warehouse/inboundHistory", () => ({
    InboundHistory: {
        sum: globals_1.jest.fn(),
        create: globals_1.jest.fn(),
        findAndCountAll: globals_1.jest.fn(),
        findAll: globals_1.jest.fn(),
    },
}));
globals_1.jest.mock("../models/warehouse/inventory/inventory", () => ({
    Inventory: {
        findOne: globals_1.jest.fn(),
        findAll: globals_1.jest.fn(),
        create: globals_1.jest.fn(),
        update: globals_1.jest.fn(),
        increment: globals_1.jest.fn(),
        decrement: globals_1.jest.fn(),
    },
}));
globals_1.jest.mock("../models/warehouse/inventory/inventory_wip_sheets", () => ({
    InventoryWipSheets: { findOne: globals_1.jest.fn(), findAll: globals_1.jest.fn(), update: globals_1.jest.fn() },
}));
globals_1.jest.mock("../models/warehouse/inventory/inventoryLog", () => ({
    InventoryLog: { findOne: globals_1.jest.fn(), bulkCreate: globals_1.jest.fn() },
}));
globals_1.jest.mock("../models/warehouse/inventory/inventoryTransfers", () => ({
    InventoryTransfers: { create: globals_1.jest.fn(), sum: globals_1.jest.fn() },
}));
globals_1.jest.mock("../models/warehouse/inventory/liquidationInventory", () => ({
    LiquidationInventory: { findOne: globals_1.jest.fn(), create: globals_1.jest.fn(), increment: globals_1.jest.fn() },
}));
globals_1.jest.mock("../models/warehouse/outbound/outboundHistory", () => ({
    OutboundHistory: {
        findOne: globals_1.jest.fn(),
        findByPk: globals_1.jest.fn(),
        create: globals_1.jest.fn(),
        update: globals_1.jest.fn(),
    },
}));
globals_1.jest.mock("../models/warehouse/outbound/outboundDetail", () => ({
    OutboundDetail: { bulkCreate: globals_1.jest.fn(), destroy: globals_1.jest.fn() },
}));
globals_1.jest.mock("../models/warehouse/payment/paymentAllocation", () => ({
    PaymentAllocation: { bulkCreate: globals_1.jest.fn(), destroy: globals_1.jest.fn(async () => 0) },
}));
globals_1.jest.mock("../models/debt/debtDeductionRequest", () => ({ DebtDeductionRequest: {} }));
globals_1.jest.mock("../models/delivery/deliveryItem", () => ({
    DeliveryItem: { findByPk: globals_1.jest.fn(), update: globals_1.jest.fn() },
}));
globals_1.jest.mock("../repository/warehouse/warehouseRepository", () => ({
    warehouseRepository: {
        getBoxCheckedDetail: globals_1.jest.fn(),
        syncInboundForMeili: globals_1.jest.fn(),
        getOutboundByPage: globals_1.jest.fn(),
        getOutboundDetailById: globals_1.jest.fn(),
        getOrderInboundQty: globals_1.jest.fn(),
        sumOutboundQty: globals_1.jest.fn(async () => 0),
        findOutboundDetailsByOrderId: globals_1.jest.fn(async () => []),
        syncOutboundForMeili: globals_1.jest.fn(),
        getTotalPriceByDateRanges: globals_1.jest.fn(async () => []),
        getTotalPriceGrandTotal: globals_1.jest.fn(async () => ({})),
    },
}));
globals_1.jest.mock("../repository/orderRepository", () => ({
    orderRepository: {
        getOrdersByIds: globals_1.jest.fn(async () => []),
    },
}));
globals_1.jest.mock("../repository/productRepository", () => ({
    productRepository: {
        findProductByPk: globals_1.jest.fn(),
    },
}));
globals_1.jest.mock("../utils/helper/export/excelExporter", () => ({ exportExcelStreamResponse: globals_1.jest.fn() }));
globals_1.jest.mock("../repository/warehouse/inventoryRepository", () => ({
    inventoryRepository: {
        findInvByOrderId: globals_1.jest.fn(),
        syncInventoryForMeili: globals_1.jest.fn(),
        syncAllInventoryToMeili: globals_1.jest.fn(async () => []),
        getTargetOrder: globals_1.jest.fn(),
        getLiquidationInvByPage: globals_1.jest.fn(),
        liquidationInvTotals: globals_1.jest.fn(),
        buildWipSheetOptions: globals_1.jest.fn(({ whereCondition }) => ({
            where: whereCondition,
            raw: true,
            nest: true,
        })),
    },
}));
globals_1.jest.mock("../repository/production/manufactureRepository", () => ({
    manufactureRepo: { getPapersById: globals_1.jest.fn() },
}));
globals_1.jest.mock("../repository/debt/debtDeductionRepository", () => ({
    debtDeductionRepository: { getDebtDeductionByOrderGroup: globals_1.jest.fn(async () => []) },
}));
globals_1.jest.mock("../repository/debt/paymentAllocationRepository", () => ({
    paymentAllocationRepository: {
        getAllocationsByOutboundId: globals_1.jest.fn(async () => []),
        deleteAllocationsByIds: globals_1.jest.fn(),
        deleteAllocationsByOutboundId: globals_1.jest.fn(async () => 0),
    },
}));
globals_1.jest.mock("../repository/helper/crud.helper.repository", () => ({
    CrudHelper: {
        findOne: globals_1.jest.fn(),
        createData: globals_1.jest.fn(),
        updateData: globals_1.jest.fn(),
        deleteData: globals_1.jest.fn(),
    },
}));
globals_1.jest.mock("../utils/helper/modelHelper/surplusHelper", () => ({
    applyCustomerSurplusToOutbound: globals_1.jest.fn(async () => 0),
    restoreSurplusAllocations: globals_1.jest.fn(async () => undefined),
}));
(0, globals_1.describe)("inboundService", () => {
    (0, globals_1.beforeEach)(() => {
        globals_1.jest.clearAllMocks();
        globals_1.jest.spyOn(inboundService_1.inboundService, "syncInboundAndInventoryToMeili").mockResolvedValue(undefined);
        globals_1.jest.spyOn(inventoryLogService_1.inventoryLogService, "followInventoryChange").mockResolvedValue({ message: "ok" });
    });
    (0, globals_1.it)("inboundQtyPaper chặn vượt SL SX (400) và hoàn tất WIP sheet ở biên bằng qtyProduced", async () => {
        globals_1.jest.mocked(manufactureRepository_1.manufactureRepo.getPapersById).mockResolvedValueOnce(null);
        await (0, globals_1.expect)(inboundService_1.inboundService.inboundQtyPaper({ planningId: 1, inboundQty: 10, qcSessionId: 1 })).rejects.toMatchObject({ statusCode: 404 });
        const planningMock = {
            planningId: 1,
            orderId: "DH1",
            qtyProduced: 100,
            statusRequest: "none",
            Order: { pricePaper: 1000 },
            update: globals_1.jest.fn(),
        };
        globals_1.jest.mocked(manufactureRepository_1.manufactureRepo.getPapersById).mockResolvedValue(planningMock);
        globals_1.jest.mocked(inboundHistory_1.InboundHistory.sum).mockResolvedValueOnce(60);
        await (0, globals_1.expect)(inboundService_1.inboundService.inboundQtyPaper({ planningId: 1, inboundQty: 41, qcSessionId: 1 })).rejects.toMatchObject({
            statusCode: 400,
            errorCode: "INBOUND_EXCEED_PRODUCED",
        });
        globals_1.jest.mocked(inboundHistory_1.InboundHistory.sum).mockResolvedValueOnce(60);
        globals_1.jest.mocked(inventoryRepository_1.inventoryRepository.findInvByOrderId).mockResolvedValueOnce({
            inventoryId: 5,
            orderId: "DH1",
            totalQtyInbound: 60,
            qtyInventory: 60,
        });
        globals_1.jest.mocked(crud_helper_repository_1.CrudHelper.createData).mockResolvedValueOnce({ inboundId: 20 });
        const wipMock = { wipId: 3, qtyRemaining: 40, unitPrice: 1000, update: globals_1.jest.fn() };
        globals_1.jest.mocked(inventory_wip_sheets_1.InventoryWipSheets.findOne).mockResolvedValueOnce(wipMock);
        await inboundService_1.inboundService.inboundQtyPaper({ planningId: 1, inboundQty: 40, qcSessionId: 1 });
        (0, globals_1.expect)(planningMock.update).toHaveBeenCalledWith({ statusRequest: "finalize" }, globals_1.expect.any(Object));
        (0, globals_1.expect)(wipMock.update).toHaveBeenCalledWith(globals_1.expect.objectContaining({ status: "completed", qtyRemaining: 0 }), globals_1.expect.any(Object));
    });
    (0, globals_1.it)("inboundQtyBox hoàn tất khi isFinal = true", async () => {
        const boxMock = {
            planningBoxId: 2,
            orderId: "DH2",
            statusRequest: "none",
            boxTimes: [{ qtyProduced: 50 }],
            Order: { quantityCustomer: 100, pricePaper: 2000 },
            update: globals_1.jest.fn(),
        };
        globals_1.jest.mocked(crud_helper_repository_1.CrudHelper.findOne).mockResolvedValueOnce(boxMock);
        globals_1.jest.mocked(inboundHistory_1.InboundHistory.sum).mockResolvedValueOnce(0);
        globals_1.jest.mocked(inventoryRepository_1.inventoryRepository.findInvByOrderId).mockResolvedValueOnce({
            inventoryId: 6,
            orderId: "DH2",
            totalQtyInbound: 0,
            qtyInventory: 0,
        });
        globals_1.jest.mocked(crud_helper_repository_1.CrudHelper.createData).mockResolvedValueOnce({ inboundId: 21 });
        globals_1.jest.mocked(inventory_wip_sheets_1.InventoryWipSheets.findAll).mockResolvedValueOnce([]);
        await inboundService_1.inboundService.inboundQtyBox({
            planningBoxId: 2,
            inboundQty: 50,
            qcSessionId: 2,
            isFinal: true,
        });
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
        globals_1.jest
            .mocked(inventory_1.Inventory.findAll)
            .mockResolvedValueOnce([
            { orderId: "100/26/12/D001", inventoryId: 1, qtyInventory: 10, totalQtyOutbound: 0 },
        ]);
        globals_1.jest
            .mocked(order_1.Order.findAll)
            .mockResolvedValueOnce([
            { orderId: "100/26/12/D001", customerId: "KH1", Product: { typeProduct: "Thùng" } },
        ])
            .mockResolvedValueOnce([
            { orderId: "100/26/12/D002", Product: { typeProduct: "Phí Khác" } },
        ]);
        globals_1.jest
            .mocked(inventoryRepository_1.inventoryRepository.findInvByOrderId)
            .mockResolvedValueOnce({ orderId: "100/26/12/D002", qtyInventory: 1 });
        await (0, globals_1.expect)(outboundService_1.outboundService.createOutbound({
            outboundBy: "Kho",
            outboundDetails: [{ orderId: "100/26/12/D001", outboundQty: 5 }],
        })).rejects.toMatchObject({ statusCode: 400, errorCode: "FEE_ORDER_NOT_INCLUDED" });
        globals_1.jest
            .mocked(inventory_1.Inventory.findAll)
            .mockResolvedValueOnce([
            { orderId: "100/26/12/D001", inventoryId: 1, qtyInventory: 5, totalQtyOutbound: 0 },
        ]);
        globals_1.jest
            .mocked(order_1.Order.findAll)
            .mockResolvedValueOnce([
            {
                orderId: "100/26/12/D001",
                customerId: "KH1",
                pricePaper: 10000,
                vat: 10,
                Product: { typeProduct: "Thùng" },
            },
        ])
            .mockResolvedValueOnce([]);
        globals_1.jest.mocked(outboundHistory_1.OutboundHistory.findOne).mockResolvedValueOnce(null);
        globals_1.jest
            .mocked(crud_helper_repository_1.CrudHelper.createData)
            .mockResolvedValueOnce({ outboundId: 50, paidAmount: 0, remainingAmount: 0 });
        globals_1.jest
            .mocked(deliveryItem_1.DeliveryItem.findByPk)
            .mockResolvedValueOnce({ deliveryItemId: 9, update: globals_1.jest.fn() });
        await outboundService_1.outboundService.createOutbound({
            outboundBy: "Kho",
            outboundDetails: [
                { orderId: "100/26/12/D001", outboundQty: 10, deliveryItemId: 9, isPromotion: true },
            ],
        });
        (0, globals_1.expect)(crud_helper_repository_1.CrudHelper.createData).toHaveBeenCalledWith(globals_1.expect.objectContaining({
            model: outboundHistory_1.OutboundHistory,
            data: globals_1.expect.objectContaining({ totalPriceOrder: 0, totalPriceVAT: 0 }),
        }));
        (0, globals_1.expect)(inventory_1.Inventory.update).toHaveBeenCalledWith(globals_1.expect.objectContaining({ qtyInventory: -5, valueInventory: 0 }), globals_1.expect.any(Object));
    });
    (0, globals_1.it)("deleteOutbound chặn hủy phiếu đã thanh toán (400) và hoàn kho khi unpaid", async () => {
        globals_1.jest
            .mocked(outboundHistory_1.OutboundHistory.findByPk)
            .mockResolvedValueOnce({ status: "partial", paidAmount: 1000 });
        await (0, globals_1.expect)(outboundService_1.outboundService.deleteOutbound(1)).rejects.toMatchObject({
            statusCode: 400,
            errorCode: "OUTBOUND_ALREADY_PAID",
        });
        const destroyOutbound = globals_1.jest.fn(async () => undefined);
        globals_1.jest.mocked(outboundHistory_1.OutboundHistory.findByPk).mockResolvedValueOnce({
            outboundId: 2,
            status: "unpaid",
            paidAmount: 0,
            detail: [{ orderId: "DH1", outboundQty: 20, price: 1000, deliveryItemId: 3 }],
            destroy: destroyOutbound,
        });
        globals_1.jest
            .mocked(inventoryRepository_1.inventoryRepository.findInvByOrderId)
            .mockResolvedValueOnce({ inventoryId: 11, qtyInventory: 5, totalQtyOutbound: 20 });
        await outboundService_1.outboundService.deleteOutbound(2);
        (0, globals_1.expect)(paymentAllocationRepository_1.paymentAllocationRepository.deleteAllocationsByOutboundId).toHaveBeenCalledWith(globals_1.expect.objectContaining({ outboundId: 2 }));
        (0, globals_1.expect)(inventory_1.Inventory.update).toHaveBeenCalledWith({ totalQtyOutbound: 0, qtyInventory: 25, valueInventory: 25000 }, globals_1.expect.any(Object));
        (0, globals_1.expect)(destroyOutbound).toHaveBeenCalled();
    });
    (0, globals_1.it)("unicodeHelper chuẩn hóa NFC/NFD/tổ hợp và giữ nguyên password", () => {
        const composite = "HIÊ\u0323P THA\u0300NH TIÊ\u0301N";
        const nfc = "HIỆP THÀNH TIẾN";
        (0, globals_1.expect)((0, unicodeHelper_1.toNFC)(composite)).toBe(nfc);
        (0, globals_1.expect)((0, unicodeHelper_1.matchesVietnameseKeyword)(composite, "hiệp thành tiến")).toBe(true);
        (0, globals_1.expect)((0, unicodeHelper_1.matchesVietnameseKeyword)(composite, "hiep thanh tien")).toBe(true);
        (0, globals_1.expect)((0, unicodeHelper_1.matchesVietnameseKeyword)(composite, "tiến hiệp")).toBe(true);
        (0, globals_1.expect)((0, unicodeHelper_1.matchesVietnameseKeyword)(composite, "tiến hiệp", "phrase")).toBe(false);
        const payload = (0, unicodeHelper_1.normalizeUnicodeDeep)({
            customerName: composite,
            password: "mâ\u0323t_khâ\u0309u",
            nested: [{ note: "Xuâ\u0301t kho" }],
        });
        (0, globals_1.expect)(payload.customerName).toBe(nfc);
        (0, globals_1.expect)(payload.password).toBe("mâ\u0323t_khâ\u0309u");
        (0, globals_1.expect)(payload.nested[0].note).toBe("Xuất kho");
    });
    (0, globals_1.it)("buildSearchWhereCondition khớp KH Unicode tổ hợp và getOutboundByField tính đúng tổng tiền", async () => {
        globals_1.jest.mocked(customer_1.Customer.findAll).mockResolvedValueOnce([
            { customerId: "HTHANHTIEN0383", customerName: "HIÊ\u0323P THA\u0300NH TIÊ\u0301N" },
            { customerId: "OTHER0001", customerName: "KHÁCH HÀNG KHÁC" },
        ]);
        const condition = await (0, warehouseHelper_1.buildSearchWhereCondition)("customerName", "hiệp thành tiến");
        (0, globals_1.expect)(condition).toEqual({ customerId: { [sequelize_1.Op.in]: ["HTHANHTIEN0383"] } });
        const searchMock = globals_1.jest
            .fn()
            .mockResolvedValueOnce({
            hits: [{ outboundId: 101 }],
            totalHits: 2,
            totalPages: 2,
            page: 1,
        })
            .mockResolvedValueOnce({
            hits: [{ outboundId: 101 }, { outboundId: 100 }],
            totalHits: 2,
            totalPages: 1,
            page: 1,
        });
        globals_1.jest.mocked(meilisearch_connect_1.meiliClient.index).mockReturnValue({ search: searchMock });
        globals_1.jest.mocked(warehouseRepository_1.warehouseRepository.getOutboundByPage).mockResolvedValueOnce({
            rows: [{ outboundId: 101, dateOutbound: "2026-12-17T12:40:32.000Z" }],
            count: 1,
        });
        globals_1.jest
            .mocked(warehouseRepository_1.warehouseRepository.getTotalPriceByDateRanges)
            .mockResolvedValueOnce([{ dateStr: "2026-12-17", total: 49824600 }]);
        globals_1.jest.mocked(warehouseRepository_1.warehouseRepository.getTotalPriceGrandTotal).mockResolvedValueOnce({
            totalPriceOrder: 90000000,
            totalPriceVAT: 7200000,
            totalPricePayment: 97200000,
        });
        const res = await outboundService_1.outboundService.getOutboundByField({
            field: "customerName",
            keyword: "hiệp thành tiến",
            page: 1,
            pageSize: 1,
        });
        (0, globals_1.expect)(searchMock).toHaveBeenNthCalledWith(1, "hiệp thành tiến", globals_1.expect.objectContaining({ matchingStrategy: "all" }), globals_1.expect.any(Object));
        (0, globals_1.expect)(warehouseRepository_1.warehouseRepository.getTotalPriceGrandTotal).toHaveBeenCalledWith({
            outboundId: { [sequelize_1.Op.in]: [101, 100] },
        });
        (0, globals_1.expect)(res.totalPriceByDate).toEqual({ "2026-12-17": 49824600 });
        (0, globals_1.expect)(res.grandTotal).toEqual({
            totalPriceOrder: 90000000,
            totalPriceVAT: 7200000,
            totalPricePayment: 97200000,
        });
    });
});
(0, globals_1.describe)("inventoryService, inventoryLogService & liquidationInvService", () => {
    (0, globals_1.beforeEach)(() => {
        globals_1.jest.clearAllMocks();
        globals_1.jest.spyOn(inventoryLogService_1.inventoryLogService, "followInventoryChange").mockResolvedValue({ message: "ok" });
    });
    (0, globals_1.it)("transferOrderQty chặn thiếu tồn (400), chuyển hết xóa Meili nguồn & trừ runningPlan của planningPaper", async () => {
        globals_1.jest
            .mocked(inventoryRepository_1.inventoryRepository.findInvByOrderId)
            .mockResolvedValueOnce({ qtyInventory: 5 });
        await (0, globals_1.expect)(inventoryService_1.inventoryService.transferOrderQty({}, {
            sourceOrderId: "A",
            targetOrderId: "B",
            qtyTransfer: 10,
        })).rejects.toMatchObject({
            errorCode: "INSUFFICIENT_QUANTITY",
        });
        const sourceInv = {
            inventoryId: 1,
            orderId: "A",
            qtyInventory: 10,
            valueInventory: 10000,
            Order: { pricePaper: 1000 },
            decrement: globals_1.jest.fn(),
            reload: globals_1.jest.fn(async () => ({ qtyInventory: 0 })),
        };
        const targetOrder = {
            orderId: "B",
            pricePaper: 1000,
            quantityManufacture: 10,
            status: "accept",
            update: globals_1.jest.fn(),
        };
        const producingPaper = {
            planningId: 1,
            orderId: "B",
            status: "producing",
            runningPlan: 8,
            totalPrice: 8000,
            update: globals_1.jest.fn(),
        };
        const planningPaper = {
            planningId: 2,
            orderId: "B",
            status: "planning",
            runningPlan: 6,
            totalPrice: 6000,
            update: globals_1.jest.fn(),
        };
        globals_1.jest
            .mocked(inventoryRepository_1.inventoryRepository.findInvByOrderId)
            .mockResolvedValueOnce(sourceInv)
            .mockResolvedValueOnce(null);
        globals_1.jest.mocked(inventoryRepository_1.inventoryRepository.getTargetOrder).mockResolvedValueOnce(targetOrder);
        globals_1.jest
            .mocked(inventory_1.Inventory.create)
            .mockResolvedValueOnce({ inventoryId: 2, orderId: "B", qtyInventory: 10 });
        globals_1.jest
            .mocked(planningPaper_1.PlanningPaper.findAll)
            .mockResolvedValueOnce([producingPaper, planningPaper]);
        globals_1.jest.mocked(planningPaper_1.PlanningPaper.sum).mockResolvedValueOnce(0);
        globals_1.jest.mocked(inventoryTransfers_1.InventoryTransfers.sum).mockResolvedValueOnce(10);
        globals_1.jest.mocked(user_1.User.findOne).mockResolvedValueOnce({ fullName: "Kho" });
        const res = await inventoryService_1.inventoryService.transferOrderQty({ user: { userId: 1, fullName: "Kho" } }, { sourceOrderId: "A", targetOrderId: "B", qtyTransfer: 10 });
        (0, globals_1.expect)(targetOrder.update).toHaveBeenCalledWith({ status: "planning" }, globals_1.expect.any(Object));
        (0, globals_1.expect)(planningPaper_1.PlanningPaper.findAll).toHaveBeenCalledWith(globals_1.expect.objectContaining({
            where: { orderId: "B", status: { [sequelize_1.Op.in]: ["planning", "producing"] } },
        }));
        (0, globals_1.expect)(planningPaper.update).toHaveBeenCalledWith({ runningPlan: 0, totalPrice: 0 }, globals_1.expect.any(Object));
        (0, globals_1.expect)(producingPaper.update).toHaveBeenCalledWith({ runningPlan: 4, totalPrice: 4000 }, globals_1.expect.any(Object));
        (0, globals_1.expect)(res.updatedPlannings).toEqual([
            { planningId: 2, status: "planning", runningPlan: 0, totalPrice: 0 },
            { planningId: 1, status: "producing", runningPlan: 4, totalPrice: 4000 },
        ]);
        (0, globals_1.expect)(meiliService_1.meiliService.deleteMeiliData).toHaveBeenCalled();
    });
    (0, globals_1.it)("inventoryLogService & liquidationInvService", async () => {
        globals_1.jest.mocked(inventoryLog_1.InventoryLog.findOne).mockResolvedValueOnce({ inventoryLogId: 1 });
        await (0, globals_1.expect)(inventoryLogService_1.inventoryLogService.migrateInitialInventoryLogs()).rejects.toMatchObject({
            statusCode: 400,
            errorCode: "INITIAL_LOGS_EXIST",
        });
        globals_1.jest
            .mocked(inventoryRepository_1.inventoryRepository.getLiquidationInvByPage)
            .mockResolvedValueOnce({ rows: [{ id: 1 }], count: 21 });
        globals_1.jest.mocked(inventoryRepository_1.inventoryRepository.liquidationInvTotals).mockResolvedValueOnce(null);
        const liq = await liquidationInvService_1.liquidationInvService.getAllLiquidationInv(1, 10);
        (0, globals_1.expect)(liq.totalPages).toBe(3);
        (0, globals_1.expect)(liq.totalValueInventory).toBe(0);
    });
});
(0, globals_1.describe)("invWipSheetService.exportInventoryWipSheets", () => {
    (0, globals_1.beforeEach)(() => {
        globals_1.jest.clearAllMocks();
    });
    (0, globals_1.it)("chặn targetDate không hợp lệ (400 INVALID_TARGET_DATE)", async () => {
        await (0, globals_1.expect)(inventoryWipSheetService_1.invWipSheetService.exportInventoryWipSheets({
            res: {},
            userName: "acc@example.com",
            targetDate: "invalid-date",
        })).rejects.toMatchObject({ statusCode: 400, errorCode: "INVALID_TARGET_DATE" });
    });
    (0, globals_1.it)("lọc đúng đơn chưa hoàn thành tại targetDate (có giờ chốt), tái tạo SL tồn và lọc bỏ bản ghi <= 0", async () => {
        const resMock = {};
        const targetDate = "2026-12-08T07:00:00+07:00";
        const expectedCutoff = new Date(targetDate);
        globals_1.jest.mocked(inventory_wip_sheets_1.InventoryWipSheets.findAll).mockResolvedValueOnce([
            // Case 1: completed sau mốc 07:00 08/12, có nhập kho ngay trong ngày createdAt và lúc 10:00 ngày 08/12 (sau mốc 07:00)
            {
                wipSheetId: 1,
                planningId: 10,
                orderId: "DH1",
                qtyProduced: 1000,
                qtyRemaining: 0,
                unitPrice: 5000,
                totalPrice: 0,
                status: "completed",
                createdAt: new Date("2026-12-05T08:00:00+07:00"),
                inboundedAt: new Date("2026-12-10T15:00:00+07:00"),
                Order: {
                    dvt: "Tấm",
                    flute: "BC",
                    Customer: { customerName: "KH A" },
                    Product: { productName: "SP A" },
                },
                PlanningPaper: { hasBox: false, sizePaperPLaning: 120, lengthPaperPlanning: 200 },
            },
            // Case 2: in_wip hiện tại, có nhập kho 1 phần lúc 10:00 ngày 08/12 (sau mốc 07:00)
            {
                wipSheetId: 2,
                planningId: 20,
                orderId: "DH2",
                qtyProduced: 500,
                qtyRemaining: 300,
                unitPrice: 2000,
                totalPrice: 600000,
                status: "in_wip",
                createdAt: new Date("2026-12-06T09:00:00+07:00"),
                inboundedAt: null,
                Order: {
                    dvt: "Tấm",
                    flute: "E",
                    Customer: { customerName: "KH B" },
                    Product: { productName: "SP B" },
                },
                PlanningPaper: { hasBox: false, sizePaperPLaning: 100, lengthPaperPlanning: 150 },
            },
            // Case 3: đơn làm thùng (hasBox=true) completed sau targetDate, không có InboundHistory theo planningId
            {
                wipSheetId: 3,
                planningId: 30,
                orderId: "DH3",
                qtyProduced: 400,
                qtyRemaining: 0,
                unitPrice: 3000,
                totalPrice: 0,
                status: "completed",
                createdAt: new Date("2026-12-04T10:00:00+07:00"),
                inboundedAt: new Date("2026-12-11T09:00:00+07:00"),
                Order: {
                    dvt: "Thùng",
                    flute: "B",
                    Customer: { customerName: "KH C" },
                    Product: { productName: "SP C" },
                },
                PlanningPaper: { hasBox: true, sizePaperPLaning: 80, lengthPaperPlanning: 120 },
            },
            // Case 4: đã nhập đủ trước 07:00 ngày 08/12 nhưng inboundedAt sau mốc -> qtyRemainingAtTarget = 0 -> bị loại
            {
                wipSheetId: 4,
                planningId: 40,
                orderId: "DH4",
                qtyProduced: 200,
                qtyRemaining: 0,
                unitPrice: 1000,
                totalPrice: 0,
                status: "completed",
                createdAt: new Date("2026-12-07T08:00:00+07:00"),
                inboundedAt: new Date("2026-12-09T08:00:00+07:00"),
                Order: {
                    dvt: "Tấm",
                    flute: "C",
                    Customer: { customerName: "KH D" },
                    Product: { productName: "SP D" },
                },
                PlanningPaper: { hasBox: false, sizePaperPLaning: 90, lengthPaperPlanning: 110 },
            },
        ]);
        globals_1.jest.mocked(inboundHistory_1.InboundHistory.findAll).mockResolvedValueOnce([
            // Batch cũ trước createdAt của planning 10 (phải bị bỏ qua)
            {
                planningId: 10,
                dateInbound: "2026-12-01",
                createdAt: new Date("2026-12-01T09:00:00+07:00"),
                qtyInbound: 999,
            },
            // Batch cũ cùng ngày createdAt 05/12 nhưng createdAt < 08:00 (phải bị bỏ qua)
            {
                planningId: 10,
                dateInbound: "2026-12-05",
                createdAt: new Date("2026-12-05T07:00:00+07:00"),
                qtyInbound: 111,
            },
            // Nhập kho ngay trong ngày createdAt (2026-12-05 14:00 >= 08:00) -> tính vào inboundedBeforeTarget
            {
                planningId: 10,
                dateInbound: "2026-12-05",
                createdAt: new Date("2026-12-05T14:00:00+07:00"),
                qtyInbound: 400,
            },
            // Nhập kho lúc 10:00 ngày 08/12 (sau mốc chốt 07:00) -> không tính vào inboundedBeforeTarget
            {
                planningId: 10,
                dateInbound: "2026-12-08",
                createdAt: new Date("2026-12-08T10:00:00+07:00"),
                qtyInbound: 250,
            },
            // Nhập kho nốt vào 2026-12-10
            {
                planningId: 10,
                dateInbound: "2026-12-10",
                createdAt: new Date("2026-12-10T15:00:00+07:00"),
                qtyInbound: 350,
            },
            // Planning 20 nhập 200 vào 10:00 ngày 08/12 (sau mốc chốt 07:00)
            {
                planningId: 20,
                dateInbound: "2026-12-08",
                createdAt: new Date("2026-12-08T10:00:00+07:00"),
                qtyInbound: 200,
            },
            // Planning 40 đã nhập hết 200 lúc 06:30 ngày 08/12 (trước mốc chốt 07:00)
            {
                planningId: 40,
                dateInbound: "2026-12-08",
                createdAt: new Date("2026-12-08T06:30:00+07:00"),
                qtyInbound: 200,
            },
        ]);
        await inventoryWipSheetService_1.invWipSheetService.exportInventoryWipSheets({
            res: resMock,
            userName: "acc@example.com",
            targetDate,
        });
        (0, globals_1.expect)(inventory_wip_sheets_1.InventoryWipSheets.findAll).toHaveBeenCalledWith(globals_1.expect.objectContaining({
            where: {
                createdAt: { [sequelize_1.Op.lte]: expectedCutoff },
                [sequelize_1.Op.or]: [
                    { status: "in_wip" },
                    { status: "completed", inboundedAt: { [sequelize_1.Op.gt]: expectedCutoff } },
                ],
            },
        }));
        (0, globals_1.expect)(excelExporter_1.exportExcelStreamResponse).toHaveBeenCalledWith(resMock, globals_1.expect.objectContaining({
            fileName: "inventory_wip_sheets_2026-12-08",
            includeDate: false,
            rows: invWipSheetsRowAndColumn_1.mappingInvWipSheetsRow,
            data: [
                globals_1.expect.objectContaining({
                    wipSheetId: 1,
                    qtyRemaining: 600,
                    totalPrice: 3000000,
                    status: "in_wip",
                    inboundedAt: undefined,
                }),
                globals_1.expect.objectContaining({
                    wipSheetId: 2,
                    qtyRemaining: 500,
                    totalPrice: 1000000,
                    status: "in_wip",
                    inboundedAt: undefined,
                }),
                globals_1.expect.objectContaining({
                    wipSheetId: 3,
                    qtyRemaining: 400,
                    totalPrice: 1200000,
                    status: "in_wip",
                    inboundedAt: undefined,
                }),
            ],
        }));
    });
    (0, globals_1.it)("bản cũ gửi toDate (isLegacyToDate = true) fallback về 07:00:00 sáng theo VN_TZ", async () => {
        const expectedFallback = dayjs_config_1.dayjsUtc
            .tz("2026-12-08T00:00:00.000", dayjs_config_1.VN_TZ)
            .hour(7)
            .minute(0)
            .second(0)
            .millisecond(0)
            .toDate();
        globals_1.jest.mocked(inventory_wip_sheets_1.InventoryWipSheets.findAll).mockResolvedValueOnce([]);
        await inventoryWipSheetService_1.invWipSheetService.exportInventoryWipSheets({
            res: {},
            userName: "acc@example.com",
            targetDate: "2026-12-08T00:00:00.000",
            isLegacyToDate: true,
        });
        (0, globals_1.expect)(inventory_wip_sheets_1.InventoryWipSheets.findAll).toHaveBeenCalledWith(globals_1.expect.objectContaining({
            where: {
                createdAt: { [sequelize_1.Op.lte]: expectedFallback },
                [sequelize_1.Op.or]: [
                    { status: "in_wip" },
                    { status: "completed", inboundedAt: { [sequelize_1.Op.gt]: expectedFallback } },
                ],
            },
        }));
    });
});
(0, globals_1.describe)("inventoryService.deleteFeeOrder", () => {
    (0, globals_1.beforeEach)(() => {
        globals_1.jest.clearAllMocks();
    });
    (0, globals_1.it)("chặn khi orderId rỗng", async () => {
        await (0, globals_1.expect)(inventoryService_1.inventoryService.deleteFeeOrder("   ")).rejects.toMatchObject({
            statusCode: 400,
            errorCode: "ORDER_ID_REQUIRED",
        });
        (0, globals_1.expect)(orderRepository_1.orderRepository.getOrdersByIds).not.toHaveBeenCalled();
    });
    (0, globals_1.it)("trả lỗi 404 khi không tìm thấy đơn hàng", async () => {
        globals_1.jest.mocked(orderRepository_1.orderRepository.getOrdersByIds).mockResolvedValueOnce([]);
        await (0, globals_1.expect)(inventoryService_1.inventoryService.deleteFeeOrder("100/26/12/D002")).rejects.toMatchObject({
            statusCode: 404,
            errorCode: "ORDER_NOT_FOUND",
        });
        (0, globals_1.expect)(crud_helper_repository_1.CrudHelper.deleteData).not.toHaveBeenCalled();
    });
    (0, globals_1.it)("chặn khi đơn không phải loại Phí Khác", async () => {
        globals_1.jest.mocked(orderRepository_1.orderRepository.getOrdersByIds).mockResolvedValueOnce([
            { orderId: "100/26/12/D001", orderSortValue: 1, productId: "SP01", status: "planning" },
        ]);
        globals_1.jest.mocked(productRepository_1.productRepository.findProductByPk).mockResolvedValueOnce({
            typeProduct: "Thùng/hộp",
        });
        globals_1.jest.mocked(inventoryRepository_1.inventoryRepository.findInvByOrderId).mockResolvedValueOnce({
            inventoryId: 10,
            totalQtyOutbound: 0,
        });
        globals_1.jest.mocked(warehouseRepository_1.warehouseRepository.findOutboundDetailsByOrderId).mockResolvedValueOnce([]);
        await (0, globals_1.expect)(inventoryService_1.inventoryService.deleteFeeOrder("100/26/12/D001")).rejects.toMatchObject({
            statusCode: 400,
            errorCode: "NOT_FEE_ORDER",
        });
        (0, globals_1.expect)(crud_helper_repository_1.CrudHelper.deleteData).not.toHaveBeenCalled();
    });
    (0, globals_1.it)("chặn khi đơn phí đã được xuất kèm vào PXK", async () => {
        globals_1.jest.mocked(orderRepository_1.orderRepository.getOrdersByIds).mockResolvedValueOnce([
            { orderId: "100/26/12/D002", orderSortValue: 2, productId: "PHI01", status: "planning" },
        ]);
        globals_1.jest.mocked(productRepository_1.productRepository.findProductByPk).mockResolvedValueOnce({
            typeProduct: "Phí Khác",
        });
        globals_1.jest.mocked(inventoryRepository_1.inventoryRepository.findInvByOrderId).mockResolvedValueOnce({
            inventoryId: 11,
            totalQtyOutbound: 1,
        });
        globals_1.jest.mocked(warehouseRepository_1.warehouseRepository.findOutboundDetailsByOrderId).mockResolvedValueOnce([
            {
                outboundDetailId: 99,
                outboundId: 50,
                OutboundHistory: { outboundSlipCode: "XKBH2612001" },
            },
        ]);
        await (0, globals_1.expect)(inventoryService_1.inventoryService.deleteFeeOrder("100/26/12/D002")).rejects.toMatchObject({
            statusCode: 400,
            errorCode: "FEE_ORDER_HAS_OUTBOUND",
            message: globals_1.expect.stringContaining("XKBH2612001"),
        });
        (0, globals_1.expect)(crud_helper_repository_1.CrudHelper.deleteData).not.toHaveBeenCalled();
    });
    (0, globals_1.it)("xoá đơn phí hợp lệ qua CrudHelper và xoá index Meilisearch ORDERS & INVENTORIES", async () => {
        globals_1.jest.mocked(orderRepository_1.orderRepository.getOrdersByIds).mockResolvedValueOnce([
            { orderId: "100/26/12/D002", orderSortValue: 222, productId: "PHI01", status: "planning" },
        ]);
        globals_1.jest.mocked(productRepository_1.productRepository.findProductByPk).mockResolvedValueOnce({
            typeProduct: "Phí Khác",
        });
        globals_1.jest.mocked(inventoryRepository_1.inventoryRepository.findInvByOrderId).mockResolvedValueOnce({
            inventoryId: 12,
            totalQtyOutbound: 0,
        });
        globals_1.jest.mocked(warehouseRepository_1.warehouseRepository.findOutboundDetailsByOrderId).mockResolvedValueOnce([]);
        globals_1.jest.mocked(crud_helper_repository_1.CrudHelper.deleteData).mockResolvedValueOnce(1);
        const res = await inventoryService_1.inventoryService.deleteFeeOrder("100/26/12/D002");
        (0, globals_1.expect)(res).toEqual({ message: "Đã huỷ đơn phí 100/26/12/D002 thành công" });
        (0, globals_1.expect)(crud_helper_repository_1.CrudHelper.deleteData).toHaveBeenCalledWith({
            model: order_1.Order,
            where: { orderId: "100/26/12/D002" },
            transaction: globals_1.expect.any(Object),
        });
        (0, globals_1.expect)(meiliService_1.meiliService.deleteMeiliData).toHaveBeenCalledWith({
            indexKey: "orders",
            idOrIds: 222,
            transaction: globals_1.expect.any(Object),
        });
        (0, globals_1.expect)(meiliService_1.meiliService.deleteMeiliData).toHaveBeenCalledWith({
            indexKey: "inventories",
            idOrIds: 12,
            transaction: globals_1.expect.any(Object),
        });
    });
});
//# sourceMappingURL=warehouseAndInventory.test.js.map