"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const redis_connect_1 = __importDefault(require("../assets/configs/connect/redis.connect"));
const order_1 = require("../models/order/order");
const customer_1 = require("../models/customer/customer");
const customerPayment_1 = require("../models/customer/customerPayment");
const cloudinary_connect_1 = __importDefault(require("../assets/configs/connect/cloudinary.connect"));
const customerCreditImage_1 = require("../models/debt/customerCreditImage");
const customerCreditRequest_1 = require("../models/debt/customerCreditRequest");
const paymentAllocation_1 = require("../models/warehouse/payment/paymentAllocation");
const debtRepository_1 = require("../repository/debt/debtRepository");
const debtDeductionRepository_1 = require("../repository/debt/debtDeductionRepository");
const customerCreditRepository_1 = require("../repository/debt/customerCreditRepository");
const paymentAllocationRepository_1 = require("../repository/debt/paymentAllocationRepository");
const core_debt_helper_1 = require("../utils/helper/core_debt_helper");
const debtManagementService_1 = require("../service/debt/debtManagementService");
const debtDeductionService_1 = require("../service/debt/debtDeductionService");
const customerCreditService_1 = require("../service/debt/customerCreditService");
const paymentAllocationService_1 = require("../service/debt/paymentAllocationService");
const globals_1 = require("@jest/globals");
const xlsx = __importStar(require("xlsx"));
const sequelize_1 = require("sequelize");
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
globals_1.jest.mock("../utils/helper/cache/cacheManager", () => ({
    CacheManager: { check: globals_1.jest.fn(), clear: globals_1.jest.fn() },
}));
globals_1.jest.mock("../utils/socket/socket", () => ({
    getIO: globals_1.jest.fn(() => ({ to: globals_1.jest.fn(() => ({ emit: globals_1.jest.fn() })) })),
}));
globals_1.jest.mock("../utils/telegram/telegramSendAlert", () => ({
    sendTelegramAlertOtp: globals_1.jest.fn(async () => undefined),
}));
globals_1.jest.mock("../service/customerService", () => ({
    customerService: { syncCustomerForMeili: globals_1.jest.fn() },
}));
globals_1.jest.mock("../models/user/user", () => ({ User: { findAll: globals_1.jest.fn() } }));
globals_1.jest.mock("../models/order/order", () => ({ Order: { findAll: globals_1.jest.fn() } }));
globals_1.jest.mock("../models/customer/customer", () => ({ Customer: { findByPk: globals_1.jest.fn() } }));
globals_1.jest.mock("../models/customer/customerPayment", () => ({
    CustomerPayment: { findOrCreate: globals_1.jest.fn(), findOne: globals_1.jest.fn() },
}));
globals_1.jest.mock("../models/customer/customerSurplus", () => ({
    CustomerSurplus: {
        count: globals_1.jest.fn(async () => 0),
        create: globals_1.jest.fn(),
        findAll: globals_1.jest.fn(async () => []),
        findAndCountAll: globals_1.jest.fn(),
        destroy: globals_1.jest.fn(),
    },
}));
globals_1.jest.mock("../models/debt/debtDeductionRequest", () => ({
    DebtDeductionRequest: { create: globals_1.jest.fn(), findAll: globals_1.jest.fn() },
}));
globals_1.jest.mock("../assets/configs/connect/cloudinary.connect", () => ({
    __esModule: true,
    default: {
        api: { delete_resources: globals_1.jest.fn(async () => ({ deleted: {} })) },
        uploader: { destroy: globals_1.jest.fn() },
    },
}));
globals_1.jest.mock("../models/debt/customerCreditRequest", () => ({
    CustomerCreditRequest: { findOne: globals_1.jest.fn(), findByPk: globals_1.jest.fn(), create: globals_1.jest.fn() },
}));
globals_1.jest.mock("../models/debt/customerCreditImage", () => ({
    CustomerCreditImage: {
        bulkCreate: globals_1.jest.fn(async (rows) => rows),
        findAll: globals_1.jest.fn(async () => []),
        destroy: globals_1.jest.fn(async () => 0),
    },
}));
globals_1.jest.mock("../models/warehouse/outbound/outboundHistory", () => ({ OutboundHistory: {} }));
globals_1.jest.mock("../models/warehouse/payment/paymentAllocation", () => ({
    PaymentAllocation: { create: globals_1.jest.fn(), count: globals_1.jest.fn() },
}));
globals_1.jest.mock("../models/notification/notification", () => ({
    NotificationModel: { create: globals_1.jest.fn() },
}));
globals_1.jest.mock("../models/notification/userNotifications", () => ({
    UserNotifications: { create: globals_1.jest.fn(), bulkCreate: globals_1.jest.fn() },
}));
globals_1.jest.mock("../repository/debt/debtRepository", () => ({
    debtRepository: {
        findOutboundUnpaid: globals_1.jest.fn(),
        findOneCustomerPayment: globals_1.jest.fn(),
        updateDueDateForOutbound: globals_1.jest.fn(),
        findAllRawCustomerPayment: globals_1.jest.fn(),
        bulkUpdateOutboundStatus: globals_1.jest.fn(),
        bulkCreatePaymentAllocation: globals_1.jest.fn(),
        findOutboundById: globals_1.jest.fn(),
        getCustomersCurrentDebt: globals_1.jest.fn(async () => new Map()),
        getGroupTotalsByOrderGroups: globals_1.jest.fn(async () => new Map()),
    },
}));
globals_1.jest.mock("../repository/debt/debtDeductionRepository", () => ({
    debtDeductionRepository: { getDebtDeductionRequests: globals_1.jest.fn(), getDebtDeductionById: globals_1.jest.fn() },
}));
globals_1.jest.mock("../repository/debt/customerCreditRepository", () => ({
    customerCreditRepository: { getCreditRequests: globals_1.jest.fn(), findCreditRequestById: globals_1.jest.fn() },
}));
globals_1.jest.mock("../repository/debt/paymentAllocationRepository", () => ({
    paymentAllocationRepository: {
        getOutboundAllocationHistory: globals_1.jest.fn(),
        buildAllocationQuery: globals_1.jest.fn(),
    },
}));
globals_1.jest.mock("../repository/debt/customerSurplusRepository", () => ({
    customerSurplusRepo: {
        getAvailableByCustomer: globals_1.jest.fn(async () => []),
        getSurplusByIds: globals_1.jest.fn(async () => []),
        sumReleasedByRequestIds: globals_1.jest.fn(async () => new Map()),
        getSurplusBalancesByCustomers: globals_1.jest.fn(async () => new Map()),
        buldSurplusOptions: globals_1.jest.fn(),
    },
}));
globals_1.jest.mock("../repository/notificationRepository", () => ({
    notificationRepository: {
        findAdminReceivers: globals_1.jest.fn(async () => []),
        findByDepartment: globals_1.jest.fn(async () => []),
    },
}));
globals_1.jest.mock("../repository/helper/crud.helper.repository", () => ({
    CrudHelper: { createData: globals_1.jest.fn() },
}));
(0, globals_1.describe)("core_debt_helper", () => {
    (0, globals_1.it)("round2, checkIsClosingDay (ngày 31 tháng 4), processDebtAggregation & coreCustomerPayment FIFO", () => {
        (0, globals_1.expect)((0, core_debt_helper_1.round2)(1.005)).toBe(1.01);
        (0, globals_1.expect)((0, core_debt_helper_1.checkIsClosingDay)({
            paymentType: "monthly",
            closingDays: [31],
            targetDate: new Date("2026-04-30T12:00:00+07:00"),
        })).toBe(true);
        const { sortedCustomers, grandTotal } = (0, core_debt_helper_1.processDebtAggregation)([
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
        ], "2026-06-10");
        (0, globals_1.expect)(sortedCustomers[0].customerId).toBe("KH1");
        (0, globals_1.expect)(grandTotal.aging.dueIn1_3).toBe(1000);
        (0, globals_1.expect)(grandTotal.aging.overdue1_30).toBe(2000);
        (0, globals_1.expect)(grandTotal.aging.overdueOver120).toBe(3000);
        (0, globals_1.expect)(grandTotal.currentPeriodDebt).toBe(500);
        const map = new Map();
        const allocs = [];
        const excess = (0, core_debt_helper_1.coreCustomerPayment)({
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
            ],
            updatedOutboundMap: map,
            allocationsToCreate: allocs,
        });
        (0, globals_1.expect)(excess).toBe(200);
        (0, globals_1.expect)(allocs).toHaveLength(2);
    });
    (0, globals_1.it)("parseExcelRows ném 400 INVALID_EXCEL_ROW khi thiếu mã KH hoặc số tiền <= 0", () => {
        (0, globals_1.expect)(() => (0, core_debt_helper_1.parseExcelRows)([{ "Mã Khách Hàng": "", "Số tiền thu": 100 }])).toThrow(globals_1.expect.objectContaining({ errorCode: "INVALID_EXCEL_ROW" }));
        (0, globals_1.expect)(() => (0, core_debt_helper_1.parseExcelRows)([{ "Mã Khách Hàng": "KH1", "Số tiền thu": 0 }])).toThrow(globals_1.expect.objectContaining({ errorCode: "INVALID_EXCEL_ROW" }));
    });
});
(0, globals_1.describe)("debtManagementService, debtDeductionService, customerCreditService & paymentAllocationService", () => {
    (0, globals_1.beforeEach)(() => {
        globals_1.jest.clearAllMocks();
    });
    (0, globals_1.it)("debtManagementService: closeDebt (404), payment <= 0 (400), import Excel rỗng (400) & writeOffDebt", async () => {
        globals_1.jest.mocked(debtRepository_1.debtRepository.findOneCustomerPayment).mockResolvedValueOnce(null);
        await (0, globals_1.expect)(debtManagementService_1.debtManagementService.closeDebtForSingleCustomer({
            customerId: "KH1",
            closingDate: new Date(),
        })).rejects.toMatchObject({
            errorCode: "DEBT_CONFIG_NOT_FOUND",
        });
        await (0, globals_1.expect)(debtManagementService_1.debtManagementService.paymentDebtByCustomerId({
            customerId: "KH1",
            amount: 0,
            paymentMethod: "MANUAL",
        })).rejects.toMatchObject({
            statusCode: 400,
        });
        const wb = xlsx.utils.book_new();
        xlsx.utils.book_append_sheet(wb, xlsx.utils.json_to_sheet([]), "Sheet1");
        await (0, globals_1.expect)(debtManagementService_1.debtManagementService.importAmountPaymentFromExcel(xlsx.write(wb, { type: "buffer", bookType: "xlsx" }))).rejects.toMatchObject({
            errorCode: "EMPTY_FILE",
        });
        const ob = { outboundId: 10, customerId: "KH1", remainingAmount: 150000, update: globals_1.jest.fn() };
        globals_1.jest.mocked(debtRepository_1.debtRepository.findOutboundById).mockResolvedValueOnce(ob);
        (0, globals_1.expect)((await debtManagementService_1.debtManagementService.writeOffDebt("XK10")).writtenOffAmount).toBe(150000);
    });
    (0, globals_1.it)("debtDeductionService: ORDER_CUSTOMER_MISMATCH, cancelDepositRequest (403/400) & OTP sai (400)", async () => {
        globals_1.jest.mocked(customer_1.Customer.findByPk).mockResolvedValueOnce({ customerId: "KH1" });
        globals_1.jest
            .mocked(order_1.Order.findAll)
            .mockResolvedValueOnce([
            { orderId: "100/26/12/D001", customerId: "KH2", status: "pending" },
        ]);
        await (0, globals_1.expect)(debtDeductionService_1.debtDeductionService.createRequest({
            currentUser: { userId: 1, fullName: "A", department: "Sale" },
            customerId: "KH1",
            amountRequested: 500000,
            paymentMethod: "MANUAL",
            requestType: "ORDER_DEPOSIT",
            orderGroupCode: "100/26/12/D001",
        })).rejects.toMatchObject({ errorCode: "ORDER_CUSTOMER_MISMATCH" });
        globals_1.jest
            .mocked(debtDeductionRepository_1.debtDeductionRepository.getDebtDeductionById)
            .mockResolvedValueOnce({
            requestId: 5,
            requestType: "ORDER_DEPOSIT",
            customerId: "KH1",
            status: "approved",
            userId: 9,
        });
        globals_1.jest.mocked(paymentAllocation_1.PaymentAllocation.count).mockResolvedValueOnce(1);
        await (0, globals_1.expect)(debtDeductionService_1.debtDeductionService.cancelDepositRequest({
            currentUser: { userId: 1, role: "admin", fullName: "Admin" },
            requestId: 5,
        })).rejects.toMatchObject({ errorCode: "DEPOSIT_ALREADY_ALLOCATED" });
        redis_connect_1.default.get.mockResolvedValueOnce("1234");
        await (0, globals_1.expect)(debtDeductionService_1.debtDeductionService.verifyUrgentOtp({ username: "acc", requestId: 10, otp: 9999 })).rejects.toMatchObject({ errorCode: "INVALID_OTP" });
    });
    (0, globals_1.it)("customerCreditService & paymentAllocationService", async () => {
        globals_1.jest
            .mocked(customer_1.Customer.findByPk)
            .mockResolvedValueOnce({ customerId: "KH1", customerName: "KH A", payment: {} });
        globals_1.jest.mocked(customerCreditRequest_1.CustomerCreditRequest.findOne).mockResolvedValueOnce(null);
        globals_1.jest.mocked(customerCreditRequest_1.CustomerCreditRequest.create).mockRejectedValueOnce(new sequelize_1.UniqueConstraintError({}));
        await (0, globals_1.expect)(customerCreditService_1.customerCreditService.createCreditRequest({
            currentUser: { userId: 2, role: "user", fullName: "Sale", department: "Sale" },
            customerId: "KH1",
            debtLimit: 30_000_000,
            paymentType: "daily",
            paymentTermDays: 0,
            reason: "Mở",
        })).rejects.toMatchObject({ statusCode: 409, errorCode: "CREDIT_REQUEST_ALREADY_PENDING" });
        const reqObj = {
            requestId: 8,
            customerId: "KH1",
            userId: 2,
            status: "pending",
            proposedDebtLimit: 80_000_000,
            proposedPaymentType: "daily",
            proposedClosingDays: [],
            proposedPaymentTermDays: 0,
            Customer: { customerName: "KH A" },
            update: globals_1.jest.fn(async (v) => Object.assign(reqObj, v)),
        };
        globals_1.jest.mocked(customerCreditRepository_1.customerCreditRepository.findCreditRequestById).mockResolvedValueOnce(reqObj);
        const esc = await customerCreditService_1.customerCreditService.updateCreditRequestStatus({
            currentUser: { userId: 3, role: "manager", fullName: "QLKD", department: "Sale" },
            requestId: 8,
            newStatus: "approved",
        });
        (0, globals_1.expect)(esc.message).toContain("chuyển tiếp");
        (0, globals_1.expect)(reqObj.status).toBe("pending_admin");
        globals_1.jest.mocked(customerCreditRepository_1.customerCreditRepository.findCreditRequestById).mockResolvedValueOnce(reqObj);
        const payObj = { update: globals_1.jest.fn() };
        globals_1.jest.mocked(customerPayment_1.CustomerPayment.findOrCreate).mockResolvedValueOnce([payObj, false]);
        await customerCreditService_1.customerCreditService.updateCreditRequestStatus({
            currentUser: { userId: 1, role: "admin", fullName: "Admin", department: "Admin" },
            requestId: 8,
            newStatus: "approved",
        });
        (0, globals_1.expect)(payObj.update).toHaveBeenCalledWith(globals_1.expect.objectContaining({ hasCredit: true }), globals_1.expect.any(Object));
        globals_1.jest
            .mocked(paymentAllocationRepository_1.paymentAllocationRepository.getOutboundAllocationHistory)
            .mockResolvedValueOnce(null);
        await (0, globals_1.expect)(paymentAllocationService_1.paymentAllocationService.getPaymentAlocationHistory({ outboundId: 99 })).rejects.toMatchObject({ errorCode: "OUTBOUND_NOT_FOUND" });
        globals_1.jest.mocked(paymentAllocationRepository_1.paymentAllocationRepository.getOutboundAllocationHistory).mockResolvedValueOnce([
            {
                allocationId: 1,
                surplusId: 1,
                amountAllocation: 9764928,
                paymentMethod: "bank_transfer",
                createdAt: new Date("2026-12-18T06:12:00.000Z"),
            },
        ]);
        const historyRes = await paymentAllocationService_1.paymentAllocationService.getPaymentAlocationHistory({
            outboundId: 100,
        });
        (0, globals_1.expect)(historyRes.data[0].createdAt).toBe("2026-12-18T13:12:00");
    });
    (0, globals_1.it)("customerCreditService: hỗ trợ lưu nhiều ảnh khi tạo, cập nhật (thêm/xóa) và xóa request", async () => {
        globals_1.jest
            .mocked(customer_1.Customer.findByPk)
            .mockResolvedValueOnce({ customerId: "KH1", customerName: "KH A", payment: {} });
        globals_1.jest.mocked(customerCreditRequest_1.CustomerCreditRequest.findOne).mockResolvedValueOnce(null);
        const createdReqObj = {
            requestId: 12,
            customerId: "KH1",
            userId: 2,
            setDataValue: globals_1.jest.fn(),
        };
        globals_1.jest.mocked(customerCreditRequest_1.CustomerCreditRequest.create).mockResolvedValueOnce(createdReqObj);
        await customerCreditService_1.customerCreditService.createCreditRequest({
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
        (0, globals_1.expect)(customerCreditImage_1.CustomerCreditImage.bulkCreate).toHaveBeenCalledWith([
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
        ], globals_1.expect.any(Object));
        await (0, globals_1.expect)(customerCreditService_1.customerCreditService.createCreditRequest({
            currentUser: { userId: 2, role: "user", fullName: "Sale", department: "Sale" },
            customerId: "KH1",
            debtLimit: 50_000_000,
            paymentType: "daily",
            paymentTermDays: 0,
            reason: "Lỗi ảnh",
            images: [{ imageUrl: "", publicId: "customer_credits/x" }],
        })).rejects.toMatchObject({ statusCode: 400, errorCode: "INVALID_IMAGES" });
        const editReqObj = {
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
            save: globals_1.jest.fn(),
        };
        globals_1.jest.mocked(customerCreditRepository_1.customerCreditRepository.findCreditRequestById).mockResolvedValueOnce(editReqObj);
        globals_1.jest
            .mocked(customerCreditImage_1.CustomerCreditImage.findAll)
            .mockResolvedValueOnce([{ imageId: 1, publicId: "customer_credits/a" }]);
        await customerCreditService_1.customerCreditService.updateCreditRequest({
            currentUser: { userId: 2, role: "user", fullName: "Sale", department: "Sale" },
            requestId: 12,
            reason: "Cập nhật ảnh",
            deleteImageIds: [1],
            images: [
                { imageUrl: "https://res.cloudinary.com/demo/image/upload/v1/customer_credits/c.jpg", publicId: "customer_credits/c" },
            ],
        });
        (0, globals_1.expect)(customerCreditImage_1.CustomerCreditImage.destroy).toHaveBeenCalledWith(globals_1.expect.objectContaining({
            where: { requestId: 12, imageId: globals_1.expect.anything() },
        }));
        (0, globals_1.expect)(customerCreditImage_1.CustomerCreditImage.bulkCreate).toHaveBeenLastCalledWith([
            {
                requestId: 12,
                imageUrl: "https://res.cloudinary.com/demo/image/upload/v1/customer_credits/c.jpg",
                publicId: "customer_credits/c",
            },
        ], globals_1.expect.any(Object));
        (0, globals_1.expect)(cloudinary_connect_1.default.api.delete_resources).toHaveBeenCalledWith(["customer_credits/a"]);
        const delReqObj = {
            requestId: 12,
            userId: 2,
            status: "pending",
            destroy: globals_1.jest.fn(),
        };
        globals_1.jest.mocked(customerCreditRepository_1.customerCreditRepository.findCreditRequestById).mockResolvedValueOnce(delReqObj);
        globals_1.jest
            .mocked(customerCreditImage_1.CustomerCreditImage.findAll)
            .mockResolvedValueOnce([{ publicId: "customer_credits/b" }, { publicId: "customer_credits/c" }]);
        await customerCreditService_1.customerCreditService.deleteCreditRequest({
            currentUser: { userId: 2, role: "user", fullName: "Sale", department: "Sale" },
            requestId: 12,
        });
        (0, globals_1.expect)(delReqObj.destroy).toHaveBeenCalled();
        (0, globals_1.expect)(cloudinary_connect_1.default.api.delete_resources).toHaveBeenLastCalledWith([
            "customer_credits/b",
            "customer_credits/c",
        ]);
    });
});
//# sourceMappingURL=debtAndCredit.test.js.map