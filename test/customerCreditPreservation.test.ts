import { Customer } from "../models/customer/customer";
import { customerRepository } from "../repository/customerRepository";
import { createDataTable, updateChildTable } from "../utils/helper/modelHelper/order/orderHelpers";
import { customerService } from "../service/customerService";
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

jest.mock("../models/customer/customer", () => ({
  Customer: {
    max: jest.fn(),
    create: jest.fn(),
    findByPk: jest.fn(),
  },
}));

jest.mock("../models/customer/customerPayment", () => ({
  CustomerPayment: {},
}));

jest.mock("../models/order/order", () => ({ Order: {} }));
jest.mock("../models/user/user", () => ({ User: {} }));

jest.mock("../repository/customerRepository", () => ({
  customerRepository: {
    findByIdOrMst: jest.fn(),
    findCustomerByPk: jest.fn(),
    syncCustomerForMeili: jest.fn(),
  },
}));

jest.mock("../repository/debt/debtRepository", () => ({
  debtRepository: {},
}));

jest.mock("../service/system/meiliService", () => ({
  meiliService: {
    syncOrUpdateMeiliData: jest.fn(),
  },
}));

jest.mock("../utils/helper/modelHelper/orderHelpers", () => ({
  createDataTable: jest.fn(),
  updateChildTable: jest.fn(),
}));

describe("customerService - giữ nguyên hasCredit khi thêm/sửa khách hàng", () => {
  const mockedRepo = jest.mocked(customerRepository);
  const mockedCreateDataTable = jest.mocked(createDataTable);
  const mockedUpdateChildTable = jest.mocked(updateChildTable);

  beforeEach(() => {
    jest.clearAllMocks();
    mockedRepo.findByIdOrMst.mockResolvedValue([]);
    mockedRepo.syncCustomerForMeili.mockResolvedValue(null as any);
    jest.mocked(Customer.max).mockResolvedValue(10);
    jest.mocked(Customer.create).mockResolvedValue({ customerId: "TEST0011" } as any);
  });

  it("createCustomer: Admin tạo mới khách hàng (kể cả có payment config và hasCredit=true) vẫn lưu hasCredit = false", async () => {
    await customerService.createCustomer(
      {
        prefix: "TEST",
        mst: "0123456789",
        userId: 1,
        customerName: "Công ty A",
        payment: {
          debtLimit: 500_000_000,
          paymentType: "custom_days",
          closingDays: [15, 30],
          paymentTermDays: 30,
          hasCredit: true,
        },
      },
      { role: "admin" },
    );

    expect(mockedCreateDataTable).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          customerId: "TEST0011",
          debtLimit: 500_000_000,
          paymentType: "custom_days",
          closingDays: [15, 30],
          paymentTermDays: 30,
          hasCredit: false,
        }),
      }),
    );
  });

  it("createCustomer: Sale tạo mới khách hàng mặc định hasCredit = false", async () => {
    await customerService.createCustomer(
      {
        prefix: "TEST",
        mst: "0123456789",
        userId: 2,
        customerName: "Công ty B",
        payment: {
          debtLimit: 500_000_000,
          paymentType: "monthly",
          closingDays: [15],
          paymentTermDays: 30,
          hasCredit: true,
        },
      },
      { role: "sale" },
    );

    expect(mockedCreateDataTable).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          customerId: "TEST0011",
          debtLimit: 0,
          paymentType: "daily",
          closingDays: [],
          paymentTermDays: 0,
          hasCredit: false,
        }),
      }),
    );
  });

  it("updateCustomer: Admin sửa KH đang có hasCredit = true (kể cả payload gửi hasCredit = false) vẫn giữ nguyên hasCredit = true", async () => {
    const updateMock = jest.fn(async () => undefined);
    mockedRepo.findCustomerByPk.mockResolvedValue({
      customerId: "KH001",
      payment: { hasCredit: true },
      update: updateMock,
    } as any);

    await customerService.updateCustomer(
      "KH001",
      {
        userId: 1,
        customerName: "Công ty A Updated",
        payment: {
          debtLimit: 1_000_000_000,
          paymentType: "custom_days",
          closingDays: [15, 30],
          paymentTermDays: 30,
          hasCredit: false,
        },
      },
      { role: "admin" },
    );

    expect(mockedUpdateChildTable).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          customerId: "KH001",
          paymentType: "custom_days",
          closingDays: [15, 30],
          paymentTermDays: 30,
          hasCredit: true,
        }),
      }),
    );
  });

  it("updateCustomer: Admin sửa KH đang có hasCredit = false (kể cả payload gửi hasCredit = true và có cấu hình công nợ) vẫn giữ nguyên hasCredit = false", async () => {
    const updateMock = jest.fn(async () => undefined);
    mockedRepo.findCustomerByPk.mockResolvedValue({
      customerId: "KH002",
      payment: { hasCredit: false },
      update: updateMock,
    } as any);

    await customerService.updateCustomer(
      "KH002",
      {
        userId: 1,
        customerName: "Công ty B Updated",
        payment: {
          debtLimit: 200_000_000,
          paymentType: "monthly",
          closingDays: [15],
          paymentTermDays: 15,
          hasCredit: true,
        },
      },
      { role: "admin" },
    );

    expect(mockedUpdateChildTable).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          customerId: "KH002",
          paymentType: "monthly",
          closingDays: [15],
          paymentTermDays: 15,
          hasCredit: false,
        }),
      }),
    );
  });

  it("updateCustomer: Sale sửa KH không được cập nhật bảng CustomerPayment", async () => {
    const updateMock = jest.fn(async () => undefined);
    mockedRepo.findCustomerByPk.mockResolvedValue({
      customerId: "KH003",
      payment: { hasCredit: true },
      update: updateMock,
    } as any);

    await customerService.updateCustomer(
      "KH003",
      {
        userId: 2,
        customerName: "Công ty C Updated",
        payment: {
          debtLimit: 999_000_000,
          paymentType: "daily",
          closingDays: [],
          paymentTermDays: 0,
          hasCredit: false,
        },
      },
      { role: "sale" },
    );

    expect(mockedUpdateChildTable).not.toHaveBeenCalled();
  });
});
