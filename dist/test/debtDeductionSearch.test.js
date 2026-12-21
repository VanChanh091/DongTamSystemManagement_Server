"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const globals_1 = require("@jest/globals");
const appError_1 = require("../utils/appError");
globals_1.jest.mock("../assets/configs/connect/redis.connect", () => {
    const client = { get: globals_1.jest.fn(), set: globals_1.jest.fn(), del: globals_1.jest.fn() };
    return {
        __esModule: true,
        default: client,
        execRedisOtp: globals_1.jest.fn(async (fn) => fn()),
        safeRedis: {
            get: (...a) => client.get(...a),
            set: (...a) => client.set(...a),
            del: (...a) => client.del(...a),
        },
    };
});
globals_1.jest.mock("../utils/helper/transactionHelper", () => ({
    runInTransaction: globals_1.jest.fn(async (cb) => cb({ LOCK: { UPDATE: "UPDATE" } })),
}));
globals_1.jest.mock("../utils/socket/socket", () => ({
    getIO: globals_1.jest.fn(() => ({ to: globals_1.jest.fn(() => ({ emit: globals_1.jest.fn() })) })),
}));
globals_1.jest.mock("../utils/telegram/telegramSendAlert", () => ({
    sendTelegramAlertOtp: globals_1.jest.fn(async () => undefined),
}));
globals_1.jest.mock("../service/system/meiliService", () => ({
    meiliService: {
        syncOrUpdateMeiliData: globals_1.jest.fn(async () => undefined),
        deleteMeiliData: globals_1.jest.fn(async () => undefined),
    },
}));
globals_1.jest.mock("../utils/helper/meiliSearchHelper", () => ({
    safeMeiliSearch: globals_1.jest.fn(),
    isMeiliUnavailableError: (err) => err instanceof appError_1.AppError && err.errorCode === "SEARCH_UNAVAILABLE",
    escapeLike: (val) => val.replace(/[\\%_]/g, "\\$&"),
}));
globals_1.jest.mock("../models/order/order", () => ({ Order: { findAll: globals_1.jest.fn() } }));
globals_1.jest.mock("../models/customer/customer", () => ({
    Customer: { findAll: globals_1.jest.fn(), findByPk: globals_1.jest.fn() },
}));
globals_1.jest.mock("../models/debt/debtDeductionRequest", () => ({
    DebtDeductionRequest: {
        findAndCountAll: globals_1.jest.fn(),
        findAll: globals_1.jest.fn(),
        findOne: globals_1.jest.fn(),
    },
}));
globals_1.jest.mock("../repository/debt/debtRepository", () => ({
    debtRepository: {
        findOutboundUnpaid: globals_1.jest.fn(async () => []),
        getGroupTotalsByOrderGroups: globals_1.jest.fn(async () => new Map()),
    },
}));
globals_1.jest.mock("../repository/debt/customerSurplusRepository", () => ({
    customerSurplusRepo: {
        getSurplusBalancesByCustomers: globals_1.jest.fn(async () => new Map()),
    },
}));
const customer_1 = require("../models/customer/customer");
const debtDeductionRequest_1 = require("../models/debt/debtDeductionRequest");
const meiliSearchHelper_1 = require("../utils/helper/meiliSearchHelper");
const debtDeductionService_1 = require("../service/debt/debtDeductionService");
const debtDeductionHelper_1 = require("../utils/helper/modelHelper/debtDeductionHelper");
const meiliTransformer_1 = require("../assets/configs/meilisearch/meiliTransformer");
const labelFields_1 = require("../assets/labelFields");
(0, globals_1.describe)("Debt Deduction Search (Meilisearch + MySQL Fallback + Permissions)", () => {
    (0, globals_1.beforeEach)(() => {
        globals_1.jest.clearAllMocks();
    });
    (0, globals_1.it)("resolveDebtDeductionFilterUserId: Kế toán (nhân viên & manager), Manager Sale, Admin, Auditor xem chung; nhân viên Sale chỉ xem của mình", () => {
        (0, globals_1.expect)((0, debtDeductionHelper_1.resolveDebtDeductionFilterUserId)({ userId: 1, role: "admin", department: "Admin" })).toBeUndefined();
        (0, globals_1.expect)((0, debtDeductionHelper_1.resolveDebtDeductionFilterUserId)({ userId: 2, role: "auditor", department: "Audit" })).toBeUndefined();
        (0, globals_1.expect)((0, debtDeductionHelper_1.resolveDebtDeductionFilterUserId)({ userId: 3, role: "user", department: "Accountant" })).toBeUndefined();
        (0, globals_1.expect)((0, debtDeductionHelper_1.resolveDebtDeductionFilterUserId)({ userId: 4, role: "manager", department: "Accountant" })).toBeUndefined();
        (0, globals_1.expect)((0, debtDeductionHelper_1.resolveDebtDeductionFilterUserId)({ userId: 5, role: "manager", department: "Sale" })).toBeUndefined();
        (0, globals_1.expect)((0, debtDeductionHelper_1.resolveDebtDeductionFilterUserId)({ userId: 6, role: "user", department: "Sale" })).toBe(6);
    });
    (0, globals_1.it)("meiliTransformer.debtDeduction: dùng createdAt gốc (getDataValue) và không đưa companyName vào document", () => {
        const nativeDate = new Date("2026-12-21T06:30:00.000Z");
        const mockModel = {
            getDataValue: globals_1.jest.fn((field) => (field === "createdAt" ? nativeDate : undefined)),
            get: globals_1.jest.fn(() => ({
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
        const doc = meiliTransformer_1.meiliTransformer.debtDeduction(mockModel);
        (0, globals_1.expect)(doc).toEqual({
            requestId: 10,
            requestType: "ORDER_DEPOSIT",
            status: "approved",
            userId: 6,
            orderGroupCode: "100/26/11/D",
            requestedBy: "Nguyễn Văn A",
            customerName: "Khách Hàng ABC",
            createdAt: Math.floor(nativeDate.getTime() / 1000),
        });
        (0, globals_1.expect)(doc.companyName).toBeUndefined();
    });
    (0, globals_1.it)("getDebtDeductionByFields (Meilisearch): DEBT_DEDUCTION từ chối field orderGroupCode và search đúng field customerName kèm lọc userId cho nhân viên Sale", async () => {
        await (0, globals_1.expect)(debtDeductionService_1.debtDeductionService.getDebtDeductionByFields({
            field: "orderGroupCode",
            keyword: "100/26/11/D",
            page: 1,
            pageSize: 35,
            requestType: "DEBT_DEDUCTION",
            currentUser: { userId: 7, role: "user", department: "Sale" },
        })).rejects.toMatchObject({ statusCode: 400, errorCode: "INVALID_FIELD" });
        globals_1.jest.mocked(meiliSearchHelper_1.safeMeiliSearch).mockResolvedValueOnce({
            hits: [{ requestId: 20 }, { requestId: 10 }],
            totalHits: 2,
            totalPages: 1,
            page: 1,
        });
        globals_1.jest.mocked(debtDeductionRequest_1.DebtDeductionRequest.findAll).mockResolvedValueOnce([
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
        ]);
        const res = await debtDeductionService_1.debtDeductionService.getDebtDeductionByFields({
            field: "customerName",
            keyword: "Minh",
            page: 1,
            pageSize: 35,
            requestType: "DEBT_DEDUCTION",
            currentUser: { userId: 7, role: "user", department: "Sale" },
        });
        (0, globals_1.expect)(meiliSearchHelper_1.safeMeiliSearch).toHaveBeenCalledWith(labelFields_1.MEILI_INDEX.DEBT_DEDUCTIONS, "Minh", globals_1.expect.objectContaining({
            attributesToSearchOn: ["customerName"],
            attributesToRetrieve: ["requestId"],
            sort: ["createdAt:desc", "requestId:desc"],
            filter: `status = "approved" AND requestType = "DEBT_DEDUCTION" AND userId = 7`,
        }));
        (0, globals_1.expect)(res.data.map((r) => r.requestId)).toEqual([20, 10]);
        (0, globals_1.expect)(res.totalDebt).toBe(2);
        (0, globals_1.expect)(res.isDegraded).toBeUndefined();
    });
    (0, globals_1.it)("getDebtDeductionByFields (Meilisearch): ORDER_DEPOSIT hỗ trợ field createdAt (lọc ngày) và nhân viên Kế toán không bị lọc userId", async () => {
        globals_1.jest.mocked(meiliSearchHelper_1.safeMeiliSearch).mockResolvedValueOnce({
            hits: [],
            totalHits: 0,
            totalPages: 0,
            page: 1,
        });
        const res = await debtDeductionService_1.debtDeductionService.getDebtDeductionByFields({
            field: "createdAt",
            keyword: "01/12/2026 - 21/12/2026",
            startDate: "2026-12-01",
            endDate: "2026-12-21",
            page: 1,
            pageSize: 35,
            requestType: "ORDER_DEPOSIT",
            currentUser: { userId: 9, role: "user", department: "Accountant" },
        });
        const [indexName, searchKeyword, calledOptions] = globals_1.jest.mocked(meiliSearchHelper_1.safeMeiliSearch).mock.calls[0];
        (0, globals_1.expect)(indexName).toBe(labelFields_1.MEILI_INDEX.DEBT_DEDUCTIONS);
        (0, globals_1.expect)(searchKeyword).toBe("");
        (0, globals_1.expect)(calledOptions.attributesToSearchOn).toEqual([]);
        (0, globals_1.expect)(calledOptions.filter).toContain(`status = "approved"`);
        (0, globals_1.expect)(calledOptions.filter).toContain(`requestType = "ORDER_DEPOSIT"`);
        (0, globals_1.expect)(calledOptions.filter).toContain(`createdAt >=`);
        (0, globals_1.expect)(calledOptions.filter).toContain(`createdAt <=`);
        (0, globals_1.expect)(calledOptions.filter).not.toContain("userId");
        (0, globals_1.expect)(res.data).toEqual([]);
    });
    (0, globals_1.it)("getDebtDeductionByFields (MySQL fallback): khi Meilisearch unavailable thì fallback Sequelize ORM đúng theo field và trả isDegraded=true", async () => {
        globals_1.jest
            .mocked(meiliSearchHelper_1.safeMeiliSearch)
            .mockRejectedValueOnce(appError_1.AppError.ServiceUnavailable("Meili down", "SEARCH_UNAVAILABLE"));
        globals_1.jest.mocked(customer_1.Customer.findAll).mockResolvedValueOnce([{ customerId: "KH01" }]);
        globals_1.jest.mocked(debtDeductionRequest_1.DebtDeductionRequest.findAll).mockResolvedValueOnce([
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
        ]);
        const res = await debtDeductionService_1.debtDeductionService.getDebtDeductionByFields({
            field: "customerName",
            keyword: "An Phát",
            page: 1,
            pageSize: 35,
            requestType: "ORDER_DEPOSIT",
            currentUser: { userId: 1, role: "admin", department: "Admin" },
        });
        (0, globals_1.expect)(customer_1.Customer.findAll).toHaveBeenCalledTimes(1);
        (0, globals_1.expect)(debtDeductionRequest_1.DebtDeductionRequest.findAll).toHaveBeenCalledTimes(1);
        (0, globals_1.expect)(res.isDegraded).toBe(true);
        (0, globals_1.expect)(res.data).toHaveLength(1);
        (0, globals_1.expect)(res.data[0].requestId).toBe(33);
    });
});
//# sourceMappingURL=debtDeductionSearch.test.js.map