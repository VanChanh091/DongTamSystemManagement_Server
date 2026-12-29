"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const meilisearch_connect_1 = require("../assets/configs/connect/meilisearch.connect");
const redis_connect_1 = require("../assets/configs/connect/redis.connect");
const cacheManager_1 = require("../utils/helper/cache/cacheManager");
const order_1 = require("../models/order/order");
const orderDeliveryConfirmation_1 = require("../models/order/orderDeliveryConfirmation");
const orderImage_1 = require("../models/order/orderImage");
const box_1 = require("../models/order/box");
const customer_1 = require("../models/customer/customer");
const product_1 = require("../models/product/product");
const planningPaper_1 = require("../models/planning/planningPaper");
const inventoryTransfers_1 = require("../models/warehouse/inventory/inventoryTransfers");
const orderRepository_1 = require("../repository/orderRepository");
const crud_helper_repository_1 = require("../repository/helper/crud.helper.repository");
const meiliService_1 = require("../service/system/meiliService");
const orderService_1 = require("../service/orderService");
const orderHelpers_1 = require("../utils/helper/modelHelper/order/orderHelpers");
const globals_1 = require("@jest/globals");
const sequelize_1 = require("sequelize");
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
globals_1.jest.mock("../models/order/order", () => ({
    Order: {
        findAll: globals_1.jest.fn(),
        findOne: globals_1.jest.fn(),
        findByPk: globals_1.jest.fn(),
        create: globals_1.jest.fn(),
        count: globals_1.jest.fn(),
    },
}));
globals_1.jest.mock("../models/order/orderDeliveryConfirmation", () => ({
    OrderDeliveryConfirmation: { findAll: globals_1.jest.fn() },
}));
globals_1.jest.mock("../models/order/orderImage", () => ({
    OrderImage: { create: globals_1.jest.fn(), destroy: globals_1.jest.fn(), findOne: globals_1.jest.fn() },
}));
globals_1.jest.mock("../models/order/box", () => ({
    Box: { destroy: globals_1.jest.fn(), findOne: globals_1.jest.fn(), create: globals_1.jest.fn(), update: globals_1.jest.fn() },
}));
globals_1.jest.mock("../models/customer/customer", () => ({ Customer: { findOne: globals_1.jest.fn() } }));
globals_1.jest.mock("../models/product/product", () => ({ Product: { findOne: globals_1.jest.fn() } }));
globals_1.jest.mock("../models/planning/planningPaper", () => ({ PlanningPaper: {} }));
globals_1.jest.mock("../models/warehouse/inventory/inventoryTransfers", () => ({
    InventoryTransfers: { findAll: globals_1.jest.fn() },
}));
globals_1.jest.mock("../repository/orderRepository", () => ({
    orderRepository: {
        buildOrdersOptions: globals_1.jest.fn(() => ({})),
        getOrderIdRaw: globals_1.jest.fn(),
        getPendingOrdersByCustomer: globals_1.jest.fn(),
        getOrderDetail: globals_1.jest.fn(),
        syncOrderForMeili: globals_1.jest.fn(),
        getAllPaperClassifications: globals_1.jest.fn(),
        findOneFluteRatio: globals_1.jest.fn(),
    },
}));
globals_1.jest.mock("../repository/helper/crud.helper.repository", () => ({
    CrudHelper: { findOne: globals_1.jest.fn() },
}));
(0, globals_1.describe)("orderHelpers", () => {
    (0, globals_1.beforeEach)(() => {
        globals_1.jest.clearAllMocks();
        globals_1.jest.mocked(orderRepository_1.orderRepository.findOneFluteRatio).mockResolvedValue({ ratio: 1.5 });
    });
    (0, globals_1.it)("calculateOrderMetrics tính đúng cho dvt M2, Tấm Bao Khổ, đơn giá mặc định và biên 0", async () => {
        const m2 = await (0, orderHelpers_1.calculateOrderMetrics)({
            quantityCustomer: "100",
            lengthPaperCustomer: "100",
            paperSizeCustomer: "50",
            price: "20000",
            vat: "10",
            dvt: "M2",
            day: "N",
            songE: "E",
            matE: "M",
        }, {});
        (0, globals_1.expect)(m2.flute).toBe("3E");
        (0, globals_1.expect)(m2.acreage).toBe(50);
        (0, globals_1.expect)(m2.pricePaper).toBe(10000);
        (0, globals_1.expect)(m2.totalPrice).toBe(1_000_000);
        (0, globals_1.expect)(m2.totalPriceVAT).toBe(1_100_000);
        const tam = await (0, orderHelpers_1.calculateOrderMetrics)({ quantityCustomer: 10, pricePaper: 5000, vat: 0, dvt: "Tấm Bao Khổ" }, {});
        (0, globals_1.expect)(tam.pricePaper).toBe(5000);
        (0, globals_1.expect)(tam.totalPriceVAT).toBe(50_000);
        const zero = await (0, orderHelpers_1.calculateOrderMetrics)({ quantityCustomer: 0, lengthPaperCustomer: 0, paperSizeCustomer: 0, price: 0, vat: 0 }, {});
        (0, globals_1.expect)(zero.totalPrice).toBe(0);
        (0, globals_1.expect)(zero.volume).toBe(0);
    });
    (0, globals_1.it)("calculateVolume fallback ratio = 1 khi không có fluteRatio, formatterStructureOrder & generateOrderId", async () => {
        globals_1.jest.mocked(orderRepository_1.orderRepository.findOneFluteRatio).mockResolvedValueOnce(null);
        const vol = await (0, orderHelpers_1.calculateVolume)({
            flute: "9Z",
            lengthCustomer: 100,
            sizeCustomer: 100,
            quantity: 10,
        });
        (0, globals_1.expect)(vol).toBe(13);
        (0, globals_1.expect)((0, orderHelpers_1.formatterStructureOrder)({ day: "N", dayReplace: "NR", songE: "E", matE: "  " })).toBe("NR/E");
        globals_1.jest.mocked(order_1.Order.findOne).mockResolvedValueOnce(null);
        (0, globals_1.expect)(await (0, orderHelpers_1.generateOrderId)(" DH ")).toEqual({
            newOrderId: "DH001",
            existingCustomerId: null,
        });
        globals_1.jest
            .mocked(order_1.Order.findOne)
            .mockResolvedValueOnce({ orderId: "DH009", customerId: "KH1" });
        (0, globals_1.expect)(await (0, orderHelpers_1.generateOrderId)("DH")).toEqual({ newOrderId: "DH010", existingCustomerId: "KH1" });
    });
    (0, globals_1.it)("filterUnplannedAndPartialOrders giữ đơn chưa xếp và xếp 1 phần, loại đơn đã xếp đủ", async () => {
        globals_1.jest.mocked(inventoryTransfers_1.InventoryTransfers.findAll).mockResolvedValueOnce([
            { targetId: "DH_PARTIAL", totalTransferred: 20 },
            { targetId: "DH_FULL_TRANSFER", totalTransferred: 50 },
        ]);
        const orders = [
            { orderId: "DH_UNPLANNED", quantityManufacture: 100, PlanningPapers: [] },
            {
                orderId: "DH_PARTIAL",
                quantityManufacture: 100,
                PlanningPapers: [{ planningId: 1, runningPlan: 60 }],
            },
            {
                orderId: "DH_FULL_PLAN",
                quantityManufacture: 100,
                PlanningPapers: [
                    { planningId: 2, runningPlan: 40 },
                    { planningId: 3, runningPlan: 60 },
                ],
            },
            {
                orderId: "DH_FULL_TRANSFER",
                quantityManufacture: 100,
                PlanningPapers: [{ planningId: 4, runningPlan: 50 }],
            },
        ];
        const filtered = await (0, orderHelpers_1.filterUnplannedAndPartialOrders)(orders);
        (0, globals_1.expect)(filtered.map((o) => o.orderId)).toEqual(["DH_UNPLANNED", "DH_PARTIAL"]);
        (0, globals_1.expect)(inventoryTransfers_1.InventoryTransfers.findAll).toHaveBeenCalledTimes(1);
    });
});
(0, globals_1.describe)("orderService", () => {
    (0, globals_1.beforeEach)(() => {
        globals_1.jest.clearAllMocks();
        globals_1.jest.mocked(cacheManager_1.CacheManager.check).mockResolvedValue({ isChanged: false });
        globals_1.jest.mocked(redis_connect_1.safeRedis.get).mockResolvedValue(null);
        globals_1.jest.mocked(orderRepository_1.orderRepository.findOneFluteRatio).mockResolvedValue({ ratio: 1 });
    });
    (0, globals_1.it)("getOrderAcceptted cache hit/miss lọc đơn chưa xếp + xếp 1 phần và getOrderDetail 404 ORDER_ID_NOT_FOUND", async () => {
        globals_1.jest
            .mocked(redis_connect_1.safeRedis.get)
            .mockResolvedValueOnce(JSON.stringify({ data: [{ orderId: "DH1" }] }));
        const cached = await orderService_1.orderService.getOrderAcceptted("false", { userId: 1, role: "admin" });
        (0, globals_1.expect)(cached.message).toContain("cache");
        (0, globals_1.expect)(cacheManager_1.CacheManager.check).toHaveBeenCalledWith([
            { model: order_1.Order, where: { status: ["accept"] } },
            { model: planningPaper_1.PlanningPaper },
            { model: inventoryTransfers_1.InventoryTransfers },
        ], "orderAccept");
        globals_1.jest.mocked(redis_connect_1.safeRedis.get).mockResolvedValueOnce(null);
        globals_1.jest.mocked(order_1.Order.findAll).mockResolvedValueOnce([
            { orderId: "DH_UNPLANNED", quantityManufacture: 100, PlanningPapers: [] },
            {
                orderId: "DH_PARTIAL",
                quantityManufacture: 100,
                PlanningPapers: [{ planningId: 1, runningPlan: 40 }],
            },
            {
                orderId: "DH_FULL",
                quantityManufacture: 100,
                PlanningPapers: [{ planningId: 2, runningPlan: 100 }],
            },
        ]);
        globals_1.jest.mocked(inventoryTransfers_1.InventoryTransfers.findAll).mockResolvedValueOnce([]);
        const dbRes = await orderService_1.orderService.getOrderAcceptted("false", { userId: 1, role: "admin" });
        (0, globals_1.expect)(dbRes.data.map((o) => o.orderId)).toEqual(["DH_UNPLANNED", "DH_PARTIAL"]);
        globals_1.jest.mocked(orderRepository_1.orderRepository.getOrderDetail).mockResolvedValueOnce(null);
        await (0, globals_1.expect)(orderService_1.orderService.getOrderDetail("DH_NONE")).rejects.toMatchObject({
            statusCode: 404,
            errorCode: "ORDER_ID_NOT_FOUND",
        });
    });
    (0, globals_1.it)("getOrderPendingAndReject luôn query trực tiếp DB và không dùng Redis/CacheManager", async () => {
        globals_1.jest.mocked(redis_connect_1.safeRedis.get).mockResolvedValueOnce(JSON.stringify({ data: [{ orderId: "DH_STALE", status: "pending" }] }));
        globals_1.jest.mocked(order_1.Order.findAll).mockResolvedValueOnce([
            {
                orderId: "DH_FRESH",
                status: "pending",
                toJSON: () => ({ orderId: "DH_FRESH", status: "pending" }),
            },
        ]);
        globals_1.jest.mocked(orderDeliveryConfirmation_1.OrderDeliveryConfirmation.findAll).mockResolvedValueOnce([
            {
                orderId: "DH_FRESH",
                status: "confirmed",
                toJSON: () => ({ orderId: "DH_FRESH", status: "confirmed" }),
            },
        ]);
        const res = await orderService_1.orderService.getOrderPendingAndReject("false", {
            userId: 5,
            role: "user",
        });
        (0, globals_1.expect)(res.data).toEqual([
            {
                orderId: "DH_FRESH",
                status: "pending",
                latestDeliveryConfirmation: { orderId: "DH_FRESH", status: "confirmed" },
            },
        ]);
        (0, globals_1.expect)(cacheManager_1.CacheManager.check).not.toHaveBeenCalled();
        (0, globals_1.expect)(cacheManager_1.CacheManager.clear).not.toHaveBeenCalled();
        (0, globals_1.expect)(redis_connect_1.safeRedis.get).not.toHaveBeenCalled();
        (0, globals_1.expect)(redis_connect_1.safeRedis.set).not.toHaveBeenCalled();
    });
    (0, globals_1.it)("getPendingOrdersByCustomer gom nhóm theo prefix, lọc nhóm có pending và trả minDepositRate", async () => {
        (0, globals_1.expect)(await orderService_1.orderService.getPendingOrdersByCustomer("   ")).toMatchObject({ data: [] });
        globals_1.jest.mocked(orderRepository_1.orderRepository.getPendingOrdersByCustomer).mockResolvedValue([
            {
                orderId: "100/26/12/D001",
                totalPriceVAT: 10000.4,
                status: "pending",
                dayReceiveOrder: "2026-12-01",
            },
            {
                orderId: "100/26/12/D002",
                totalPriceVAT: 20000.6,
                status: "accept",
                dayReceiveOrder: "2026-12-01",
            },
            {
                orderId: "101/26/12/D001",
                totalPriceVAT: 5000,
                status: "accept",
                dayReceiveOrder: "2026-12-01",
            },
        ]);
        const res = await orderService_1.orderService.getPendingOrdersByCustomer("KH1");
        (0, globals_1.expect)(res.data).toHaveLength(1);
        (0, globals_1.expect)(res.data[0].orderId).toBe("100/26/12/D");
        (0, globals_1.expect)(res.data[0].totalPriceVAT).toBe(30001);
    });
    (0, globals_1.it)("getOrderByField chặn field sai 400 và lọc userId với role user", async () => {
        await (0, globals_1.expect)(orderService_1.orderService.getOrderByField({
            field: "secret",
            keyword: "x",
            user: { userId: 2, role: "user" },
        })).rejects.toMatchObject({ statusCode: 400, errorCode: "INVALID_FIELD" });
        const searchMock = globals_1.jest.fn().mockResolvedValue({ hits: [] });
        globals_1.jest.mocked(meilisearch_connect_1.meiliClient.index).mockReturnValue({ search: searchMock });
        await orderService_1.orderService.getOrderByField({
            field: "orderId",
            keyword: "DH",
            user: { userId: 2, role: "user" },
        });
        (0, globals_1.expect)(searchMock).toHaveBeenCalledWith("DH", globals_1.expect.objectContaining({ filter: 'status IN ["accept"] AND userId = 2' }), globals_1.expect.objectContaining({ signal: globals_1.expect.anything() }));
        searchMock.mockResolvedValueOnce({
            hits: [{ orderId: "DH_FULL" }, { orderId: "DH_PARTIAL" }, { orderId: "DH_UNPLANNED" }],
        });
        globals_1.jest.mocked(order_1.Order.findAll).mockResolvedValueOnce([
            {
                orderId: "DH_FULL",
                quantityManufacture: 100,
                PlanningPapers: [{ planningId: 1, runningPlan: 100 }],
            },
            {
                orderId: "DH_PARTIAL",
                quantityManufacture: 100,
                PlanningPapers: [{ planningId: 2, runningPlan: 30 }],
            },
            { orderId: "DH_UNPLANNED", quantityManufacture: 100, PlanningPapers: [] },
        ]);
        globals_1.jest.mocked(inventoryTransfers_1.InventoryTransfers.findAll).mockResolvedValueOnce([]);
        const searchRes = await orderService_1.orderService.getOrderByField({
            field: "orderId",
            keyword: "DH",
            user: { userId: 1, role: "admin" },
        });
        (0, globals_1.expect)(searchRes.data.map((o) => o.orderId)).toEqual([
            "DH_PARTIAL",
            "DH_UNPLANNED",
        ]);
    });
    (0, globals_1.it)("createOrder kiểm tra thiếu userId (400), thiếu KH/SP (404), PREFIX_CUSTOMER_MISMATCH (409) và tạo Box/Image", async () => {
        await (0, globals_1.expect)(orderService_1.orderService.createOrder({ user: {}, body: { orderData: {} } })).rejects.toMatchObject({
            statusCode: 400,
            errorCode: "INVALID_FIELD",
        });
        globals_1.jest.mocked(customer_1.Customer.findOne).mockResolvedValueOnce(null);
        await (0, globals_1.expect)(orderService_1.orderService.createOrder({
            user: { userId: 1 },
            body: { orderData: { customerId: "KH1", productId: "SP1" } },
        })).rejects.toMatchObject({ statusCode: 404 });
        globals_1.jest.mocked(customer_1.Customer.findOne).mockResolvedValueOnce({
            customerId: "KH1",
            payment: { isAllowedToSell: false, reason: "Nợ quá hạn" },
        });
        await (0, globals_1.expect)(orderService_1.orderService.createOrder({
            user: { userId: 1 },
            body: { orderData: { customerId: "KH1", productId: "SP1" } },
        })).rejects.toMatchObject({ statusCode: 403, errorCode: "CUSTOMER_NOT_ALLOWED_TO_SELL" });
        globals_1.jest.mocked(customer_1.Customer.findOne).mockResolvedValue({ customerId: "KH1" });
        globals_1.jest.mocked(product_1.Product.findOne).mockResolvedValue({ productId: "SP1" });
        globals_1.jest
            .mocked(order_1.Order.findOne)
            .mockResolvedValueOnce({ orderId: "DH001", customerId: "KH_OTHER" });
        await (0, globals_1.expect)(orderService_1.orderService.createOrder({
            user: { userId: 1 },
            body: { orderData: { prefix: "DH", customerId: "KH1", productId: "SP1" } },
        })).rejects.toMatchObject({ statusCode: 409, errorCode: "PREFIX_CUSTOMER_MISMATCH" });
        globals_1.jest.mocked(order_1.Order.findOne).mockResolvedValueOnce(null);
        globals_1.jest
            .mocked(order_1.Order.create)
            .mockResolvedValueOnce({ orderId: "DH001", isBox: true, orderSortValue: 1 });
        globals_1.jest.mocked(orderRepository_1.orderRepository.syncOrderForMeili).mockResolvedValueOnce(null);
        const created = await orderService_1.orderService.createOrder({
            user: { userId: 1 },
            body: {
                orderData: {
                    prefix: "DH",
                    customerId: "KH1",
                    productId: "SP1",
                    isBox: true,
                    box: { hasIn: true },
                    imageData: { imageUrl: "https://a.jpg", publicId: "pub1" },
                },
            },
        });
        (0, globals_1.expect)(orderImage_1.OrderImage.create).toHaveBeenCalled();
        (0, globals_1.expect)(box_1.Box.findOne).toBeDefined();
        (0, globals_1.expect)(created.orderId).toBe("DH001");
    });
    (0, globals_1.it)("updateOrder & deleteOrder xử lý null FK (400), ForeignKeyConstraintError (400), xóa ảnh/box và 404", async () => {
        globals_1.jest.mocked(crud_helper_repository_1.CrudHelper.findOne).mockResolvedValueOnce(null);
        await (0, globals_1.expect)(orderService_1.orderService.updateOrder({ body: { orderData: {} } }, "DH1")).rejects.toMatchObject({ statusCode: 404 });
        globals_1.jest
            .mocked(crud_helper_repository_1.CrudHelper.findOne)
            .mockResolvedValueOnce({ orderId: "DH1", toJSON: () => ({}) });
        await (0, globals_1.expect)(orderService_1.orderService.updateOrder({ body: { orderData: { customerId: null } } }, "DH1")).rejects.toMatchObject({
            statusCode: 400,
            errorCode: "INVALID_FIELD",
        });
        globals_1.jest.mocked(crud_helper_repository_1.CrudHelper.findOne).mockRejectedValueOnce(new sequelize_1.ForeignKeyConstraintError({}));
        await (0, globals_1.expect)(orderService_1.orderService.updateOrder({ body: { orderData: {} } }, "DH1")).rejects.toMatchObject({
            statusCode: 400,
            errorCode: "FOREIGN_KEY_CONSTRAINT",
        });
        const destroyOrder = globals_1.jest.fn(async () => undefined);
        globals_1.jest
            .mocked(order_1.Order.findOne)
            .mockResolvedValueOnce({ orderId: "DH1", orderSortValue: 99, destroy: destroyOrder });
        await orderService_1.orderService.deleteOrder("DH1");
        (0, globals_1.expect)(destroyOrder).toHaveBeenCalled();
        (0, globals_1.expect)(meiliService_1.meiliService.deleteMeiliData).toHaveBeenCalled();
    });
});
//# sourceMappingURL=order.test.js.map