"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const globals_1 = require("@jest/globals");
globals_1.jest.mock("../assets/configs/connect/redis.connect", () => ({
    __esModule: true,
    default: {},
    safeRedis: { get: globals_1.jest.fn(), set: globals_1.jest.fn(), del: globals_1.jest.fn() },
}));
globals_1.jest.mock("../assets/configs/connect/meilisearch.connect", () => ({
    meiliClient: { index: globals_1.jest.fn() },
}));
globals_1.jest.mock("../utils/helper/transactionHelper", () => ({
    runInTransaction: globals_1.jest.fn(async (cb) => cb({ LOCK: { UPDATE: "UPDATE" } })),
}));
globals_1.jest.mock("../models/customer/customer", () => ({
    Customer: {
        max: globals_1.jest.fn(),
        create: globals_1.jest.fn(),
        findByPk: globals_1.jest.fn(),
    },
}));
globals_1.jest.mock("../models/customer/customerPayment", () => ({
    CustomerPayment: {},
}));
globals_1.jest.mock("../models/order/order", () => ({ Order: {} }));
globals_1.jest.mock("../models/user/user", () => ({ User: {} }));
globals_1.jest.mock("../repository/customerRepository", () => ({
    customerRepository: {
        findByIdOrMst: globals_1.jest.fn(),
        findCustomerByPk: globals_1.jest.fn(),
        syncCustomerForMeili: globals_1.jest.fn(),
    },
}));
globals_1.jest.mock("../repository/debt/debtRepository", () => ({
    debtRepository: {},
}));
globals_1.jest.mock("../service/system/meiliService", () => ({
    meiliService: {
        syncOrUpdateMeiliData: globals_1.jest.fn(),
    },
}));
globals_1.jest.mock("../utils/helper/modelHelper/orderHelpers", () => ({
    createDataTable: globals_1.jest.fn(),
    updateChildTable: globals_1.jest.fn(),
}));
const customer_1 = require("../models/customer/customer");
const customerRepository_1 = require("../repository/customerRepository");
const orderHelpers_1 = require("../utils/helper/modelHelper/orderHelpers");
const customerService_1 = require("../service/customerService");
(0, globals_1.describe)("customerService - giữ nguyên hasCredit khi thêm/sửa khách hàng", () => {
    const mockedRepo = globals_1.jest.mocked(customerRepository_1.customerRepository);
    const mockedCreateDataTable = globals_1.jest.mocked(orderHelpers_1.createDataTable);
    const mockedUpdateChildTable = globals_1.jest.mocked(orderHelpers_1.updateChildTable);
    (0, globals_1.beforeEach)(() => {
        globals_1.jest.clearAllMocks();
        mockedRepo.findByIdOrMst.mockResolvedValue([]);
        mockedRepo.syncCustomerForMeili.mockResolvedValue(null);
        globals_1.jest.mocked(customer_1.Customer.max).mockResolvedValue(10);
        globals_1.jest.mocked(customer_1.Customer.create).mockResolvedValue({ customerId: "TEST0011" });
    });
    (0, globals_1.it)("createCustomer: Admin tạo mới khách hàng (kể cả có payment config và hasCredit=true) vẫn lưu hasCredit = false", async () => {
        await customerService_1.customerService.createCustomer({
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
        }, { role: "admin" });
        (0, globals_1.expect)(mockedCreateDataTable).toHaveBeenCalledWith(globals_1.expect.objectContaining({
            data: globals_1.expect.objectContaining({
                customerId: "TEST0011",
                debtLimit: 500_000_000,
                paymentType: "custom_days",
                closingDays: [15, 30],
                paymentTermDays: 30,
                hasCredit: false,
            }),
        }));
    });
    (0, globals_1.it)("createCustomer: Sale tạo mới khách hàng mặc định hasCredit = false", async () => {
        await customerService_1.customerService.createCustomer({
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
        }, { role: "sale" });
        (0, globals_1.expect)(mockedCreateDataTable).toHaveBeenCalledWith(globals_1.expect.objectContaining({
            data: globals_1.expect.objectContaining({
                customerId: "TEST0011",
                debtLimit: 0,
                paymentType: "daily",
                closingDays: [],
                paymentTermDays: 0,
                hasCredit: false,
            }),
        }));
    });
    (0, globals_1.it)("updateCustomer: Admin sửa KH đang có hasCredit = true (kể cả payload gửi hasCredit = false) vẫn giữ nguyên hasCredit = true", async () => {
        const updateMock = globals_1.jest.fn(async () => undefined);
        mockedRepo.findCustomerByPk.mockResolvedValue({
            customerId: "KH001",
            payment: { hasCredit: true },
            update: updateMock,
        });
        await customerService_1.customerService.updateCustomer("KH001", {
            userId: 1,
            customerName: "Công ty A Updated",
            payment: {
                debtLimit: 1_000_000_000,
                paymentType: "custom_days",
                closingDays: [15, 30],
                paymentTermDays: 30,
                hasCredit: false,
            },
        }, { role: "admin" });
        (0, globals_1.expect)(mockedUpdateChildTable).toHaveBeenCalledWith(globals_1.expect.objectContaining({
            data: globals_1.expect.objectContaining({
                customerId: "KH001",
                paymentType: "custom_days",
                closingDays: [15, 30],
                paymentTermDays: 30,
                hasCredit: true,
            }),
        }));
    });
    (0, globals_1.it)("updateCustomer: Admin sửa KH đang có hasCredit = false (kể cả payload gửi hasCredit = true và có cấu hình công nợ) vẫn giữ nguyên hasCredit = false", async () => {
        const updateMock = globals_1.jest.fn(async () => undefined);
        mockedRepo.findCustomerByPk.mockResolvedValue({
            customerId: "KH002",
            payment: { hasCredit: false },
            update: updateMock,
        });
        await customerService_1.customerService.updateCustomer("KH002", {
            userId: 1,
            customerName: "Công ty B Updated",
            payment: {
                debtLimit: 200_000_000,
                paymentType: "monthly",
                closingDays: [15],
                paymentTermDays: 15,
                hasCredit: true,
            },
        }, { role: "admin" });
        (0, globals_1.expect)(mockedUpdateChildTable).toHaveBeenCalledWith(globals_1.expect.objectContaining({
            data: globals_1.expect.objectContaining({
                customerId: "KH002",
                paymentType: "monthly",
                closingDays: [15],
                paymentTermDays: 15,
                hasCredit: false,
            }),
        }));
    });
    (0, globals_1.it)("updateCustomer: Sale sửa KH không được cập nhật bảng CustomerPayment", async () => {
        const updateMock = globals_1.jest.fn(async () => undefined);
        mockedRepo.findCustomerByPk.mockResolvedValue({
            customerId: "KH003",
            payment: { hasCredit: true },
            update: updateMock,
        });
        await customerService_1.customerService.updateCustomer("KH003", {
            userId: 2,
            customerName: "Công ty C Updated",
            payment: {
                debtLimit: 999_000_000,
                paymentType: "daily",
                closingDays: [],
                paymentTermDays: 0,
                hasCredit: false,
            },
        }, { role: "sale" });
        (0, globals_1.expect)(mockedUpdateChildTable).not.toHaveBeenCalled();
    });
});
//# sourceMappingURL=customerCreditPreservation.test.js.map