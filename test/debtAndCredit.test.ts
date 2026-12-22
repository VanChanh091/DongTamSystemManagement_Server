import redisCache from "../assets/configs/connect/redis.connect";
import { Order } from "../models/order/order";
import { Customer } from "../models/customer/customer";
import { CustomerPayment } from "../models/customer/customerPayment";
import cloudinary from "../assets/configs/connect/cloudinary.connect";
import { CustomerCreditImage } from "../models/debt/customerCreditImage";
import { CustomerCreditRequest } from "../models/debt/customerCreditRequest";
import { PaymentAllocation } from "../models/warehouse/payment/paymentAllocation";
import { debtRepository } from "../repository/debt/debtRepository";
import { debtDeductionRepository } from "../repository/debt/debtDeductionRepository";
import { customerCreditRepository } from "../repository/debt/customerCreditRepository";
import { paymentAllocationRepository } from "../repository/debt/paymentAllocationRepository";
import {
  checkIsClosingDay,
  coreCustomerPayment,
  parseExcelRows,
  processDebtAggregation,
  round2,
} from "../utils/helper/core_debt_helper";
import { debtManagementService } from "../service/debt/debtManagementService";
import { debtDeductionService } from "../service/debt/debtDeductionService";
import { customerCreditService } from "../service/debt/customerCreditService";
import { paymentAllocationService } from "../service/debt/paymentAllocationService";
import { jest, describe, it, expect, beforeEach } from "@jest/globals";
import * as xlsx from "xlsx";
import { UniqueConstraintError } from "sequelize";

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
jest.mock("../service/customerService", () => ({
  customerService: { syncCustomerForMeili: jest.fn() },
}));

jest.mock("../models/user/user", () => ({ User: { findAll: jest.fn() } }));
jest.mock("../models/order/order", () => ({ Order: { findAll: jest.fn() } }));
jest.mock("../models/customer/customer", () => ({ Customer: { findByPk: jest.fn() } }));
jest.mock("../models/customer/customerPayment", () => ({
  CustomerPayment: { findOrCreate: jest.fn(), findOne: jest.fn() },
}));
jest.mock("../models/customer/customerSurplus", () => ({
  CustomerSurplus: {
    count: jest.fn(async () => 0),
    create: jest.fn(),
    findAll: jest.fn(async () => []),
    findAndCountAll: jest.fn(),
    destroy: jest.fn(),
  },
}));
jest.mock("../models/debt/debtDeductionRequest", () => ({
  DebtDeductionRequest: { create: jest.fn(), findAll: jest.fn() },
}));
jest.mock("../assets/configs/connect/cloudinary.connect", () => ({
  __esModule: true,
  default: {
    api: { delete_resources: jest.fn(async () => ({ deleted: {} })) },
    uploader: { destroy: jest.fn() },
  },
}));
jest.mock("../models/debt/customerCreditRequest", () => ({
  CustomerCreditRequest: { findOne: jest.fn(), findByPk: jest.fn(), create: jest.fn() },
}));
jest.mock("../models/debt/customerCreditImage", () => ({
  CustomerCreditImage: {
    bulkCreate: jest.fn(async (rows: any[]) => rows),
    findAll: jest.fn(async () => []),
    destroy: jest.fn(async () => 0),
  },
}));
jest.mock("../models/warehouse/outbound/outboundHistory", () => ({ OutboundHistory: {} }));
jest.mock("../models/warehouse/payment/paymentAllocation", () => ({
  PaymentAllocation: { create: jest.fn(), count: jest.fn() },
}));
jest.mock("../models/notification/notification", () => ({
  NotificationModel: { create: jest.fn() },
}));
jest.mock("../models/notification/userNotifications", () => ({
  UserNotifications: { create: jest.fn(), bulkCreate: jest.fn() },
}));

jest.mock("../repository/debt/debtRepository", () => ({
  debtRepository: {
    findOutboundUnpaid: jest.fn(),
    findOneCustomerPayment: jest.fn(),
    updateDueDateForOutbound: jest.fn(),
    findAllRawCustomerPayment: jest.fn(),
    bulkUpdateOutboundStatus: jest.fn(),
    bulkCreatePaymentAllocation: jest.fn(),
    findOutboundById: jest.fn(),
    getCustomersCurrentDebt: jest.fn(async () => new Map()),
    getGroupTotalsByOrderGroups: jest.fn(async () => new Map()),
  },
}));
jest.mock("../repository/debt/debtDeductionRepository", () => ({
  debtDeductionRepository: { getDebtDeductionRequests: jest.fn(), getDebtDeductionById: jest.fn() },
}));
jest.mock("../repository/debt/customerCreditRepository", () => ({
  customerCreditRepository: { getCreditRequests: jest.fn(), findCreditRequestById: jest.fn() },
}));
jest.mock("../repository/debt/paymentAllocationRepository", () => ({
  paymentAllocationRepository: {
    getOutboundAllocationHistory: jest.fn(),
    buildAllocationQuery: jest.fn(),
  },
}));
jest.mock("../repository/debt/customerSurplusRepository", () => ({
  customerSurplusRepo: {
    getAvailableByCustomer: jest.fn(async () => []),
    getSurplusByIds: jest.fn(async () => []),
    sumReleasedByRequestIds: jest.fn(async () => new Map()),
    getSurplusBalancesByCustomers: jest.fn(async () => new Map()),
    buldSurplusOptions: jest.fn(),
  },
}));
jest.mock("../repository/notificationRepository", () => ({
  notificationRepository: {
    findAdminReceivers: jest.fn(async () => []),
    findByDepartment: jest.fn(async () => []),
  },
}));
jest.mock("../repository/helper/crud.helper.repository", () => ({
  CrudHelper: { createData: jest.fn() },
}));

describe("core_debt_helper", () => {
  it("round2, checkIsClosingDay (ngày 31 tháng 4), processDebtAggregation & coreCustomerPayment FIFO", () => {
    expect(round2(1.005)).toBe(1.01);
    expect(
      checkIsClosingDay({
        paymentType: "monthly",
        closingDays: [31],
        targetDate: new Date("2026-04-30T12:00:00+07:00"),
      }),
    ).toBe(true);

    const { sortedCustomers, grandTotal } = processDebtAggregation(
      [
        {
          outboundId: 1,
          customerId: "KH1",
          remainingAmount: 1000,
          dueDate: "2026-06-13",
          Customer: { customerName: "A" },
        },
        {
          outboundId: 2,
          customerId: "KH1",
          remainingAmount: 2000,
          dueDate: "2026-05-11",
          Customer: { customerName: "A" },
        },
        {
          outboundId: 3,
          customerId: "KH1",
          remainingAmount: 3000,
          dueDate: "2026-01-01",
          Customer: { customerName: "A" },
        },
        {
          outboundId: 4,
          customerId: "KH2",
          remainingAmount: 500,
          dueDate: null,
          Customer: { customerName: "B" },
        },
      ],
      "2026-06-10",
    );
    expect(sortedCustomers[0].customerId).toBe("KH1");
    expect(grandTotal.aging.dueIn1_3).toBe(1000);
    expect(grandTotal.aging.overdue1_30).toBe(2000);
    expect(grandTotal.aging.overdueOver120).toBe(3000);
    expect(grandTotal.currentPeriodDebt).toBe(500);

    const map = new Map();
    const allocs: any[] = [];
    const excess = coreCustomerPayment({
      amount: 1500,
      paymentMethod: "MANUAL",
      customerOutbounds: [
        {
          outboundId: 1,
          outboundSlipCode: "XK1",
          customerId: "KH1",
          paidAmount: 0,
          remainingAmount: 1000,
        },
        {
          outboundId: 2,
          outboundSlipCode: "XK2",
          customerId: "KH1",
          paidAmount: 0,
          remainingAmount: 300,
        },
      ] as any[],
      updatedOutboundMap: map,
      allocationsToCreate: allocs,
    });
    expect(excess).toBe(200);
    expect(allocs).toHaveLength(2);
  });

  it("parseExcelRows ném 400 INVALID_EXCEL_ROW khi thiếu mã KH hoặc số tiền <= 0", () => {
    expect(() => parseExcelRows([{ "Mã Khách Hàng": "", "Số tiền thu": 100 }])).toThrow(
      expect.objectContaining({ errorCode: "INVALID_EXCEL_ROW" }),
    );
    expect(() => parseExcelRows([{ "Mã Khách Hàng": "KH1", "Số tiền thu": 0 }])).toThrow(
      expect.objectContaining({ errorCode: "INVALID_EXCEL_ROW" }),
    );
  });
});

describe("debtManagementService, debtDeductionService, customerCreditService & paymentAllocationService", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("debtManagementService: closeDebt (404), payment <= 0 (400), import Excel rỗng (400) & writeOffDebt", async () => {
    jest.mocked(debtRepository.findOneCustomerPayment).mockResolvedValueOnce(null);
    await expect(
      debtManagementService.closeDebtForSingleCustomer({
        customerId: "KH1",
        closingDate: new Date(),
      }),
    ).rejects.toMatchObject({
      errorCode: "DEBT_CONFIG_NOT_FOUND",
    });

    await expect(
      debtManagementService.paymentDebtByCustomerId({
        customerId: "KH1",
        amount: 0,
        paymentMethod: "MANUAL",
      }),
    ).rejects.toMatchObject({
      statusCode: 400,
    });

    const wb = xlsx.utils.book_new();
    xlsx.utils.book_append_sheet(wb, xlsx.utils.json_to_sheet([]), "Sheet1");
    await expect(
      debtManagementService.importAmountPaymentFromExcel(
        xlsx.write(wb, { type: "buffer", bookType: "xlsx" }),
      ),
    ).rejects.toMatchObject({
      errorCode: "EMPTY_FILE",
    });

    const ob = { outboundId: 10, customerId: "KH1", remainingAmount: 150000, update: jest.fn() };
    jest.mocked(debtRepository.findOutboundById).mockResolvedValueOnce(ob as any);
    expect((await debtManagementService.writeOffDebt("XK10")).writtenOffAmount).toBe(150000);
  });

  it("debtDeductionService: ORDER_CUSTOMER_MISMATCH, cancelDepositRequest (403/400) & OTP sai (400)", async () => {
    jest.mocked(Customer.findByPk).mockResolvedValueOnce({ customerId: "KH1" } as any);
    jest
      .mocked(Order.findAll)
      .mockResolvedValueOnce([
        { orderId: "100/26/12/D001", customerId: "KH2", status: "pending" },
      ] as any);
    await expect(
      debtDeductionService.createRequest({
        currentUser: { userId: 1, fullName: "A", department: "Sale" },
        customerId: "KH1",
        amountRequested: 500000,
        paymentMethod: "MANUAL",
        requestType: "ORDER_DEPOSIT",
        orderGroupCode: "100/26/12/D001",
      }),
    ).rejects.toMatchObject({ errorCode: "ORDER_CUSTOMER_MISMATCH" });

    jest
      .mocked(debtDeductionRepository.getDebtDeductionById)
      .mockResolvedValueOnce({
        requestId: 5,
        requestType: "ORDER_DEPOSIT",
        customerId: "KH1",
        status: "approved",
        userId: 9,
      } as any);
    jest.mocked(PaymentAllocation.count).mockResolvedValueOnce(1);
    await expect(
      debtDeductionService.cancelDepositRequest({
        currentUser: { userId: 1, role: "admin", fullName: "Admin" },
        requestId: 5,
      }),
    ).rejects.toMatchObject({ errorCode: "DEPOSIT_ALREADY_ALLOCATED" });

    (redisCache as any).get.mockResolvedValueOnce("1234");
    await expect(
      debtDeductionService.verifyUrgentOtp({ username: "acc", requestId: 10, otp: 9999 }),
    ).rejects.toMatchObject({ errorCode: "INVALID_OTP" });
  });

  it("customerCreditService & paymentAllocationService", async () => {
    jest
      .mocked(Customer.findByPk)
      .mockResolvedValueOnce({ customerId: "KH1", customerName: "KH A", payment: {} } as any);
    jest.mocked(CustomerCreditRequest.findOne).mockResolvedValueOnce(null);
    jest.mocked(CustomerCreditRequest.create).mockRejectedValueOnce(new UniqueConstraintError({}));
    await expect(
      customerCreditService.createCreditRequest({
        currentUser: { userId: 2, role: "user", fullName: "Sale", department: "Sale" },
        customerId: "KH1",
        debtLimit: 30_000_000,
        paymentType: "daily",
        paymentTermDays: 0,
        reason: "Mở",
      }),
    ).rejects.toMatchObject({ statusCode: 409, errorCode: "CREDIT_REQUEST_ALREADY_PENDING" });

    const reqObj: any = {
      requestId: 8,
      customerId: "KH1",
      userId: 2,
      status: "pending",
      proposedDebtLimit: 80_000_000,
      proposedPaymentType: "daily",
      proposedClosingDays: [],
      proposedPaymentTermDays: 0,
      Customer: { customerName: "KH A" },
      update: jest.fn(async (v: any) => Object.assign(reqObj, v)),
    };
    jest.mocked(customerCreditRepository.findCreditRequestById).mockResolvedValueOnce(reqObj);
    const esc = await customerCreditService.updateCreditRequestStatus({
      currentUser: { userId: 3, role: "manager", fullName: "QLKD", department: "Sale" },
      requestId: 8,
      newStatus: "approved",
    });
    expect(esc.message).toContain("chuyển tiếp");
    expect(reqObj.status).toBe("pending_admin");

    jest.mocked(customerCreditRepository.findCreditRequestById).mockResolvedValueOnce(reqObj);
    const payObj = { update: jest.fn() };
    jest.mocked(CustomerPayment.findOrCreate).mockResolvedValueOnce([payObj, false] as any);
    await customerCreditService.updateCreditRequestStatus({
      currentUser: { userId: 1, role: "admin", fullName: "Admin", department: "Admin" },
      requestId: 8,
      newStatus: "approved",
    });
    expect(payObj.update).toHaveBeenCalledWith(
      expect.objectContaining({ hasCredit: true }),
      expect.any(Object),
    );

    jest
      .mocked(paymentAllocationRepository.getOutboundAllocationHistory)
      .mockResolvedValueOnce(null as any);
    await expect(
      paymentAllocationService.getPaymentAlocationHistory({ outboundId: 99 }),
    ).rejects.toMatchObject({ errorCode: "OUTBOUND_NOT_FOUND" });

    jest.mocked(paymentAllocationRepository.getOutboundAllocationHistory).mockResolvedValueOnce([
      {
        allocationId: 1,
        surplusId: 1,
        amountAllocation: 9764928,
        paymentMethod: "bank_transfer",
        createdAt: new Date("2026-12-18T06:12:00.000Z"),
      },
    ] as any);
    const historyRes = await paymentAllocationService.getPaymentAlocationHistory({
      outboundId: 100,
    });
    expect(historyRes.data[0].createdAt).toBe("2026-12-18T13:12:00");
  });

  it("customerCreditService: hỗ trợ lưu nhiều ảnh khi tạo, cập nhật (thêm/xóa) và xóa request", async () => {
    jest
      .mocked(Customer.findByPk)
      .mockResolvedValueOnce({ customerId: "KH1", customerName: "KH A", payment: {} } as any);
    jest.mocked(CustomerCreditRequest.findOne).mockResolvedValueOnce(null);

    const createdReqObj: any = {
      requestId: 12,
      customerId: "KH1",
      userId: 2,
      setDataValue: jest.fn(),
    };
    jest.mocked(CustomerCreditRequest.create).mockResolvedValueOnce(createdReqObj);

    await customerCreditService.createCreditRequest({
      currentUser: { userId: 2, role: "user", fullName: "Sale", department: "Sale" },
      customerId: "KH1",
      debtLimit: 50_000_000,
      paymentType: "daily",
      paymentTermDays: 0,
      reason: "Kèm chứng từ",
      images: [
        { imageUrl: "https://res.cloudinary.com/demo/image/upload/v1/customer_credits/a.jpg", publicId: "customer_credits/a" },
        { imageUrl: "https://res.cloudinary.com/demo/image/upload/v1/customer_credits/b.jpg", publicId: "customer_credits/b" },
      ],
    });

    expect(CustomerCreditImage.bulkCreate).toHaveBeenCalledWith(
      [
        {
          requestId: 12,
          imageUrl: "https://res.cloudinary.com/demo/image/upload/v1/customer_credits/a.jpg",
          publicId: "customer_credits/a",
        },
        {
          requestId: 12,
          imageUrl: "https://res.cloudinary.com/demo/image/upload/v1/customer_credits/b.jpg",
          publicId: "customer_credits/b",
        },
      ],
      expect.any(Object),
    );

    await expect(
      customerCreditService.createCreditRequest({
        currentUser: { userId: 2, role: "user", fullName: "Sale", department: "Sale" },
        customerId: "KH1",
        debtLimit: 50_000_000,
        paymentType: "daily",
        paymentTermDays: 0,
        reason: "Lỗi ảnh",
        images: [{ imageUrl: "", publicId: "customer_credits/x" }],
      }),
    ).rejects.toMatchObject({ statusCode: 400, errorCode: "INVALID_IMAGES" });

    const editReqObj: any = {
      requestId: 12,
      customerId: "KH1",
      userId: 2,
      status: "pending",
      proposedDebtLimit: 50_000_000,
      proposedPaymentType: "daily",
      proposedClosingDays: [],
      proposedPaymentTermDays: 0,
      reason: "Cũ",
      Customer: { customerName: "KH A" },
      save: jest.fn(),
    };
    jest.mocked(customerCreditRepository.findCreditRequestById).mockResolvedValueOnce(editReqObj);
    jest
      .mocked(CustomerCreditImage.findAll)
      .mockResolvedValueOnce([{ imageId: 1, publicId: "customer_credits/a" }] as any);

    await customerCreditService.updateCreditRequest({
      currentUser: { userId: 2, role: "user", fullName: "Sale", department: "Sale" },
      requestId: 12,
      reason: "Cập nhật ảnh",
      deleteImageIds: [1],
      images: [
        { imageUrl: "https://res.cloudinary.com/demo/image/upload/v1/customer_credits/c.jpg", publicId: "customer_credits/c" },
      ],
    });

    expect(CustomerCreditImage.destroy).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { requestId: 12, imageId: expect.anything() },
      }),
    );
    expect(CustomerCreditImage.bulkCreate).toHaveBeenLastCalledWith(
      [
        {
          requestId: 12,
          imageUrl: "https://res.cloudinary.com/demo/image/upload/v1/customer_credits/c.jpg",
          publicId: "customer_credits/c",
        },
      ],
      expect.any(Object),
    );
    expect(cloudinary.api.delete_resources).toHaveBeenCalledWith(["customer_credits/a"]);

    const delReqObj: any = {
      requestId: 12,
      userId: 2,
      status: "pending",
      destroy: jest.fn(),
    };
    jest.mocked(customerCreditRepository.findCreditRequestById).mockResolvedValueOnce(delReqObj);
    jest
      .mocked(CustomerCreditImage.findAll)
      .mockResolvedValueOnce([{ publicId: "customer_credits/b" }, { publicId: "customer_credits/c" }] as any);

    await customerCreditService.deleteCreditRequest({
      currentUser: { userId: 2, role: "user", fullName: "Sale", department: "Sale" },
      requestId: 12,
    });

    expect(delReqObj.destroy).toHaveBeenCalled();
    expect(cloudinary.api.delete_resources).toHaveBeenLastCalledWith([
      "customer_credits/b",
      "customer_credits/c",
    ]);
  });
});
