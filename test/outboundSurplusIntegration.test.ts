import { jest, describe, it, expect, beforeEach } from "@jest/globals";

jest.mock("../assets/configs/connect/redis.connect", () => ({
  __esModule: true,
  default: {},
  execRedisOtp: jest.fn(async (fn: () => Promise<any>) => fn()),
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
jest.mock("../utils/helper/export/excelExporter", () => ({
  exportExcelStreamResponse: jest.fn(),
}));
jest.mock("../service/inventory/inventoryLogService", () => ({
  inventoryLogService: { followInventoryChange: jest.fn(async () => ({ message: "ok" })) },
}));
jest.mock("../service/delivery/deliveryScheduleService", () => ({
  deliveryScheduleService: { _syncOrderForMeili: jest.fn() },
}));
jest.mock("../utils/helper/export/exportPDF", () => ({
  exportWarehouse: jest.fn(),
}));
jest.mock("../utils/socket/socket", () => ({
  getIO: jest.fn(() => ({ to: jest.fn(() => ({ emit: jest.fn() })) })),
}));
jest.mock("../utils/telegram/telegramSendAlert", () => ({
  sendTelegramAlertOtp: jest.fn(async () => undefined),
}));

jest.mock("../models/user/user", () => ({ User: { findAll: jest.fn(), findOne: jest.fn() } }));
jest.mock("../models/order/order", () => ({
  Order: { findAll: jest.fn(), findOne: jest.fn(), update: jest.fn() },
}));
jest.mock("../models/product/product", () => ({ Product: {} }));
jest.mock("../models/customer/customer", () => ({ Customer: { findByPk: jest.fn() } }));
jest.mock("../models/customer/customerPayment", () => ({
  CustomerPayment: { findOne: jest.fn(), findOrCreate: jest.fn() },
}));
jest.mock("../models/customer/customerSurplus", () => ({
  CustomerSurplus: {
    create: jest.fn(),
    findAll: jest.fn(),
    findAndCountAll: jest.fn(),
    count: jest.fn(),
  },
}));
jest.mock("../models/debt/debtDeductionRequest", () => ({
  DebtDeductionRequest: { findAll: jest.fn(), findAndCountAll: jest.fn(), create: jest.fn() },
}));
jest.mock("../models/planning/planningPaper", () => ({
  PlanningPaper: { findAll: jest.fn(), findByPk: jest.fn(), update: jest.fn() },
}));
jest.mock("../models/planning/planningBox", () => ({
  PlanningBox: { findAll: jest.fn(), update: jest.fn() },
}));
jest.mock("../models/planning/planningBoxMachineTime", () => ({ PlanningBoxTime: {} }));
jest.mock("../models/qualityControl/qcSession", () => ({ QcSession: { update: jest.fn() } }));
jest.mock("../models/warehouse/inventory/inventory", () => ({
  Inventory: { findAll: jest.fn(), update: jest.fn(), bulkCreate: jest.fn() },
}));
jest.mock("../models/warehouse/outbound/outboundHistory", () => ({
  OutboundHistory: { findOne: jest.fn(), findByPk: jest.fn(), create: jest.fn(), update: jest.fn() },
}));
jest.mock("../models/warehouse/outbound/outboundDetail", () => ({
  OutboundDetail: { bulkCreate: jest.fn(), destroy: jest.fn() },
}));
jest.mock("../models/warehouse/payment/paymentAllocation", () => ({
  PaymentAllocation: { bulkCreate: jest.fn(), create: jest.fn(), count: jest.fn() },
}));
jest.mock("../models/delivery/deliveryItem", () => ({
  DeliveryItem: { findByPk: jest.fn(), update: jest.fn() },
}));
jest.mock("../models/delivery/deliveryRequest", () => ({ DeliveryRequest: {} }));
jest.mock("../models/notification/notification", () => ({ NotificationModel: { create: jest.fn() } }));
jest.mock("../models/notification/userNotifications", () => ({
  UserNotifications: { create: jest.fn(), bulkCreate: jest.fn() },
}));

jest.mock("../repository/warehouse/warehouseRepository", () => ({
  warehouseRepository: {
    sumOutboundQty: jest.fn(async () => 0),
    syncOutboundForMeili: jest.fn(async () => null),
    getInboundSumByPlanning: jest.fn(async () => []),
  },
}));
jest.mock("../repository/warehouse/inventoryRepository", () => ({
  inventoryRepository: {
    findInvByOrderId: jest.fn(),
    syncAllInventoryToMeili: jest.fn(async () => []),
  },
}));
jest.mock("../repository/planning/planningPaperRepository", () => ({
  planningPaperRepository: { syncAllPaperToMeili: jest.fn(async () => []) },
}));
jest.mock("../repository/deliveryRepository", () => ({ deliveryRepository: {} }));
jest.mock("../repository/orderRepository", () => ({ orderRepository: {} }));
jest.mock("../repository/synthetic/syntheticRepository", () => ({ syntheticRepository: {} }));
jest.mock("../repository/debt/debtRepository", () => ({ debtRepository: {} }));
jest.mock("../repository/debt/debtDeductionRepository", () => ({
  debtDeductionRepository: {
    getDebtDeductionByOrderGroup: jest.fn(async () => []),
    getDepositRequestIdsByIds: jest.fn(async () => []),
  },
}));
jest.mock("../repository/debt/paymentAllocationRepository", () => ({
  paymentAllocationRepository: {
    getPaymentAllocationById: jest.fn(async () => []),
    getAllocationsByOutboundId: jest.fn(async () => []),
    deleteAllocationsByIds: jest.fn(),
  },
}));
jest.mock("../repository/debt/customerSurplusRepository", () => ({
  customerSurplusRepo: {
    getAvailableByCustomer: jest.fn(async () => []),
    getSurplusByIds: jest.fn(async () => []),
    getSurplusBalancesByCustomers: jest.fn(async () => new Map()),
    buldSurplusOptions: jest.fn(),
  },
}));
jest.mock("../repository/helper/crud.helper.repository", () => ({
  CrudHelper: { findOne: jest.fn(), createData: jest.fn(), updateData: jest.fn() },
}));

jest.mock("../utils/helper/modelHelper/surplusHelper", () => ({
  applyCustomerSurplusToOutbound: jest.fn(async () => 0),
  restoreSurplusAllocations: jest.fn(async () => undefined),
  revokeApprovedOrderDepositSurplus: jest.fn(async () => undefined),
  saveCustomerSurplus: jest.fn(),
}));

import { Inventory } from "../models/warehouse/inventory/inventory";
import { Order } from "../models/order/order";
import { OutboundHistory } from "../models/warehouse/outbound/outboundHistory";
import { PlanningPaper } from "../models/planning/planningPaper";
import { CrudHelper } from "../repository/helper/crud.helper.repository";
import { debtDeductionRepository } from "../repository/debt/debtDeductionRepository";
import { paymentAllocationRepository } from "../repository/debt/paymentAllocationRepository";
import { warehouseRepository } from "../repository/warehouse/warehouseRepository";
import { outboundService } from "../service/warehouse/outboundService";
import { syntheticOrderService } from "../service/synthetic/synthetic.orderService";
import { deliveryEstimateService } from "../service/delivery/deliveryEstimateService";
import { debtManagementService } from "../service/debt/debtManagementService";
import { getCustomerSurpluses } from "../controller/user/warehouse/debt/debtManagementController";
import { applyCustomerSurplusToOutbound } from "../utils/helper/modelHelper/surplusHelper";

const mockTx = { LOCK: { UPDATE: "UPDATE" } } as any;

describe("Steps 10-14 Integration: outbound, order completion & surplus controllers", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("createOutbound gọi applyCustomerSurplusToOutbound với groupAmountMap và pendingOutboundQtyByOrder", async () => {
    jest.mocked(Inventory.findAll).mockResolvedValueOnce([
      { orderId: "100/26/12/D001", inventoryId: 1, qtyInventory: 100, totalQtyOutbound: 0 },
    ] as any);
    jest
      .mocked(Order.findAll)
      .mockResolvedValueOnce([
        {
          orderId: "100/26/12/D001",
          customerId: "KH01",
          pricePaper: 100_000,
          vat: 0,
          Product: { typeProduct: "Thùng" },
        },
      ] as any)
      .mockResolvedValueOnce([]);
    jest.mocked(OutboundHistory.findOne).mockResolvedValueOnce(null);

    const outboundMock: any = {
      outboundId: 501,
      customerId: "KH01",
      totalPricePayment: 8_000_000,
      paidAmount: 0,
      remainingAmount: 8_000_000,
      status: "unpaid",
    };
    outboundMock.update = jest.fn(async (vals: Record<string, any>) => {
      Object.assign(outboundMock, vals);
      return outboundMock;
    });
    jest.mocked(CrudHelper.createData).mockResolvedValueOnce(outboundMock);

    await outboundService.createOutbound({
      outboundBy: "Kho",
      outboundDetails: [{ orderId: "100/26/12/D001", outboundQty: 80 }],
    });

    expect(applyCustomerSurplusToOutbound).toHaveBeenCalledWith({
      outbound: outboundMock,
      customerId: "KH01",
      groupAmountMap: new Map([["100/26/12/D", 8_000_000]]),
      pendingOutboundQtyByOrder: new Map([["100/26/12/D001", 80]]),
      transaction: mockTx,
    });
  });

  it("syntheticOrderService.completeOrder hoàn tất đơn sang completed", async () => {
    jest.mocked(Order.findAll).mockResolvedValueOnce([
      {
        orderId: "100/26/11/D001",
        orderSortValue: 100,
        status: "planning",
        quantityManufacture: 500,
        Product: { typeProduct: "Thùng" },
      },
    ] as any);
    jest.mocked(PlanningPaper.findAll).mockResolvedValueOnce([
      { planningId: 10, orderId: "100/26/11/D001", qtyProduced: 500 },
    ] as any);
    jest.mocked(Inventory.findAll).mockResolvedValueOnce([]);

    await syntheticOrderService.completeOrder(["100/26/11/D001"]);

    expect(Order.update).toHaveBeenCalledWith(
      { status: "completed" },
      { where: { orderId: expect.anything() }, transaction: mockTx },
    );
  });

  it("deliveryEstimateService.closePlanning hoàn tất đơn sang completed", async () => {
    jest.mocked(PlanningPaper.findAll).mockResolvedValueOnce([
      { planningId: 20, orderId: "200/26/11/D001", qtyProduced: 300 },
    ] as any);
    jest
      .mocked(warehouseRepository.getInboundSumByPlanning)
      .mockResolvedValueOnce([{ planningId: 20, totalInbound: 300 }] as any);

    await deliveryEstimateService.closePlanning({ planningIds: [20], isPaper: true });

    expect(Order.update).toHaveBeenCalledWith(
      { status: "completed" },
      { where: { orderId: ["200/26/11/D001"] }, transaction: mockTx },
    );
  });

  it("debtManagementController.getCustomerSurpluses đọc query params chuẩn", async () => {
    const res1: any = { status: jest.fn().mockReturnThis(), json: jest.fn() };
    const next1 = jest.fn();
    const spyGet = jest
      .spyOn(debtManagementService, "getCustomerSurpluses")
      .mockResolvedValueOnce({ message: "ok", data: [], totalRecords: 0, totalPages: 1, currentPage: 1 });

    await getCustomerSurpluses(
      { query: { customerId: "KH01", status: "available" } } as any,
      res1,
      next1,
    );
    expect(spyGet).toHaveBeenCalledWith({
      page: undefined,
      pageSize: undefined,
      customerId: "KH01",
      status: "available",
      sourceType: undefined,
    });
    expect(res1.status).toHaveBeenCalledWith(200);
  });
});
