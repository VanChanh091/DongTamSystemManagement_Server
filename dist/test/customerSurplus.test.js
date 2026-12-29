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
const sequelize_1 = require("sequelize");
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
globals_1.jest.mock("../service/system/meiliService", () => ({
    meiliService: {
        syncOrUpdateMeiliData: globals_1.jest.fn(async () => undefined),
        deleteMeiliData: globals_1.jest.fn(async () => undefined),
    },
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
globals_1.jest.mock("../models/warehouse/inventory/inventory", () => ({
    Inventory: { findAll: globals_1.jest.fn(async () => []) },
}));
globals_1.jest.mock("../models/customer/customerSurplus", () => ({
    CustomerSurplus: {
        create: globals_1.jest.fn(),
        bulkCreate: globals_1.jest.fn(),
        update: globals_1.jest.fn(),
        findAll: globals_1.jest.fn(),
        findAndCountAll: globals_1.jest.fn(),
        count: globals_1.jest.fn(),
        destroy: globals_1.jest.fn(),
    },
}));
globals_1.jest.mock("../models/debt/debtDeductionRequest", () => ({
    DebtDeductionRequest: {
        findAll: globals_1.jest.fn(),
        findAndCountAll: globals_1.jest.fn(),
        create: globals_1.jest.fn(),
        sum: globals_1.jest.fn(async () => 0),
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
        getGroupTotalByOrderGroup: globals_1.jest.fn(async () => ({ totalPriceVAT: 0, itemCount: 0 })),
    },
}));
globals_1.jest.mock("../repository/debt/debtDeductionRepository", () => ({
    debtDeductionRepository: {
        getDebtDeductionById: globals_1.jest.fn(),
        buildDebtDeductionOptions: globals_1.jest.fn(),
        syncDebtDeductionForMeili: globals_1.jest.fn(async () => null),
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
        getSurplusBalancesByCustomers: globals_1.jest.fn(),
        buldSurplusOptions: globals_1.jest.fn(),
    },
}));
const redis_connect_1 = __importDefault(require("../assets/configs/connect/redis.connect"));
const customer_1 = require("../models/customer/customer");
const customerPayment_1 = require("../models/customer/customerPayment");
const customerSurplus_1 = require("../models/customer/customerSurplus");
const debtDeductionRequest_1 = require("../models/debt/debtDeductionRequest");
const inventory_1 = require("../models/warehouse/inventory/inventory");
const order_1 = require("../models/order/order");
const paymentAllocation_1 = require("../models/warehouse/payment/paymentAllocation");
const customerSurplusRepository_1 = require("../repository/debt/customerSurplusRepository");
const debtDeductionRepository_1 = require("../repository/debt/debtDeductionRepository");
const debtRepository_1 = require("../repository/debt/debtRepository");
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
    (0, globals_1.it)("saveCustomerSurpluses khóa CustomerPayment 1 lần, bulkCreate theo lô và cộng tổng surplusBalance", async () => {
        const emptyRes = await (0, surplusHelper_1.saveCustomerSurpluses)({
            customerId: "KH01",
            items: [{ amount: 0.5, sourceType: "PAYMENT_REVERSAL" }],
            transaction: mockTx,
        });
        (0, globals_1.expect)(emptyRes).toEqual([]);
        (0, globals_1.expect)(customerSurplus_1.CustomerSurplus.bulkCreate).not.toHaveBeenCalled();
        const payment = makePaymentRow(1_000_000);
        globals_1.jest.mocked(customerPayment_1.CustomerPayment.findOrCreate).mockResolvedValueOnce([payment, false]);
        globals_1.jest.mocked(customerPayment_1.CustomerPayment.findOne).mockResolvedValueOnce(payment);
        globals_1.jest.mocked(customerSurplus_1.CustomerSurplus.bulkCreate).mockResolvedValueOnce([
            { surplusId: 21, initialAmount: 3_000_000 },
            { surplusId: 22, initialAmount: 7_000_000 },
        ]);
        const created = await (0, surplusHelper_1.saveCustomerSurpluses)({
            customerId: "KH01",
            items: [
                {
                    amount: 3_000_000,
                    sourceType: "ORDER_DEPOSIT",
                    requestId: 100,
                    orderGroupCode: "990/12/26/D",
                    paymentMethod: "bank_transfer",
                    note: "Hoàn cọc đơn 990/12/26/D",
                },
                {
                    amount: 7_000_000,
                    sourceType: "PAYMENT_REVERSAL",
                    paymentMethod: "MANUAL",
                    note: "Hoàn tiền dư tự do",
                },
                {
                    amount: 0.4,
                    sourceType: "PAYMENT_REVERSAL",
                },
            ],
            transaction: mockTx,
        });
        (0, globals_1.expect)(created).toHaveLength(2);
        (0, globals_1.expect)(customerPayment_1.CustomerPayment.findOne).toHaveBeenCalledTimes(1);
        (0, globals_1.expect)(customerSurplus_1.CustomerSurplus.bulkCreate).toHaveBeenCalledWith([
            globals_1.expect.objectContaining({
                customerId: "KH01",
                sourceType: "ORDER_DEPOSIT",
                requestId: 100,
                orderGroupCode: "990/12/26/D",
                paymentMethod: "bank_transfer",
                initialAmount: 3_000_000,
                remainingAmount: 3_000_000,
                status: "available",
            }),
            globals_1.expect.objectContaining({
                customerId: "KH01",
                sourceType: "PAYMENT_REVERSAL",
                requestId: null,
                orderGroupCode: null,
                paymentMethod: "MANUAL",
                initialAmount: 7_000_000,
                remainingAmount: 7_000_000,
                status: "available",
            }),
        ], { transaction: mockTx });
        (0, globals_1.expect)(payment.surplusBalance).toBe(11_000_000);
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
    (0, globals_1.it)("Cách A: cọc đơn A chưa xong KHÔNG trừ cho đơn B; khi đơn A đã xong và còn dư sẽ tự trừ cho B", async () => {
        // Case 1: Đơn A (100/26/11/D) cọc 10tr nhưng chưa xuất đủ SL (đã xuất 0 / 100) -> PXK đơn B KHÔNG được lấy cọc A
        const payment1 = makePaymentRow(10_000_000);
        const depositA = makeSurplusRow({
            surplusId: 10,
            sourceType: "ORDER_DEPOSIT",
            requestId: 205,
            orderGroupCode: "100/26/11/D",
            initialAmount: 10_000_000,
            remainingAmount: 10_000_000,
        });
        const outboundB1 = makeOutboundRow({ outboundId: 601, remainingAmount: 8_000_000, paidAmount: 0 });
        globals_1.jest.mocked(customerPayment_1.CustomerPayment.findOne).mockResolvedValueOnce(payment1);
        globals_1.jest.mocked(customerSurplusRepository_1.customerSurplusRepo.getAvailableByCustomer).mockResolvedValueOnce([depositA]);
        globals_1.jest.mocked(order_1.Order.findAll).mockResolvedValueOnce([
            { orderId: "100/26/11/D001", status: "planning", quantityCustomer: 100 },
        ]);
        globals_1.jest.mocked(inventory_1.Inventory.findAll).mockResolvedValueOnce([
            { orderId: "100/26/11/D001", totalQtyOutbound: 0 },
        ]);
        const usedB1 = await (0, surplusHelper_1.applyCustomerSurplusToOutbound)({
            outbound: outboundB1,
            customerId: "KH01",
            groupAmountMap: new Map([["200/26/11/D", 8_000_000]]),
            transaction: mockTx,
        });
        (0, globals_1.expect)(usedB1).toBe(0);
        (0, globals_1.expect)(paymentAllocation_1.PaymentAllocation.bulkCreate).not.toHaveBeenCalled();
        (0, globals_1.expect)(depositA.remainingAmount).toBe(10_000_000);
        (0, globals_1.expect)(payment1.surplusBalance).toBe(10_000_000);
        // Case 2: Xuất PXK gộp 6tr đơn A (hoàn tất 100/100 của A) + 5tr đơn B -> Lượt 1 trừ 6tr cho A, Lượt 2 thấy A đã xong -> bốc nốt 4tr dư cho B
        const payment2 = makePaymentRow(10_000_000);
        const depositA2 = makeSurplusRow({
            surplusId: 10,
            sourceType: "ORDER_DEPOSIT",
            requestId: 205,
            orderGroupCode: "100/26/11/D",
            initialAmount: 10_000_000,
            remainingAmount: 10_000_000,
        });
        const outboundMixed = makeOutboundRow({ outboundId: 602, remainingAmount: 11_000_000, paidAmount: 0 });
        globals_1.jest.mocked(customerPayment_1.CustomerPayment.findOne).mockResolvedValueOnce(payment2);
        globals_1.jest.mocked(customerSurplusRepository_1.customerSurplusRepo.getAvailableByCustomer).mockResolvedValueOnce([depositA2]);
        globals_1.jest.mocked(order_1.Order.findAll).mockResolvedValueOnce([
            { orderId: "100/26/11/D001", status: "planning", quantityCustomer: 100 },
        ]);
        globals_1.jest.mocked(inventory_1.Inventory.findAll).mockResolvedValueOnce([
            { orderId: "100/26/11/D001", totalQtyOutbound: 0 },
        ]);
        const usedMixed = await (0, surplusHelper_1.applyCustomerSurplusToOutbound)({
            outbound: outboundMixed,
            customerId: "KH01",
            groupAmountMap: new Map([
                ["100/26/11/D", 6_000_000],
                ["200/26/11/D", 5_000_000],
            ]),
            pendingOutboundQtyByOrder: new Map([["100/26/11/D001", 100]]),
            transaction: mockTx,
        });
        (0, globals_1.expect)(usedMixed).toBe(10_000_000);
        (0, globals_1.expect)(depositA2.status).toBe("exhausted");
        (0, globals_1.expect)(depositA2.remainingAmount).toBe(0);
        (0, globals_1.expect)(outboundMixed.paidAmount).toBe(10_000_000);
        (0, globals_1.expect)(outboundMixed.remainingAmount).toBe(1_000_000);
        (0, globals_1.expect)(outboundMixed.status).toBe("partial");
        (0, globals_1.expect)(payment2.surplusBalance).toBe(0);
    });
    (0, globals_1.it)("revokeApprovedOrderDepositSurplus hoàn tác tiền dư khi hủy cọc chưa sử dụng và chặn khi đã dùng", async () => {
        const payment = makePaymentRow(10_000_000);
        globals_1.jest.mocked(customerPayment_1.CustomerPayment.findOne).mockResolvedValueOnce(payment);
        globals_1.jest.mocked(customerSurplus_1.CustomerSurplus.findAll).mockResolvedValueOnce([
            { surplusId: 55, initialAmount: 10_000_000, usedAmount: 0, remainingAmount: 10_000_000, status: "available" },
        ]);
        globals_1.jest.mocked(paymentAllocation_1.PaymentAllocation.count).mockResolvedValue(0);
        await (0, surplusHelper_1.revokeApprovedOrderDepositSurplus)({ requestId: 205, customerId: "KH01", transaction: mockTx });
        (0, globals_1.expect)(customerSurplus_1.CustomerSurplus.destroy).toHaveBeenCalledWith({
            where: { surplusId: { [sequelize_1.Op.in]: [55] } },
            transaction: mockTx,
        });
        (0, globals_1.expect)(payment.surplusBalance).toBe(0);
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
    (0, globals_1.it)("DUYỆT ORDER_DEPOSIT: đưa ngay toàn bộ tiền cọc vào CustomerSurplus & CustomerPayment.surplusBalance", async () => {
        const depReq = {
            requestId: 205,
            requestType: "ORDER_DEPOSIT",
            status: "pending",
            userId: 9,
            customerId: "KH01",
            orderGroupCode: "100/26/11/D",
            amountRequested: 10_000_000,
            paymentMethod: "bank_transfer",
            Customer: { customerName: "Công ty A" },
            save: globals_1.jest.fn(),
        };
        const payment = makePaymentRow(0);
        globals_1.jest.mocked(debtDeductionRepository_1.debtDeductionRepository.getDebtDeductionById).mockResolvedValueOnce(depReq);
        globals_1.jest.mocked(order_1.Order.findAll).mockResolvedValueOnce([
            { orderId: "100/26/11/D001", status: "accept" },
        ]);
        globals_1.jest.mocked(customerPayment_1.CustomerPayment.findOrCreate).mockResolvedValueOnce([payment, false]);
        globals_1.jest.mocked(customerPayment_1.CustomerPayment.findOne).mockResolvedValueOnce(payment);
        globals_1.jest
            .mocked(customerSurplus_1.CustomerSurplus.create)
            .mockResolvedValueOnce({ surplusId: 55, initialAmount: 10_000_000 });
        const res = await debtDeductionService_1.debtDeductionService.updateRequestStatus({
            currentUser: { userId: 1, role: "manager", fullName: "Kế toán", department: "Accountant" },
            requestId: 205,
            newStatus: "approved",
        });
        (0, globals_1.expect)(depReq.status).toBe("approved");
        (0, globals_1.expect)(customerSurplus_1.CustomerSurplus.create).toHaveBeenCalledWith(globals_1.expect.objectContaining({
            customerId: "KH01",
            sourceType: "ORDER_DEPOSIT",
            requestId: 205,
            orderGroupCode: "100/26/11/D",
            initialAmount: 10_000_000,
        }), { transaction: mockTx });
        (0, globals_1.expect)(payment.surplusBalance).toBe(10_000_000);
        (0, globals_1.expect)(res.orderGroupCode).toBe("100/26/11/D");
    });
    (0, globals_1.it)("cancelDepositRequest chặn hủy khi cọc đã bị trừ vào PXK và cho hủy hoàn tác khi chưa sử dụng", async () => {
        globals_1.jest.mocked(debtDeductionRepository_1.debtDeductionRepository.getDebtDeductionById).mockResolvedValueOnce({
            requestId: 205,
            requestType: "ORDER_DEPOSIT",
            customerId: "KH01",
            status: "approved",
            userId: 9,
        });
        globals_1.jest.mocked(customerPayment_1.CustomerPayment.findOne).mockResolvedValueOnce(makePaymentRow(10_000_000));
        globals_1.jest.mocked(customerSurplus_1.CustomerSurplus.findAll).mockResolvedValueOnce([
            { surplusId: 55, initialAmount: 10_000_000, usedAmount: 4_000_000, remainingAmount: 6_000_000, status: "available" },
        ]);
        globals_1.jest.mocked(paymentAllocation_1.PaymentAllocation.count).mockResolvedValueOnce(1).mockResolvedValueOnce(1);
        await (0, globals_1.expect)(debtDeductionService_1.debtDeductionService.cancelDepositRequest({
            currentUser: { userId: 1, role: "admin", fullName: "Admin" },
            requestId: 205,
        })).rejects.toMatchObject({ errorCode: "DEPOSIT_ALREADY_ALLOCATED" });
        // Chưa dùng -> cho phép hủy và hoàn tác surplusBalance
        const depReq2 = {
            requestId: 206,
            requestType: "ORDER_DEPOSIT",
            customerId: "KH01",
            status: "approved",
            userId: 9,
            save: globals_1.jest.fn(),
        };
        const payment2 = makePaymentRow(10_000_000);
        globals_1.jest.mocked(debtDeductionRepository_1.debtDeductionRepository.getDebtDeductionById).mockResolvedValueOnce(depReq2);
        globals_1.jest.mocked(customerPayment_1.CustomerPayment.findOne).mockResolvedValueOnce(payment2);
        globals_1.jest.mocked(customerSurplus_1.CustomerSurplus.findAll).mockResolvedValueOnce([
            { surplusId: 56, initialAmount: 10_000_000, usedAmount: 0, remainingAmount: 10_000_000, status: "available" },
        ]);
        globals_1.jest.mocked(paymentAllocation_1.PaymentAllocation.count).mockResolvedValue(0);
        const cancelRes = await debtDeductionService_1.debtDeductionService.cancelDepositRequest({
            currentUser: { userId: 1, role: "admin", fullName: "Admin" },
            requestId: 206,
            reason: "Khách hủy cọc",
        });
        (0, globals_1.expect)(depReq2.status).toBe("cancelled");
        (0, globals_1.expect)(payment2.surplusBalance).toBe(0);
        (0, globals_1.expect)(cancelRes.message).toContain("#206");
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
        // Không truyền page/pageSize -> dùng findAll trả toàn bộ
        globals_1.jest
            .mocked(customerSurplusRepository_1.customerSurplusRepo.buldSurplusOptions)
            .mockReturnValueOnce({ where: { status: "available" } });
        globals_1.jest.mocked(customerSurplus_1.CustomerSurplus.findAll).mockResolvedValueOnce([{ surplusId: 70 }, { surplusId: 71 }]);
        const allRes = await debtManagementService_1.debtManagementService.getCustomerSurpluses({ status: "available" });
        (0, globals_1.expect)(allRes.totalRecords).toBe(2);
        (0, globals_1.expect)(allRes.data).toHaveLength(2);
    });
});
(0, globals_1.describe)("Surplus-funded Order Deposit (>= 30%)", () => {
    (0, globals_1.beforeEach)(() => {
        globals_1.jest.clearAllMocks();
        globals_1.jest.mocked(debtDeductionRequest_1.DebtDeductionRequest.sum).mockResolvedValue(0);
    });
    (0, globals_1.it)("getAvailableSurplusSummaryForDeposit loại trừ cọc đơn đang chạy, gộp cọc đơn đã xong và trừ phiếu cọc tiền dư đang pending", async () => {
        const freeDebt = makeSurplusRow({
            surplusId: 1,
            sourceType: "DEBT_DEDUCTION",
            remainingAmount: 40_000_000,
        });
        const activeOrderDeposit = makeSurplusRow({
            surplusId: 2,
            sourceType: "ORDER_DEPOSIT",
            orderGroupCode: "100/26/12/D",
            remainingAmount: 60_000_000,
        });
        const finishedOrderDeposit = makeSurplusRow({
            surplusId: 3,
            sourceType: "ORDER_DEPOSIT",
            orderGroupCode: "099/26/12/D",
            remainingAmount: 5_000_000,
        });
        globals_1.jest
            .mocked(customerSurplusRepository_1.customerSurplusRepo.getAvailableByCustomer)
            .mockResolvedValueOnce([freeDebt, activeOrderDeposit, finishedOrderDeposit]);
        globals_1.jest.mocked(order_1.Order.findAll).mockResolvedValueOnce([
            { orderId: "100/26/12/D001", status: "accept", quantityCustomer: 100 },
            { orderId: "099/26/12/D001", status: "completed", quantityCustomer: 50 },
        ]);
        globals_1.jest
            .mocked(inventory_1.Inventory.findAll)
            .mockResolvedValueOnce([{ orderId: "100/26/12/D001", totalQtyOutbound: 20 }]);
        globals_1.jest.mocked(debtDeductionRequest_1.DebtDeductionRequest.sum).mockResolvedValueOnce(10_000_000);
        const summary = await (0, surplusHelper_1.getAvailableSurplusSummaryForDeposit)({
            customerId: "KH01",
            excludeRequestId: 999,
        });
        (0, globals_1.expect)(summary).toEqual({
            customerId: "KH01",
            totalSurplusBalance: 105_000_000,
            lockedDepositBalance: 60_000_000,
            freeSurplusBalance: 45_000_000,
            pendingSurplusDeposit: 10_000_000,
            usableSurplusForDeposit: 35_000_000,
        });
        (0, globals_1.expect)(debtDeductionRequest_1.DebtDeductionRequest.sum).toHaveBeenCalledWith("amountRequested", {
            where: {
                customerId: "KH01",
                requestType: "ORDER_DEPOSIT",
                paymentMethod: "surplus",
                status: "pending",
                requestId: { [sequelize_1.Op.ne]: 999 },
            },
            transaction: undefined,
        });
    });
    (0, globals_1.it)("createRequest chặn paymentMethod='surplus' cho DEBT_DEDUCTION và kiểm tra chặt ngưỡng 30% / tiền dư khả dụng / tổng đơn", async () => {
        const saleUser = { userId: 10, fullName: "Sale A", department: "Sale" };
        // 1. Sai loại yêu cầu
        await (0, globals_1.expect)(debtDeductionService_1.debtDeductionService.createRequest({
            currentUser: saleUser,
            customerId: "KH01",
            amountRequested: 30_000_000,
            paymentMethod: "surplus",
            requestType: "DEBT_DEDUCTION",
        })).rejects.toMatchObject({ errorCode: "INVALID_PAYMENT_METHOD" });
        // Setup chung cho các case ORDER_DEPOSIT (đơn B = 150tr -> 30% = 45tr; có 60tr khóa cọc đơn A + 40tr dư tự do)
        const setupCustomerAndOrder = (groupTotal, freeAmount, lockedAmount = 60_000_000) => {
            globals_1.jest.mocked(customer_1.Customer.findByPk).mockResolvedValueOnce({
                customerId: "KH01",
                customerName: "Công ty A",
            });
            globals_1.jest
                .mocked(order_1.Order.findAll)
                .mockResolvedValueOnce([
                { orderId: "200/26/12/D001", customerId: "KH01", status: "pending" },
            ]);
            if (lockedAmount > 0) {
                globals_1.jest
                    .mocked(order_1.Order.findAll)
                    .mockResolvedValueOnce([
                    { orderId: "100/26/12/D001", status: "accept", quantityCustomer: 100 },
                ]);
                globals_1.jest
                    .mocked(inventory_1.Inventory.findAll)
                    .mockResolvedValueOnce([{ orderId: "100/26/12/D001", totalQtyOutbound: 0 }]);
            }
            globals_1.jest.mocked(debtRepository_1.debtRepository.getGroupTotalByOrderGroup).mockResolvedValueOnce({
                totalPriceVAT: groupTotal,
                itemCount: 1,
            });
            const surpluses = [];
            if (freeAmount > 0) {
                surpluses.push(makeSurplusRow({ surplusId: 1, sourceType: "DEBT_DEDUCTION", remainingAmount: freeAmount }));
            }
            if (lockedAmount > 0) {
                surpluses.push(makeSurplusRow({
                    surplusId: 2,
                    sourceType: "ORDER_DEPOSIT",
                    orderGroupCode: "100/26/12/D",
                    remainingAmount: lockedAmount,
                }));
            }
            globals_1.jest.mocked(customerSurplusRepository_1.customerSurplusRepo.getAvailableByCustomer).mockResolvedValueOnce(surpluses);
            globals_1.jest.mocked(debtDeductionRequest_1.DebtDeductionRequest.sum).mockResolvedValueOnce(0);
        };
        // 2. Tiền dư khả dụng (40tr) < 30% đơn 150tr (45tr) -> chặn dù tổng surplusBalance = 100tr
        setupCustomerAndOrder(150_000_000, 40_000_000, 60_000_000);
        await (0, globals_1.expect)(debtDeductionService_1.debtDeductionService.createRequest({
            currentUser: saleUser,
            customerId: "KH01",
            amountRequested: 40_000_000,
            paymentMethod: "surplus",
            requestType: "ORDER_DEPOSIT",
            orderGroupCode: "200/26/12/D",
        })).rejects.toMatchObject({ errorCode: "INSUFFICIENT_SURPLUS_FOR_DEPOSIT" });
        // 3. Đủ dư (40tr >= 30tr của đơn 100tr), nhưng Sale nhập < 30% (20tr) -> chặn
        setupCustomerAndOrder(100_000_000, 40_000_000, 60_000_000);
        await (0, globals_1.expect)(debtDeductionService_1.debtDeductionService.createRequest({
            currentUser: saleUser,
            customerId: "KH01",
            amountRequested: 20_000_000,
            paymentMethod: "surplus",
            requestType: "ORDER_DEPOSIT",
            orderGroupCode: "200/26/12/D",
        })).rejects.toMatchObject({ errorCode: "SURPLUS_DEPOSIT_BELOW_MINIMUM" });
        // 4. Nhập vượt tiền dư khả dụng (50tr > 40tr) -> chặn
        setupCustomerAndOrder(100_000_000, 40_000_000, 60_000_000);
        await (0, globals_1.expect)(debtDeductionService_1.debtDeductionService.createRequest({
            currentUser: saleUser,
            customerId: "KH01",
            amountRequested: 50_000_000,
            paymentMethod: "surplus",
            requestType: "ORDER_DEPOSIT",
            orderGroupCode: "200/26/12/D",
        })).rejects.toMatchObject({ errorCode: "INSUFFICIENT_SURPLUS" });
        // 5. Nhập vượt tổng giá trị đơn hàng (120tr > 100tr dù dư 150tr) -> chặn
        setupCustomerAndOrder(100_000_000, 150_000_000, 0);
        await (0, globals_1.expect)(debtDeductionService_1.debtDeductionService.createRequest({
            currentUser: saleUser,
            customerId: "KH01",
            amountRequested: 120_000_000,
            paymentMethod: "surplus",
            requestType: "ORDER_DEPOSIT",
            orderGroupCode: "200/26/12/D",
        })).rejects.toMatchObject({ errorCode: "DEPOSIT_EXCEEDS_ORDER_TOTAL" });
        // 6. Hợp lệ (35tr nằm trong [30tr, 40tr] của đơn 100tr) -> tạo thành công
        setupCustomerAndOrder(100_000_000, 40_000_000, 60_000_000);
        globals_1.jest.mocked(debtDeductionRequest_1.DebtDeductionRequest.create).mockResolvedValueOnce({
            requestId: 301,
            requestType: "ORDER_DEPOSIT",
            paymentMethod: "surplus",
            orderGroupCode: "200/26/12/D",
            amountRequested: 35_000_000,
            status: "pending",
        });
        const created = await debtDeductionService_1.debtDeductionService.createRequest({
            currentUser: saleUser,
            customerId: "KH01",
            amountRequested: 35_000_000,
            paymentMethod: "surplus",
            requestType: "ORDER_DEPOSIT",
            orderGroupCode: "200/26/12/D",
        });
        (0, globals_1.expect)(created.data).toMatchObject({
            requestId: 301,
            paymentMethod: "surplus",
            amountRequested: 35_000_000,
        });
    });
    (0, globals_1.it)("DUYỆT ORDER_DEPOSIT bằng tiền dư: trừ FIFO tiền dư tự do, tạo ORDER_DEPOSIT cho đơn chỉ định và giữ nguyên surplusBalance", async () => {
        const depReq = {
            requestId: 401,
            requestType: "ORDER_DEPOSIT",
            status: "pending",
            userId: 9,
            customerId: "KH01",
            orderGroupCode: "200/26/12/D",
            amountRequested: 35_000_000,
            paymentMethod: "surplus",
            note: "Cọc từ tiền dư",
            Customer: { customerName: "Công ty A" },
            save: globals_1.jest.fn(),
        };
        const payment = makePaymentRow(100_000_000);
        const free1 = makeSurplusRow({
            surplusId: 10,
            sourceType: "DEBT_DEDUCTION",
            initialAmount: 20_000_000,
            usedAmount: 0,
            remainingAmount: 20_000_000,
        });
        const free2 = makeSurplusRow({
            surplusId: 11,
            sourceType: "DIRECT_PAYMENT",
            initialAmount: 20_000_000,
            usedAmount: 0,
            remainingAmount: 20_000_000,
        });
        const lockedOther = makeSurplusRow({
            surplusId: 12,
            sourceType: "ORDER_DEPOSIT",
            orderGroupCode: "100/26/12/D",
            initialAmount: 60_000_000,
            usedAmount: 0,
            remainingAmount: 60_000_000,
        });
        globals_1.jest.mocked(debtDeductionRepository_1.debtDeductionRepository.getDebtDeductionById).mockResolvedValueOnce(depReq);
        globals_1.jest
            .mocked(order_1.Order.findAll)
            .mockResolvedValueOnce([{ orderId: "200/26/12/D001", status: "pending" }])
            .mockResolvedValueOnce([{ orderId: "100/26/12/D001", status: "accept", quantityCustomer: 100 }]);
        globals_1.jest
            .mocked(inventory_1.Inventory.findAll)
            .mockResolvedValueOnce([{ orderId: "100/26/12/D001", totalQtyOutbound: 10 }]);
        globals_1.jest.mocked(debtRepository_1.debtRepository.getGroupTotalByOrderGroup).mockResolvedValueOnce({
            totalPriceVAT: 100_000_000,
            itemCount: 1,
        });
        globals_1.jest.mocked(customerPayment_1.CustomerPayment.findOne).mockResolvedValueOnce(payment);
        globals_1.jest
            .mocked(customerSurplusRepository_1.customerSurplusRepo.getAvailableByCustomer)
            .mockResolvedValueOnce([free1, free2, lockedOther]);
        globals_1.jest.mocked(customerSurplus_1.CustomerSurplus.create).mockResolvedValueOnce({
            surplusId: 99,
            sourceType: "ORDER_DEPOSIT",
            orderGroupCode: "200/26/12/D",
            paymentMethod: "surplus",
            initialAmount: 35_000_000,
            remainingAmount: 35_000_000,
        });
        const res = await debtDeductionService_1.debtDeductionService.updateRequestStatus({
            currentUser: { userId: 1, role: "manager", fullName: "Kế toán", department: "Accountant" },
            requestId: 401,
            newStatus: "approved",
        });
        (0, globals_1.expect)(depReq.status).toBe("approved");
        (0, globals_1.expect)(free1.usedAmount).toBe(20_000_000);
        (0, globals_1.expect)(free1.remainingAmount).toBe(0);
        (0, globals_1.expect)(free1.status).toBe("exhausted");
        (0, globals_1.expect)(free2.usedAmount).toBe(15_000_000);
        (0, globals_1.expect)(free2.remainingAmount).toBe(5_000_000);
        (0, globals_1.expect)(free2.status).toBe("available");
        // Cọc của đơn khác (100/26/12/D) tuyệt đối không bị đụng vào và update gom thành 1 batch query
        (0, globals_1.expect)(lockedOther.remainingAmount).toBe(60_000_000);
        (0, globals_1.expect)(customerSurplus_1.CustomerSurplus.bulkCreate).toHaveBeenCalledTimes(1);
        (0, globals_1.expect)(customerSurplus_1.CustomerSurplus.bulkCreate).toHaveBeenCalledWith([
            globals_1.expect.objectContaining({
                surplusId: 10,
                usedAmount: 20_000_000,
                remainingAmount: 0,
                status: "exhausted",
            }),
            globals_1.expect.objectContaining({
                surplusId: 11,
                usedAmount: 15_000_000,
                remainingAmount: 5_000_000,
                status: "available",
            }),
        ], {
            updateOnDuplicate: ["usedAmount", "remainingAmount", "status"],
            transaction: mockTx,
        });
        (0, globals_1.expect)(customerSurplus_1.CustomerSurplus.create).toHaveBeenCalledWith(globals_1.expect.objectContaining({
            customerId: "KH01",
            sourceType: "ORDER_DEPOSIT",
            requestId: 401,
            orderGroupCode: "200/26/12/D",
            paymentMethod: "surplus",
            initialAmount: 35_000_000,
            remainingAmount: 35_000_000,
        }), { transaction: mockTx });
        // Tổng surplusBalance không bị cộng đôi cũng không bị trừ mất
        (0, globals_1.expect)(payment.surplusBalance).toBe(100_000_000);
        (0, globals_1.expect)(res.orderGroupCode).toBe("200/26/12/D");
    });
    (0, globals_1.it)("cancelDepositRequest với phiếu cọc từ tiền dư đã duyệt (chưa xuất PXK): hoàn về tiền dư tự do và giữ nguyên surplusBalance", async () => {
        const depReq = {
            requestId: 402,
            requestType: "ORDER_DEPOSIT",
            customerId: "KH01",
            orderGroupCode: "200/26/12/D",
            paymentMethod: "surplus",
            status: "approved",
            userId: 9,
            save: globals_1.jest.fn(),
        };
        const payment = makePaymentRow(100_000_000);
        const surplusDepositRow = makeSurplusRow({
            surplusId: 99,
            sourceType: "ORDER_DEPOSIT",
            orderGroupCode: "200/26/12/D",
            requestId: 402,
            paymentMethod: "surplus",
            initialAmount: 35_000_000,
            usedAmount: 0,
            remainingAmount: 35_000_000,
            status: "available",
        });
        globals_1.jest.mocked(debtDeductionRepository_1.debtDeductionRepository.getDebtDeductionById).mockResolvedValueOnce(depReq);
        globals_1.jest.mocked(customerPayment_1.CustomerPayment.findOne).mockResolvedValueOnce(payment);
        globals_1.jest.mocked(customerSurplus_1.CustomerSurplus.findAll).mockResolvedValueOnce([surplusDepositRow]);
        globals_1.jest.mocked(paymentAllocation_1.PaymentAllocation.count).mockResolvedValue(0);
        await debtDeductionService_1.debtDeductionService.cancelDepositRequest({
            currentUser: { userId: 1, role: "admin", fullName: "Admin" },
            requestId: 402,
            reason: "Khách hủy đơn",
        });
        (0, globals_1.expect)(depReq.status).toBe("cancelled");
        (0, globals_1.expect)(customerSurplus_1.CustomerSurplus.destroy).not.toHaveBeenCalled();
        (0, globals_1.expect)(customerSurplus_1.CustomerSurplus.update).toHaveBeenCalledTimes(1);
        (0, globals_1.expect)(customerSurplus_1.CustomerSurplus.update).toHaveBeenCalledWith(globals_1.expect.objectContaining({
            sourceType: "DEBT_DEDUCTION",
            orderGroupCode: null,
            requestId: null,
            paymentMethod: "MANUAL",
        }), {
            where: { surplusId: { [sequelize_1.Op.in]: [99] } },
            transaction: mockTx,
        });
        (0, globals_1.expect)(payment.surplusBalance).toBe(100_000_000);
    });
    (0, globals_1.it)("convertFreeSurplusToOrderDeposit chặn nếu tại thời điểm duyệt tiền dư tự do không còn đủ", async () => {
        const payment = makePaymentRow(15_000_000);
        const free1 = makeSurplusRow({
            surplusId: 20,
            sourceType: "DEBT_DEDUCTION",
            remainingAmount: 15_000_000,
        });
        globals_1.jest.mocked(customerPayment_1.CustomerPayment.findOne).mockResolvedValueOnce(payment);
        globals_1.jest.mocked(customerSurplusRepository_1.customerSurplusRepo.getAvailableByCustomer).mockResolvedValueOnce([free1]);
        await (0, globals_1.expect)((0, surplusHelper_1.convertFreeSurplusToOrderDeposit)({
            customerId: "KH01",
            amount: 30_000_000,
            requestId: 403,
            orderGroupCode: "200/26/12/D",
            minRequiredAmount: 30_000_000,
            transaction: mockTx,
        })).rejects.toMatchObject({ errorCode: "INSUFFICIENT_SURPLUS_FOR_DEPOSIT" });
    });
});
(0, globals_1.describe)("debtManagementService.paymentDebtByCustomerId with paymentMethod='surplus'", () => {
    (0, globals_1.beforeEach)(() => {
        globals_1.jest.clearAllMocks();
        globals_1.jest.mocked(debtDeductionRequest_1.DebtDeductionRequest.sum).mockResolvedValue(0);
    });
    (0, globals_1.it)("chỉ định PXK + bỏ trống amount -> tự động bốc đủ nợ PXK từ tiền dư tự do (gồm cọc đơn đã xong), bỏ qua cọc đơn đang chạy", async () => {
        globals_1.jest.mocked(debtRepository_1.debtRepository.findOutboundUnpaid).mockResolvedValueOnce([
            {
                outboundId: 6159,
                outboundSlipCode: "XKBH26120530",
                customerId: "KH01",
                paidAmount: 22_442_400,
                remainingAmount: 18_376_011,
            },
            {
                outboundId: 6160,
                outboundSlipCode: "XKBH26120531",
                customerId: "KH01",
                paidAmount: 0,
                remainingAmount: 10_000_000,
            },
        ]);
        const payment = makePaymentRow(150_000_000);
        const activeDeposit = makeSurplusRow({
            surplusId: 20,
            sourceType: "ORDER_DEPOSIT",
            orderGroupCode: "200/12/26/D",
            requestId: 160,
            initialAmount: 50_000_000,
            remainingAmount: 50_000_000,
        });
        const finishedDeposit = makeSurplusRow({
            surplusId: 21,
            sourceType: "ORDER_DEPOSIT",
            orderGroupCode: "118/12/26/D",
            requestId: 169,
            initialAmount: 100_000_000,
            usedAmount: 0,
            remainingAmount: 100_000_000,
        });
        globals_1.jest.mocked(customerPayment_1.CustomerPayment.findOne).mockResolvedValueOnce(payment);
        globals_1.jest
            .mocked(customerSurplusRepository_1.customerSurplusRepo.getAvailableByCustomer)
            .mockResolvedValueOnce([activeDeposit, finishedDeposit]);
        globals_1.jest.mocked(order_1.Order.findAll).mockResolvedValueOnce([
            { orderId: "200/12/26/D001", status: "accept", quantityCustomer: 1000 },
            { orderId: "118/12/26/D001", status: "completed", quantityCustomer: 5000 },
        ]);
        globals_1.jest
            .mocked(inventory_1.Inventory.findAll)
            .mockResolvedValueOnce([{ orderId: "200/12/26/D001", totalQtyOutbound: 0 }]);
        const res = await debtManagementService_1.debtManagementService.paymentDebtByCustomerId({
            customerId: "KH01",
            paymentMethod: "surplus",
            outboundSlipCodes: ["xkbh26120530"],
        });
        (0, globals_1.expect)(res.allocatedTotal).toBe(18_376_011);
        (0, globals_1.expect)(res.excessAmount).toBe(0);
        (0, globals_1.expect)(res.remainingFreeSurplus).toBe(81_623_989);
        (0, globals_1.expect)(activeDeposit.remainingAmount).toBe(50_000_000);
        (0, globals_1.expect)(finishedDeposit.usedAmount).toBe(18_376_011);
        (0, globals_1.expect)(finishedDeposit.remainingAmount).toBe(81_623_989);
        (0, globals_1.expect)(finishedDeposit.status).toBe("available");
        (0, globals_1.expect)(payment.surplusBalance).toBe(131_623_989);
        (0, globals_1.expect)(customerSurplus_1.CustomerSurplus.create).not.toHaveBeenCalled();
        (0, globals_1.expect)(customerSurplus_1.CustomerSurplus.bulkCreate).toHaveBeenCalledWith([
            globals_1.expect.objectContaining({
                surplusId: 21,
                usedAmount: 18_376_011,
                remainingAmount: 81_623_989,
                status: "available",
            }),
        ], {
            updateOnDuplicate: ["usedAmount", "remainingAmount", "status"],
            transaction: mockTx,
        });
        (0, globals_1.expect)(debtRepository_1.debtRepository.bulkUpdateOutboundStatus).toHaveBeenCalledWith([
            globals_1.expect.objectContaining({
                outboundId: 6159,
                paidAmount: 40_818_411,
                remainingAmount: 0,
                status: "paid",
            }),
        ], mockTx);
        (0, globals_1.expect)(debtRepository_1.debtRepository.bulkCreatePaymentAllocation).toHaveBeenCalledWith([
            globals_1.expect.objectContaining({
                outboundId: 6159,
                surplusId: 21,
                requestId: 169,
                customerId: "KH01",
                amountAllocation: 18_376_011,
                paymentMethod: "surplus",
            }),
        ], mockTx);
    });
    (0, globals_1.it)("chỉ định PXK + nhập amount lớn hơn nợ PXK -> chỉ bốc đúng bằng nợ PXK đó, không tràn sang PXK khác", async () => {
        globals_1.jest.mocked(debtRepository_1.debtRepository.findOutboundUnpaid).mockResolvedValueOnce([
            {
                outboundId: 1,
                outboundSlipCode: "XKBH26120001",
                customerId: "KH01",
                paidAmount: 0,
                remainingAmount: 5_000_000,
            },
            {
                outboundId: 2,
                outboundSlipCode: "XKBH26120002",
                customerId: "KH01",
                paidAmount: 0,
                remainingAmount: 7_000_000,
            },
        ]);
        const payment = makePaymentRow(20_000_000);
        const freeSurplus = makeSurplusRow({
            surplusId: 30,
            sourceType: "DEBT_DEDUCTION",
            requestId: 301,
            initialAmount: 20_000_000,
            remainingAmount: 20_000_000,
        });
        globals_1.jest.mocked(customerPayment_1.CustomerPayment.findOne).mockResolvedValueOnce(payment);
        globals_1.jest
            .mocked(customerSurplusRepository_1.customerSurplusRepo.getAvailableByCustomer)
            .mockResolvedValueOnce([freeSurplus]);
        const res = await debtManagementService_1.debtManagementService.paymentDebtByCustomerId({
            customerId: "KH01",
            amount: 15_000_000,
            paymentMethod: "surplus",
            outboundSlipCodes: ["XKBH26120001"],
        });
        (0, globals_1.expect)(res.allocatedTotal).toBe(5_000_000);
        (0, globals_1.expect)(res.remainingFreeSurplus).toBe(15_000_000);
        (0, globals_1.expect)(payment.surplusBalance).toBe(15_000_000);
        (0, globals_1.expect)(debtRepository_1.debtRepository.bulkUpdateOutboundStatus).toHaveBeenCalledWith([globals_1.expect.objectContaining({ outboundId: 1, remainingAmount: 0, status: "paid" })], mockTx);
    });
    (0, globals_1.it)("không chỉ định PXK + nhập amount -> trừ FIFO qua nhiều khoản dư tự do và tối đa bằng tổng nợ", async () => {
        globals_1.jest.mocked(debtRepository_1.debtRepository.findOutboundUnpaid).mockResolvedValueOnce([
            {
                outboundId: 10,
                outboundSlipCode: "XKBH26120010",
                customerId: "KH01",
                paidAmount: 0,
                remainingAmount: 4_000_000,
            },
            {
                outboundId: 11,
                outboundSlipCode: "XKBH26120011",
                customerId: "KH01",
                paidAmount: 0,
                remainingAmount: 6_000_000,
            },
        ]);
        const payment = makePaymentRow(12_000_000);
        const s1 = makeSurplusRow({
            surplusId: 40,
            sourceType: "DIRECT_PAYMENT",
            requestId: null,
            initialAmount: 3_000_000,
            remainingAmount: 3_000_000,
        });
        const s2 = makeSurplusRow({
            surplusId: 41,
            sourceType: "DEBT_DEDUCTION",
            requestId: 302,
            initialAmount: 9_000_000,
            remainingAmount: 9_000_000,
        });
        globals_1.jest.mocked(customerPayment_1.CustomerPayment.findOne).mockResolvedValueOnce(payment);
        globals_1.jest
            .mocked(customerSurplusRepository_1.customerSurplusRepo.getAvailableByCustomer)
            .mockResolvedValueOnce([s1, s2]);
        const res = await debtManagementService_1.debtManagementService.paymentDebtByCustomerId({
            customerId: "KH01",
            amount: 12_000_000,
            paymentMethod: "surplus",
        });
        (0, globals_1.expect)(res.allocatedTotal).toBe(10_000_000);
        (0, globals_1.expect)(res.remainingFreeSurplus).toBe(2_000_000);
        (0, globals_1.expect)(s1.status).toBe("exhausted");
        (0, globals_1.expect)(s1.remainingAmount).toBe(0);
        (0, globals_1.expect)(s2.status).toBe("available");
        (0, globals_1.expect)(s2.remainingAmount).toBe(2_000_000);
        (0, globals_1.expect)(payment.surplusBalance).toBe(2_000_000);
        (0, globals_1.expect)(debtRepository_1.debtRepository.bulkCreatePaymentAllocation).toHaveBeenCalledWith([
            globals_1.expect.objectContaining({ outboundId: 10, surplusId: 40, amountAllocation: 3_000_000 }),
            globals_1.expect.objectContaining({ outboundId: 10, surplusId: 41, amountAllocation: 1_000_000 }),
            globals_1.expect.objectContaining({ outboundId: 11, surplusId: 41, amountAllocation: 6_000_000 }),
        ], mockTx);
    });
    (0, globals_1.it)("chặn khi tiền dư tự do khả dụng không đủ do đang khóa cọc hoặc đang có phiếu cọc surplus pending", async () => {
        globals_1.jest.mocked(debtRepository_1.debtRepository.findOutboundUnpaid).mockResolvedValueOnce([
            {
                outboundId: 12,
                outboundSlipCode: "XKBH26120012",
                customerId: "KH01",
                paidAmount: 0,
                remainingAmount: 8_000_000,
            },
        ]);
        const payment = makePaymentRow(15_000_000);
        const free1 = makeSurplusRow({
            surplusId: 50,
            sourceType: "DEBT_DEDUCTION",
            initialAmount: 10_000_000,
            remainingAmount: 10_000_000,
        });
        const activeDep = makeSurplusRow({
            surplusId: 51,
            sourceType: "ORDER_DEPOSIT",
            orderGroupCode: "300/12/26/D",
            initialAmount: 5_000_000,
            remainingAmount: 5_000_000,
        });
        globals_1.jest.mocked(customerPayment_1.CustomerPayment.findOne).mockResolvedValueOnce(payment);
        globals_1.jest
            .mocked(customerSurplusRepository_1.customerSurplusRepo.getAvailableByCustomer)
            .mockResolvedValueOnce([free1, activeDep]);
        globals_1.jest.mocked(order_1.Order.findAll).mockResolvedValueOnce([
            { orderId: "300/12/26/D001", status: "planning", quantityCustomer: 500 },
        ]);
        globals_1.jest
            .mocked(inventory_1.Inventory.findAll)
            .mockResolvedValueOnce([{ orderId: "300/12/26/D001", totalQtyOutbound: 0 }]);
        // 4tr đang giữ chỗ cho phiếu cọc surplus pending -> usableFreeSurplus chỉ còn 6tr < 8tr
        globals_1.jest.mocked(debtDeductionRequest_1.DebtDeductionRequest.sum).mockResolvedValueOnce(4_000_000);
        await (0, globals_1.expect)(debtManagementService_1.debtManagementService.paymentDebtByCustomerId({
            customerId: "KH01",
            paymentMethod: "surplus",
            outboundSlipCodes: ["XKBH26120012"],
        })).rejects.toMatchObject({ errorCode: "INSUFFICIENT_SURPLUS" });
        (0, globals_1.expect)(customerSurplus_1.CustomerSurplus.bulkCreate).not.toHaveBeenCalled();
        (0, globals_1.expect)(debtRepository_1.debtRepository.bulkUpdateOutboundStatus).not.toHaveBeenCalled();
    });
});
//# sourceMappingURL=customerSurplus.test.js.map