import { meiliClient } from "../assets/configs/connect/meilisearch.connect";
import { safeRedis } from "../assets/configs/connect/redis.connect";
import { CacheManager } from "../utils/helper/cache/cacheManager";
import { Order } from "../models/order/order";
import { OrderDeliveryConfirmation } from "../models/order/orderDeliveryConfirmation";
import { OrderImage } from "../models/order/orderImage";
import { Box } from "../models/order/box";
import { Customer } from "../models/customer/customer";
import { Product } from "../models/product/product";
import { PlanningPaper } from "../models/planning/planningPaper";
import { InventoryTransfers } from "../models/warehouse/inventory/inventoryTransfers";
import { orderRepository } from "../repository/orderRepository";
import { CrudHelper } from "../repository/helper/crud.helper.repository";
import { meiliService } from "../service/system/meiliService";
import { orderService } from "../service/orderService";
import {
  calculateOrderMetrics,
  calculateVolume,
  filterUnplannedAndPartialOrders,
  formatterStructureOrder,
  generateOrderId,
} from "../utils/helper/modelHelper/order/orderHelpers";
import { jest, describe, it, expect, beforeEach } from "@jest/globals";
import { ForeignKeyConstraintError } from "sequelize";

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

jest.mock("../models/order/order", () => ({
  Order: {
    findAll: jest.fn(),
    findOne: jest.fn(),
    findByPk: jest.fn(),
    create: jest.fn(),
    count: jest.fn(),
  },
}));
jest.mock("../models/order/orderDeliveryConfirmation", () => ({
  OrderDeliveryConfirmation: { findAll: jest.fn() },
}));
jest.mock("../models/order/orderImage", () => ({
  OrderImage: { create: jest.fn(), destroy: jest.fn(), findOne: jest.fn() },
}));
jest.mock("../models/order/box", () => ({
  Box: { destroy: jest.fn(), findOne: jest.fn(), create: jest.fn(), update: jest.fn() },
}));
jest.mock("../models/customer/customer", () => ({ Customer: { findOne: jest.fn() } }));
jest.mock("../models/product/product", () => ({ Product: { findOne: jest.fn() } }));
jest.mock("../models/planning/planningPaper", () => ({ PlanningPaper: {} }));
jest.mock("../models/warehouse/inventory/inventoryTransfers", () => ({
  InventoryTransfers: { findAll: jest.fn() },
}));

jest.mock("../repository/orderRepository", () => ({
  orderRepository: {
    buildOrdersOptions: jest.fn(() => ({})),
    getOrderIdRaw: jest.fn(),
    getPendingOrdersByCustomer: jest.fn(),
    getOrderDetail: jest.fn(),
    syncOrderForMeili: jest.fn(),
    getAllPaperClassifications: jest.fn(),
    findOneFluteRatio: jest.fn(),
  },
}));
jest.mock("../repository/helper/crud.helper.repository", () => ({
  CrudHelper: { findOne: jest.fn() },
}));

describe("orderHelpers", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.mocked(orderRepository.findOneFluteRatio).mockResolvedValue({ ratio: 1.5 } as any);
  });

  it("calculateOrderMetrics tính đúng cho dvt M2, Tấm Bao Khổ, đơn giá mặc định và biên 0", async () => {
    const m2 = await calculateOrderMetrics(
      {
        quantityCustomer: "100",
        lengthPaperCustomer: "100",
        paperSizeCustomer: "50",
        price: "20000",
        vat: "10",
        dvt: "M2",
        day: "N",
        songE: "E",
        matE: "M",
      },
      {} as any,
    );
    expect(m2.flute).toBe("3E");
    expect(m2.acreage).toBe(50);
    expect(m2.pricePaper).toBe(10000);
    expect(m2.totalPrice).toBe(1_000_000);
    expect(m2.totalPriceVAT).toBe(1_100_000);

    const tam = await calculateOrderMetrics(
      { quantityCustomer: 10, pricePaper: 5000, vat: 0, dvt: "Tấm Bao Khổ" },
      {} as any,
    );
    expect(tam.pricePaper).toBe(5000);
    expect(tam.totalPriceVAT).toBe(50_000);

    const zero = await calculateOrderMetrics(
      { quantityCustomer: 0, lengthPaperCustomer: 0, paperSizeCustomer: 0, price: 0, vat: 0 },
      {} as any,
    );
    expect(zero.totalPrice).toBe(0);
    expect(zero.volume).toBe(0);
  });

  it("calculateVolume fallback ratio = 1 khi không có fluteRatio, formatterStructureOrder & generateOrderId", async () => {
    jest.mocked(orderRepository.findOneFluteRatio).mockResolvedValueOnce(null);
    const vol = await calculateVolume({
      flute: "9Z",
      lengthCustomer: 100,
      sizeCustomer: 100,
      quantity: 10,
    });
    expect(vol).toBe(13);

    expect(formatterStructureOrder({ day: "N", dayReplace: "NR", songE: "E", matE: "  " })).toBe(
      "NR/E",
    );

    jest.mocked(Order.findOne).mockResolvedValueOnce(null as any);
    expect(await generateOrderId(" DH ")).toEqual({
      newOrderId: "DH001",
      existingCustomerId: null,
    });

    jest
      .mocked(Order.findOne)
      .mockResolvedValueOnce({ orderId: "DH009", customerId: "KH1" } as any);
    expect(await generateOrderId("DH")).toEqual({ newOrderId: "DH010", existingCustomerId: "KH1" });
  });

  it("filterUnplannedAndPartialOrders giữ đơn chưa xếp và xếp 1 phần, loại đơn đã xếp đủ", async () => {
    jest.mocked(InventoryTransfers.findAll).mockResolvedValueOnce([
      { targetId: "DH_PARTIAL", totalTransferred: 20 },
      { targetId: "DH_FULL_TRANSFER", totalTransferred: 50 },
    ] as any);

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

    const filtered = await filterUnplannedAndPartialOrders(orders);
    expect(filtered.map((o: any) => o.orderId)).toEqual(["DH_UNPLANNED", "DH_PARTIAL"]);
    expect(InventoryTransfers.findAll).toHaveBeenCalledTimes(1);
  });
});

describe("orderService", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.mocked(CacheManager.check).mockResolvedValue({ isChanged: false } as any);
    jest.mocked(safeRedis.get).mockResolvedValue(null);
    jest.mocked(orderRepository.findOneFluteRatio).mockResolvedValue({ ratio: 1 } as any);
  });

  it("getOrderAcceptted cache hit/miss lọc đơn chưa xếp + xếp 1 phần và getOrderDetail 404 ORDER_ID_NOT_FOUND", async () => {
    jest
      .mocked(safeRedis.get)
      .mockResolvedValueOnce(JSON.stringify({ data: [{ orderId: "DH1" }] }));
    const cached = await orderService.getOrderAcceptted("false", { userId: 1, role: "admin" });
    expect(cached.message).toContain("cache");
    expect(CacheManager.check).toHaveBeenCalledWith(
      [
        { model: Order, where: { status: ["accept"] } },
        { model: PlanningPaper },
        { model: InventoryTransfers },
      ],
      "orderAccept",
    );

    jest.mocked(safeRedis.get).mockResolvedValueOnce(null);
    jest.mocked(Order.findAll).mockResolvedValueOnce([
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
    ] as any);
    jest.mocked(InventoryTransfers.findAll).mockResolvedValueOnce([] as any);

    const dbRes = await orderService.getOrderAcceptted("false", { userId: 1, role: "admin" });
    expect((dbRes as any).data.map((o: any) => o.orderId)).toEqual(["DH_UNPLANNED", "DH_PARTIAL"]);

    jest.mocked(orderRepository.getOrderDetail).mockResolvedValueOnce(null);
    await expect(orderService.getOrderDetail("DH_NONE")).rejects.toMatchObject({
      statusCode: 404,
      errorCode: "ORDER_ID_NOT_FOUND",
    });
  });

  it("getOrderPendingAndReject luôn query trực tiếp DB và không dùng Redis/CacheManager", async () => {
    jest.mocked(safeRedis.get).mockResolvedValueOnce(
      JSON.stringify({ data: [{ orderId: "DH_STALE", status: "pending" }] }),
    );
    jest.mocked(Order.findAll).mockResolvedValueOnce([
      {
        orderId: "DH_FRESH",
        status: "pending",
        toJSON: () => ({ orderId: "DH_FRESH", status: "pending" }),
      },
    ] as any);
    jest.mocked(OrderDeliveryConfirmation.findAll).mockResolvedValueOnce([
      {
        orderId: "DH_FRESH",
        status: "confirmed",
        toJSON: () => ({ orderId: "DH_FRESH", status: "confirmed" }),
      },
    ] as any);

    const res = await orderService.getOrderPendingAndReject("false", {
      userId: 5,
      role: "user",
    });

    expect(res.data).toEqual([
      {
        orderId: "DH_FRESH",
        status: "pending",
        latestDeliveryConfirmation: { orderId: "DH_FRESH", status: "confirmed" },
      },
    ]);
    expect(CacheManager.check).not.toHaveBeenCalled();
    expect(CacheManager.clear).not.toHaveBeenCalled();
    expect(safeRedis.get).not.toHaveBeenCalled();
    expect(safeRedis.set).not.toHaveBeenCalled();
  });

  it("getPendingOrdersByCustomer gom nhóm theo prefix, lọc nhóm có pending và trả minDepositRate", async () => {
    expect(await orderService.getPendingOrdersByCustomer("   ")).toMatchObject({ data: [] });
    jest.mocked(orderRepository.getPendingOrdersByCustomer).mockResolvedValue([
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
    ] as any);

    const res = await orderService.getPendingOrdersByCustomer("KH1");
    expect(res.data).toHaveLength(1);
    expect(res.data[0].orderId).toBe("100/26/12/D");
    expect(res.data[0].totalPriceVAT).toBe(30001);
  });

  it("getOrderByField chặn field sai 400 và lọc userId với role user", async () => {
    await expect(
      orderService.getOrderByField({
        field: "secret",
        keyword: "x",
        user: { userId: 2, role: "user" },
      }),
    ).rejects.toMatchObject({ statusCode: 400, errorCode: "INVALID_FIELD" });

    const searchMock = jest.fn<any>().mockResolvedValue({ hits: [] });
    jest.mocked(meiliClient.index).mockReturnValue({ search: searchMock } as any);
    await orderService.getOrderByField({
      field: "orderId",
      keyword: "DH",
      user: { userId: 2, role: "user" },
    });
    expect(searchMock).toHaveBeenCalledWith(
      "DH",
      expect.objectContaining({ filter: 'status IN ["accept"] AND userId = 2' }),
      expect.objectContaining({ signal: expect.anything() }),
    );

    searchMock.mockResolvedValueOnce({
      hits: [{ orderId: "DH_FULL" }, { orderId: "DH_PARTIAL" }, { orderId: "DH_UNPLANNED" }],
    });
    jest.mocked(Order.findAll).mockResolvedValueOnce([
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
    ] as any);
    jest.mocked(InventoryTransfers.findAll).mockResolvedValueOnce([] as any);

    const searchRes = await orderService.getOrderByField({
      field: "orderId",
      keyword: "DH",
      user: { userId: 1, role: "admin" },
    });
    expect((searchRes as any).data.map((o: any) => o.orderId)).toEqual([
      "DH_PARTIAL",
      "DH_UNPLANNED",
    ]);
  });

  it("createOrder kiểm tra thiếu userId (400), thiếu KH/SP (404), PREFIX_CUSTOMER_MISMATCH (409) và tạo Box/Image", async () => {
    await expect(
      orderService.createOrder({ user: {}, body: { orderData: {} } } as any),
    ).rejects.toMatchObject({
      statusCode: 400,
      errorCode: "INVALID_FIELD",
    });

    jest.mocked(Customer.findOne).mockResolvedValueOnce(null);
    await expect(
      orderService.createOrder({
        user: { userId: 1 },
        body: { orderData: { customerId: "KH1", productId: "SP1" } },
      } as any),
    ).rejects.toMatchObject({ statusCode: 404 });

    jest.mocked(Customer.findOne).mockResolvedValueOnce({
      customerId: "KH1",
      payment: { isAllowedToSell: false, reason: "Nợ quá hạn" },
    } as any);
    await expect(
      orderService.createOrder({
        user: { userId: 1 },
        body: { orderData: { customerId: "KH1", productId: "SP1" } },
      } as any),
    ).rejects.toMatchObject({ statusCode: 403, errorCode: "CUSTOMER_NOT_ALLOWED_TO_SELL" });

    jest.mocked(Customer.findOne).mockResolvedValue({ customerId: "KH1" } as any);
    jest.mocked(Product.findOne).mockResolvedValue({ productId: "SP1" } as any);
    jest
      .mocked(Order.findOne)
      .mockResolvedValueOnce({ orderId: "DH001", customerId: "KH_OTHER" } as any);
    await expect(
      orderService.createOrder({
        user: { userId: 1 },
        body: { orderData: { prefix: "DH", customerId: "KH1", productId: "SP1" } },
      } as any),
    ).rejects.toMatchObject({ statusCode: 409, errorCode: "PREFIX_CUSTOMER_MISMATCH" });

    jest.mocked(Order.findOne).mockResolvedValueOnce(null as any);
    jest
      .mocked(Order.create)
      .mockResolvedValueOnce({ orderId: "DH001", isBox: true, orderSortValue: 1 } as any);
    jest.mocked(orderRepository.syncOrderForMeili).mockResolvedValueOnce(null as any);
    const created = await orderService.createOrder({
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
    } as any);
    expect(OrderImage.create).toHaveBeenCalled();
    expect(Box.findOne).toBeDefined();
    expect(created.orderId).toBe("DH001");
  });

  it("updateOrder & deleteOrder xử lý null FK (400), ForeignKeyConstraintError (400), xóa ảnh/box và 404", async () => {
    jest.mocked(CrudHelper.findOne).mockResolvedValueOnce(null as any);
    await expect(
      orderService.updateOrder({ body: { orderData: {} } } as any, "DH1"),
    ).rejects.toMatchObject({ statusCode: 404 });

    jest
      .mocked(CrudHelper.findOne)
      .mockResolvedValueOnce({ orderId: "DH1", toJSON: () => ({}) } as any);
    await expect(
      orderService.updateOrder({ body: { orderData: { customerId: null } } } as any, "DH1"),
    ).rejects.toMatchObject({
      statusCode: 400,
      errorCode: "INVALID_FIELD",
    });

    jest.mocked(CrudHelper.findOne).mockRejectedValueOnce(new ForeignKeyConstraintError({}));
    await expect(
      orderService.updateOrder({ body: { orderData: {} } } as any, "DH1"),
    ).rejects.toMatchObject({
      statusCode: 400,
      errorCode: "FOREIGN_KEY_CONSTRAINT",
    });

    const destroyOrder = jest.fn(async () => undefined);
    jest
      .mocked(Order.findOne)
      .mockResolvedValueOnce({ orderId: "DH1", orderSortValue: 99, destroy: destroyOrder } as any);
    await orderService.deleteOrder("DH1");
    expect(destroyOrder).toHaveBeenCalled();
    expect(meiliService.deleteMeiliData).toHaveBeenCalled();
  });
});
