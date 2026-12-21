import { jest, describe, it, expect, beforeEach } from "@jest/globals";
import { AppError } from "../utils/appError";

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
jest.mock("../utils/helper/meiliSearchHelper", () => ({
  safeMeiliSearch: jest.fn(),
  isMeiliUnavailableError: (err: any) =>
    err instanceof AppError && err.errorCode === "SEARCH_UNAVAILABLE",
  escapeLike: (val: string) => val.replace(/[\\%_]/g, "\\$&"),
}));

jest.mock("../models/order/order", () => ({ Order: { findAll: jest.fn() } }));
jest.mock("../models/customer/customer", () => ({
  Customer: { findAll: jest.fn(), findByPk: jest.fn() },
}));
jest.mock("../models/debt/debtDeductionRequest", () => ({
  DebtDeductionRequest: {
    findAndCountAll: jest.fn(),
    findAll: jest.fn(),
    findOne: jest.fn(),
  },
}));
jest.mock("../repository/debt/debtRepository", () => ({
  debtRepository: {
    findOutboundUnpaid: jest.fn(async () => []),
    getGroupTotalsByOrderGroups: jest.fn(async () => new Map()),
  },
}));
jest.mock("../repository/debt/customerSurplusRepository", () => ({
  customerSurplusRepo: {
    getSurplusBalancesByCustomers: jest.fn(async () => new Map()),
  },
}));

import { Customer } from "../models/customer/customer";
import { DebtDeductionRequest } from "../models/debt/debtDeductionRequest";
import { safeMeiliSearch } from "../utils/helper/meiliSearchHelper";
import { debtDeductionService } from "../service/debt/debtDeductionService";
import { resolveDebtDeductionFilterUserId } from "../utils/helper/modelHelper/debtDeductionHelper";
import { meiliTransformer } from "../assets/configs/meilisearch/meiliTransformer";
import { MEILI_INDEX } from "../assets/labelFields";

describe("Debt Deduction Search (Meilisearch + MySQL Fallback + Permissions)", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("resolveDebtDeductionFilterUserId: Kế toán (nhân viên & manager), Manager Sale, Admin, Auditor xem chung; nhân viên Sale chỉ xem của mình", () => {
    expect(resolveDebtDeductionFilterUserId({ userId: 1, role: "admin", department: "Admin" })).toBeUndefined();
    expect(resolveDebtDeductionFilterUserId({ userId: 2, role: "auditor", department: "Audit" })).toBeUndefined();
    expect(resolveDebtDeductionFilterUserId({ userId: 3, role: "user", department: "Accountant" })).toBeUndefined();
    expect(resolveDebtDeductionFilterUserId({ userId: 4, role: "manager", department: "Accountant" })).toBeUndefined();
    expect(resolveDebtDeductionFilterUserId({ userId: 5, role: "manager", department: "Sale" })).toBeUndefined();
    expect(resolveDebtDeductionFilterUserId({ userId: 6, role: "user", department: "Sale" })).toBe(6);
  });

  it("meiliTransformer.debtDeduction: dùng createdAt gốc (getDataValue) và không đưa companyName vào document", () => {
    const nativeDate = new Date("2026-12-21T06:30:00.000Z");
    const mockModel: any = {
      getDataValue: jest.fn((field: string) => (field === "createdAt" ? nativeDate : undefined)),
      get: jest.fn(() => ({
        requestId: 10,
        requestType: "ORDER_DEPOSIT",
        status: "approved",
        userId: 6,
        orderGroupCode: "100/26/11/D",
        requestedBy: "Nguyễn Văn A",
        Customer: { customerName: "Khách Hàng ABC", companyName: "Công Ty XYZ" },
        createdAt: "2026-12-21T13:30:00.000Z",
      })),
    };

    const doc = meiliTransformer.debtDeduction(mockModel);
    expect(doc).toEqual({
      requestId: 10,
      requestType: "ORDER_DEPOSIT",
      status: "approved",
      userId: 6,
      orderGroupCode: "100/26/11/D",
      requestedBy: "Nguyễn Văn A",
      customerName: "Khách Hàng ABC",
      createdAt: Math.floor(nativeDate.getTime() / 1000),
    });
    expect((doc as any).companyName).toBeUndefined();
  });

  it("getDebtDeductionByFields (Meilisearch): DEBT_DEDUCTION từ chối field orderGroupCode và search đúng field customerName kèm lọc userId cho nhân viên Sale", async () => {
    await expect(
      debtDeductionService.getDebtDeductionByFields({
        field: "orderGroupCode",
        keyword: "100/26/11/D",
        page: 1,
        pageSize: 35,
        requestType: "DEBT_DEDUCTION",
        currentUser: { userId: 7, role: "user", department: "Sale" },
      }),
    ).rejects.toMatchObject({ statusCode: 400, errorCode: "INVALID_FIELD" });

    jest.mocked(safeMeiliSearch).mockResolvedValueOnce({
      hits: [{ requestId: 20 }, { requestId: 10 }],
      totalHits: 2,
      totalPages: 1,
      page: 1,
    } as any);

    jest.mocked(DebtDeductionRequest.findAll).mockResolvedValueOnce([
      {
        requestId: 10,
        requestType: "DEBT_DEDUCTION",
        customerId: "KH01",
        orderGroupCode: null,
        amountRequested: 1_000_000,
        get: () => ({ requestId: 10, requestType: "DEBT_DEDUCTION", customerId: "KH01" }),
      },
      {
        requestId: 20,
        requestType: "DEBT_DEDUCTION",
        customerId: "KH02",
        orderGroupCode: null,
        amountRequested: 2_000_000,
        get: () => ({ requestId: 20, requestType: "DEBT_DEDUCTION", customerId: "KH02" }),
      },
    ] as any);

    const res = await debtDeductionService.getDebtDeductionByFields({
      field: "customerName",
      keyword: "Minh",
      page: 1,
      pageSize: 35,
      requestType: "DEBT_DEDUCTION",
      currentUser: { userId: 7, role: "user", department: "Sale" },
    });

    expect(safeMeiliSearch).toHaveBeenCalledWith(
      MEILI_INDEX.DEBT_DEDUCTIONS,
      "Minh",
      expect.objectContaining({
        attributesToSearchOn: ["customerName"],
        attributesToRetrieve: ["requestId"],
        sort: ["createdAt:desc", "requestId:desc"],
        filter: `status = "approved" AND requestType = "DEBT_DEDUCTION" AND userId = 7`,
      }),
    );

    expect(res.data.map((r: any) => r.requestId)).toEqual([20, 10]);
    expect(res.totalDebt).toBe(2);
    expect((res as any).isDegraded).toBeUndefined();
  });

  it("getDebtDeductionByFields (Meilisearch): ORDER_DEPOSIT hỗ trợ field createdAt (lọc ngày) và nhân viên Kế toán không bị lọc userId", async () => {
    jest.mocked(safeMeiliSearch).mockResolvedValueOnce({
      hits: [],
      totalHits: 0,
      totalPages: 0,
      page: 1,
    } as any);

    const res = await debtDeductionService.getDebtDeductionByFields({
      field: "createdAt",
      keyword: "01/12/2026 - 21/12/2026",
      startDate: "2026-12-01",
      endDate: "2026-12-21",
      page: 1,
      pageSize: 35,
      requestType: "ORDER_DEPOSIT",
      currentUser: { userId: 9, role: "user", department: "Accountant" },
    });

    const [indexName, searchKeyword, calledOptions] = jest.mocked(safeMeiliSearch).mock.calls[0];
    expect(indexName).toBe(MEILI_INDEX.DEBT_DEDUCTIONS);
    expect(searchKeyword).toBe("");
    expect(calledOptions.attributesToSearchOn).toEqual([]);
    expect(calledOptions.filter).toContain(`status = "approved"`);
    expect(calledOptions.filter).toContain(`requestType = "ORDER_DEPOSIT"`);
    expect(calledOptions.filter).toContain(`createdAt >=`);
    expect(calledOptions.filter).toContain(`createdAt <=`);
    expect(calledOptions.filter).not.toContain("userId");
    expect(res.data).toEqual([]);
  });

  it("getDebtDeductionByFields (MySQL fallback): khi Meilisearch unavailable thì fallback Sequelize ORM đúng theo field và trả isDegraded=true", async () => {
    jest
      .mocked(safeMeiliSearch)
      .mockRejectedValueOnce(AppError.ServiceUnavailable("Meili down", "SEARCH_UNAVAILABLE"));

    jest.mocked(Customer.findAll).mockResolvedValueOnce([{ customerId: "KH01" }] as any);
    jest.mocked(DebtDeductionRequest.findAll).mockResolvedValueOnce([
      {
        requestId: 33,
        requestType: "ORDER_DEPOSIT",
        customerId: "KH01",
        orderGroupCode: "100/26/11/D",
        amountRequested: 5_000_000,
        get: () => ({
          requestId: 33,
          requestType: "ORDER_DEPOSIT",
          customerId: "KH01",
          orderGroupCode: "100/26/11/D",
        }),
      },
    ] as any);

    const res = await debtDeductionService.getDebtDeductionByFields({
      field: "customerName",
      keyword: "An Phát",
      page: 1,
      pageSize: 35,
      requestType: "ORDER_DEPOSIT",
      currentUser: { userId: 1, role: "admin", department: "Admin" },
    });

    expect(Customer.findAll).toHaveBeenCalledTimes(1);
    expect(DebtDeductionRequest.findAll).toHaveBeenCalledTimes(1);
    expect((res as any).isDegraded).toBe(true);
    expect(res.data).toHaveLength(1);
    expect(res.data[0].requestId).toBe(33);
  });
});
