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

jest.mock("../utils/helper/modelHelper/order/orderHelpers", () => ({
  createDataTable: jest.fn(),
  updateChildTable: jest.fn(),
}));

describe("customerService - cập nhật hasCredit & các field mới khi thêm/sửa khách hàng", () => {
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

  it("createCustomer: Admin tạo mới khách hàng có cấu hình công nợ / hasCredit=true thì lưu hasCredit, isAllowedToSell, reason", async () => {
    await customerService.createCustomer(
      {
        prefix: "TEST",
        mst: "0123456789",
        userId: 1,
        customerName: "Công ty A",
        legalRepresentative: "Nguyễn Văn A",
        invoiceRate: 100,
        payment: {
          debtLimit: 500_000_000,
          paymentType: "custom_days",
          closingDays: [15, 30],
          paymentTermDays: 30,
          hasCredit: true,
          isAllowedToSell: false,
          reason: "Chờ bổ sung hợp đồng",
        },
      },
      { role: "admin" },
    );

    expect(Customer.create).toHaveBeenCalledWith(
      expect.objectContaining({
        legalRepresentative: "Nguyễn Văn A",
        invoiceRate: 100,
      }),
      expect.any(Object),
    );
    expect(mockedCreateDataTable).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          customerId: "TEST0011",
          debtLimit: 500_000_000,
          paymentType: "custom_days",
          closingDays: [15, 30],
          paymentTermDays: 30,
          hasCredit: true,
          isAllowedToSell: false,
          reason: "Chờ bổ sung hợp đồng",
        }),
      }),
    );
  });

  it("createCustomer: Sale tạo mới khách hàng vẫn lưu legalRepresentative & invoiceRate, nhưng khóa payment (hasCredit=false, isAllowedToSell=true)", async () => {
    await customerService.createCustomer(
      {
        prefix: "TEST",
        mst: "0123456789",
        userId: 2,
        customerName: "Công ty B",
        legalRepresentative: "Trần Thị B",
        invoiceRate: 80,
        payment: {
          debtLimit: 500_000_000,
          paymentType: "monthly",
          closingDays: [15],
          paymentTermDays: 30,
          hasCredit: true,
          isAllowedToSell: false,
          reason: "Sale không được nhập",
        },
      },
      { role: "sale" },
    );

    expect(Customer.create).toHaveBeenCalledWith(
      expect.objectContaining({
        legalRepresentative: "Trần Thị B",
        invoiceRate: 80,
      }),
      expect.any(Object),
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
          isAllowedToSell: true,
          reason: null,
        }),
      }),
    );
  });

  it("updateCustomer: Admin sửa KH từ hasCredit = false lên hasCredit = true và cập nhật isAllowedToSell/reason", async () => {
    const updateMock = jest.fn<any>(async () => undefined);
    mockedRepo.findCustomerByPk.mockResolvedValue({
      customerId: "KH001",
      payment: { hasCredit: false, isAllowedToSell: true, reason: null },
      update: updateMock,
    } as any);

    await customerService.updateCustomer(
      "KH001",
      {
        userId: 1,
        customerName: "Công ty A Updated",
        legalRepresentative: "Lê Văn C",
        invoiceRate: 50,
        payment: {
          debtLimit: 1_000_000_000,
          paymentType: "custom_days",
          closingDays: [15, 30],
          paymentTermDays: 30,
          hasCredit: true,
          isAllowedToSell: true,
          reason: "Admin duyệt bán công nợ",
        },
      },
      { role: "admin" },
    );

    expect(updateMock).toHaveBeenCalledWith(
      expect.objectContaining({
        legalRepresentative: "Lê Văn C",
        invoiceRate: 50,
      }),
      expect.any(Object),
    );
    expect(mockedUpdateChildTable).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          customerId: "KH001",
          paymentType: "custom_days",
          closingDays: [15, 30],
          paymentTermDays: 30,
          hasCredit: true,
          isAllowedToSell: true,
          reason: "Admin duyệt bán công nợ",
        }),
      }),
    );
  });

  it("updateCustomer: Admin sửa KH và không truyền hasCredit nhưng có cấu hình công nợ thì tự bật hasCredit = true", async () => {
    const updateMock = jest.fn<any>(async () => undefined);
    mockedRepo.findCustomerByPk.mockResolvedValue({
      customerId: "KH002",
      payment: { hasCredit: false, isAllowedToSell: true, reason: null },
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
          hasCredit: true,
        }),
      }),
    );
  });

  it("updateCustomer: Admin tắt hasCredit = false tường minh thì lưu hasCredit = false", async () => {
    const updateMock = jest.fn<any>(async () => undefined);
    mockedRepo.findCustomerByPk.mockResolvedValue({
      customerId: "KH004",
      payment: { hasCredit: true, isAllowedToSell: true, reason: null },
      update: updateMock,
    } as any);

    await customerService.updateCustomer(
      "KH004",
      {
        userId: 1,
        payment: {
          debtLimit: 0,
          paymentType: "daily",
          closingDays: [],
          paymentTermDays: 0,
          hasCredit: false,
          isAllowedToSell: false,
          reason: "Tạm ngưng bán",
        },
      },
      { role: "admin" },
    );

    expect(mockedUpdateChildTable).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          customerId: "KH004",
          hasCredit: false,
          isAllowedToSell: false,
          reason: "Tạm ngưng bán",
        }),
      }),
    );
  });

  it("updateCustomer: Sale sửa KH không được cập nhật bảng CustomerPayment nhưng cập nhật được legalRepresentative & invoiceRate", async () => {
    const updateMock = jest.fn<any>(async () => undefined);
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
        legalRepresentative: "Phạm Thị D",
        invoiceRate: 75.5,
        payment: {
          debtLimit: 999_000_000,
          paymentType: "daily",
          closingDays: [],
          paymentTermDays: 0,
          hasCredit: false,
          isAllowedToSell: false,
          reason: "Sale không được sửa",
        },
      },
      { role: "sale" },
    );

    expect(updateMock).toHaveBeenCalledWith(
      expect.objectContaining({
        legalRepresentative: "Phạm Thị D",
        invoiceRate: 75.5,
      }),
      expect.any(Object),
    );
    expect(mockedUpdateChildTable).not.toHaveBeenCalled();
  });

  it("createCustomer: chặn invoiceRate ngoài khoảng 0..100", async () => {
    await expect(
      customerService.createCustomer(
        {
          prefix: "TEST",
          customerName: "Công ty Lỗi",
          invoiceRate: 120,
        },
        { role: "sale" },
      ),
    ).rejects.toMatchObject({
      statusCode: 400,
      errorCode: "INVALID_INVOICE_RATE",
    });
  });
});
