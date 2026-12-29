import { jest, describe, it, expect, beforeEach } from "@jest/globals";
import { Op } from "sequelize";
import * as xlsx from "xlsx";

jest.mock("../assets/configs/connect/redis.connect", () => {
  const client = { get: jest.fn(), set: jest.fn(), del: jest.fn() };
  return {
    __esModule: true,
    default: client,
    execRedisOtp: jest.fn(async (fn: () => Promise<any>) => fn()),
    safeRedis: {
      get: (...a: any[]) => client.get(...a),
      set: (...a: any[]) => client.set(...a),
      del: (...a: any[]) => client.del(...a),
    },
  };
});

jest.mock("../utils/helper/transactionHelper", () => ({
  runInTransaction: jest.fn(async (cb: any) => cb({ LOCK: { UPDATE: "UPDATE" } })),
}));
jest.mock("../utils/helper/cache/cacheManager", () => ({
  CacheManager: { check: jest.fn(), clear: jest.fn() },
}));
jest.mock("../utils/socket/socket", () => ({
  getIO: jest.fn(() => ({ to: jest.fn(() => ({ emit: jest.fn() })) })),
}));
jest.mock("../utils/telegram/telegramSendAlert", () => ({
  sendTelegramAlertOtp: jest.fn(async () => undefined),
}));
jest.mock("../service/system/meiliService", () => ({
  meiliService: {
    syncOrUpdateMeiliData: jest.fn(async () => undefined),
    deleteMeiliData: jest.fn(async () => undefined),
  },
}));

jest.mock("../models/user/user", () => ({ User: { findAll: jest.fn(async () => []) } }));
jest.mock("../models/order/order", () => ({ Order: { findAll: jest.fn(), findOne: jest.fn() } }));
jest.mock("../models/product/product", () => ({ Product: { findOne: jest.fn() } }));
jest.mock("../models/customer/customer", () => ({ Customer: { findByPk: jest.fn() } }));
jest.mock("../models/customer/customerPayment", () => ({
  CustomerPayment: {
    findOrCreate: jest.fn(),
    findOne: jest.fn(),
  },
}));
jest.mock("../models/warehouse/inventory/inventory", () => ({
  Inventory: { findAll: jest.fn(async () => []) },
}));
jest.mock("../models/customer/customerSurplus", () => ({
  CustomerSurplus: {
    create: jest.fn(),
    bulkCreate: jest.fn(),
    update: jest.fn(),
    findAll: jest.fn(),
    findAndCountAll: jest.fn(),
    count: jest.fn(),
    destroy: jest.fn(),
  },
}));
jest.mock("../models/debt/debtDeductionRequest", () => ({
  DebtDeductionRequest: {
    findAll: jest.fn(),
    findAndCountAll: jest.fn(),
    create: jest.fn(),
    sum: jest.fn(async () => 0),
  },
}));
jest.mock("../models/warehouse/outbound/outboundHistory", () => ({ OutboundHistory: {} }));
jest.mock("../models/warehouse/payment/paymentAllocation", () => ({
  PaymentAllocation: {
    bulkCreate: jest.fn(),
    create: jest.fn(),
    count: jest.fn(),
  },
}));
jest.mock("../models/notification/notification", () => ({
  NotificationModel: { create: jest.fn(async () => ({ notificationId: 1 })) },
}));
jest.mock("../models/notification/userNotifications", () => ({
  UserNotifications: { create: jest.fn(), bulkCreate: jest.fn() },
}));

jest.mock("../repository/orderRepository", () => ({ orderRepository: {} }));
jest.mock("../repository/debt/debtRepository", () => ({
  debtRepository: {
    findOutboundUnpaid: jest.fn(),
    bulkUpdateOutboundStatus: jest.fn(),
    bulkCreatePaymentAllocation: jest.fn(),
    getGroupTotalsByOrderGroups: jest.fn(async () => new Map()),
    getGroupTotalByOrderGroup: jest.fn(async () => ({ totalPriceVAT: 0, itemCount: 0 })),
  },
}));
jest.mock("../repository/debt/debtDeductionRepository", () => ({
  debtDeductionRepository: {
    getDebtDeductionById: jest.fn(),
    buildDebtDeductionOptions: jest.fn(),
    syncDebtDeductionForMeili: jest.fn(async () => null),
  },
}));
jest.mock("../repository/debt/paymentAllocationRepository", () => ({
  paymentAllocationRepository: {
    getPaymentAllocationById: jest.fn(),
  },
}));
jest.mock("../repository/debt/customerSurplusRepository", () => ({
  customerSurplusRepo: {
    getAvailableByCustomer: jest.fn(),
    getSurplusByIds: jest.fn(),
    getSurplusBalancesByCustomers: jest.fn(),
    buldSurplusOptions: jest.fn(),
  },
}));

import redisCache from "../assets/configs/connect/redis.connect";
import { Customer } from "../models/customer/customer";
import { CustomerPayment } from "../models/customer/customerPayment";
import { CustomerSurplus } from "../models/customer/customerSurplus";
import { DebtDeductionRequest } from "../models/debt/debtDeductionRequest";
import { Inventory } from "../models/warehouse/inventory/inventory";
import { Order } from "../models/order/order";
import { PaymentAllocation } from "../models/warehouse/payment/paymentAllocation";
import { customerSurplusRepo } from "../repository/debt/customerSurplusRepository";
import { debtDeductionRepository } from "../repository/debt/debtDeductionRepository";
import { debtRepository } from "../repository/debt/debtRepository";
import { debtDeductionService } from "../service/debt/debtDeductionService";
import { debtManagementService } from "../service/debt/debtManagementService";
import {
  applyCustomerSurplusToOutbound,
  convertFreeSurplusToOrderDeposit,
  getAvailableSurplusSummaryForDeposit,
  restoreSurplusAllocations,
  revokeApprovedOrderDepositSurplus,
  saveCustomerSurplus,
  saveCustomerSurpluses,
} from "../utils/helper/modelHelper/surplusHelper";

const mockTx = { LOCK: { UPDATE: "UPDATE" } } as any;

const makePaymentRow = (surplusBalance = 0) => {
  const row: any = { customerId: "KH01", surplusBalance };
  row.update = jest.fn(async (values: Record<string, any>) => {
    Object.assign(row, values);
    return row;
  });
  return row;
};

const makeSurplusRow = (overrides: Partial<any> = {}) => {
  const row: any = {
    surplusId: 1,
    customerId: "KH01",
    sourceType: "DEBT_DEDUCTION",
    requestId: 101,
    paymentMethod: "MANUAL",
    initialAmount: 5_000_000,
    usedAmount: 0,
    remainingAmount: 5_000_000,
    status: "available",
    ...overrides,
  };
  row.update = jest.fn(async (values: Record<string, any>) => {
    Object.assign(row, values);
    return row;
  });
  return row;
};

const makeOutboundRow = (overrides: Partial<any> = {}) => {
  const row: any = {
    outboundId: 500,
    customerId: "KH01",
    totalPricePayment: 8_000_000,
    paidAmount: 0,
    remainingAmount: 8_000_000,
    status: "unpaid",
    ...overrides,
  };
  row.update = jest.fn(async (values: Record<string, any>) => {
    Object.assign(row, values);
    return row;
  });
  return row;
};

describe("surplusHelper", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("saveCustomerSurplus bỏ qua khi số tiền < 1đ và lưu + cộng surplusBalance khi >= 1đ", async () => {
    const ignored = await saveCustomerSurplus({
      customerId: "KH01",
      amount: 0.99,
      sourceType: "DEBT_DEDUCTION",
      transaction: mockTx,
    });
    expect(ignored).toBeNull();
    expect(CustomerSurplus.create).not.toHaveBeenCalled();

    const payment = makePaymentRow(1_000_000);
    jest.mocked(CustomerPayment.findOrCreate).mockResolvedValueOnce([payment, false] as any);
    jest.mocked(CustomerPayment.findOne).mockResolvedValueOnce(payment);
    jest
      .mocked(CustomerSurplus.create)
      .mockResolvedValueOnce({ surplusId: 11, initialAmount: 5_000_000 } as any);

    const created = await saveCustomerSurplus({
      customerId: "KH01",
      amount: 5_000_000,
      sourceType: "DEBT_DEDUCTION",
      requestId: 101,
      paymentMethod: "bank_transfer",
      note: "Dư cấn trừ",
      transaction: mockTx,
    });

    expect(created).toMatchObject({ surplusId: 11 });
    expect(CustomerPayment.findOne).toHaveBeenCalledWith({
      where: { customerId: "KH01" },
      transaction: mockTx,
      lock: mockTx.LOCK.UPDATE,
    });
    expect(CustomerSurplus.create).toHaveBeenCalledWith(
      expect.objectContaining({
        customerId: "KH01",
        sourceType: "DEBT_DEDUCTION",
        requestId: 101,
        initialAmount: 5_000_000,
        usedAmount: 0,
        remainingAmount: 5_000_000,
        status: "available",
      }),
      { transaction: mockTx },
    );
    expect(payment.surplusBalance).toBe(6_000_000);
  });

  it("saveCustomerSurpluses khóa CustomerPayment 1 lần, bulkCreate theo lô và cộng tổng surplusBalance", async () => {
    const emptyRes = await saveCustomerSurpluses({
      customerId: "KH01",
      items: [{ amount: 0.5, sourceType: "PAYMENT_REVERSAL" }],
      transaction: mockTx,
    });
    expect(emptyRes).toEqual([]);
    expect(CustomerSurplus.bulkCreate).not.toHaveBeenCalled();

    const payment = makePaymentRow(1_000_000);
    jest.mocked(CustomerPayment.findOrCreate).mockResolvedValueOnce([payment, false] as any);
    jest.mocked(CustomerPayment.findOne).mockResolvedValueOnce(payment);
    jest.mocked(CustomerSurplus.bulkCreate).mockResolvedValueOnce([
      { surplusId: 21, initialAmount: 3_000_000 },
      { surplusId: 22, initialAmount: 7_000_000 },
    ] as any);

    const created = await saveCustomerSurpluses({
      customerId: "KH01",
      items: [
        {
          amount: 3_000_000,
          sourceType: "ORDER_DEPOSIT",
          requestId: 100,
          orderGroupCode: "990/12/26/D",
          paymentMethod: "bank_transfer",
          note: "Hoàn cọc đơn 990/12/26/D",
        },
        {
          amount: 7_000_000,
          sourceType: "PAYMENT_REVERSAL",
          paymentMethod: "MANUAL",
          note: "Hoàn tiền dư tự do",
        },
        {
          amount: 0.4,
          sourceType: "PAYMENT_REVERSAL",
        },
      ],
      transaction: mockTx,
    });

    expect(created).toHaveLength(2);
    expect(CustomerPayment.findOne).toHaveBeenCalledTimes(1);
    expect(CustomerSurplus.bulkCreate).toHaveBeenCalledWith(
      [
        expect.objectContaining({
          customerId: "KH01",
          sourceType: "ORDER_DEPOSIT",
          requestId: 100,
          orderGroupCode: "990/12/26/D",
          paymentMethod: "bank_transfer",
          initialAmount: 3_000_000,
          remainingAmount: 3_000_000,
          status: "available",
        }),
        expect.objectContaining({
          customerId: "KH01",
          sourceType: "PAYMENT_REVERSAL",
          requestId: null,
          orderGroupCode: null,
          paymentMethod: "MANUAL",
          initialAmount: 7_000_000,
          remainingAmount: 7_000_000,
          status: "available",
        }),
      ],
      { transaction: mockTx },
    );
    expect(payment.surplusBalance).toBe(11_000_000);
  });

  it("applyCustomerSurplusToOutbound trừ FIFO nhiều khoản dư, giữ requestId gốc và xử lý ngưỡng < 1đ", async () => {
    const payment = makePaymentRow(7_000_000.4);
    const s1 = makeSurplusRow({
      surplusId: 1,
      requestId: 101,
      initialAmount: 2_000_000,
      remainingAmount: 2_000_000,
    });
    const s2 = makeSurplusRow({
      surplusId: 2,
      requestId: null,
      sourceType: "DIRECT_PAYMENT",
      paymentMethod: "IMPORT",
      initialAmount: 5_000_000.4,
      remainingAmount: 5_000_000.4,
    });
    const outbound = makeOutboundRow({ remainingAmount: 7_000_000, paidAmount: 0 });

    jest.mocked(CustomerPayment.findOne).mockResolvedValueOnce(payment);
    jest.mocked(customerSurplusRepo.getAvailableByCustomer).mockResolvedValueOnce([s1, s2] as any);

    const used = await applyCustomerSurplusToOutbound({
      outbound,
      customerId: "KH01",
      transaction: mockTx,
    });

    expect(used).toBe(7_000_000);
    expect(s1.status).toBe("exhausted");
    expect(s1.remainingAmount).toBe(0);
    expect(s2.status).toBe("exhausted");
    expect(s2.remainingAmount).toBe(0);
    expect(s2.usedAmount).toBe(5_000_000.4);
    expect(PaymentAllocation.bulkCreate).toHaveBeenCalledWith(
      [
        expect.objectContaining({
          outboundId: 500,
          surplusId: 1,
          requestId: 101,
          amountAllocation: 2_000_000,
        }),
        expect.objectContaining({
          outboundId: 500,
          surplusId: 2,
          requestId: undefined,
          paymentMethod: "IMPORT",
          amountAllocation: 5_000_000,
        }),
      ],
      { transaction: mockTx },
    );
    expect(outbound.paidAmount).toBe(7_000_000);
    expect(outbound.remainingAmount).toBe(0);
    expect(outbound.status).toBe("paid");
    expect(payment.surplusBalance).toBe(0);
  });

  it("restoreSurplusAllocations hoàn trả đúng số dư về CustomerSurplus và CustomerPayment.surplusBalance", async () => {
    const payment = makePaymentRow(0);
    const s1 = makeSurplusRow({
      surplusId: 1,
      initialAmount: 5_000_000,
      usedAmount: 5_000_000,
      remainingAmount: 0,
      status: "exhausted",
    });

    jest.mocked(CustomerPayment.findOne).mockResolvedValueOnce(payment);
    jest.mocked(customerSurplusRepo.getSurplusByIds).mockResolvedValueOnce([s1] as any);

    await restoreSurplusAllocations({
      surplusAllocations: [{ surplusId: 1, amountAllocation: 3_000_000 }],
      customerId: "KH01",
      transaction: mockTx,
    });

    expect(s1.usedAmount).toBe(2_000_000);
    expect(s1.remainingAmount).toBe(3_000_000);
    expect(s1.status).toBe("available");
    expect(payment.surplusBalance).toBe(3_000_000);
  });

  it("Cách A: cọc đơn A chưa xong KHÔNG trừ cho đơn B; khi đơn A đã xong và còn dư sẽ tự trừ cho B", async () => {
    // Case 1: Đơn A (100/26/11/D) cọc 10tr nhưng chưa xuất đủ SL (đã xuất 0 / 100) -> PXK đơn B KHÔNG được lấy cọc A
    const payment1 = makePaymentRow(10_000_000);
    const depositA = makeSurplusRow({
      surplusId: 10,
      sourceType: "ORDER_DEPOSIT",
      requestId: 205,
      orderGroupCode: "100/26/11/D",
      initialAmount: 10_000_000,
      remainingAmount: 10_000_000,
    });
    const outboundB1 = makeOutboundRow({ outboundId: 601, remainingAmount: 8_000_000, paidAmount: 0 });

    jest.mocked(CustomerPayment.findOne).mockResolvedValueOnce(payment1);
    jest.mocked(customerSurplusRepo.getAvailableByCustomer).mockResolvedValueOnce([depositA] as any);
    jest.mocked(Order.findAll).mockResolvedValueOnce([
      { orderId: "100/26/11/D001", status: "planning", quantityCustomer: 100 },
    ] as any);
    jest.mocked(Inventory.findAll).mockResolvedValueOnce([
      { orderId: "100/26/11/D001", totalQtyOutbound: 0 },
    ] as any);

    const usedB1 = await applyCustomerSurplusToOutbound({
      outbound: outboundB1,
      customerId: "KH01",
      groupAmountMap: new Map([["200/26/11/D", 8_000_000]]),
      transaction: mockTx,
    });

    expect(usedB1).toBe(0);
    expect(PaymentAllocation.bulkCreate).not.toHaveBeenCalled();
    expect(depositA.remainingAmount).toBe(10_000_000);
    expect(payment1.surplusBalance).toBe(10_000_000);

    // Case 2: Xuất PXK gộp 6tr đơn A (hoàn tất 100/100 của A) + 5tr đơn B -> Lượt 1 trừ 6tr cho A, Lượt 2 thấy A đã xong -> bốc nốt 4tr dư cho B
    const payment2 = makePaymentRow(10_000_000);
    const depositA2 = makeSurplusRow({
      surplusId: 10,
      sourceType: "ORDER_DEPOSIT",
      requestId: 205,
      orderGroupCode: "100/26/11/D",
      initialAmount: 10_000_000,
      remainingAmount: 10_000_000,
    });
    const outboundMixed = makeOutboundRow({ outboundId: 602, remainingAmount: 11_000_000, paidAmount: 0 });

    jest.mocked(CustomerPayment.findOne).mockResolvedValueOnce(payment2);
    jest.mocked(customerSurplusRepo.getAvailableByCustomer).mockResolvedValueOnce([depositA2] as any);
    jest.mocked(Order.findAll).mockResolvedValueOnce([
      { orderId: "100/26/11/D001", status: "planning", quantityCustomer: 100 },
    ] as any);
    jest.mocked(Inventory.findAll).mockResolvedValueOnce([
      { orderId: "100/26/11/D001", totalQtyOutbound: 0 },
    ] as any);

    const usedMixed = await applyCustomerSurplusToOutbound({
      outbound: outboundMixed,
      customerId: "KH01",
      groupAmountMap: new Map([
        ["100/26/11/D", 6_000_000],
        ["200/26/11/D", 5_000_000],
      ]),
      pendingOutboundQtyByOrder: new Map([["100/26/11/D001", 100]]),
      transaction: mockTx,
    });

    expect(usedMixed).toBe(10_000_000);
    expect(depositA2.status).toBe("exhausted");
    expect(depositA2.remainingAmount).toBe(0);
    expect(outboundMixed.paidAmount).toBe(10_000_000);
    expect(outboundMixed.remainingAmount).toBe(1_000_000);
    expect(outboundMixed.status).toBe("partial");
    expect(payment2.surplusBalance).toBe(0);
  });

  it("revokeApprovedOrderDepositSurplus hoàn tác tiền dư khi hủy cọc chưa sử dụng và chặn khi đã dùng", async () => {
    const payment = makePaymentRow(10_000_000);
    jest.mocked(CustomerPayment.findOne).mockResolvedValueOnce(payment);
    jest.mocked(CustomerSurplus.findAll).mockResolvedValueOnce([
      { surplusId: 55, initialAmount: 10_000_000, usedAmount: 0, remainingAmount: 10_000_000, status: "available" },
    ] as any);
    jest.mocked(PaymentAllocation.count).mockResolvedValue(0);

    await revokeApprovedOrderDepositSurplus({ requestId: 205, customerId: "KH01", transaction: mockTx });

    expect(CustomerSurplus.destroy).toHaveBeenCalledWith({
      where: { surplusId: { [Op.in]: [55] } },
      transaction: mockTx,
    });
    expect(payment.surplusBalance).toBe(0);
  });
});

describe("debtDeductionService & debtManagementService surplus flows", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("DUYỆT DEBT_DEDUCTION: KH nợ 35tr nhưng nhập cấn trừ 40tr -> phân bổ 35tr và lưu 5tr tiền dư", async () => {
    const reqObj: any = {
      requestId: 101,
      requestType: "DEBT_DEDUCTION",
      customerId: "KH01",
      userId: 5,
      amountRequested: 40_000_000,
      paymentMethod: "bank_transfer",
      status: "pending",
      note: "KH chuyển dư 5tr",
      Customer: { customerName: "Công ty A" },
      save: jest.fn(),
    };
    jest.mocked(debtDeductionRepository.getDebtDeductionById).mockResolvedValueOnce(reqObj);
    jest.mocked(debtRepository.findOutboundUnpaid).mockResolvedValueOnce([
      { outboundId: 1, customerId: "KH01", paidAmount: 0, remainingAmount: 20_000_000 },
      { outboundId: 2, customerId: "KH01", paidAmount: 0, remainingAmount: 15_000_000 },
    ] as any);

    const payment = makePaymentRow(0);
    jest.mocked(CustomerPayment.findOrCreate).mockResolvedValueOnce([payment, false] as any);
    jest.mocked(CustomerPayment.findOne).mockResolvedValueOnce(payment);
    jest
      .mocked(CustomerSurplus.create)
      .mockResolvedValueOnce({ surplusId: 10, initialAmount: 5_000_000 } as any);

    const res: any = await debtDeductionService.updateRequestStatus({
      currentUser: {
        userId: 1,
        role: "manager",
        fullName: "Kế toán trưởng",
        department: "Accountant",
      },
      requestId: 101,
      newStatus: "approved",
    });

    expect(res.allocatedTotal).toBe(35_000_000);
    expect(res.excessAmount).toBe(5_000_000);
    expect(debtRepository.bulkUpdateOutboundStatus).toHaveBeenCalledWith(
      expect.arrayContaining([
        expect.objectContaining({ outboundId: 1, remainingAmount: 0, status: "paid" }),
        expect.objectContaining({ outboundId: 2, remainingAmount: 0, status: "paid" }),
      ]),
      mockTx,
    );
    expect(CustomerSurplus.create).toHaveBeenCalledWith(
      expect.objectContaining({
        customerId: "KH01",
        sourceType: "DEBT_DEDUCTION",
        requestId: 101,
        initialAmount: 5_000_000,
      }),
      { transaction: mockTx },
    );
    expect(payment.surplusBalance).toBe(5_000_000);
    expect(reqObj.status).toBe("approved");
  });

  it("DUYỆT DEBT_DEDUCTION: KH nợ 0đ vẫn cho duyệt và lưu toàn bộ 10tr vào CustomerSurplus", async () => {
    const reqObj: any = {
      requestId: 102,
      requestType: "DEBT_DEDUCTION",
      customerId: "KH01",
      userId: 5,
      amountRequested: 10_000_000,
      paymentMethod: "cash",
      status: "pending",
      save: jest.fn(),
    };
    jest.mocked(debtDeductionRepository.getDebtDeductionById).mockResolvedValueOnce(reqObj);
    jest.mocked(debtRepository.findOutboundUnpaid).mockResolvedValueOnce([]);

    const payment = makePaymentRow(0);
    jest.mocked(CustomerPayment.findOrCreate).mockResolvedValueOnce([payment, false] as any);
    jest.mocked(CustomerPayment.findOne).mockResolvedValueOnce(payment);
    jest
      .mocked(CustomerSurplus.create)
      .mockResolvedValueOnce({ surplusId: 11, initialAmount: 10_000_000 } as any);

    const res: any = await debtDeductionService.updateRequestStatus({
      currentUser: { userId: 1, role: "admin", fullName: "Admin" },
      requestId: 102,
      newStatus: "approved",
    });

    expect(res.allocatedTotal).toBe(0);
    expect(res.excessAmount).toBe(10_000_000);
    expect(debtRepository.bulkUpdateOutboundStatus).not.toHaveBeenCalled();
    expect(debtRepository.bulkCreatePaymentAllocation).not.toHaveBeenCalled();
    expect(payment.surplusBalance).toBe(10_000_000);
  });

  it("verifyUrgentOtp: duyệt khẩn cấp qua OTP khi vượt nợ cũng lưu phần dư vào CustomerSurplus", async () => {
    (redisCache as any).get.mockResolvedValueOnce("4567");
    const reqObj: any = {
      requestId: 103,
      requestType: "DEBT_DEDUCTION",
      customerId: "KH01",
      amountRequested: 12_000_000,
      paymentMethod: "MANUAL",
      status: "pending",
      save: jest.fn(),
    };
    jest.mocked(debtDeductionRepository.getDebtDeductionById).mockResolvedValueOnce(reqObj);
    jest.mocked(debtRepository.findOutboundUnpaid).mockResolvedValueOnce([
      { outboundId: 9, customerId: "KH01", paidAmount: 0, remainingAmount: 8_000_000 },
    ] as any);

    const payment = makePaymentRow(0);
    jest.mocked(CustomerPayment.findOrCreate).mockResolvedValueOnce([payment, false] as any);
    jest.mocked(CustomerPayment.findOne).mockResolvedValueOnce(payment);
    jest
      .mocked(CustomerSurplus.create)
      .mockResolvedValueOnce({ surplusId: 12, initialAmount: 4_000_000 } as any);

    const res: any = await debtDeductionService.verifyUrgentOtp({
      username: "Kế toán",
      requestId: 103,
      otp: 4567,
    });

    expect(res.allocatedTotal).toBe(8_000_000);
    expect(res.excessAmount).toBe(4_000_000);
    expect(payment.surplusBalance).toBe(4_000_000);
  });

  it("DUYỆT ORDER_DEPOSIT: đưa ngay toàn bộ tiền cọc vào CustomerSurplus & CustomerPayment.surplusBalance", async () => {
    const depReq: any = {
      requestId: 205,
      requestType: "ORDER_DEPOSIT",
      status: "pending",
      userId: 9,
      customerId: "KH01",
      orderGroupCode: "100/26/11/D",
      amountRequested: 10_000_000,
      paymentMethod: "bank_transfer",
      Customer: { customerName: "Công ty A" },
      save: jest.fn(),
    };
    const payment = makePaymentRow(0);
    jest.mocked(debtDeductionRepository.getDebtDeductionById).mockResolvedValueOnce(depReq);
    jest.mocked(Order.findAll).mockResolvedValueOnce([
      { orderId: "100/26/11/D001", status: "accept" },
    ] as any);
    jest.mocked(CustomerPayment.findOrCreate).mockResolvedValueOnce([payment, false] as any);
    jest.mocked(CustomerPayment.findOne).mockResolvedValueOnce(payment);
    jest
      .mocked(CustomerSurplus.create)
      .mockResolvedValueOnce({ surplusId: 55, initialAmount: 10_000_000 } as any);

    const res: any = await debtDeductionService.updateRequestStatus({
      currentUser: { userId: 1, role: "manager", fullName: "Kế toán", department: "Accountant" },
      requestId: 205,
      newStatus: "approved",
    });

    expect(depReq.status).toBe("approved");
    expect(CustomerSurplus.create).toHaveBeenCalledWith(
      expect.objectContaining({
        customerId: "KH01",
        sourceType: "ORDER_DEPOSIT",
        requestId: 205,
        orderGroupCode: "100/26/11/D",
        initialAmount: 10_000_000,
      }),
      { transaction: mockTx },
    );
    expect(payment.surplusBalance).toBe(10_000_000);
    expect(res.orderGroupCode).toBe("100/26/11/D");
  });

  it("cancelDepositRequest chặn hủy khi cọc đã bị trừ vào PXK và cho hủy hoàn tác khi chưa sử dụng", async () => {
    jest.mocked(debtDeductionRepository.getDebtDeductionById).mockResolvedValueOnce({
      requestId: 205,
      requestType: "ORDER_DEPOSIT",
      customerId: "KH01",
      status: "approved",
      userId: 9,
    } as any);
    jest.mocked(CustomerPayment.findOne).mockResolvedValueOnce(makePaymentRow(10_000_000));
    jest.mocked(CustomerSurplus.findAll).mockResolvedValueOnce([
      { surplusId: 55, initialAmount: 10_000_000, usedAmount: 4_000_000, remainingAmount: 6_000_000, status: "available" },
    ] as any);
    jest.mocked(PaymentAllocation.count).mockResolvedValueOnce(1).mockResolvedValueOnce(1);

    await expect(
      debtDeductionService.cancelDepositRequest({
        currentUser: { userId: 1, role: "admin", fullName: "Admin" },
        requestId: 205,
      }),
    ).rejects.toMatchObject({ errorCode: "DEPOSIT_ALREADY_ALLOCATED" });

    // Chưa dùng -> cho phép hủy và hoàn tác surplusBalance
    const depReq2: any = {
      requestId: 206,
      requestType: "ORDER_DEPOSIT",
      customerId: "KH01",
      status: "approved",
      userId: 9,
      save: jest.fn(),
    };
    const payment2 = makePaymentRow(10_000_000);
    jest.mocked(debtDeductionRepository.getDebtDeductionById).mockResolvedValueOnce(depReq2);
    jest.mocked(CustomerPayment.findOne).mockResolvedValueOnce(payment2);
    jest.mocked(CustomerSurplus.findAll).mockResolvedValueOnce([
      { surplusId: 56, initialAmount: 10_000_000, usedAmount: 0, remainingAmount: 10_000_000, status: "available" },
    ] as any);
    jest.mocked(PaymentAllocation.count).mockResolvedValue(0);

    const cancelRes = await debtDeductionService.cancelDepositRequest({
      currentUser: { userId: 1, role: "admin", fullName: "Admin" },
      requestId: 206,
      reason: "Khách hủy cọc",
    });

    expect(depReq2.status).toBe("cancelled");
    expect(payment2.surplusBalance).toBe(0);
    expect(cancelRes.message).toContain("#206");
  });

  it("debtManagementService: paymentDebtByCustomerId, importAmountPaymentFromExcel & getCustomerSurpluses", async () => {
    jest.mocked(debtRepository.findOutboundUnpaid).mockResolvedValueOnce([
      { outboundId: 1, customerId: "KH01", paidAmount: 0, remainingAmount: 3_000_000 },
    ] as any);
    const p1 = makePaymentRow(0);
    jest.mocked(CustomerPayment.findOrCreate).mockResolvedValueOnce([p1, false] as any);
    jest.mocked(CustomerPayment.findOne).mockResolvedValueOnce(p1);
    jest
      .mocked(CustomerSurplus.create)
      .mockResolvedValueOnce({ surplusId: 70, initialAmount: 2_000_000 } as any);

    const payRes = await debtManagementService.paymentDebtByCustomerId({
      customerId: "KH01",
      amount: 5_000_000,
      paymentMethod: "MANUAL",
    });
    expect(payRes.allocatedTotal).toBe(3_000_000);
    expect(payRes.excessAmount).toBe(2_000_000);
    expect(CustomerSurplus.create).toHaveBeenCalledWith(
      expect.objectContaining({ sourceType: "DIRECT_PAYMENT", initialAmount: 2_000_000 }),
      { transaction: mockTx },
    );

    const wb = xlsx.utils.book_new();
    xlsx.utils.book_append_sheet(
      wb,
      xlsx.utils.json_to_sheet([{ "Mã Khách Hàng": "KH02", "Số tiền thu": 4_500_000 }]),
      "Sheet1",
    );
    const buf = xlsx.write(wb, { type: "buffer", bookType: "xlsx" });

    jest.mocked(debtRepository.findOutboundUnpaid).mockResolvedValueOnce([
      { outboundId: 2, customerId: "KH02", paidAmount: 0, remainingAmount: 3_000_000 },
    ] as any);
    const p2 = makePaymentRow(0);
    jest.mocked(CustomerPayment.findOrCreate).mockResolvedValueOnce([p2, false] as any);
    jest.mocked(CustomerPayment.findOne).mockResolvedValueOnce(p2);
    jest
      .mocked(CustomerSurplus.create)
      .mockResolvedValueOnce({ surplusId: 71, initialAmount: 1_500_000 } as any);

    const impRes: any = await debtManagementService.importAmountPaymentFromExcel(buf);
    expect(impRes.totalAllocatedAmount).toBe(3_000_000);
    expect(impRes.totalSurplusSaved).toBe(1_500_000);

    jest
      .mocked(customerSurplusRepo.buldSurplusOptions)
      .mockReturnValueOnce({ where: { customerId: "KH01" } } as any);
    jest.mocked(CustomerSurplus.findAndCountAll).mockResolvedValueOnce({
      rows: [{ surplusId: 70 }],
      count: 1,
    } as any);

    const listRes = await debtManagementService.getCustomerSurpluses({
      page: 1,
      pageSize: 20,
      customerId: "KH01",
    });
    expect(listRes.totalRecords).toBe(1);
    expect(listRes.data).toHaveLength(1);

    // Không truyền page/pageSize -> dùng findAll trả toàn bộ
    jest
      .mocked(customerSurplusRepo.buldSurplusOptions)
      .mockReturnValueOnce({ where: { status: "available" } } as any);
    jest.mocked(CustomerSurplus.findAll).mockResolvedValueOnce([{ surplusId: 70 }, { surplusId: 71 }] as any);
    const allRes = await debtManagementService.getCustomerSurpluses({ status: "available" });
    expect(allRes.totalRecords).toBe(2);
    expect(allRes.data).toHaveLength(2);
  });
});

describe("Surplus-funded Order Deposit (>= 30%)", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.mocked(DebtDeductionRequest.sum).mockResolvedValue(0 as any);
  });

  it("getAvailableSurplusSummaryForDeposit loại trừ cọc đơn đang chạy, gộp cọc đơn đã xong và trừ phiếu cọc tiền dư đang pending", async () => {
    const freeDebt = makeSurplusRow({
      surplusId: 1,
      sourceType: "DEBT_DEDUCTION",
      remainingAmount: 40_000_000,
    });
    const activeOrderDeposit = makeSurplusRow({
      surplusId: 2,
      sourceType: "ORDER_DEPOSIT",
      orderGroupCode: "100/26/12/D",
      remainingAmount: 60_000_000,
    });
    const finishedOrderDeposit = makeSurplusRow({
      surplusId: 3,
      sourceType: "ORDER_DEPOSIT",
      orderGroupCode: "099/26/12/D",
      remainingAmount: 5_000_000,
    });

    jest
      .mocked(customerSurplusRepo.getAvailableByCustomer)
      .mockResolvedValueOnce([freeDebt, activeOrderDeposit, finishedOrderDeposit] as any);
    jest.mocked(Order.findAll).mockResolvedValueOnce([
      { orderId: "100/26/12/D001", status: "accept", quantityCustomer: 100 },
      { orderId: "099/26/12/D001", status: "completed", quantityCustomer: 50 },
    ] as any);
    jest
      .mocked(Inventory.findAll)
      .mockResolvedValueOnce([{ orderId: "100/26/12/D001", totalQtyOutbound: 20 }] as any);
    jest.mocked(DebtDeductionRequest.sum).mockResolvedValueOnce(10_000_000 as any);

    const summary = await getAvailableSurplusSummaryForDeposit({
      customerId: "KH01",
      excludeRequestId: 999,
    });

    expect(summary).toEqual({
      customerId: "KH01",
      totalSurplusBalance: 105_000_000,
      lockedDepositBalance: 60_000_000,
      freeSurplusBalance: 45_000_000,
      pendingSurplusDeposit: 10_000_000,
      usableSurplusForDeposit: 35_000_000,
    });
    expect(DebtDeductionRequest.sum).toHaveBeenCalledWith("amountRequested", {
      where: {
        customerId: "KH01",
        requestType: "ORDER_DEPOSIT",
        paymentMethod: "surplus",
        status: "pending",
        requestId: { [Op.ne]: 999 },
      },
      transaction: undefined,
    });
  });

  it("createRequest chặn paymentMethod='surplus' cho DEBT_DEDUCTION và kiểm tra chặt ngưỡng 30% / tiền dư khả dụng / tổng đơn", async () => {
    const saleUser = { userId: 10, fullName: "Sale A", department: "Sale" };

    // 1. Sai loại yêu cầu
    await expect(
      debtDeductionService.createRequest({
        currentUser: saleUser,
        customerId: "KH01",
        amountRequested: 30_000_000,
        paymentMethod: "surplus",
        requestType: "DEBT_DEDUCTION",
      }),
    ).rejects.toMatchObject({ errorCode: "INVALID_PAYMENT_METHOD" });

    // Setup chung cho các case ORDER_DEPOSIT (đơn B = 150tr -> 30% = 45tr; có 60tr khóa cọc đơn A + 40tr dư tự do)
    const setupCustomerAndOrder = (groupTotal: number, freeAmount: number, lockedAmount = 60_000_000) => {
      jest.mocked(Customer.findByPk).mockResolvedValueOnce({
        customerId: "KH01",
        customerName: "Công ty A",
      } as any);
      jest
        .mocked(Order.findAll)
        .mockResolvedValueOnce([
          { orderId: "200/26/12/D001", customerId: "KH01", status: "pending" },
        ] as any);
      if (lockedAmount > 0) {
        jest
          .mocked(Order.findAll)
          .mockResolvedValueOnce([
            { orderId: "100/26/12/D001", status: "accept", quantityCustomer: 100 },
          ] as any);
        jest
          .mocked(Inventory.findAll)
          .mockResolvedValueOnce([{ orderId: "100/26/12/D001", totalQtyOutbound: 0 }] as any);
      }
      jest.mocked(debtRepository.getGroupTotalByOrderGroup).mockResolvedValueOnce({
        totalPriceVAT: groupTotal,
        itemCount: 1,
      });
      const surpluses: any[] = [];
      if (freeAmount > 0) {
        surpluses.push(
          makeSurplusRow({ surplusId: 1, sourceType: "DEBT_DEDUCTION", remainingAmount: freeAmount }),
        );
      }
      if (lockedAmount > 0) {
        surpluses.push(
          makeSurplusRow({
            surplusId: 2,
            sourceType: "ORDER_DEPOSIT",
            orderGroupCode: "100/26/12/D",
            remainingAmount: lockedAmount,
          }),
        );
      }
      jest.mocked(customerSurplusRepo.getAvailableByCustomer).mockResolvedValueOnce(surpluses);
      jest.mocked(DebtDeductionRequest.sum).mockResolvedValueOnce(0 as any);
    };

    // 2. Tiền dư khả dụng (40tr) < 30% đơn 150tr (45tr) -> chặn dù tổng surplusBalance = 100tr
    setupCustomerAndOrder(150_000_000, 40_000_000, 60_000_000);
    await expect(
      debtDeductionService.createRequest({
        currentUser: saleUser,
        customerId: "KH01",
        amountRequested: 40_000_000,
        paymentMethod: "surplus",
        requestType: "ORDER_DEPOSIT",
        orderGroupCode: "200/26/12/D",
      }),
    ).rejects.toMatchObject({ errorCode: "INSUFFICIENT_SURPLUS_FOR_DEPOSIT" });

    // 3. Đủ dư (40tr >= 30tr của đơn 100tr), nhưng Sale nhập < 30% (20tr) -> chặn
    setupCustomerAndOrder(100_000_000, 40_000_000, 60_000_000);
    await expect(
      debtDeductionService.createRequest({
        currentUser: saleUser,
        customerId: "KH01",
        amountRequested: 20_000_000,
        paymentMethod: "surplus",
        requestType: "ORDER_DEPOSIT",
        orderGroupCode: "200/26/12/D",
      }),
    ).rejects.toMatchObject({ errorCode: "SURPLUS_DEPOSIT_BELOW_MINIMUM" });

    // 4. Nhập vượt tiền dư khả dụng (50tr > 40tr) -> chặn
    setupCustomerAndOrder(100_000_000, 40_000_000, 60_000_000);
    await expect(
      debtDeductionService.createRequest({
        currentUser: saleUser,
        customerId: "KH01",
        amountRequested: 50_000_000,
        paymentMethod: "surplus",
        requestType: "ORDER_DEPOSIT",
        orderGroupCode: "200/26/12/D",
      }),
    ).rejects.toMatchObject({ errorCode: "INSUFFICIENT_SURPLUS" });

    // 5. Nhập vượt tổng giá trị đơn hàng (120tr > 100tr dù dư 150tr) -> chặn
    setupCustomerAndOrder(100_000_000, 150_000_000, 0);
    await expect(
      debtDeductionService.createRequest({
        currentUser: saleUser,
        customerId: "KH01",
        amountRequested: 120_000_000,
        paymentMethod: "surplus",
        requestType: "ORDER_DEPOSIT",
        orderGroupCode: "200/26/12/D",
      }),
    ).rejects.toMatchObject({ errorCode: "DEPOSIT_EXCEEDS_ORDER_TOTAL" });

    // 6. Hợp lệ (35tr nằm trong [30tr, 40tr] của đơn 100tr) -> tạo thành công
    setupCustomerAndOrder(100_000_000, 40_000_000, 60_000_000);
    jest.mocked(DebtDeductionRequest.create).mockResolvedValueOnce({
      requestId: 301,
      requestType: "ORDER_DEPOSIT",
      paymentMethod: "surplus",
      orderGroupCode: "200/26/12/D",
      amountRequested: 35_000_000,
      status: "pending",
    } as any);

    const created = await debtDeductionService.createRequest({
      currentUser: saleUser,
      customerId: "KH01",
      amountRequested: 35_000_000,
      paymentMethod: "surplus",
      requestType: "ORDER_DEPOSIT",
      orderGroupCode: "200/26/12/D",
    });
    expect(created.data).toMatchObject({
      requestId: 301,
      paymentMethod: "surplus",
      amountRequested: 35_000_000,
    });
  });

  it("DUYỆT ORDER_DEPOSIT bằng tiền dư: trừ FIFO tiền dư tự do, tạo ORDER_DEPOSIT cho đơn chỉ định và giữ nguyên surplusBalance", async () => {
    const depReq: any = {
      requestId: 401,
      requestType: "ORDER_DEPOSIT",
      status: "pending",
      userId: 9,
      customerId: "KH01",
      orderGroupCode: "200/26/12/D",
      amountRequested: 35_000_000,
      paymentMethod: "surplus",
      note: "Cọc từ tiền dư",
      Customer: { customerName: "Công ty A" },
      save: jest.fn(),
    };
    const payment = makePaymentRow(100_000_000);
    const free1 = makeSurplusRow({
      surplusId: 10,
      sourceType: "DEBT_DEDUCTION",
      initialAmount: 20_000_000,
      usedAmount: 0,
      remainingAmount: 20_000_000,
    });
    const free2 = makeSurplusRow({
      surplusId: 11,
      sourceType: "DIRECT_PAYMENT",
      initialAmount: 20_000_000,
      usedAmount: 0,
      remainingAmount: 20_000_000,
    });
    const lockedOther = makeSurplusRow({
      surplusId: 12,
      sourceType: "ORDER_DEPOSIT",
      orderGroupCode: "100/26/12/D",
      initialAmount: 60_000_000,
      usedAmount: 0,
      remainingAmount: 60_000_000,
    });

    jest.mocked(debtDeductionRepository.getDebtDeductionById).mockResolvedValueOnce(depReq);
    jest
      .mocked(Order.findAll)
      .mockResolvedValueOnce([{ orderId: "200/26/12/D001", status: "pending" }] as any)
      .mockResolvedValueOnce([{ orderId: "100/26/12/D001", status: "accept", quantityCustomer: 100 }] as any);
    jest
      .mocked(Inventory.findAll)
      .mockResolvedValueOnce([{ orderId: "100/26/12/D001", totalQtyOutbound: 10 }] as any);
    jest.mocked(debtRepository.getGroupTotalByOrderGroup).mockResolvedValueOnce({
      totalPriceVAT: 100_000_000,
      itemCount: 1,
    });
    jest.mocked(CustomerPayment.findOne).mockResolvedValueOnce(payment);
    jest
      .mocked(customerSurplusRepo.getAvailableByCustomer)
      .mockResolvedValueOnce([free1, free2, lockedOther] as any);
    jest.mocked(CustomerSurplus.create).mockResolvedValueOnce({
      surplusId: 99,
      sourceType: "ORDER_DEPOSIT",
      orderGroupCode: "200/26/12/D",
      paymentMethod: "surplus",
      initialAmount: 35_000_000,
      remainingAmount: 35_000_000,
    } as any);

    const res: any = await debtDeductionService.updateRequestStatus({
      currentUser: { userId: 1, role: "manager", fullName: "Kế toán", department: "Accountant" },
      requestId: 401,
      newStatus: "approved",
    });

    expect(depReq.status).toBe("approved");
    expect(free1.usedAmount).toBe(20_000_000);
    expect(free1.remainingAmount).toBe(0);
    expect(free1.status).toBe("exhausted");
    expect(free2.usedAmount).toBe(15_000_000);
    expect(free2.remainingAmount).toBe(5_000_000);
    expect(free2.status).toBe("available");
    // Cọc của đơn khác (100/26/12/D) tuyệt đối không bị đụng vào và update gom thành 1 batch query
    expect(lockedOther.remainingAmount).toBe(60_000_000);
    expect(CustomerSurplus.bulkCreate).toHaveBeenCalledTimes(1);
    expect(CustomerSurplus.bulkCreate).toHaveBeenCalledWith(
      [
        expect.objectContaining({
          surplusId: 10,
          usedAmount: 20_000_000,
          remainingAmount: 0,
          status: "exhausted",
        }),
        expect.objectContaining({
          surplusId: 11,
          usedAmount: 15_000_000,
          remainingAmount: 5_000_000,
          status: "available",
        }),
      ],
      {
        updateOnDuplicate: ["usedAmount", "remainingAmount", "status"],
        transaction: mockTx,
      },
    );

    expect(CustomerSurplus.create).toHaveBeenCalledWith(
      expect.objectContaining({
        customerId: "KH01",
        sourceType: "ORDER_DEPOSIT",
        requestId: 401,
        orderGroupCode: "200/26/12/D",
        paymentMethod: "surplus",
        initialAmount: 35_000_000,
        remainingAmount: 35_000_000,
      }),
      { transaction: mockTx },
    );
    // Tổng surplusBalance không bị cộng đôi cũng không bị trừ mất
    expect(payment.surplusBalance).toBe(100_000_000);
    expect(res.orderGroupCode).toBe("200/26/12/D");
  });

  it("cancelDepositRequest với phiếu cọc từ tiền dư đã duyệt (chưa xuất PXK): hoàn về tiền dư tự do và giữ nguyên surplusBalance", async () => {
    const depReq: any = {
      requestId: 402,
      requestType: "ORDER_DEPOSIT",
      customerId: "KH01",
      orderGroupCode: "200/26/12/D",
      paymentMethod: "surplus",
      status: "approved",
      userId: 9,
      save: jest.fn(),
    };
    const payment = makePaymentRow(100_000_000);
    const surplusDepositRow = makeSurplusRow({
      surplusId: 99,
      sourceType: "ORDER_DEPOSIT",
      orderGroupCode: "200/26/12/D",
      requestId: 402,
      paymentMethod: "surplus",
      initialAmount: 35_000_000,
      usedAmount: 0,
      remainingAmount: 35_000_000,
      status: "available",
    });

    jest.mocked(debtDeductionRepository.getDebtDeductionById).mockResolvedValueOnce(depReq);
    jest.mocked(CustomerPayment.findOne).mockResolvedValueOnce(payment);
    jest.mocked(CustomerSurplus.findAll).mockResolvedValueOnce([surplusDepositRow] as any);
    jest.mocked(PaymentAllocation.count).mockResolvedValue(0);

    await debtDeductionService.cancelDepositRequest({
      currentUser: { userId: 1, role: "admin", fullName: "Admin" },
      requestId: 402,
      reason: "Khách hủy đơn",
    });

    expect(depReq.status).toBe("cancelled");
    expect(CustomerSurplus.destroy).not.toHaveBeenCalled();
    expect(CustomerSurplus.update).toHaveBeenCalledTimes(1);
    expect(CustomerSurplus.update).toHaveBeenCalledWith(
      expect.objectContaining({
        sourceType: "DEBT_DEDUCTION",
        orderGroupCode: null,
        requestId: null,
        paymentMethod: "MANUAL",
      }),
      {
        where: { surplusId: { [Op.in]: [99] } },
        transaction: mockTx,
      },
    );
    expect(payment.surplusBalance).toBe(100_000_000);
  });

  it("convertFreeSurplusToOrderDeposit chặn nếu tại thời điểm duyệt tiền dư tự do không còn đủ", async () => {
    const payment = makePaymentRow(15_000_000);
    const free1 = makeSurplusRow({
      surplusId: 20,
      sourceType: "DEBT_DEDUCTION",
      remainingAmount: 15_000_000,
    });
    jest.mocked(CustomerPayment.findOne).mockResolvedValueOnce(payment);
    jest.mocked(customerSurplusRepo.getAvailableByCustomer).mockResolvedValueOnce([free1] as any);

    await expect(
      convertFreeSurplusToOrderDeposit({
        customerId: "KH01",
        amount: 30_000_000,
        requestId: 403,
        orderGroupCode: "200/26/12/D",
        minRequiredAmount: 30_000_000,
        transaction: mockTx,
      }),
    ).rejects.toMatchObject({ errorCode: "INSUFFICIENT_SURPLUS_FOR_DEPOSIT" });
  });
});

describe("debtManagementService.paymentDebtByCustomerId with paymentMethod='surplus'", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.mocked(DebtDeductionRequest.sum).mockResolvedValue(0 as any);
  });

  it("chỉ định PXK + bỏ trống amount -> tự động bốc đủ nợ PXK từ tiền dư tự do (gồm cọc đơn đã xong), bỏ qua cọc đơn đang chạy", async () => {
    jest.mocked(debtRepository.findOutboundUnpaid).mockResolvedValueOnce([
      {
        outboundId: 6159,
        outboundSlipCode: "XKBH26120530",
        customerId: "KH01",
        paidAmount: 22_442_400,
        remainingAmount: 18_376_011,
      },
      {
        outboundId: 6160,
        outboundSlipCode: "XKBH26120531",
        customerId: "KH01",
        paidAmount: 0,
        remainingAmount: 10_000_000,
      },
    ] as any);

    const payment = makePaymentRow(150_000_000);
    const activeDeposit = makeSurplusRow({
      surplusId: 20,
      sourceType: "ORDER_DEPOSIT",
      orderGroupCode: "200/12/26/D",
      requestId: 160,
      initialAmount: 50_000_000,
      remainingAmount: 50_000_000,
    });
    const finishedDeposit = makeSurplusRow({
      surplusId: 21,
      sourceType: "ORDER_DEPOSIT",
      orderGroupCode: "118/12/26/D",
      requestId: 169,
      initialAmount: 100_000_000,
      usedAmount: 0,
      remainingAmount: 100_000_000,
    });

    jest.mocked(CustomerPayment.findOne).mockResolvedValueOnce(payment);
    jest
      .mocked(customerSurplusRepo.getAvailableByCustomer)
      .mockResolvedValueOnce([activeDeposit, finishedDeposit] as any);
    jest.mocked(Order.findAll).mockResolvedValueOnce([
      { orderId: "200/12/26/D001", status: "accept", quantityCustomer: 1000 },
      { orderId: "118/12/26/D001", status: "completed", quantityCustomer: 5000 },
    ] as any);
    jest
      .mocked(Inventory.findAll)
      .mockResolvedValueOnce([{ orderId: "200/12/26/D001", totalQtyOutbound: 0 }] as any);

    const res: any = await debtManagementService.paymentDebtByCustomerId({
      customerId: "KH01",
      paymentMethod: "surplus",
      outboundSlipCodes: ["xkbh26120530"],
    });

    expect(res.allocatedTotal).toBe(18_376_011);
    expect(res.excessAmount).toBe(0);
    expect(res.remainingFreeSurplus).toBe(81_623_989);
    expect(activeDeposit.remainingAmount).toBe(50_000_000);
    expect(finishedDeposit.usedAmount).toBe(18_376_011);
    expect(finishedDeposit.remainingAmount).toBe(81_623_989);
    expect(finishedDeposit.status).toBe("available");
    expect(payment.surplusBalance).toBe(131_623_989);
    expect(CustomerSurplus.create).not.toHaveBeenCalled();
    expect(CustomerSurplus.bulkCreate).toHaveBeenCalledWith(
      [
        expect.objectContaining({
          surplusId: 21,
          usedAmount: 18_376_011,
          remainingAmount: 81_623_989,
          status: "available",
        }),
      ],
      {
        updateOnDuplicate: ["usedAmount", "remainingAmount", "status"],
        transaction: mockTx,
      },
    );
    expect(debtRepository.bulkUpdateOutboundStatus).toHaveBeenCalledWith(
      [
        expect.objectContaining({
          outboundId: 6159,
          paidAmount: 40_818_411,
          remainingAmount: 0,
          status: "paid",
        }),
      ],
      mockTx,
    );
    expect(debtRepository.bulkCreatePaymentAllocation).toHaveBeenCalledWith(
      [
        expect.objectContaining({
          outboundId: 6159,
          surplusId: 21,
          requestId: 169,
          customerId: "KH01",
          amountAllocation: 18_376_011,
          paymentMethod: "surplus",
        }),
      ],
      mockTx,
    );
  });

  it("chỉ định PXK + nhập amount lớn hơn nợ PXK -> chỉ bốc đúng bằng nợ PXK đó, không tràn sang PXK khác", async () => {
    jest.mocked(debtRepository.findOutboundUnpaid).mockResolvedValueOnce([
      {
        outboundId: 1,
        outboundSlipCode: "XKBH26120001",
        customerId: "KH01",
        paidAmount: 0,
        remainingAmount: 5_000_000,
      },
      {
        outboundId: 2,
        outboundSlipCode: "XKBH26120002",
        customerId: "KH01",
        paidAmount: 0,
        remainingAmount: 7_000_000,
      },
    ] as any);

    const payment = makePaymentRow(20_000_000);
    const freeSurplus = makeSurplusRow({
      surplusId: 30,
      sourceType: "DEBT_DEDUCTION",
      requestId: 301,
      initialAmount: 20_000_000,
      remainingAmount: 20_000_000,
    });
    jest.mocked(CustomerPayment.findOne).mockResolvedValueOnce(payment);
    jest
      .mocked(customerSurplusRepo.getAvailableByCustomer)
      .mockResolvedValueOnce([freeSurplus] as any);

    const res: any = await debtManagementService.paymentDebtByCustomerId({
      customerId: "KH01",
      amount: 15_000_000,
      paymentMethod: "surplus",
      outboundSlipCodes: ["XKBH26120001"],
    });

    expect(res.allocatedTotal).toBe(5_000_000);
    expect(res.remainingFreeSurplus).toBe(15_000_000);
    expect(payment.surplusBalance).toBe(15_000_000);
    expect(debtRepository.bulkUpdateOutboundStatus).toHaveBeenCalledWith(
      [expect.objectContaining({ outboundId: 1, remainingAmount: 0, status: "paid" })],
      mockTx,
    );
  });

  it("không chỉ định PXK + nhập amount -> trừ FIFO qua nhiều khoản dư tự do và tối đa bằng tổng nợ", async () => {
    jest.mocked(debtRepository.findOutboundUnpaid).mockResolvedValueOnce([
      {
        outboundId: 10,
        outboundSlipCode: "XKBH26120010",
        customerId: "KH01",
        paidAmount: 0,
        remainingAmount: 4_000_000,
      },
      {
        outboundId: 11,
        outboundSlipCode: "XKBH26120011",
        customerId: "KH01",
        paidAmount: 0,
        remainingAmount: 6_000_000,
      },
    ] as any);

    const payment = makePaymentRow(12_000_000);
    const s1 = makeSurplusRow({
      surplusId: 40,
      sourceType: "DIRECT_PAYMENT",
      requestId: null,
      initialAmount: 3_000_000,
      remainingAmount: 3_000_000,
    });
    const s2 = makeSurplusRow({
      surplusId: 41,
      sourceType: "DEBT_DEDUCTION",
      requestId: 302,
      initialAmount: 9_000_000,
      remainingAmount: 9_000_000,
    });

    jest.mocked(CustomerPayment.findOne).mockResolvedValueOnce(payment);
    jest
      .mocked(customerSurplusRepo.getAvailableByCustomer)
      .mockResolvedValueOnce([s1, s2] as any);

    const res: any = await debtManagementService.paymentDebtByCustomerId({
      customerId: "KH01",
      amount: 12_000_000,
      paymentMethod: "surplus",
    });

    expect(res.allocatedTotal).toBe(10_000_000);
    expect(res.remainingFreeSurplus).toBe(2_000_000);
    expect(s1.status).toBe("exhausted");
    expect(s1.remainingAmount).toBe(0);
    expect(s2.status).toBe("available");
    expect(s2.remainingAmount).toBe(2_000_000);
    expect(payment.surplusBalance).toBe(2_000_000);
    expect(debtRepository.bulkCreatePaymentAllocation).toHaveBeenCalledWith(
      [
        expect.objectContaining({ outboundId: 10, surplusId: 40, amountAllocation: 3_000_000 }),
        expect.objectContaining({ outboundId: 10, surplusId: 41, amountAllocation: 1_000_000 }),
        expect.objectContaining({ outboundId: 11, surplusId: 41, amountAllocation: 6_000_000 }),
      ],
      mockTx,
    );
  });

  it("chặn khi tiền dư tự do khả dụng không đủ do đang khóa cọc hoặc đang có phiếu cọc surplus pending", async () => {
    jest.mocked(debtRepository.findOutboundUnpaid).mockResolvedValueOnce([
      {
        outboundId: 12,
        outboundSlipCode: "XKBH26120012",
        customerId: "KH01",
        paidAmount: 0,
        remainingAmount: 8_000_000,
      },
    ] as any);

    const payment = makePaymentRow(15_000_000);
    const free1 = makeSurplusRow({
      surplusId: 50,
      sourceType: "DEBT_DEDUCTION",
      initialAmount: 10_000_000,
      remainingAmount: 10_000_000,
    });
    const activeDep = makeSurplusRow({
      surplusId: 51,
      sourceType: "ORDER_DEPOSIT",
      orderGroupCode: "300/12/26/D",
      initialAmount: 5_000_000,
      remainingAmount: 5_000_000,
    });

    jest.mocked(CustomerPayment.findOne).mockResolvedValueOnce(payment);
    jest
      .mocked(customerSurplusRepo.getAvailableByCustomer)
      .mockResolvedValueOnce([free1, activeDep] as any);
    jest.mocked(Order.findAll).mockResolvedValueOnce([
      { orderId: "300/12/26/D001", status: "planning", quantityCustomer: 500 },
    ] as any);
    jest
      .mocked(Inventory.findAll)
      .mockResolvedValueOnce([{ orderId: "300/12/26/D001", totalQtyOutbound: 0 }] as any);
    // 4tr đang giữ chỗ cho phiếu cọc surplus pending -> usableFreeSurplus chỉ còn 6tr < 8tr
    jest.mocked(DebtDeductionRequest.sum).mockResolvedValueOnce(4_000_000 as any);

    await expect(
      debtManagementService.paymentDebtByCustomerId({
        customerId: "KH01",
        paymentMethod: "surplus",
        outboundSlipCodes: ["XKBH26120012"],
      }),
    ).rejects.toMatchObject({ errorCode: "INSUFFICIENT_SURPLUS" });

    expect(CustomerSurplus.bulkCreate).not.toHaveBeenCalled();
    expect(debtRepository.bulkUpdateOutboundStatus).not.toHaveBeenCalled();
  });
});
