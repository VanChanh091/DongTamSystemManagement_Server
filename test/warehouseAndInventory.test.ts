import { jest, describe, it, expect, beforeEach } from "@jest/globals";

jest.mock("../assets/configs/connect/redis.connect", () => ({
  __esModule: true,
  default: {},
  safeRedis: { get: jest.fn(), set: jest.fn(), del: jest.fn() },
}));
jest.mock("../assets/configs/connect/meilisearch.connect", () => ({ meiliClient: { index: jest.fn() } }));
jest.mock("../utils/helper/transactionHelper", () => ({
  runInTransaction: jest.fn(async (cb: any) => cb({ LOCK: { UPDATE: "UPDATE" } })),
}));
jest.mock("../utils/helper/cache/cacheManager", () => ({ CacheManager: { check: jest.fn(), clear: jest.fn() } }));
jest.mock("../service/system/meiliService", () => ({
  meiliService: { syncOrUpdateMeiliData: jest.fn(), deleteMeiliData: jest.fn() },
}));

jest.mock("../models/user/user", () => ({ User: { findOne: jest.fn() } }));
jest.mock("../models/order/order", () => ({ Order: { findAll: jest.fn(), findOne: jest.fn() } }));
jest.mock("../models/product/product", () => ({ Product: {} }));
jest.mock("../models/customer/customer", () => ({ Customer: {} }));
jest.mock("../models/planning/planningPaper", () => ({ PlanningPaper: { update: jest.fn() } }));
jest.mock("../models/planning/planningBox", () => ({ PlanningBox: { findByPk: jest.fn() } }));
jest.mock("../models/planning/planningBoxMachineTime", () => ({ PlanningBoxTime: {} }));
jest.mock("../models/warehouse/inboundHistory", () => ({ InboundHistory: { sum: jest.fn(), create: jest.fn(), findAndCountAll: jest.fn() } }));
jest.mock("../models/warehouse/inventory/inventory", () => ({
  Inventory: { findOne: jest.fn(), findAll: jest.fn(), create: jest.fn(), update: jest.fn(), increment: jest.fn(), decrement: jest.fn() },
}));
jest.mock("../models/warehouse/inventory/inventory_wip_sheets", () => ({ InventoryWipSheets: { findOne: jest.fn(), findAll: jest.fn(), update: jest.fn() } }));
jest.mock("../models/warehouse/inventory/inventoryLog", () => ({ InventoryLog: { findOne: jest.fn(), bulkCreate: jest.fn() } }));
jest.mock("../models/warehouse/inventory/inventoryTransfers", () => ({ InventoryTransfers: { create: jest.fn() } }));
jest.mock("../models/warehouse/inventory/liquidationInventory", () => ({ LiquidationInventory: { findOne: jest.fn(), create: jest.fn(), increment: jest.fn() } }));
jest.mock("../models/warehouse/outbound/outboundHistory", () => ({ OutboundHistory: { findOne: jest.fn(), findByPk: jest.fn(), create: jest.fn(), update: jest.fn() } }));
jest.mock("../models/warehouse/outbound/outboundDetail", () => ({ OutboundDetail: { bulkCreate: jest.fn(), destroy: jest.fn() } }));
jest.mock("../models/warehouse/payment/paymentAllocation", () => ({ PaymentAllocation: { bulkCreate: jest.fn() } }));
jest.mock("../models/debt/debtDeductionRequest", () => ({ DebtDeductionRequest: {} }));
jest.mock("../models/delivery/deliveryItem", () => ({ DeliveryItem: { findByPk: jest.fn(), update: jest.fn() } }));

jest.mock("../repository/warehouse/warehouseRepository", () => ({
  warehouseRepository: {
    getBoxCheckedDetail: jest.fn(),
    syncInboundForMeili: jest.fn(),
    getOutboundDetailById: jest.fn(),
    getOrderInboundQty: jest.fn(),
    sumOutboundQty: jest.fn(async () => 0),
    syncOutboundForMeili: jest.fn(),
    getTotalPriceByDateRanges: jest.fn(async () => []),
    getTotalPriceGrandTotal: jest.fn(async () => ({})),
  },
}));
jest.mock("../repository/warehouse/inventoryRepository", () => ({
  inventoryRepository: {
    findInvByOrderId: jest.fn(),
    syncInventoryForMeili: jest.fn(),
    syncAllInventoryToMeili: jest.fn(async () => []),
    getTargetOrder: jest.fn(),
    getLiquidationInvByPage: jest.fn(),
    liquidationInvTotals: jest.fn(),
  },
}));
jest.mock("../repository/production/manufactureRepository", () => ({ manufactureRepo: { getPapersById: jest.fn() } }));
jest.mock("../repository/debt/debtDeductionRepository", () => ({ debtDeductionRepository: { getDebtDeductionByOrderGroup: jest.fn(async () => []) } }));
jest.mock("../repository/debt/paymentAllocationRepository", () => ({
  paymentAllocationRepository: { getAllocationsByOutboundId: jest.fn(async () => []), deleteAllocationsByIds: jest.fn() },
}));
jest.mock("../repository/helper/crud.helper.repository", () => ({ CrudHelper: { findOne: jest.fn(), createData: jest.fn(), updateData: jest.fn() } }));

import { User } from "../models/user/user";
import { Order } from "../models/order/order";
import { PlanningBox } from "../models/planning/planningBox";
import { InboundHistory } from "../models/warehouse/inboundHistory";
import { Inventory } from "../models/warehouse/inventory/inventory";
import { InventoryWipSheets } from "../models/warehouse/inventory/inventory_wip_sheets";
import { InventoryLog } from "../models/warehouse/inventory/inventoryLog";
import { OutboundHistory } from "../models/warehouse/outbound/outboundHistory";
import { DeliveryItem } from "../models/delivery/deliveryItem";
import { manufactureRepo } from "../repository/production/manufactureRepository";
import { inventoryRepository } from "../repository/warehouse/inventoryRepository";
import { CrudHelper } from "../repository/helper/crud.helper.repository";
import { meiliService } from "../service/system/meiliService";
import { inboundService } from "../service/warehouse/inboundService";
import { outboundService } from "../service/warehouse/outboundService";
import { inventoryService } from "../service/inventory/inventoryService";
import { inventoryLogService } from "../service/inventory/inventoryLogService";
import { liquidationInvService } from "../service/inventory/liquidationInvService";

describe("inboundService", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(inboundService, "syncInboundAndInventoryToMeili").mockResolvedValue(undefined);
    jest.spyOn(inventoryLogService, "followInventoryChange").mockResolvedValue({ message: "ok" });
  });

  it("inboundQtyPaper chặn vượt SL SX (400) và hoàn tất WIP sheet ở biên bằng qtyProduced", async () => {
    jest.mocked(manufactureRepo.getPapersById).mockResolvedValueOnce(null);
    await expect(inboundService.inboundQtyPaper({ planningId: 1, inboundQty: 10, qcSessionId: 1 })).rejects.toMatchObject({ statusCode: 404 });

    const planningMock = { planningId: 1, orderId: "DH1", qtyProduced: 100, statusRequest: "none", Order: { pricePaper: 1000 }, update: jest.fn() };
    jest.mocked(manufactureRepo.getPapersById).mockResolvedValue(planningMock as any);
    jest.mocked(InboundHistory.sum).mockResolvedValueOnce(60);
    await expect(inboundService.inboundQtyPaper({ planningId: 1, inboundQty: 41, qcSessionId: 1 })).rejects.toMatchObject({
      statusCode: 400,
      errorCode: "INBOUND_EXCEED_PRODUCED",
    });

    jest.mocked(InboundHistory.sum).mockResolvedValueOnce(60);
    jest.mocked(inventoryRepository.findInvByOrderId).mockResolvedValueOnce({ inventoryId: 5, orderId: "DH1", totalQtyInbound: 60, qtyInventory: 60 } as any);
    jest.mocked(CrudHelper.createData).mockResolvedValueOnce({ inboundId: 20 } as any);
    const wipMock = { wipId: 3, qtyRemaining: 40, unitPrice: 1000, update: jest.fn() };
    jest.mocked(InventoryWipSheets.findOne).mockResolvedValueOnce(wipMock as any);

    await inboundService.inboundQtyPaper({ planningId: 1, inboundQty: 40, qcSessionId: 1 });
    expect(planningMock.update).toHaveBeenCalledWith({ statusRequest: "finalize" }, expect.any(Object));
    expect(wipMock.update).toHaveBeenCalledWith(expect.objectContaining({ status: "completed", qtyRemaining: 0 }), expect.any(Object));
  });

  it("inboundQtyBox hoàn tất khi isFinal = true", async () => {
    const boxMock = {
      planningBoxId: 2, orderId: "DH2", statusRequest: "none", boxTimes: [{ qtyProduced: 50 }],
      Order: { quantityCustomer: 100, pricePaper: 2000 }, update: jest.fn(),
    };
    jest.mocked(CrudHelper.findOne).mockResolvedValueOnce(boxMock as any);
    jest.mocked(InboundHistory.sum).mockResolvedValueOnce(0);
    jest.mocked(inventoryRepository.findInvByOrderId).mockResolvedValueOnce({ inventoryId: 6, orderId: "DH2", totalQtyInbound: 0, qtyInventory: 0 } as any);
    jest.mocked(CrudHelper.createData).mockResolvedValueOnce({ inboundId: 21 } as any);
    jest.mocked(InventoryWipSheets.findAll).mockResolvedValueOnce([]);
    await inboundService.inboundQtyBox({ planningBoxId: 2, inboundQty: 50, qcSessionId: 2, isFinal: true });
    expect(boxMock.update).toHaveBeenCalledWith({ statusRequest: "finalize" }, expect.any(Object));
  });
});

describe("outboundService", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(inventoryLogService, "followInventoryChange").mockResolvedValue({ message: "ok" });
  });

  it("createOutbound chặn rỗng, khác KH, thiếu đơn Phí Khác, và clamp tồn âm về 0 cho khuyến mãi", async () => {
    await expect(outboundService.createOutbound({ outboundBy: "Kho", outboundDetails: [] })).rejects.toMatchObject({ errorCode: "EMPTY_ORDER_LIST" });

    jest.mocked(Inventory.findAll).mockResolvedValueOnce([{ orderId: "100/26/12/D001", inventoryId: 1, qtyInventory: 10, totalQtyOutbound: 0 }] as any);
    jest.mocked(Order.findAll)
      .mockResolvedValueOnce([{ orderId: "100/26/12/D001", customerId: "KH1", Product: { typeProduct: "Thùng" } }] as any)
      .mockResolvedValueOnce([{ orderId: "100/26/12/D002", Product: { typeProduct: "Phí Khác" } }] as any);
    jest.mocked(inventoryRepository.findInvByOrderId).mockResolvedValueOnce({ orderId: "100/26/12/D002", qtyInventory: 1 } as any);
    await expect(
      outboundService.createOutbound({ outboundBy: "Kho", outboundDetails: [{ orderId: "100/26/12/D001", outboundQty: 5 }] }),
    ).rejects.toMatchObject({ statusCode: 400, errorCode: "FEE_ORDER_NOT_INCLUDED" });

    jest.mocked(Inventory.findAll).mockResolvedValueOnce([{ orderId: "100/26/12/D001", inventoryId: 1, qtyInventory: 5, totalQtyOutbound: 0 }] as any);
    jest.mocked(Order.findAll)
      .mockResolvedValueOnce([{ orderId: "100/26/12/D001", customerId: "KH1", pricePaper: 10000, vat: 10, Product: { typeProduct: "Thùng" } }] as any)
      .mockResolvedValueOnce([]);
    jest.mocked(OutboundHistory.findOne).mockResolvedValueOnce(null);
    jest.mocked(CrudHelper.createData).mockResolvedValueOnce({ outboundId: 50, paidAmount: 0, remainingAmount: 0 } as any);
    jest.mocked(DeliveryItem.findByPk).mockResolvedValueOnce({ deliveryItemId: 9, update: jest.fn() } as any);

    await outboundService.createOutbound({
      outboundBy: "Kho",
      outboundDetails: [{ orderId: "100/26/12/D001", outboundQty: 10, deliveryItemId: 9, isPromotion: true }],
    });
    expect(CrudHelper.createData).toHaveBeenCalledWith(
      expect.objectContaining({
        model: OutboundHistory,
        data: expect.objectContaining({ totalPriceOrder: 0, totalPriceVAT: 0 }),
      }),
    );
    expect(Inventory.update).toHaveBeenCalledWith(expect.objectContaining({ qtyInventory: -5, valueInventory: 0 }), expect.any(Object));
  });

  it("deleteOutbound chặn hủy phiếu đã thanh toán (400) và hoàn kho khi unpaid", async () => {
    jest.mocked(OutboundHistory.findByPk).mockResolvedValueOnce({ status: "partial", paidAmount: 1000 } as any);
    await expect(outboundService.deleteOutbound(1)).rejects.toMatchObject({ statusCode: 400, errorCode: "OUTBOUND_ALREADY_PAID" });

    const destroyOutbound = jest.fn(async () => undefined);
    jest.mocked(OutboundHistory.findByPk).mockResolvedValueOnce({
      outboundId: 2, status: "unpaid", paidAmount: 0, detail: [{ orderId: "DH1", outboundQty: 20, price: 1000, deliveryItemId: 3 }], destroy: destroyOutbound,
    } as any);
    jest.mocked(inventoryRepository.findInvByOrderId).mockResolvedValueOnce({ inventoryId: 11, qtyInventory: 5, totalQtyOutbound: 20 } as any);

    await outboundService.deleteOutbound(2);
    expect(Inventory.update).toHaveBeenCalledWith({ totalQtyOutbound: 0, qtyInventory: 25, valueInventory: 25000 }, expect.any(Object));
    expect(destroyOutbound).toHaveBeenCalled();
  });
});

describe("inventoryService, inventoryLogService & liquidationInvService", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(inventoryLogService, "followInventoryChange").mockResolvedValue({ message: "ok" });
  });

  it("transferOrderQty chặn thiếu tồn (400), chuyển hết xóa Meili nguồn & update target planning", async () => {
    jest.mocked(inventoryRepository.findInvByOrderId).mockResolvedValueOnce({ qtyInventory: 5 } as any);
    await expect(inventoryService.transferOrderQty({} as any, { sourceOrderId: "A", targetOrderId: "B", qtyTransfer: 10 })).rejects.toMatchObject({
      errorCode: "INSUFFICIENT_QUANTITY",
    });

    const sourceInv = { inventoryId: 1, orderId: "A", qtyInventory: 10, valueInventory: 10000, Order: { pricePaper: 1000 }, decrement: jest.fn(), reload: jest.fn(async () => ({ qtyInventory: 0 })) };
    const targetOrder = { orderId: "B", pricePaper: 1000, quantityManufacture: 10, status: "accept", update: jest.fn() };
    jest.mocked(inventoryRepository.findInvByOrderId).mockResolvedValueOnce(sourceInv as any).mockResolvedValueOnce(null);
    jest.mocked(inventoryRepository.getTargetOrder).mockResolvedValueOnce(targetOrder as any);
    jest.mocked(Inventory.create).mockResolvedValueOnce({ inventoryId: 2, orderId: "B", qtyInventory: 10 } as any);
    jest.mocked(User.findOne).mockResolvedValueOnce({ fullName: "Kho" } as any);

    const res = await inventoryService.transferOrderQty({ user: { userId: 1, fullName: "Kho" } } as any, { sourceOrderId: "A", targetOrderId: "B", qtyTransfer: 10 });
    expect(res.status).toBe("planning");
    expect(meiliService.deleteMeiliData).toHaveBeenCalled();
  });

  it("inventoryLogService & liquidationInvService", async () => {
    jest.mocked(InventoryLog.findOne).mockResolvedValueOnce({ inventoryLogId: 1 } as any);
    await expect(inventoryLogService.migrateInitialInventoryLogs()).rejects.toMatchObject({ statusCode: 400, errorCode: "INITIAL_LOGS_EXIST" });

    jest.mocked(inventoryRepository.getLiquidationInvByPage).mockResolvedValueOnce({ rows: [{ id: 1 }], count: 21 } as any);
    jest.mocked(inventoryRepository.liquidationInvTotals).mockResolvedValueOnce(null as any);
    const liq = await liquidationInvService.getAllLiquidationInv(1, 10);
    expect(liq.totalPages).toBe(3);
    expect(liq.totalValueInventory).toBe(0);
  });
});
