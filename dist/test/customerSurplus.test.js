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
const globals_1 = require("@jest/globals");
const xlsx = __importStar(require("xlsx"));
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
globals_1.jest.mock("../models/user/user", () => ({ User: { findAll: globals_1.jest.fn(async () => []) } }));
globals_1.jest.mock("../models/order/order", () => ({ Order: { findAll: globals_1.jest.fn(), findOne: globals_1.jest.fn() } }));
globals_1.jest.mock("../models/product/product", () => ({ Product: { findOne: globals_1.jest.fn() } }));
globals_1.jest.mock("../models/customer/customer", () => ({ Customer: { findByPk: globals_1.jest.fn() } }));
globals_1.jest.mock("../models/customer/customerPayment", () => ({
    CustomerPayment: {
        findOrCreate: globals_1.jest.fn(),
        findOne: globals_1.jest.fn(),
    },
}));
globals_1.jest.mock("../models/customer/customerSurplus", () => ({
    CustomerSurplus: {
        create: globals_1.jest.fn(),
        findAll: globals_1.jest.fn(),
        findAndCountAll: globals_1.jest.fn(),
        count: globals_1.jest.fn(),
    },
}));
globals_1.jest.mock("../models/debt/debtDeductionRequest", () => ({
    DebtDeductionRequest: {
        findAll: globals_1.jest.fn(),
        findAndCountAll: globals_1.jest.fn(),
        create: globals_1.jest.fn(),
    },
}));
globals_1.jest.mock("../models/warehouse/outbound/outboundHistory", () => ({ OutboundHistory: {} }));
globals_1.jest.mock("../models/warehouse/payment/paymentAllocation", () => ({
    PaymentAllocation: {
        bulkCreate: globals_1.jest.fn(),
        create: globals_1.jest.fn(),
        count: globals_1.jest.fn(),
    },
}));
globals_1.jest.mock("../models/notification/notification", () => ({
    NotificationModel: { create: globals_1.jest.fn(async () => ({ notificationId: 1 })) },
}));
globals_1.jest.mock("../models/notification/userNotifications", () => ({
    UserNotifications: { create: globals_1.jest.fn(), bulkCreate: globals_1.jest.fn() },
}));
globals_1.jest.mock("../repository/orderRepository", () => ({ orderRepository: {} }));
globals_1.jest.mock("../repository/debt/debtRepository", () => ({
    debtRepository: {
        findOutboundUnpaid: globals_1.jest.fn(),
        bulkUpdateOutboundStatus: globals_1.jest.fn(),
        bulkCreatePaymentAllocation: globals_1.jest.fn(),
        getGroupTotalsByOrderGroups: globals_1.jest.fn(async () => new Map()),
    },
}));
globals_1.jest.mock("../repository/debt/debtDeductionRepository", () => ({
    debtDeductionRepository: {
        getDebtDeductionById: globals_1.jest.fn(),
        buildDebtDeductionOptions: globals_1.jest.fn(),
    },
}));
globals_1.jest.mock("../repository/debt/paymentAllocationRepository", () => ({
    paymentAllocationRepository: {
        getPaymentAllocationById: globals_1.jest.fn(),
    },
}));
globals_1.jest.mock("../repository/debt/customerSurplusRepository", () => ({
    customerSurplusRepo: {
        getAvailableByCustomer: globals_1.jest.fn(),
        getSurplusByIds: globals_1.jest.fn(),
        sumReleasedByRequestIds: globals_1.jest.fn(),
        getSurplusBalancesByCustomers: globals_1.jest.fn(),
        buldSurplusOptions: globals_1.jest.fn(),
    },
}));
const redis_connect_1 = __importDefault(require("../assets/configs/connect/redis.connect"));
const customerPayment_1 = require("../models/customer/customerPayment");
const customerSurplus_1 = require("../models/customer/customerSurplus");
const debtDeductionRequest_1 = require("../models/debt/debtDeductionRequest");
const order_1 = require("../models/order/order");
const paymentAllocation_1 = require("../models/warehouse/payment/paymentAllocation");
const customerSurplusRepository_1 = require("../repository/debt/customerSurplusRepository");
const debtDeductionRepository_1 = require("../repository/debt/debtDeductionRepository");
const debtRepository_1 = require("../repository/debt/debtRepository");
const paymentAllocationRepository_1 = require("../repository/debt/paymentAllocationRepository");
const debtDeductionService_1 = require("../service/debt/debtDeductionService");
const debtManagementService_1 = require("../service/debt/debtManagementService");
const surplusHelper_1 = require("../utils/helper/modelHelper/surplusHelper");
const mockTx = { LOCK: { UPDATE: "UPDATE" } };
const makePaymentRow = (surplusBalance = 0) => {
    const row = { customerId: "KH01", surplusBalance };
    row.update = globals_1.jest.fn(async (values) => {
        Object.assign(row, values);
        return row;
    });
    return row;
};
const makeSurplusRow = (overrides = {}) => {
    const row = {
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
    row.update = globals_1.jest.fn(async (values) => {
        Object.assign(row, values);
        return row;
    });
    return row;
};
const makeOutboundRow = (overrides = {}) => {
    const row = {
        outboundId: 500,
        customerId: "KH01",
        totalPricePayment: 8_000_000,
        paidAmount: 0,
        remainingAmount: 8_000_000,
        status: "unpaid",
        ...overrides,
    };
    row.update = globals_1.jest.fn(async (values) => {
        Object.assign(row, values);
        return row;
    });
    return row;
};
(0, globals_1.describe)("surplusHelper", () => {
    (0, globals_1.beforeEach)(() => {
        globals_1.jest.clearAllMocks();
    });
    (0, globals_1.it)("saveCustomerSurplus bỏ qua khi số tiền < 1đ và lưu + cộng surplusBalance khi >= 1đ", async () => {
        const ignored = await (0, surplusHelper_1.saveCustomerSurplus)({
            customerId: "KH01",
            amount: 0.99,
            sourceType: "DEBT_DEDUCTION",
            transaction: mockTx,
        });
        (0, globals_1.expect)(ignored).toBeNull();
        (0, globals_1.expect)(customerSurplus_1.CustomerSurplus.create).not.toHaveBeenCalled();
        const payment = makePaymentRow(1_000_000);
        globals_1.jest.mocked(customerPayment_1.CustomerPayment.findOrCreate).mockResolvedValueOnce([payment, false]);
        globals_1.jest.mocked(customerPayment_1.CustomerPayment.findOne).mockResolvedValueOnce(payment);
        globals_1.jest
            .mocked(customerSurplus_1.CustomerSurplus.create)
            .mockResolvedValueOnce({ surplusId: 11, initialAmount: 5_000_000 });
        const created = await (0, surplusHelper_1.saveCustomerSurplus)({
            customerId: "KH01",
            amount: 5_000_000,
            sourceType: "DEBT_DEDUCTION",
            requestId: 101,
            paymentMethod: "bank_transfer",
            note: "Dư cấn trừ",
            transaction: mockTx,
        });
        (0, globals_1.expect)(created).toMatchObject({ surplusId: 11 });
        (0, globals_1.expect)(customerPayment_1.CustomerPayment.findOne).toHaveBeenCalledWith({
            where: { customerId: "KH01" },
            transaction: mockTx,
            lock: mockTx.LOCK.UPDATE,
        });
        (0, globals_1.expect)(customerSurplus_1.CustomerSurplus.create).toHaveBeenCalledWith(globals_1.expect.objectContaining({
            customerId: "KH01",
            sourceType: "DEBT_DEDUCTION",
            requestId: 101,
            initialAmount: 5_000_000,
            usedAmount: 0,
            remainingAmount: 5_000_000,
            status: "available",
        }), { transaction: mockTx });
        (0, globals_1.expect)(payment.surplusBalance).toBe(6_000_000);
    });
    (0, globals_1.it)("applyCustomerSurplusToOutbound trừ FIFO nhiều khoản dư, giữ requestId gốc và xử lý ngưỡng < 1đ", async () => {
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
        globals_1.jest.mocked(customerPayment_1.CustomerPayment.findOne).mockResolvedValueOnce(payment);
        globals_1.jest.mocked(customerSurplusRepository_1.customerSurplusRepo.getAvailableByCustomer).mockResolvedValueOnce([s1, s2]);
        const used = await (0, surplusHelper_1.applyCustomerSurplusToOutbound)({
            outbound,
            customerId: "KH01",
            transaction: mockTx,
        });
        (0, globals_1.expect)(used).toBe(7_000_000);
        (0, globals_1.expect)(s1.status).toBe("exhausted");
        (0, globals_1.expect)(s1.remainingAmount).toBe(0);
        (0, globals_1.expect)(s2.status).toBe("exhausted");
        (0, globals_1.expect)(s2.remainingAmount).toBe(0);
        (0, globals_1.expect)(s2.usedAmount).toBe(5_000_000.4);
        (0, globals_1.expect)(paymentAllocation_1.PaymentAllocation.bulkCreate).toHaveBeenCalledWith([
            globals_1.expect.objectContaining({
                outboundId: 500,
                surplusId: 1,
                requestId: 101,
                amountAllocation: 2_000_000,
            }),
            globals_1.expect.objectContaining({
                outboundId: 500,
                surplusId: 2,
                requestId: undefined,
                paymentMethod: "IMPORT",
                amountAllocation: 5_000_000,
            }),
        ], { transaction: mockTx });
        (0, globals_1.expect)(outbound.paidAmount).toBe(7_000_000);
        (0, globals_1.expect)(outbound.remainingAmount).toBe(0);
        (0, globals_1.expect)(outbound.status).toBe("paid");
        (0, globals_1.expect)(payment.surplusBalance).toBe(0);
    });
    (0, globals_1.it)("restoreSurplusAllocations hoàn trả đúng số dư về CustomerSurplus và CustomerPayment.surplusBalance", async () => {
        const payment = makePaymentRow(0);
        const s1 = makeSurplusRow({
            surplusId: 1,
            initialAmount: 5_000_000,
            usedAmount: 5_000_000,
            remainingAmount: 0,
            status: "exhausted",
        });
        globals_1.jest.mocked(customerPayment_1.CustomerPayment.findOne).mockResolvedValueOnce(payment);
        globals_1.jest.mocked(customerSurplusRepository_1.customerSurplusRepo.getSurplusByIds).mockResolvedValueOnce([s1]);
        await (0, surplusHelper_1.restoreSurplusAllocations)({
            surplusAllocations: [{ surplusId: 1, amountAllocation: 3_000_000 }],
            customerId: "KH01",
            transaction: mockTx,
        });
        (0, globals_1.expect)(s1.usedAmount).toBe(2_000_000);
        (0, globals_1.expect)(s1.remainingAmount).toBe(3_000_000);
        (0, globals_1.expect)(s1.status).toBe("available");
        (0, globals_1.expect)(payment.surplusBalance).toBe(3_000_000);
    });
    (0, globals_1.it)("releaseOrderDepositSurplusForGroups (force=false) không xả khi còn đơn active và xả phần thừa khi nhóm đã completed", async () => {
        const deposit = {
            requestId: 205,
            customerId: "KH01",
            orderGroupCode: "100/26/11/D",
            amountRequested: 10_000_000,
            paymentMethod: "MANUAL",
        };
        globals_1.jest.mocked(debtDeductionRequest_1.DebtDeductionRequest.findAll).mockResolvedValueOnce([deposit]);
        globals_1.jest.mocked(order_1.Order.findAll).mockResolvedValueOnce([
            { orderId: "100/26/11/D001", status: "completed" },
            { orderId: "100/26/11/D002", status: "planning" },
            { orderId: "100/26/11/DB001", status: "completed" },
        ]);
        const skipped = await (0, surplusHelper_1.releaseOrderDepositSurplusForGroups)({
            orderIds: ["100/26/11/D001"],
            force: false,
            transaction: mockTx,
        });
        (0, globals_1.expect)(skipped).toEqual([]);
        (0, globals_1.expect)(customerSurplus_1.CustomerSurplus.create).not.toHaveBeenCalled();
        globals_1.jest.mocked(debtDeductionRequest_1.DebtDeductionRequest.findAll).mockResolvedValueOnce([deposit]);
        globals_1.jest.mocked(order_1.Order.findAll).mockResolvedValueOnce([
            { orderId: "100/26/11/D001", status: "completed" },
            { orderId: "100/26/11/D002", status: "completed" },
            { orderId: "100/26/11/DB001", status: "planning" },
        ]);
        globals_1.jest
            .mocked(paymentAllocationRepository_1.paymentAllocationRepository.getPaymentAllocationById)
            .mockResolvedValueOnce([{ requestId: 205, totalAllocated: 8_000_000 }]);
        globals_1.jest.mocked(customerSurplusRepository_1.customerSurplusRepo.sumReleasedByRequestIds).mockResolvedValueOnce(new Map());
        const payment = makePaymentRow(0);
        globals_1.jest.mocked(customerPayment_1.CustomerPayment.findOrCreate).mockResolvedValueOnce([payment, false]);
        globals_1.jest.mocked(customerPayment_1.CustomerPayment.findOne).mockResolvedValueOnce(payment);
        globals_1.jest
            .mocked(customerSurplus_1.CustomerSurplus.create)
            .mockResolvedValueOnce({ surplusId: 99, initialAmount: 2_000_000 });
        const released = await (0, surplusHelper_1.releaseOrderDepositSurplusForGroups)({
            orderIds: ["100/26/11/D002"],
            force: false,
            transaction: mockTx,
        });
        (0, globals_1.expect)(released).toHaveLength(1);
        (0, globals_1.expect)(customerSurplus_1.CustomerSurplus.create).toHaveBeenCalledWith(globals_1.expect.objectContaining({
            customerId: "KH01",
            sourceType: "ORDER_DEPOSIT",
            requestId: 205,
            orderGroupCode: "100/26/11/D",
            initialAmount: 2_000_000,
        }), { transaction: mockTx });
        (0, globals_1.expect)(payment.surplusBalance).toBe(2_000_000);
    });
    (0, globals_1.it)("releaseOrderDepositSurplusForGroups (force=true) chống giải phóng trùng (idempotent)", async () => {
        const deposit = {
            requestId: 205,
            customerId: "KH01",
            orderGroupCode: "100/26/11/D",
            amountRequested: 10_000_000,
            paymentMethod: "MANUAL",
        };
        globals_1.jest.mocked(debtDeductionRequest_1.DebtDeductionRequest.findAll).mockResolvedValueOnce([deposit]);
        globals_1.jest
            .mocked(paymentAllocationRepository_1.paymentAllocationRepository.getPaymentAllocationById)
            .mockResolvedValueOnce([{ requestId: 205, totalAllocated: 8_000_000 }]);
        globals_1.jest
            .mocked(customerSurplusRepository_1.customerSurplusRepo.sumReleasedByRequestIds)
            .mockResolvedValueOnce(new Map([[205, 2_000_000]]));
        const released = await (0, surplusHelper_1.releaseOrderDepositSurplusForGroups)({
            requestIds: [205],
            force: true,
            transaction: mockTx,
        });
        (0, globals_1.expect)(released).toEqual([]);
        (0, globals_1.expect)(customerSurplus_1.CustomerSurplus.create).not.toHaveBeenCalled();
    });
});
(0, globals_1.describe)("debtDeductionService & debtManagementService surplus flows", () => {
    (0, globals_1.beforeEach)(() => {
        globals_1.jest.clearAllMocks();
    });
    (0, globals_1.it)("DUYỆT DEBT_DEDUCTION: KH nợ 35tr nhưng nhập cấn trừ 40tr -> phân bổ 35tr và lưu 5tr tiền dư", async () => {
        const reqObj = {
            requestId: 101,
            requestType: "DEBT_DEDUCTION",
            customerId: "KH01",
            userId: 5,
            amountRequested: 40_000_000,
            paymentMethod: "bank_transfer",
            status: "pending",
            note: "KH chuyển dư 5tr",
            Customer: { customerName: "Công ty A" },
            save: globals_1.jest.fn(),
        };
        globals_1.jest.mocked(debtDeductionRepository_1.debtDeductionRepository.getDebtDeductionById).mockResolvedValueOnce(reqObj);
        globals_1.jest.mocked(debtRepository_1.debtRepository.findOutboundUnpaid).mockResolvedValueOnce([
            { outboundId: 1, customerId: "KH01", paidAmount: 0, remainingAmount: 20_000_000 },
            { outboundId: 2, customerId: "KH01", paidAmount: 0, remainingAmount: 15_000_000 },
        ]);
        const payment = makePaymentRow(0);
        globals_1.jest.mocked(customerPayment_1.CustomerPayment.findOrCreate).mockResolvedValueOnce([payment, false]);
        globals_1.jest.mocked(customerPayment_1.CustomerPayment.findOne).mockResolvedValueOnce(payment);
        globals_1.jest
            .mocked(customerSurplus_1.CustomerSurplus.create)
            .mockResolvedValueOnce({ surplusId: 10, initialAmount: 5_000_000 });
        const res = await debtDeductionService_1.debtDeductionService.updateRequestStatus({
            currentUser: {
                userId: 1,
                role: "manager",
                fullName: "Kế toán trưởng",
                department: "Accountant",
            },
            requestId: 101,
            newStatus: "approved",
        });
        (0, globals_1.expect)(res.allocatedTotal).toBe(35_000_000);
        (0, globals_1.expect)(res.excessAmount).toBe(5_000_000);
        (0, globals_1.expect)(debtRepository_1.debtRepository.bulkUpdateOutboundStatus).toHaveBeenCalledWith(globals_1.expect.arrayContaining([
            globals_1.expect.objectContaining({ outboundId: 1, remainingAmount: 0, status: "paid" }),
            globals_1.expect.objectContaining({ outboundId: 2, remainingAmount: 0, status: "paid" }),
        ]), mockTx);
        (0, globals_1.expect)(customerSurplus_1.CustomerSurplus.create).toHaveBeenCalledWith(globals_1.expect.objectContaining({
            customerId: "KH01",
            sourceType: "DEBT_DEDUCTION",
            requestId: 101,
            initialAmount: 5_000_000,
        }), { transaction: mockTx });
        (0, globals_1.expect)(payment.surplusBalance).toBe(5_000_000);
        (0, globals_1.expect)(reqObj.status).toBe("approved");
    });
    (0, globals_1.it)("DUYỆT DEBT_DEDUCTION: KH nợ 0đ vẫn cho duyệt và lưu toàn bộ 10tr vào CustomerSurplus", async () => {
        const reqObj = {
            requestId: 102,
            requestType: "DEBT_DEDUCTION",
            customerId: "KH01",
            userId: 5,
            amountRequested: 10_000_000,
            paymentMethod: "cash",
            status: "pending",
            save: globals_1.jest.fn(),
        };
        globals_1.jest.mocked(debtDeductionRepository_1.debtDeductionRepository.getDebtDeductionById).mockResolvedValueOnce(reqObj);
        globals_1.jest.mocked(debtRepository_1.debtRepository.findOutboundUnpaid).mockResolvedValueOnce([]);
        const payment = makePaymentRow(0);
        globals_1.jest.mocked(customerPayment_1.CustomerPayment.findOrCreate).mockResolvedValueOnce([payment, false]);
        globals_1.jest.mocked(customerPayment_1.CustomerPayment.findOne).mockResolvedValueOnce(payment);
        globals_1.jest
            .mocked(customerSurplus_1.CustomerSurplus.create)
            .mockResolvedValueOnce({ surplusId: 11, initialAmount: 10_000_000 });
        const res = await debtDeductionService_1.debtDeductionService.updateRequestStatus({
            currentUser: { userId: 1, role: "admin", fullName: "Admin" },
            requestId: 102,
            newStatus: "approved",
        });
        (0, globals_1.expect)(res.allocatedTotal).toBe(0);
        (0, globals_1.expect)(res.excessAmount).toBe(10_000_000);
        (0, globals_1.expect)(debtRepository_1.debtRepository.bulkUpdateOutboundStatus).not.toHaveBeenCalled();
        (0, globals_1.expect)(debtRepository_1.debtRepository.bulkCreatePaymentAllocation).not.toHaveBeenCalled();
        (0, globals_1.expect)(payment.surplusBalance).toBe(10_000_000);
    });
    (0, globals_1.it)("verifyUrgentOtp: duyệt khẩn cấp qua OTP khi vượt nợ cũng lưu phần dư vào CustomerSurplus", async () => {
        redis_connect_1.default.get.mockResolvedValueOnce("4567");
        const reqObj = {
            requestId: 103,
            requestType: "DEBT_DEDUCTION",
            customerId: "KH01",
            amountRequested: 12_000_000,
            paymentMethod: "MANUAL",
            status: "pending",
            save: globals_1.jest.fn(),
        };
        globals_1.jest.mocked(debtDeductionRepository_1.debtDeductionRepository.getDebtDeductionById).mockResolvedValueOnce(reqObj);
        globals_1.jest.mocked(debtRepository_1.debtRepository.findOutboundUnpaid).mockResolvedValueOnce([
            { outboundId: 9, customerId: "KH01", paidAmount: 0, remainingAmount: 8_000_000 },
        ]);
        const payment = makePaymentRow(0);
        globals_1.jest.mocked(customerPayment_1.CustomerPayment.findOrCreate).mockResolvedValueOnce([payment, false]);
        globals_1.jest.mocked(customerPayment_1.CustomerPayment.findOne).mockResolvedValueOnce(payment);
        globals_1.jest
            .mocked(customerSurplus_1.CustomerSurplus.create)
            .mockResolvedValueOnce({ surplusId: 12, initialAmount: 4_000_000 });
        const res = await debtDeductionService_1.debtDeductionService.verifyUrgentOtp({
            username: "Kế toán",
            requestId: 103,
            otp: 4567,
        });
        (0, globals_1.expect)(res.allocatedTotal).toBe(8_000_000);
        (0, globals_1.expect)(res.excessAmount).toBe(4_000_000);
        (0, globals_1.expect)(payment.surplusBalance).toBe(4_000_000);
    });
    (0, globals_1.it)("releaseDepositSurplus: kiểm tra quyền/lỗi và giải phóng thủ công cọc dư thành công", async () => {
        const depReq = {
            requestId: 205,
            requestType: "ORDER_DEPOSIT",
            status: "approved",
            userId: 9,
            customerId: "KH01",
            orderGroupCode: "100/26/11/D",
            amountRequested: 10_000_000,
            paymentMethod: "MANUAL",
        };
        globals_1.jest.mocked(debtDeductionRepository_1.debtDeductionRepository.getDebtDeductionById).mockResolvedValueOnce(depReq);
        await (0, globals_1.expect)(debtDeductionService_1.debtDeductionService.releaseDepositSurplus({
            currentUser: { userId: 88, role: "user", fullName: "Sale B", department: "Sale" },
            requestId: 205,
        })).rejects.toMatchObject({ statusCode: 403, errorCode: "FORBIDDEN_ACTION" });
        globals_1.jest.mocked(debtDeductionRepository_1.debtDeductionRepository.getDebtDeductionById).mockResolvedValueOnce(depReq);
        globals_1.jest.mocked(debtDeductionRequest_1.DebtDeductionRequest.findAll).mockResolvedValueOnce([depReq]);
        globals_1.jest
            .mocked(paymentAllocationRepository_1.paymentAllocationRepository.getPaymentAllocationById)
            .mockResolvedValueOnce([{ requestId: 205, totalAllocated: 10_000_000 }]);
        globals_1.jest.mocked(customerSurplusRepository_1.customerSurplusRepo.sumReleasedByRequestIds).mockResolvedValueOnce(new Map());
        await (0, globals_1.expect)(debtDeductionService_1.debtDeductionService.releaseDepositSurplus({
            currentUser: { userId: 1, role: "admin", fullName: "Admin" },
            requestId: 205,
        })).rejects.toMatchObject({ errorCode: "NO_SURPLUS_TO_RELEASE" });
        globals_1.jest.mocked(debtDeductionRepository_1.debtDeductionRepository.getDebtDeductionById).mockResolvedValueOnce(depReq);
        globals_1.jest.mocked(debtDeductionRequest_1.DebtDeductionRequest.findAll).mockResolvedValueOnce([depReq]);
        globals_1.jest
            .mocked(paymentAllocationRepository_1.paymentAllocationRepository.getPaymentAllocationById)
            .mockResolvedValueOnce([{ requestId: 205, totalAllocated: 7_000_000 }]);
        globals_1.jest.mocked(customerSurplusRepository_1.customerSurplusRepo.sumReleasedByRequestIds).mockResolvedValueOnce(new Map());
        const payment = makePaymentRow(0);
        globals_1.jest.mocked(customerPayment_1.CustomerPayment.findOrCreate).mockResolvedValueOnce([payment, false]);
        globals_1.jest.mocked(customerPayment_1.CustomerPayment.findOne).mockResolvedValueOnce(payment);
        globals_1.jest
            .mocked(customerSurplus_1.CustomerSurplus.create)
            .mockResolvedValueOnce({ surplusId: 55, initialAmount: 3_000_000 });
        const ok = await debtDeductionService_1.debtDeductionService.releaseDepositSurplus({
            currentUser: { userId: 1, role: "admin", fullName: "Admin" },
            requestId: 205,
        });
        (0, globals_1.expect)(ok.releasedAmount).toBe(3_000_000);
        (0, globals_1.expect)(payment.surplusBalance).toBe(3_000_000);
    });
    (0, globals_1.it)("cancelDepositRequest chặn hủy khi cọc đã giải phóng sang CustomerSurplus", async () => {
        globals_1.jest.mocked(debtDeductionRepository_1.debtDeductionRepository.getDebtDeductionById).mockResolvedValueOnce({
            requestId: 205,
            requestType: "ORDER_DEPOSIT",
            status: "approved",
            userId: 9,
        });
        globals_1.jest.mocked(paymentAllocation_1.PaymentAllocation.count).mockResolvedValueOnce(0);
        globals_1.jest.mocked(customerSurplus_1.CustomerSurplus.count).mockResolvedValueOnce(1);
        await (0, globals_1.expect)(debtDeductionService_1.debtDeductionService.cancelDepositRequest({
            currentUser: { userId: 1, role: "admin", fullName: "Admin" },
            requestId: 205,
        })).rejects.toMatchObject({ errorCode: "DEPOSIT_ALREADY_ALLOCATED" });
    });
    (0, globals_1.it)("debtManagementService: paymentDebtByCustomerId, importAmountPaymentFromExcel & getCustomerSurpluses", async () => {
        globals_1.jest.mocked(debtRepository_1.debtRepository.findOutboundUnpaid).mockResolvedValueOnce([
            { outboundId: 1, customerId: "KH01", paidAmount: 0, remainingAmount: 3_000_000 },
        ]);
        const p1 = makePaymentRow(0);
        globals_1.jest.mocked(customerPayment_1.CustomerPayment.findOrCreate).mockResolvedValueOnce([p1, false]);
        globals_1.jest.mocked(customerPayment_1.CustomerPayment.findOne).mockResolvedValueOnce(p1);
        globals_1.jest
            .mocked(customerSurplus_1.CustomerSurplus.create)
            .mockResolvedValueOnce({ surplusId: 70, initialAmount: 2_000_000 });
        const payRes = await debtManagementService_1.debtManagementService.paymentDebtByCustomerId({
            customerId: "KH01",
            amount: 5_000_000,
            paymentMethod: "MANUAL",
        });
        (0, globals_1.expect)(payRes.allocatedTotal).toBe(3_000_000);
        (0, globals_1.expect)(payRes.excessAmount).toBe(2_000_000);
        (0, globals_1.expect)(customerSurplus_1.CustomerSurplus.create).toHaveBeenCalledWith(globals_1.expect.objectContaining({ sourceType: "DIRECT_PAYMENT", initialAmount: 2_000_000 }), { transaction: mockTx });
        const wb = xlsx.utils.book_new();
        xlsx.utils.book_append_sheet(wb, xlsx.utils.json_to_sheet([{ "Mã Khách Hàng": "KH02", "Số tiền thu": 4_500_000 }]), "Sheet1");
        const buf = xlsx.write(wb, { type: "buffer", bookType: "xlsx" });
        globals_1.jest.mocked(debtRepository_1.debtRepository.findOutboundUnpaid).mockResolvedValueOnce([
            { outboundId: 2, customerId: "KH02", paidAmount: 0, remainingAmount: 3_000_000 },
        ]);
        const p2 = makePaymentRow(0);
        globals_1.jest.mocked(customerPayment_1.CustomerPayment.findOrCreate).mockResolvedValueOnce([p2, false]);
        globals_1.jest.mocked(customerPayment_1.CustomerPayment.findOne).mockResolvedValueOnce(p2);
        globals_1.jest
            .mocked(customerSurplus_1.CustomerSurplus.create)
            .mockResolvedValueOnce({ surplusId: 71, initialAmount: 1_500_000 });
        const impRes = await debtManagementService_1.debtManagementService.importAmountPaymentFromExcel(buf);
        (0, globals_1.expect)(impRes.totalAllocatedAmount).toBe(3_000_000);
        (0, globals_1.expect)(impRes.totalSurplusSaved).toBe(1_500_000);
        globals_1.jest
            .mocked(customerSurplusRepository_1.customerSurplusRepo.buldSurplusOptions)
            .mockReturnValueOnce({ where: { customerId: "KH01" } });
        globals_1.jest.mocked(customerSurplus_1.CustomerSurplus.findAndCountAll).mockResolvedValueOnce({
            rows: [{ surplusId: 70 }],
            count: 1,
        });
        const listRes = await debtManagementService_1.debtManagementService.getCustomerSurpluses({
            page: 1,
            pageSize: 20,
            customerId: "KH01",
        });
        (0, globals_1.expect)(listRes.totalRecords).toBe(1);
        (0, globals_1.expect)(listRes.data).toHaveLength(1);
    });
});
//# sourceMappingURL=customerSurplus.test.js.map