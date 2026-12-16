"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const customer_1 = require("../models/customer/customer");
const customerRepository_1 = require("../repository/customerRepository");
const orderHelpers_1 = require("../utils/helper/modelHelper/order/orderHelpers");
const customerService_1 = require("../service/customerService");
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
globals_1.jest.mock("../utils/helper/modelHelper/order/orderHelpers", () => ({
    createDataTable: globals_1.jest.fn(),
    updateChildTable: globals_1.jest.fn(),
}));
(0, globals_1.describe)("customerService - cập nhật hasCredit & các field mới khi thêm/sửa khách hàng", () => {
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
    (0, globals_1.it)("createCustomer: Admin tạo mới khách hàng có cấu hình công nợ / hasCredit=true thì lưu hasCredit, isAllowedToSell, reason", async () => {
        await customerService_1.customerService.createCustomer({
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
        }, { role: "admin" });
        (0, globals_1.expect)(customer_1.Customer.create).toHaveBeenCalledWith(globals_1.expect.objectContaining({
            legalRepresentative: "Nguyễn Văn A",
            invoiceRate: 100,
        }), globals_1.expect.any(Object));
        (0, globals_1.expect)(mockedCreateDataTable).toHaveBeenCalledWith(globals_1.expect.objectContaining({
            data: globals_1.expect.objectContaining({
                customerId: "TEST0011",
                debtLimit: 500_000_000,
                paymentType: "custom_days",
                closingDays: [15, 30],
                paymentTermDays: 30,
                hasCredit: true,
                isAllowedToSell: false,
                reason: "Chờ bổ sung hợp đồng",
            }),
        }));
    });
    (0, globals_1.it)("createCustomer: Sale tạo mới khách hàng vẫn lưu legalRepresentative & invoiceRate, nhưng khóa payment (hasCredit=false, isAllowedToSell=true)", async () => {
        await customerService_1.customerService.createCustomer({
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
        }, { role: "sale" });
        (0, globals_1.expect)(customer_1.Customer.create).toHaveBeenCalledWith(globals_1.expect.objectContaining({
            legalRepresentative: "Trần Thị B",
            invoiceRate: 80,
        }), globals_1.expect.any(Object));
        (0, globals_1.expect)(mockedCreateDataTable).toHaveBeenCalledWith(globals_1.expect.objectContaining({
            data: globals_1.expect.objectContaining({
                customerId: "TEST0011",
                debtLimit: 0,
                paymentType: "daily",
                closingDays: [],
                paymentTermDays: 0,
                hasCredit: false,
                isAllowedToSell: true,
                reason: null,
            }),
        }));
    });
    (0, globals_1.it)("updateCustomer: Admin sửa KH từ hasCredit = false lên hasCredit = true và cập nhật isAllowedToSell/reason", async () => {
        const updateMock = globals_1.jest.fn(async () => undefined);
        mockedRepo.findCustomerByPk.mockResolvedValue({
            customerId: "KH001",
            payment: { hasCredit: false, isAllowedToSell: true, reason: null },
            update: updateMock,
        });
        await customerService_1.customerService.updateCustomer("KH001", {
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
        }, { role: "admin" });
        (0, globals_1.expect)(updateMock).toHaveBeenCalledWith(globals_1.expect.objectContaining({
            legalRepresentative: "Lê Văn C",
            invoiceRate: 50,
        }), globals_1.expect.any(Object));
        (0, globals_1.expect)(mockedUpdateChildTable).toHaveBeenCalledWith(globals_1.expect.objectContaining({
            data: globals_1.expect.objectContaining({
                customerId: "KH001",
                paymentType: "custom_days",
                closingDays: [15, 30],
                paymentTermDays: 30,
                hasCredit: true,
                isAllowedToSell: true,
                reason: "Admin duyệt bán công nợ",
            }),
        }));
    });
    (0, globals_1.it)("updateCustomer: Admin sửa KH và không truyền hasCredit nhưng có cấu hình công nợ thì tự bật hasCredit = true", async () => {
        const updateMock = globals_1.jest.fn(async () => undefined);
        mockedRepo.findCustomerByPk.mockResolvedValue({
            customerId: "KH002",
            payment: { hasCredit: false, isAllowedToSell: true, reason: null },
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
            },
        }, { role: "admin" });
        (0, globals_1.expect)(mockedUpdateChildTable).toHaveBeenCalledWith(globals_1.expect.objectContaining({
            data: globals_1.expect.objectContaining({
                customerId: "KH002",
                paymentType: "monthly",
                closingDays: [15],
                paymentTermDays: 15,
                hasCredit: true,
            }),
        }));
    });
    (0, globals_1.it)("updateCustomer: Admin tắt hasCredit = false tường minh thì lưu hasCredit = false", async () => {
        const updateMock = globals_1.jest.fn(async () => undefined);
        mockedRepo.findCustomerByPk.mockResolvedValue({
            customerId: "KH004",
            payment: { hasCredit: true, isAllowedToSell: true, reason: null },
            update: updateMock,
        });
        await customerService_1.customerService.updateCustomer("KH004", {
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
        }, { role: "admin" });
        (0, globals_1.expect)(mockedUpdateChildTable).toHaveBeenCalledWith(globals_1.expect.objectContaining({
            data: globals_1.expect.objectContaining({
                customerId: "KH004",
                hasCredit: false,
                isAllowedToSell: false,
                reason: "Tạm ngưng bán",
            }),
        }));
    });
    (0, globals_1.it)("updateCustomer: Sale sửa KH không được cập nhật bảng CustomerPayment nhưng cập nhật được legalRepresentative & invoiceRate", async () => {
        const updateMock = globals_1.jest.fn(async () => undefined);
        mockedRepo.findCustomerByPk.mockResolvedValue({
            customerId: "KH003",
            payment: { hasCredit: true },
            update: updateMock,
        });
        await customerService_1.customerService.updateCustomer("KH003", {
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
        }, { role: "sale" });
        (0, globals_1.expect)(updateMock).toHaveBeenCalledWith(globals_1.expect.objectContaining({
            legalRepresentative: "Phạm Thị D",
            invoiceRate: 75.5,
        }), globals_1.expect.any(Object));
        (0, globals_1.expect)(mockedUpdateChildTable).not.toHaveBeenCalled();
    });
    (0, globals_1.it)("createCustomer: chặn invoiceRate ngoài khoảng 0..100", async () => {
        await (0, globals_1.expect)(customerService_1.customerService.createCustomer({
            prefix: "TEST",
            customerName: "Công ty Lỗi",
            invoiceRate: 120,
        }, { role: "sale" })).rejects.toMatchObject({
            statusCode: 400,
            errorCode: "INVALID_INVOICE_RATE",
        });
    });
});
//# sourceMappingURL=customerCreditPreservation.test.js.map