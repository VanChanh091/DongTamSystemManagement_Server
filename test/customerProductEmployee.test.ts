import cloudinary from "../assets/configs/connect/cloudinary.connect";
import { meiliClient } from "../assets/configs/connect/meilisearch.connect";
import { safeRedis } from "../assets/configs/connect/redis.connect";
import { CacheManager } from "../utils/helper/cache/cacheManager";
import { Order } from "../models/order/order";
import { Customer } from "../models/customer/customer";
import { Product } from "../models/product/product";
import { EmployeeBasicInfo } from "../models/employee/employeeBasicInfo";
import { EmployeeCompanyInfo } from "../models/employee/employeeCompanyInfo";
import { customerRepository } from "../repository/customerRepository";
import { debtRepository } from "../repository/debt/debtRepository";
import { productRepository } from "../repository/productRepository";
import { employeeRepository } from "../repository/employeeRepository";
import { meiliService } from "../service/system/meiliService";
import {
  convertToWebp,
  getCloudinaryPublicId,
  uploadImageToCloudinary,
} from "../utils/image/converToWebp";
import { createDataTable } from "../utils/helper/modelHelper/order/orderHelpers";
import { customerService } from "../service/customerService";
import { productService } from "../service/productService";
import { employeeService } from "../service/employeeService";
import { masterDictionaryService } from "../service/admin/masterDictionaryService";
import { DICTIONARY_CATEGORIES } from "../utils/config/masterDictionaryRegistry";
import { jest, describe, it, expect, beforeEach } from "@jest/globals";

jest.mock("../service/admin/masterDictionaryService", () => ({
  masterDictionaryService: {
    getItems: jest.fn(),
  },
}));

jest.mock("../assets/configs/connect/redis.connect", () => ({
  __esModule: true,
  default: {},
  safeRedis: { get: jest.fn(), set: jest.fn(), del: jest.fn() },
}));
jest.mock("../assets/configs/connect/meilisearch.connect", () => ({
  meiliClient: { index: jest.fn() },
}));
jest.mock("../assets/configs/connect/cloudinary.connect", () => ({
  __esModule: true,
  default: { uploader: { destroy: jest.fn() } },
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
jest.mock("../utils/image/converToWebp", () => ({
  convertToWebp: jest.fn(),
  uploadImageToCloudinary: jest.fn(),
  getCloudinaryPublicId: jest.fn(),
}));
jest.mock("../utils/helper/export/excelExporter", () => ({ exportExcelStreamResponse: jest.fn() }));
jest.mock("../utils/helper/modelHelper/order/orderHelpers", () => ({
  createDataTable: jest.fn(),
  updateChildTable: jest.fn(),
}));

jest.mock("../models/customer/customer", () => ({
  Customer: {
    findAndCountAll: jest.fn(),
    findAll: jest.fn(),
    max: jest.fn(),
    create: jest.fn(),
    findByPk: jest.fn(),
  },
}));
jest.mock("../models/customer/customerPayment", () => ({ CustomerPayment: {} }));
jest.mock("../models/product/product", () => ({
  Product: { findAndCountAll: jest.fn(), count: jest.fn(), findOne: jest.fn() },
}));
jest.mock("../models/order/order", () => ({ Order: { count: jest.fn() } }));
jest.mock("../models/user/user", () => ({ User: { findAll: jest.fn() } }));
jest.mock("../models/employee/employeeBasicInfo", () => ({
  EmployeeBasicInfo: { findAndCountAll: jest.fn(), findAll: jest.fn() },
}));
jest.mock("../models/employee/employeeCompanyInfo", () => ({
  EMPLOYEE_STATUS_VALUES: ["working", "on_leave", "resigned"],
  EmployeeCompanyInfo: { findOne: jest.fn() },
}));

jest.mock("../repository/customerRepository", () => ({
  customerRepository: {
    findAllCustomer: jest.fn(),
    buildCustomersOptions: jest.fn(() => ({})),
    findByIdOrMst: jest.fn(),
    findCustomerByPk: jest.fn(),
    syncCustomerForMeili: jest.fn(),
  },
}));
jest.mock("../repository/debt/debtRepository", () => ({
  debtRepository: {
    getCustomersCurrentDebt: jest.fn(),
    getCustomersPendingOutboundDebt: jest.fn(async () => new Map()),
    getCustomersOverdueSummary: jest.fn(async () => new Map()),
  },
}));
jest.mock("../repository/productRepository", () => ({
  productRepository: {
    findAllProduct: jest.fn(),
    buildProductOptions: jest.fn(() => ({})),
    createProduct: jest.fn(),
    findProductByPk: jest.fn(),
    updateProduct: jest.fn(),
  },
}));
jest.mock("../repository/employeeRepository", () => ({
  employeeRepository: {
    findAllEmployee: jest.fn(),
    buildEmployeeOptions: jest.fn(() => ({})),
    findEmployeeByPosition: jest.fn(),
    createEmployee: jest.fn(),
    findEmployeeByPk: jest.fn(),
    updateEmployee: jest.fn(),
    syncEmployeeForMeili: jest.fn(),
  },
}));

describe("customerService", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.mocked(CacheManager.check).mockResolvedValue({ isChanged: false } as any);
    jest.mocked(safeRedis.get).mockResolvedValue(null);
    jest.mocked(debtRepository.getCustomersCurrentDebt).mockResolvedValue(new Map());
    jest.mocked(customerRepository.findByIdOrMst).mockResolvedValue([]);
    jest.mocked(Customer.max).mockResolvedValue(null);
    jest.mocked(Customer.create).mockResolvedValue({ customerId: "KH0001" } as any);
  });

  it("getAllCustomers trả cache khi hit và gắn debtCurrent khi đọc DB", async () => {
    jest
      .mocked(safeRedis.get)
      .mockResolvedValueOnce(JSON.stringify({ data: [{ customerId: "KH1" }] }));
    expect((await customerService.getAllCustomers({ page: 1, pageSize: 20 })).message).toContain(
      "cache",
    );

    const setDataValue = jest.fn();
    jest.mocked(safeRedis.get).mockResolvedValueOnce(null);
    jest.mocked(Customer.findAndCountAll).mockResolvedValue({
      rows: [{ customerId: "KH0001", payment: { setDataValue } }],
      count: 1,
    } as any);
    jest
      .mocked(debtRepository.getCustomersCurrentDebt)
      .mockResolvedValue(new Map([["KH0001", 2500000]]));

    const dbRes = await customerService.getAllCustomers({
      page: 1,
      pageSize: 20,
      noPaging: "false",
    });
    expect(setDataValue).toHaveBeenCalledWith("debtCurrent", 2500000);
    expect(dbRes.totalPages).toBe(1);
  });

  it("getCustomerByFields chặn field sai 400 INVALID_FIELD và lọc createdAt đúng", async () => {
    await expect(
      customerService.getCustomerByFields({
        field: "invalidField",
        keyword: "a",
        page: 1,
        pageSize: 10,
      }),
    ).rejects.toMatchObject({ statusCode: 400, errorCode: "INVALID_FIELD" });

    const searchMock = jest
      .fn<any>()
      .mockResolvedValue({ hits: [], totalHits: 0, totalPages: 0, page: 1 });
    jest.mocked(meiliClient.index).mockReturnValue({ search: searchMock } as any);

    await customerService.getCustomerByFields({
      field: "createdAt",
      keyword: "ignored",
      startDate: "2026-01-01",
      endDate: "2026-01-31",
      page: 1,
      pageSize: 10,
    });
    expect(searchMock).toHaveBeenCalledWith(
      "",
      expect.objectContaining({ filter: expect.any(String) }),
      expect.objectContaining({ signal: expect.anything() }),
    );
  });

  it("createCustomer chặn trùng prefix (409), MST (409), bỏ qua MST rỗng và sinh 0001", async () => {
    jest
      .mocked(customerRepository.findByIdOrMst)
      .mockResolvedValueOnce([{ customerId: "ABC0001", mst: "999" }] as any);
    await expect(
      customerService.createCustomer({ prefix: "abc", mst: "111", customerName: "A" }),
    ).rejects.toMatchObject({
      statusCode: 409,
      errorCode: "PREFIX_ALREADY_EXISTS",
    });

    jest
      .mocked(customerRepository.findByIdOrMst)
      .mockResolvedValueOnce([{ customerId: "XYZ0001", mst: "0123456789" }] as any);
    await expect(
      customerService.createCustomer({ prefix: "ABC", mst: "0123456789", customerName: "A" }),
    ).rejects.toMatchObject({ statusCode: 409, errorCode: "MST_ALREADY_EXISTS" });

    jest
      .mocked(customerRepository.findByIdOrMst)
      .mockResolvedValueOnce([{ customerId: "XYZ0001", mst: "" }] as any);
    await customerService.createCustomer({ prefix: "NEW", mst: "   ", customerName: "KH Mới" });
    expect(Customer.create).toHaveBeenCalledWith(
      expect.objectContaining({ customerId: "NEW0001" }),
      expect.any(Object),
    );
  });

  it("deleteCustomer kiểm tra 404, 409 cho non-admin có đơn, và cho phép admin xóa", async () => {
    jest.mocked(Customer.findByPk).mockResolvedValueOnce(null);
    await expect(customerService.deleteCustomer("KH1", "sale")).rejects.toMatchObject({
      statusCode: 404,
      errorCode: "CUSTOMER_NOT_FOUND",
    });

    const destroyMock = jest.fn(async () => undefined);
    jest
      .mocked(Customer.findByPk)
      .mockResolvedValue({ customerId: "KH1", destroy: destroyMock } as any);
    jest.mocked(Order.count).mockResolvedValue(3);

    await expect(customerService.deleteCustomer("KH1", "sale")).rejects.toMatchObject({
      statusCode: 409,
      errorCode: "CUSTOMER_HAS_ORDERS",
    });
    await customerService.deleteCustomer("KH1", "admin");
    expect(destroyMock).toHaveBeenCalled();
  });
});

describe("productService & employeeService", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.mocked(CacheManager.check).mockResolvedValue({ isChanged: false } as any);
    jest.mocked(safeRedis.get).mockResolvedValue(null);
    (convertToWebp as jest.Mock<any>).mockResolvedValue(Buffer.from("webp"));
    (uploadImageToCloudinary as jest.Mock<any>).mockResolvedValue({
      secure_url: "https://res.cloudinary.com/demo/image/upload/v1/products/SP0001.webp",
    });
  });

  it("productService: chặn 400 INVALID_FIELD, 409 trùng prefix, 404/409 khi sửa/xóa & xóa Cloudinary", async () => {
    await expect(
      productService.getProductByField({ field: "bad", keyword: "x", page: 1, pageSize: 10 }),
    ).rejects.toMatchObject({ statusCode: 400, errorCode: "INVALID_FIELD" });

    jest.mocked(Product.count).mockResolvedValueOnce(1);
    await expect(
      productService.createProduct({} as any, { prefix: "SP", product: { productName: "A" } }),
    ).rejects.toMatchObject({
      statusCode: 409,
      errorCode: "PREFIX_ALREADY_EXISTS",
    });

    jest.mocked(Product.count).mockResolvedValue(0);
    jest.mocked(Product.findOne).mockResolvedValueOnce(null);
    jest
      .mocked(productRepository.createProduct)
      .mockResolvedValueOnce({ productId: "ABCD123456-0001" } as any);
    await productService.createProduct({} as any, {
      prefix: "abcd123456",
      product: { productName: "SP đầu" },
    });
    expect(Product.findOne).toHaveBeenCalledWith(expect.objectContaining({ lock: "UPDATE" }));
    expect(productRepository.createProduct).toHaveBeenCalledWith(
      expect.objectContaining({ productId: "ABCD123456-0001", productSeq: 1 }),
      expect.any(Object),
    );

    jest.mocked(Product.findOne).mockResolvedValueOnce({ productSeq: 9 } as any);
    jest
      .mocked(productRepository.createProduct)
      .mockResolvedValueOnce({ productId: "ABCD123459-0010" } as any);
    await productService.createProduct({} as any, {
      prefix: "ABCD123459",
      product: { productName: "SP thứ 10" },
    });
    expect(productRepository.createProduct).toHaveBeenCalledWith(
      expect.objectContaining({ productId: "ABCD123459-0010", productSeq: 10 }),
      expect.any(Object),
    );

    jest.mocked(Product.findOne).mockResolvedValueOnce({ productSeq: 9999 } as any);
    await expect(
      productService.createProduct({} as any, {
        prefix: "ABCD123450",
        product: { productName: "Quá limit" },
      }),
    ).rejects.toMatchObject({
      statusCode: 409,
      errorCode: "PRODUCT_SEQ_LIMIT_EXCEEDED",
    });

    jest.mocked(productRepository.findProductByPk).mockResolvedValueOnce(null);
    await expect(productService.updatedProduct({} as any, "SP99", {})).rejects.toMatchObject({
      statusCode: 404,
    });

    const destroyMock = jest.fn(async () => undefined);
    jest.mocked(productRepository.findProductByPk).mockResolvedValue({
      productId: "SP1",
      productName: "Thùng 1",
      productImage: "https://res.cloudinary.com/demo/image/upload/products/SP1.webp",
      destroy: destroyMock,
    } as any);
    jest.mocked(Order.count).mockResolvedValueOnce(2);
    await expect(productService.deletedProduct("SP1", "user")).rejects.toMatchObject({
      statusCode: 409,
      errorCode: "PRODUCT_HAS_ORDERS",
    });

    jest.mocked(Order.count).mockResolvedValueOnce(0);
    (getCloudinaryPublicId as jest.Mock<any>).mockReturnValue("products/SP1");
    await productService.deletedProduct("SP1", "user");
    expect(cloudinary.uploader.destroy).toHaveBeenCalledWith("products/SP1");
    expect(meiliService.deleteMeiliData).toHaveBeenCalled();
  });

  it("employeeService: tìm kiếm giữ thứ tự Meili, tự tăng mã NV-009 -> NV-010, và 404 khi thiếu NV", async () => {
    await expect(
      employeeService.getEmployeesByField({
        field: "salary",
        keyword: "10",
        page: 1,
        pageSize: 10,
      }),
    ).rejects.toMatchObject({ statusCode: 400, errorCode: "INVALID_FIELD" });

    jest.mocked(meiliClient.index).mockReturnValue({
      search: jest.fn<any>().mockResolvedValue({
        hits: [{ employeeId: 2 }, { employeeId: 1 }],
        totalHits: 2,
        totalPages: 1,
        page: 1,
      }),
    } as any);
    jest
      .mocked(EmployeeBasicInfo.findAll)
      .mockResolvedValue([{ employeeId: 1 }, { employeeId: 2 }] as any);
    const searchRes = await employeeService.getEmployeesByField({
      field: "fullName",
      keyword: "An",
      page: 1,
      pageSize: 10,
    });
    expect(searchRes.data.map((e: any) => e.employeeId)).toEqual([2, 1]);

    jest
      .mocked(EmployeeCompanyInfo.findOne)
      .mockResolvedValueOnce({ employeeCode: "NV-009" } as any);
    jest.mocked(employeeRepository.createEmployee).mockResolvedValue({ employeeId: 10 } as any);
    await employeeService.createEmployee({ fullName: "An", companyInfo: { employeeCode: "nv" } });
    expect(createDataTable).toHaveBeenCalledWith(
      expect.objectContaining({
        model: EmployeeCompanyInfo,
        data: expect.objectContaining({ employeeCode: "NV-010", status: "working" }),
      }),
    );

    await expect(
      employeeService.getEmployeesByField({
        field: "status",
        keyword: "invalid_status",
        page: 1,
        pageSize: 10,
      }),
    ).rejects.toMatchObject({ statusCode: 400, errorCode: "INVALID_EMPLOYEE_STATUS" });

    jest.mocked(EmployeeBasicInfo.findAndCountAll).mockResolvedValueOnce({
      rows: [{ employeeId: 5 }],
      count: 1,
    } as any);
    const statusRes = await employeeService.getEmployeesByField({
      field: "status",
      keyword: "on_leave",
      page: 1,
      pageSize: 10,
    });
    expect(employeeRepository.buildEmployeeOptions).toHaveBeenCalledWith(
      expect.objectContaining({ companyWhere: { status: "on_leave" } }),
    );
    expect(statusRes.data).toHaveLength(1);

    await expect(
      employeeService.createEmployee({
        fullName: "An",
        companyInfo: { employeeCode: "nv", status: "unknown" },
      }),
    ).rejects.toMatchObject({ statusCode: 400, errorCode: "INVALID_EMPLOYEE_STATUS" });

    jest.mocked(employeeRepository.findEmployeeByPk).mockResolvedValueOnce(null);
    await expect(employeeService.deleteEmployee(99)).rejects.toMatchObject({
      statusCode: 404,
      errorCode: "EMPLOYEE_NOT_FOUND",
    });
  });

  it("employeeService.getEmployeeByPosition: deduplicate cặp (position, department) khi có cờ isMachineLeader và fallback [] khi chưa cấu hình", async () => {
    jest.mocked(masterDictionaryService.getItems).mockResolvedValueOnce([
      {
        dictionaryId: 1,
        category: DICTIONARY_CATEGORIES.COMPANY_POSITION,
        itemCode: "truong_may_song",
        itemName: "  Trưởng Máy Sóng ",
        scope: " Sản Xuất ",
        extraData: { isMachineLeader: true },
        isActive: true,
      },
      {
        dictionaryId: 2,
        category: DICTIONARY_CATEGORIES.COMPANY_POSITION,
        itemCode: "truong_may_song_dup",
        itemName: "trưởng máy sóng",
        scope: "sản xuất",
        extraData: { isMachineLeader: true },
        isActive: true,
      },
      {
        dictionaryId: 3,
        category: DICTIONARY_CATEGORIES.COMPANY_POSITION,
        itemCode: "nhan_vien",
        itemName: "Nhân viên",
        scope: "Sản Xuất",
        extraData: { isMachineLeader: false },
        isActive: true,
      },
    ] as any);
    jest.mocked(employeeRepository.findEmployeeByPosition).mockResolvedValueOnce([
      { employeeId: 7, fullName: "Nguyễn Văn A" },
    ] as any);

    const flaggedRes = await employeeService.getEmployeeByPosition();
    expect(masterDictionaryService.getItems).toHaveBeenCalledWith({
      category: DICTIONARY_CATEGORIES.COMPANY_POSITION,
    });
    expect(employeeRepository.findEmployeeByPosition).toHaveBeenCalledWith([
      { positionName: "trưởng máy sóng", department: "sản xuất" },
    ]);
    expect(flaggedRes.data).toHaveLength(1);

    // Không có chức vụ nào đánh dấu isMachineLeader -> truyền [] để fallback LIKE '%trưởng máy%'
    jest.mocked(masterDictionaryService.getItems).mockResolvedValueOnce([
      {
        dictionaryId: 4,
        category: DICTIONARY_CATEGORIES.COMPANY_POSITION,
        itemCode: "nhan_vien",
        itemName: "Nhân viên",
        scope: "Sản Xuất",
        extraData: { isMachineLeader: false },
        isActive: true,
      },
    ] as any);
    jest.mocked(employeeRepository.findEmployeeByPosition).mockResolvedValueOnce([] as any);

    await employeeService.getEmployeeByPosition();
    expect(employeeRepository.findEmployeeByPosition).toHaveBeenLastCalledWith([]);
  });
});
