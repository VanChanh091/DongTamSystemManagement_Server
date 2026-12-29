import { User } from "../models/user/user";
import { Order } from "../models/order/order";
import { Customer } from "../models/customer/customer";
import { meiliClient } from "../assets/configs/connect/meilisearch.connect";
import { warehouseRepository } from "../repository/warehouse/warehouseRepository";
import { orderRepository } from "../repository/orderRepository";
import { productRepository } from "../repository/productRepository";
import { buildSearchWhereCondition } from "../utils/helper/modelHelper/warehouseHelper";
import {
  matchesVietnameseKeyword,
  normalizeUnicodeDeep,
  toNFC,
} from "../utils/helper/unicodeHelper";
import { PlanningPaper } from "../models/planning/planningPaper";
import { InboundHistory } from "../models/warehouse/inboundHistory";
import { Inventory } from "../models/warehouse/inventory/inventory";
import { InventoryTransfers } from "../models/warehouse/inventory/inventoryTransfers";
import { InventoryWipSheets } from "../models/warehouse/inventory/inventory_wip_sheets";
import { InventoryLog } from "../models/warehouse/inventory/inventoryLog";
import { OutboundHistory } from "../models/warehouse/outbound/outboundHistory";
import { paymentAllocationRepository } from "../repository/debt/paymentAllocationRepository";
import { DeliveryItem } from "../models/delivery/deliveryItem";
import { manufactureRepo } from "../repository/production/manufactureRepository";
import { inventoryRepository } from "../repository/warehouse/inventoryRepository";
import { CrudHelper } from "../repository/helper/crud.helper.repository";
import { meiliService } from "../service/system/meiliService";
import { inboundService } from "../service/warehouse/inboundService";
import { outboundService } from "../service/warehouse/outboundService";
import { inventoryService } from "../service/inventory/inventoryService";
import { Op } from "sequelize";
import { dayjsUtc, VN_TZ } from "../assets/configs/dayjs/dayjs.config";
import { exportExcelStreamResponse } from "../utils/helper/export/excelExporter";
import { invWipSheetService } from "../service/inventory/inventoryWipSheetService";
import { mappingInvWipSheetsRow } from "../utils/mapping/warehouse/invWipSheetsRowAndColumn";
import { inventoryLogService } from "../service/inventory/inventoryLogService";
import { liquidationInvService } from "../service/inventory/liquidationInvService";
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

jest.mock("../models/user/user", () => ({ User: { findOne: jest.fn() } }));
jest.mock("../models/order/order", () => ({ Order: { findAll: jest.fn(), findOne: jest.fn() } }));
jest.mock("../models/product/product", () => ({ Product: {} }));
jest.mock("../models/customer/customer", () => ({ Customer: { findAll: jest.fn() } }));
jest.mock("../models/planning/planningPaper", () => ({
  PlanningPaper: { update: jest.fn(), findAll: jest.fn(), sum: jest.fn() },
}));
jest.mock("../models/planning/planningBox", () => ({ PlanningBox: { findByPk: jest.fn() } }));
jest.mock("../models/planning/planningBoxMachineTime", () => ({ PlanningBoxTime: {} }));
jest.mock("../models/warehouse/inboundHistory", () => ({
  InboundHistory: {
    sum: jest.fn(),
    create: jest.fn(),
    findAndCountAll: jest.fn(),
    findAll: jest.fn(),
  },
}));
jest.mock("../models/warehouse/inventory/inventory", () => ({
  Inventory: {
    findOne: jest.fn(),
    findAll: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    increment: jest.fn(),
    decrement: jest.fn(),
  },
}));
jest.mock("../models/warehouse/inventory/inventory_wip_sheets", () => ({
  InventoryWipSheets: { findOne: jest.fn(), findAll: jest.fn(), update: jest.fn() },
}));
jest.mock("../models/warehouse/inventory/inventoryLog", () => ({
  InventoryLog: { findOne: jest.fn(), bulkCreate: jest.fn() },
}));
jest.mock("../models/warehouse/inventory/inventoryTransfers", () => ({
  InventoryTransfers: { create: jest.fn(), sum: jest.fn() },
}));
jest.mock("../models/warehouse/inventory/liquidationInventory", () => ({
  LiquidationInventory: { findOne: jest.fn(), create: jest.fn(), increment: jest.fn() },
}));
jest.mock("../models/warehouse/outbound/outboundHistory", () => ({
  OutboundHistory: {
    findOne: jest.fn(),
    findByPk: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
  },
}));
jest.mock("../models/warehouse/outbound/outboundDetail", () => ({
  OutboundDetail: { bulkCreate: jest.fn(), destroy: jest.fn() },
}));
jest.mock("../models/warehouse/payment/paymentAllocation", () => ({
  PaymentAllocation: { bulkCreate: jest.fn(), destroy: jest.fn(async () => 0) },
}));
jest.mock("../models/debt/debtDeductionRequest", () => ({ DebtDeductionRequest: {} }));
jest.mock("../models/delivery/deliveryItem", () => ({
  DeliveryItem: { findByPk: jest.fn(), update: jest.fn() },
}));

jest.mock("../repository/warehouse/warehouseRepository", () => ({
  warehouseRepository: {
    getBoxCheckedDetail: jest.fn(),
    syncInboundForMeili: jest.fn(),
    getOutboundByPage: jest.fn(),
    getOutboundDetailById: jest.fn(),
    getOrderInboundQty: jest.fn(),
    sumOutboundQty: jest.fn(async () => 0),
    findOutboundDetailsByOrderId: jest.fn(async () => []),
    syncOutboundForMeili: jest.fn(),
    getTotalPriceByDateRanges: jest.fn(async () => []),
    getTotalPriceGrandTotal: jest.fn(async () => ({})),
  },
}));
jest.mock("../repository/orderRepository", () => ({
  orderRepository: {
    getOrdersByIds: jest.fn(async () => []),
  },
}));
jest.mock("../repository/productRepository", () => ({
  productRepository: {
    findProductByPk: jest.fn(),
  },
}));
jest.mock("../utils/helper/export/excelExporter", () => ({ exportExcelStreamResponse: jest.fn() }));
jest.mock("../repository/warehouse/inventoryRepository", () => ({
  inventoryRepository: {
    findInvByOrderId: jest.fn(),
    syncInventoryForMeili: jest.fn(),
    syncAllInventoryToMeili: jest.fn(async () => []),
    getTargetOrder: jest.fn(),
    getLiquidationInvByPage: jest.fn(),
    liquidationInvTotals: jest.fn(),
    buildWipSheetOptions: jest.fn(({ whereCondition }: any) => ({
      where: whereCondition,
      raw: true,
      nest: true,
    })),
  },
}));
jest.mock("../repository/production/manufactureRepository", () => ({
  manufactureRepo: { getPapersById: jest.fn() },
}));
jest.mock("../repository/debt/debtDeductionRepository", () => ({
  debtDeductionRepository: { getDebtDeductionByOrderGroup: jest.fn(async () => []) },
}));
jest.mock("../repository/debt/paymentAllocationRepository", () => ({
  paymentAllocationRepository: {
    getAllocationsByOutboundId: jest.fn(async () => []),
    deleteAllocationsByIds: jest.fn(),
    deleteAllocationsByOutboundId: jest.fn(async () => 0),
  },
}));
jest.mock("../repository/helper/crud.helper.repository", () => ({
  CrudHelper: {
    findOne: jest.fn(),
    createData: jest.fn(),
    updateData: jest.fn(),
    deleteData: jest.fn(),
  },
}));
jest.mock("../utils/helper/modelHelper/surplusHelper", () => ({
  applyCustomerSurplusToOutbound: jest.fn(async () => 0),
  restoreSurplusAllocations: jest.fn(async () => undefined),
}));

describe("inboundService", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(inboundService, "syncInboundAndInventoryToMeili").mockResolvedValue(undefined);
    jest.spyOn(inventoryLogService, "followInventoryChange").mockResolvedValue({ message: "ok" });
  });

  it("inboundQtyPaper chặn vượt SL SX (400) và hoàn tất WIP sheet ở biên bằng qtyProduced", async () => {
    jest.mocked(manufactureRepo.getPapersById).mockResolvedValueOnce(null);
    await expect(
      inboundService.inboundQtyPaper({ planningId: 1, inboundQty: 10, qcSessionId: 1 }),
    ).rejects.toMatchObject({ statusCode: 404 });

    const planningMock = {
      planningId: 1,
      orderId: "DH1",
      qtyProduced: 100,
      statusRequest: "none",
      Order: { pricePaper: 1000 },
      update: jest.fn(),
    };
    jest.mocked(manufactureRepo.getPapersById).mockResolvedValue(planningMock as any);
    jest.mocked(InboundHistory.sum).mockResolvedValueOnce(60);
    await expect(
      inboundService.inboundQtyPaper({ planningId: 1, inboundQty: 41, qcSessionId: 1 }),
    ).rejects.toMatchObject({
      statusCode: 400,
      errorCode: "INBOUND_EXCEED_PRODUCED",
    });

    jest.mocked(InboundHistory.sum).mockResolvedValueOnce(60);
    jest.mocked(inventoryRepository.findInvByOrderId).mockResolvedValueOnce({
      inventoryId: 5,
      orderId: "DH1",
      totalQtyInbound: 60,
      qtyInventory: 60,
    } as any);
    jest.mocked(CrudHelper.createData).mockResolvedValueOnce({ inboundId: 20 } as any);
    const wipMock = { wipId: 3, qtyRemaining: 40, unitPrice: 1000, update: jest.fn() };
    jest.mocked(InventoryWipSheets.findOne).mockResolvedValueOnce(wipMock as any);

    await inboundService.inboundQtyPaper({ planningId: 1, inboundQty: 40, qcSessionId: 1 });
    expect(planningMock.update).toHaveBeenCalledWith(
      { statusRequest: "finalize" },
      expect.any(Object),
    );
    expect(wipMock.update).toHaveBeenCalledWith(
      expect.objectContaining({ status: "completed", qtyRemaining: 0 }),
      expect.any(Object),
    );
  });

  it("inboundQtyBox hoàn tất khi isFinal = true", async () => {
    const boxMock = {
      planningBoxId: 2,
      orderId: "DH2",
      statusRequest: "none",
      boxTimes: [{ qtyProduced: 50 }],
      Order: { quantityCustomer: 100, pricePaper: 2000 },
      update: jest.fn(),
    };
    jest.mocked(CrudHelper.findOne).mockResolvedValueOnce(boxMock as any);
    jest.mocked(InboundHistory.sum).mockResolvedValueOnce(0);
    jest.mocked(inventoryRepository.findInvByOrderId).mockResolvedValueOnce({
      inventoryId: 6,
      orderId: "DH2",
      totalQtyInbound: 0,
      qtyInventory: 0,
    } as any);
    jest.mocked(CrudHelper.createData).mockResolvedValueOnce({ inboundId: 21 } as any);
    jest.mocked(InventoryWipSheets.findAll).mockResolvedValueOnce([]);
    await inboundService.inboundQtyBox({
      planningBoxId: 2,
      inboundQty: 50,
      qcSessionId: 2,
      isFinal: true,
    });
    expect(boxMock.update).toHaveBeenCalledWith({ statusRequest: "finalize" }, expect.any(Object));
  });
});

describe("outboundService", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(inventoryLogService, "followInventoryChange").mockResolvedValue({ message: "ok" });
  });

  it("createOutbound chặn rỗng, khác KH, thiếu đơn Phí Khác, và clamp tồn âm về 0 cho khuyến mãi", async () => {
    await expect(
      outboundService.createOutbound({ outboundBy: "Kho", outboundDetails: [] }),
    ).rejects.toMatchObject({ errorCode: "EMPTY_ORDER_LIST" });

    jest
      .mocked(Inventory.findAll)
      .mockResolvedValueOnce([
        { orderId: "100/26/12/D001", inventoryId: 1, qtyInventory: 10, totalQtyOutbound: 0 },
      ] as any);
    jest
      .mocked(Order.findAll)
      .mockResolvedValueOnce([
        { orderId: "100/26/12/D001", customerId: "KH1", Product: { typeProduct: "Thùng" } },
      ] as any)
      .mockResolvedValueOnce([
        { orderId: "100/26/12/D002", Product: { typeProduct: "Phí Khác" } },
      ] as any);
    jest
      .mocked(inventoryRepository.findInvByOrderId)
      .mockResolvedValueOnce({ orderId: "100/26/12/D002", qtyInventory: 1 } as any);
    await expect(
      outboundService.createOutbound({
        outboundBy: "Kho",
        outboundDetails: [{ orderId: "100/26/12/D001", outboundQty: 5 }],
      }),
    ).rejects.toMatchObject({ statusCode: 400, errorCode: "FEE_ORDER_NOT_INCLUDED" });

    jest
      .mocked(Inventory.findAll)
      .mockResolvedValueOnce([
        { orderId: "100/26/12/D001", inventoryId: 1, qtyInventory: 5, totalQtyOutbound: 0 },
      ] as any);
    jest
      .mocked(Order.findAll)
      .mockResolvedValueOnce([
        {
          orderId: "100/26/12/D001",
          customerId: "KH1",
          pricePaper: 10000,
          vat: 10,
          Product: { typeProduct: "Thùng" },
        },
      ] as any)
      .mockResolvedValueOnce([]);
    jest.mocked(OutboundHistory.findOne).mockResolvedValueOnce(null);
    jest
      .mocked(CrudHelper.createData)
      .mockResolvedValueOnce({ outboundId: 50, paidAmount: 0, remainingAmount: 0 } as any);
    jest
      .mocked(DeliveryItem.findByPk)
      .mockResolvedValueOnce({ deliveryItemId: 9, update: jest.fn() } as any);

    await outboundService.createOutbound({
      outboundBy: "Kho",
      outboundDetails: [
        { orderId: "100/26/12/D001", outboundQty: 10, deliveryItemId: 9, isPromotion: true },
      ],
    });
    expect(CrudHelper.createData).toHaveBeenCalledWith(
      expect.objectContaining({
        model: OutboundHistory,
        data: expect.objectContaining({ totalPriceOrder: 0, totalPriceVAT: 0 }),
      }),
    );
    expect(Inventory.update).toHaveBeenCalledWith(
      expect.objectContaining({ qtyInventory: -5, valueInventory: 0 }),
      expect.any(Object),
    );
  });

  it("deleteOutbound chặn hủy phiếu đã thanh toán (400) và hoàn kho khi unpaid", async () => {
    jest
      .mocked(OutboundHistory.findByPk)
      .mockResolvedValueOnce({ status: "partial", paidAmount: 1000 } as any);
    await expect(outboundService.deleteOutbound(1)).rejects.toMatchObject({
      statusCode: 400,
      errorCode: "OUTBOUND_ALREADY_PAID",
    });

    const destroyOutbound = jest.fn(async () => undefined);
    jest.mocked(OutboundHistory.findByPk).mockResolvedValueOnce({
      outboundId: 2,
      status: "unpaid",
      paidAmount: 0,
      detail: [{ orderId: "DH1", outboundQty: 20, price: 1000, deliveryItemId: 3 }],
      destroy: destroyOutbound,
    } as any);
    jest
      .mocked(inventoryRepository.findInvByOrderId)
      .mockResolvedValueOnce({ inventoryId: 11, qtyInventory: 5, totalQtyOutbound: 20 } as any);

    await outboundService.deleteOutbound(2);
    expect(paymentAllocationRepository.deleteAllocationsByOutboundId).toHaveBeenCalledWith(
      expect.objectContaining({ outboundId: 2 }),
    );
    expect(Inventory.update).toHaveBeenCalledWith(
      { totalQtyOutbound: 0, qtyInventory: 25, valueInventory: 25000 },
      expect.any(Object),
    );
    expect(destroyOutbound).toHaveBeenCalled();
  });

  it("unicodeHelper chuẩn hóa NFC/NFD/tổ hợp và giữ nguyên password", () => {
    const composite = "HIÊ\u0323P THA\u0300NH TIÊ\u0301N";
    const nfc = "HIỆP THÀNH TIẾN";

    expect(toNFC(composite)).toBe(nfc);
    expect(matchesVietnameseKeyword(composite, "hiệp thành tiến")).toBe(true);
    expect(matchesVietnameseKeyword(composite, "hiep thanh tien")).toBe(true);
    expect(matchesVietnameseKeyword(composite, "tiến hiệp")).toBe(true);
    expect(matchesVietnameseKeyword(composite, "tiến hiệp", "phrase")).toBe(false);

    const payload = normalizeUnicodeDeep({
      customerName: composite,
      password: "mâ\u0323t_khâ\u0309u",
      nested: [{ note: "Xuâ\u0301t kho" }],
    });
    expect(payload.customerName).toBe(nfc);
    expect(payload.password).toBe("mâ\u0323t_khâ\u0309u");
    expect(payload.nested[0].note).toBe("Xuất kho");
  });

  it("buildSearchWhereCondition khớp KH Unicode tổ hợp và getOutboundByField tính đúng tổng tiền", async () => {
    jest.mocked(Customer.findAll).mockResolvedValueOnce([
      { customerId: "HTHANHTIEN0383", customerName: "HIÊ\u0323P THA\u0300NH TIÊ\u0301N" },
      { customerId: "OTHER0001", customerName: "KHÁCH HÀNG KHÁC" },
    ] as any);

    const condition = await buildSearchWhereCondition("customerName", "hiệp thành tiến");
    expect(condition).toEqual({ customerId: { [Op.in]: ["HTHANHTIEN0383"] } });

    const searchMock = jest
      .fn<any>()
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
    jest.mocked(meiliClient.index).mockReturnValue({ search: searchMock } as any);
    jest.mocked(warehouseRepository.getOutboundByPage).mockResolvedValueOnce({
      rows: [{ outboundId: 101, dateOutbound: "2026-12-17T12:40:32.000Z" }],
      count: 1,
    } as any);
    jest
      .mocked(warehouseRepository.getTotalPriceByDateRanges)
      .mockResolvedValueOnce([{ dateStr: "2026-12-17", total: 49824600 }] as any);
    jest.mocked(warehouseRepository.getTotalPriceGrandTotal).mockResolvedValueOnce({
      totalPriceOrder: 90000000,
      totalPriceVAT: 7200000,
      totalPricePayment: 97200000,
    } as any);

    const res = await outboundService.getOutboundByField({
      field: "customerName",
      keyword: "hiệp thành tiến",
      page: 1,
      pageSize: 1,
    });

    expect(searchMock).toHaveBeenNthCalledWith(
      1,
      "hiệp thành tiến",
      expect.objectContaining({ matchingStrategy: "all" }),
      expect.any(Object),
    );
    expect(warehouseRepository.getTotalPriceGrandTotal).toHaveBeenCalledWith({
      outboundId: { [Op.in]: [101, 100] },
    });
    expect(res.totalPriceByDate).toEqual({ "2026-12-17": 49824600 });
    expect(res.grandTotal).toEqual({
      totalPriceOrder: 90000000,
      totalPriceVAT: 7200000,
      totalPricePayment: 97200000,
    });
  });
});

describe("inventoryService, inventoryLogService & liquidationInvService", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(inventoryLogService, "followInventoryChange").mockResolvedValue({ message: "ok" });
  });

  it("transferOrderQty chặn thiếu tồn (400), chuyển hết xóa Meili nguồn & trừ runningPlan của planningPaper", async () => {
    jest
      .mocked(inventoryRepository.findInvByOrderId)
      .mockResolvedValueOnce({ qtyInventory: 5 } as any);
    await expect(
      inventoryService.transferOrderQty({} as any, {
        sourceOrderId: "A",
        targetOrderId: "B",
        qtyTransfer: 10,
      }),
    ).rejects.toMatchObject({
      errorCode: "INSUFFICIENT_QUANTITY",
    });

    const sourceInv = {
      inventoryId: 1,
      orderId: "A",
      qtyInventory: 10,
      valueInventory: 10000,
      Order: { pricePaper: 1000 },
      decrement: jest.fn(),
      reload: jest.fn(async () => ({ qtyInventory: 0 })),
    };
    const targetOrder = {
      orderId: "B",
      pricePaper: 1000,
      quantityManufacture: 10,
      status: "accept",
      update: jest.fn(),
    };
    const producingPaper = {
      planningId: 1,
      orderId: "B",
      status: "producing",
      runningPlan: 8,
      totalPrice: 8000,
      update: jest.fn(),
    };
    const planningPaper = {
      planningId: 2,
      orderId: "B",
      status: "planning",
      runningPlan: 6,
      totalPrice: 6000,
      update: jest.fn(),
    };
    jest
      .mocked(inventoryRepository.findInvByOrderId)
      .mockResolvedValueOnce(sourceInv as any)
      .mockResolvedValueOnce(null);
    jest.mocked(inventoryRepository.getTargetOrder).mockResolvedValueOnce(targetOrder as any);
    jest
      .mocked(Inventory.create)
      .mockResolvedValueOnce({ inventoryId: 2, orderId: "B", qtyInventory: 10 } as any);
    jest
      .mocked(PlanningPaper.findAll)
      .mockResolvedValueOnce([producingPaper, planningPaper] as any);
    jest.mocked(PlanningPaper.sum).mockResolvedValueOnce(0);
    jest.mocked(InventoryTransfers.sum).mockResolvedValueOnce(10);
    jest.mocked(User.findOne).mockResolvedValueOnce({ fullName: "Kho" } as any);

    const res = await inventoryService.transferOrderQty(
      { user: { userId: 1, fullName: "Kho" } } as any,
      { sourceOrderId: "A", targetOrderId: "B", qtyTransfer: 10 },
    );
    expect(targetOrder.update).toHaveBeenCalledWith({ status: "planning" }, expect.any(Object));
    expect(PlanningPaper.findAll).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { orderId: "B", status: { [Op.in]: ["planning", "producing"] } },
      }),
    );
    expect(planningPaper.update).toHaveBeenCalledWith(
      { runningPlan: 0, totalPrice: 0 },
      expect.any(Object),
    );
    expect(producingPaper.update).toHaveBeenCalledWith(
      { runningPlan: 4, totalPrice: 4000 },
      expect.any(Object),
    );
    expect(res.updatedPlannings).toEqual([
      { planningId: 2, status: "planning", runningPlan: 0, totalPrice: 0 },
      { planningId: 1, status: "producing", runningPlan: 4, totalPrice: 4000 },
    ]);
    expect(meiliService.deleteMeiliData).toHaveBeenCalled();
  });

  it("inventoryLogService & liquidationInvService", async () => {
    jest.mocked(InventoryLog.findOne).mockResolvedValueOnce({ inventoryLogId: 1 } as any);
    await expect(inventoryLogService.migrateInitialInventoryLogs()).rejects.toMatchObject({
      statusCode: 400,
      errorCode: "INITIAL_LOGS_EXIST",
    });

    jest
      .mocked(inventoryRepository.getLiquidationInvByPage)
      .mockResolvedValueOnce({ rows: [{ id: 1 }], count: 21 } as any);
    jest.mocked(inventoryRepository.liquidationInvTotals).mockResolvedValueOnce(null as any);
    const liq = await liquidationInvService.getAllLiquidationInv(1, 10);
    expect(liq.totalPages).toBe(3);
    expect(liq.totalValueInventory).toBe(0);
  });
});

describe("invWipSheetService.exportInventoryWipSheets", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("chặn targetDate không hợp lệ (400 INVALID_TARGET_DATE)", async () => {
    await expect(
      invWipSheetService.exportInventoryWipSheets({
        res: {} as any,
        userName: "acc@example.com",
        targetDate: "invalid-date",
      }),
    ).rejects.toMatchObject({ statusCode: 400, errorCode: "INVALID_TARGET_DATE" });
  });

  it("lọc đúng đơn chưa hoàn thành tại targetDate (có giờ chốt), tái tạo SL tồn và lọc bỏ bản ghi <= 0", async () => {
    const resMock = {} as any;
    const targetDate = "2026-12-08T07:00:00+07:00";
    const expectedCutoff = new Date(targetDate);

    jest.mocked(InventoryWipSheets.findAll).mockResolvedValueOnce([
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
    ] as any);

    jest.mocked(InboundHistory.findAll).mockResolvedValueOnce([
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
    ] as any);

    await invWipSheetService.exportInventoryWipSheets({
      res: resMock,
      userName: "acc@example.com",
      targetDate,
    });

    expect(InventoryWipSheets.findAll).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          createdAt: { [Op.lte]: expectedCutoff },
          [Op.or]: [
            { status: "in_wip" },
            { status: "completed", inboundedAt: { [Op.gt]: expectedCutoff } },
          ],
        },
      }),
    );

    expect(exportExcelStreamResponse).toHaveBeenCalledWith(
      resMock,
      expect.objectContaining({
        fileName: "inventory_wip_sheets_2026-12-08",
        includeDate: false,
        rows: mappingInvWipSheetsRow,
        data: [
          expect.objectContaining({
            wipSheetId: 1,
            qtyRemaining: 600,
            totalPrice: 3000000,
            status: "in_wip",
            inboundedAt: undefined,
          }),
          expect.objectContaining({
            wipSheetId: 2,
            qtyRemaining: 500,
            totalPrice: 1000000,
            status: "in_wip",
            inboundedAt: undefined,
          }),
          expect.objectContaining({
            wipSheetId: 3,
            qtyRemaining: 400,
            totalPrice: 1200000,
            status: "in_wip",
            inboundedAt: undefined,
          }),
        ],
      }),
    );
  });

  it("bản cũ gửi toDate (isLegacyToDate = true) fallback về 07:00:00 sáng theo VN_TZ", async () => {
    const expectedFallback = dayjsUtc
      .tz("2026-12-08T00:00:00.000", VN_TZ)
      .hour(7)
      .minute(0)
      .second(0)
      .millisecond(0)
      .toDate();

    jest.mocked(InventoryWipSheets.findAll).mockResolvedValueOnce([]);

    await invWipSheetService.exportInventoryWipSheets({
      res: {} as any,
      userName: "acc@example.com",
      targetDate: "2026-12-08T00:00:00.000",
      isLegacyToDate: true,
    });

    expect(InventoryWipSheets.findAll).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          createdAt: { [Op.lte]: expectedFallback },
          [Op.or]: [
            { status: "in_wip" },
            { status: "completed", inboundedAt: { [Op.gt]: expectedFallback } },
          ],
        },
      }),
    );
  });
});

describe("inventoryService.deleteFeeOrder", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("chặn khi orderId rỗng", async () => {
    await expect(inventoryService.deleteFeeOrder("   ")).rejects.toMatchObject({
      statusCode: 400,
      errorCode: "ORDER_ID_REQUIRED",
    });
    expect(orderRepository.getOrdersByIds).not.toHaveBeenCalled();
  });

  it("trả lỗi 404 khi không tìm thấy đơn hàng", async () => {
    jest.mocked(orderRepository.getOrdersByIds).mockResolvedValueOnce([]);

    await expect(inventoryService.deleteFeeOrder("100/26/12/D002")).rejects.toMatchObject({
      statusCode: 404,
      errorCode: "ORDER_NOT_FOUND",
    });
    expect(CrudHelper.deleteData).not.toHaveBeenCalled();
  });

  it("chặn khi đơn không phải loại Phí Khác", async () => {
    jest.mocked(orderRepository.getOrdersByIds).mockResolvedValueOnce([
      { orderId: "100/26/12/D001", orderSortValue: 1, productId: "SP01", status: "planning" },
    ] as any);
    jest.mocked(productRepository.findProductByPk).mockResolvedValueOnce({
      typeProduct: "Thùng/hộp",
    } as any);
    jest.mocked(inventoryRepository.findInvByOrderId).mockResolvedValueOnce({
      inventoryId: 10,
      totalQtyOutbound: 0,
    } as any);
    jest.mocked(warehouseRepository.findOutboundDetailsByOrderId).mockResolvedValueOnce([]);

    await expect(inventoryService.deleteFeeOrder("100/26/12/D001")).rejects.toMatchObject({
      statusCode: 400,
      errorCode: "NOT_FEE_ORDER",
    });
    expect(CrudHelper.deleteData).not.toHaveBeenCalled();
  });

  it("chặn khi đơn phí đã được xuất kèm vào PXK", async () => {
    jest.mocked(orderRepository.getOrdersByIds).mockResolvedValueOnce([
      { orderId: "100/26/12/D002", orderSortValue: 2, productId: "PHI01", status: "planning" },
    ] as any);
    jest.mocked(productRepository.findProductByPk).mockResolvedValueOnce({
      typeProduct: "Phí Khác",
    } as any);
    jest.mocked(inventoryRepository.findInvByOrderId).mockResolvedValueOnce({
      inventoryId: 11,
      totalQtyOutbound: 1,
    } as any);
    jest.mocked(warehouseRepository.findOutboundDetailsByOrderId).mockResolvedValueOnce([
      {
        outboundDetailId: 99,
        outboundId: 50,
        OutboundHistory: { outboundSlipCode: "XKBH2612001" },
      },
    ] as any);

    await expect(inventoryService.deleteFeeOrder("100/26/12/D002")).rejects.toMatchObject({
      statusCode: 400,
      errorCode: "FEE_ORDER_HAS_OUTBOUND",
      message: expect.stringContaining("XKBH2612001"),
    });
    expect(CrudHelper.deleteData).not.toHaveBeenCalled();
  });

  it("xoá đơn phí hợp lệ qua CrudHelper và xoá index Meilisearch ORDERS & INVENTORIES", async () => {
    jest.mocked(orderRepository.getOrdersByIds).mockResolvedValueOnce([
      { orderId: "100/26/12/D002", orderSortValue: 222, productId: "PHI01", status: "planning" },
    ] as any);
    jest.mocked(productRepository.findProductByPk).mockResolvedValueOnce({
      typeProduct: "Phí Khác",
    } as any);
    jest.mocked(inventoryRepository.findInvByOrderId).mockResolvedValueOnce({
      inventoryId: 12,
      totalQtyOutbound: 0,
    } as any);
    jest.mocked(warehouseRepository.findOutboundDetailsByOrderId).mockResolvedValueOnce([]);
    jest.mocked(CrudHelper.deleteData).mockResolvedValueOnce(1 as any);

    const res = await inventoryService.deleteFeeOrder("100/26/12/D002");

    expect(res).toEqual({ message: "Đã huỷ đơn phí 100/26/12/D002 thành công" });
    expect(CrudHelper.deleteData).toHaveBeenCalledWith({
      model: Order,
      where: { orderId: "100/26/12/D002" },
      transaction: expect.any(Object),
    });
    expect(meiliService.deleteMeiliData).toHaveBeenCalledWith({
      indexKey: "orders",
      idOrIds: 222,
      transaction: expect.any(Object),
    });
    expect(meiliService.deleteMeiliData).toHaveBeenCalledWith({
      indexKey: "inventories",
      idOrIds: 12,
      transaction: expect.any(Object),
    });
  });
});
