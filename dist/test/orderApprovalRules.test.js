"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const redis_connect_1 = __importDefault(require("../assets/configs/connect/redis.connect"));
const customer_1 = require("../models/customer/customer");
const orderApproved_1 = require("../models/order/orderApproved");
const adminRepository_1 = require("../repository/admin/adminRepository");
const debtRepository_1 = require("../repository/debt/debtRepository");
const adminService_1 = require("../service/admin/adminService");
const inventoryService_1 = require("../service/inventory/inventoryService");
const orderHelpers_1 = require("../utils/helper/modelHelper/order/orderHelpers");
const orderApprovalHelper_1 = require("../utils/helper/modelHelper/order/orderApprovalHelper");
const paymentConfigValidator_1 = require("../utils/helper/paymentConfigValidator");
const globals_1 = require("@jest/globals");
globals_1.jest.mock("../assets/configs/connect/redis.connect", () => {
    const client = {
        get: globals_1.jest.fn(),
        set: globals_1.jest.fn(),
        del: globals_1.jest.fn(),
    };
    return {
        __esModule: true,
        default: client,
        execRedisOtp: globals_1.jest.fn(async (fn) => fn()),
        safeRedis: {
            get: (...args) => client.get(...args),
            set: (...args) => client.set(...args),
            del: (...args) => client.del(...args),
        },
    };
});
globals_1.jest.mock("../repository/debt/debtRepository", () => ({
    debtRepository: {
        hasOverdueOutbound: globals_1.jest.fn(),
        getCustomerOverdueSummary: globals_1.jest.fn(),
        getCustomersOverdueSummary: globals_1.jest.fn(),
        getGroupTotalByOrderGroup: globals_1.jest.fn(),
        getApprovedDepositByOrderGroup: globals_1.jest.fn(),
        getCustomerCurrentDebt: globals_1.jest.fn(),
        getCustomerPendingOutboundDebt: globals_1.jest.fn(),
        getCustomersCurrentDebt: globals_1.jest.fn(),
        getCustomersPendingOutboundDebt: globals_1.jest.fn(),
        getCustomersPendingOutboundBreakdown: globals_1.jest.fn(),
        getAvailableOrderDepositsByGroups: globals_1.jest.fn(),
        getOverdueCustomerIds: globals_1.jest.fn(),
        getGroupTotalsByOrderGroups: globals_1.jest.fn(),
        getApprovedDepositsByOrderGroups: globals_1.jest.fn(),
    },
}));
globals_1.jest.mock("../repository/admin/adminRepository", () => ({
    adminRepository: {
        findByOrderId: globals_1.jest.fn(),
        findOrderPending: globals_1.jest.fn(),
    },
}));
globals_1.jest.mock("../utils/helper/transactionHelper", () => ({
    runInTransaction: globals_1.jest.fn(async (cb) => cb({ LOCK: { UPDATE: "UPDATE" } })),
}));
globals_1.jest.mock("../service/system/meiliService", () => ({
    meiliService: {
        syncOrUpdateMeiliData: globals_1.jest.fn(),
    },
}));
globals_1.jest.mock("../service/inventory/inventoryService", () => ({
    inventoryService: {
        createNewInventory: globals_1.jest.fn(),
    },
}));
globals_1.jest.mock("../repository/warehouse/inventoryRepository", () => ({
    inventoryRepository: {
        syncInventoryForMeili: globals_1.jest.fn(),
    },
}));
globals_1.jest.mock("../utils/telegram/telegramSendAlert", () => ({
    sendTelegramAlertOtp: globals_1.jest.fn(),
}));
globals_1.jest.mock("../models/customer/customer", () => ({
    Customer: {
        findByPk: globals_1.jest.fn(),
    },
}));
globals_1.jest.mock("../models/order/orderApproved", () => ({
    OrderApproved: {
        create: globals_1.jest.fn(),
    },
}));
globals_1.jest.mock("../models/warehouse/inventory/inventory", () => ({
    Inventory: {
        create: globals_1.jest.fn(),
    },
}));
globals_1.jest.mock("../models/user/user", () => ({
    User: {
        findOne: globals_1.jest.fn(),
        findAll: globals_1.jest.fn(),
    },
}));
globals_1.jest.mock("../models/notification/notification", () => ({
    NotificationModel: {
        create: globals_1.jest.fn(),
    },
}));
globals_1.jest.mock("../models/notification/userNotifications", () => ({
    UserNotifications: {
        create: globals_1.jest.fn(),
        bulkCreate: globals_1.jest.fn(),
    },
}));
const mockedDebtRepo = globals_1.jest.mocked(debtRepository_1.debtRepository);
const mockedAdminRepo = globals_1.jest.mocked(adminRepository_1.adminRepository);
const mockedRedis = redis_connect_1.default;
const makeOrder = ({ orderId = "100/26/12/D001", customerId = "KH00000001", totalPrice = 20_000_000, totalPriceVAT = 20_000_000, price = 10_000, status = "pending", typeProduct = "Thùng carton", payment = null, } = {}) => ({
    orderId,
    customerId,
    price,
    totalPrice,
    totalPriceVAT,
    quantityCustomer: 1000,
    status,
    isEscalated: false,
    Product: { productId: "SP001", typeProduct },
    User: { fullName: "Sale A", department: "Sale" },
    Customer: {
        customerId,
        customerName: "Công ty Test",
        payment,
    },
    set: globals_1.jest.fn(),
    save: globals_1.jest.fn(),
});
(0, globals_1.describe)("extractOrderGroupPrefix", () => {
    (0, globals_1.it)("cắt đúng 3 số cuối sau /D cho cả 3 chữ số và 4 chữ số", () => {
        (0, globals_1.expect)((0, orderHelpers_1.extractOrderGroupPrefix)("100/26/11/D001")).toBe("100/26/11/D");
        (0, globals_1.expect)((0, orderHelpers_1.extractOrderGroupPrefix)("100/26/11/D999")).toBe("100/26/11/D");
        (0, globals_1.expect)((0, orderHelpers_1.extractOrderGroupPrefix)("100/26/11/D1000")).toBe("100/26/11/D");
    });
    (0, globals_1.it)("giữ nguyên nếu đã là prefix tổng và xử lý fallback/rỗng", () => {
        (0, globals_1.expect)((0, orderHelpers_1.extractOrderGroupPrefix)("  100/26/11/D  ")).toBe("100/26/11/D");
        (0, globals_1.expect)((0, orderHelpers_1.extractOrderGroupPrefix)("DH001")).toBe("DH");
        (0, globals_1.expect)((0, orderHelpers_1.extractOrderGroupPrefix)("")).toBe("");
    });
});
(0, globals_1.describe)("paymentConfigValidator - cấu hình env & điều kiện thanh toán", () => {
    const originalEnv = { ...process.env };
    (0, globals_1.afterEach)(() => {
        process.env = { ...originalEnv };
    });
    (0, globals_1.it)("đọc đúng ngưỡng .env và fallback về mặc định khi giá trị không hợp lệ", () => {
        delete process.env.MANAGER_CREDIT_LIMIT_THRESHOLD;
        delete process.env.MANAGER_MAX_PAYMENT_TERM_DAYS;
        delete process.env.MIN_DEPOSIT_RATE;
        delete process.env.MANAGER_MAX_OVERDUE_DAYS;
        delete process.env.OVERDUE_DEBT_TOLERANCE_AMOUNT;
        (0, globals_1.expect)((0, paymentConfigValidator_1.getManagerCreditLimitThreshold)()).toBe(50_000_000);
        (0, globals_1.expect)((0, paymentConfigValidator_1.getManagerMaxPaymentTermDays)()).toBe(3);
        (0, globals_1.expect)((0, paymentConfigValidator_1.getMinDepositRate)()).toBe(0.3);
        (0, globals_1.expect)((0, paymentConfigValidator_1.getManagerMaxOverdueDays)()).toBe(5);
        (0, globals_1.expect)((0, paymentConfigValidator_1.getOverdueDebtToleranceAmount)()).toBe(50_000);
        process.env.MANAGER_CREDIT_LIMIT_THRESHOLD = "75000000";
        process.env.MANAGER_MAX_PAYMENT_TERM_DAYS = "5";
        process.env.MIN_DEPOSIT_RATE = "0.4";
        process.env.MANAGER_MAX_OVERDUE_DAYS = "7";
        process.env.OVERDUE_DEBT_TOLERANCE_AMOUNT = "100000";
        (0, globals_1.expect)((0, paymentConfigValidator_1.getManagerCreditLimitThreshold)()).toBe(75_000_000);
        (0, globals_1.expect)((0, paymentConfigValidator_1.getManagerMaxPaymentTermDays)()).toBe(5);
        (0, globals_1.expect)((0, paymentConfigValidator_1.getMinDepositRate)()).toBe(0.4);
        (0, globals_1.expect)((0, paymentConfigValidator_1.getManagerMaxOverdueDays)()).toBe(7);
        (0, globals_1.expect)((0, paymentConfigValidator_1.getOverdueDebtToleranceAmount)()).toBe(100_000);
        process.env.MIN_DEPOSIT_RATE = "1.5";
        (0, globals_1.expect)((0, paymentConfigValidator_1.getMinDepositRate)()).toBe(0.3);
        process.env.MIN_DEPOSIT_RATE = "0";
        (0, globals_1.expect)((0, paymentConfigValidator_1.getMinDepositRate)()).toBe(0.3);
        process.env.MANAGER_MAX_OVERDUE_DAYS = "-2";
        (0, globals_1.expect)((0, paymentConfigValidator_1.getManagerMaxOverdueDays)()).toBe(5);
        process.env.OVERDUE_DEBT_TOLERANCE_AMOUNT = "-100";
        (0, globals_1.expect)((0, paymentConfigValidator_1.getOverdueDebtToleranceAmount)()).toBe(50_000);
    });
    (0, globals_1.it)("validate đúng cấu hình thanh toán cho daily, weekly, monthly, custom_days", () => {
        (0, globals_1.expect)((0, paymentConfigValidator_1.isCustomerPaymentConfigValid)(undefined)).toBe(false);
        (0, globals_1.expect)((0, paymentConfigValidator_1.isCustomerPaymentConfigValid)(null)).toBe(false);
        (0, globals_1.expect)((0, paymentConfigValidator_1.isCustomerPaymentConfigValid)({ paymentType: "daily", paymentTermDays: 0 })).toBe(true);
        (0, globals_1.expect)((0, paymentConfigValidator_1.isCustomerPaymentConfigValid)({ paymentType: "daily", paymentTermDays: 7 })).toBe(true);
        (0, globals_1.expect)((0, paymentConfigValidator_1.validateAndNormalizePaymentConfig)({
            debtLimit: 50_000_000,
            paymentType: "daily",
            closingDays: [15],
            paymentTermDays: 7,
        })).toEqual({
            debtLimit: 50_000_000,
            paymentType: "daily",
            closingDays: [],
            paymentTermDays: 7,
        });
        (0, globals_1.expect)((0, paymentConfigValidator_1.isCustomerPaymentConfigValid)({
            paymentType: "weekly",
            closingDays: [1],
            paymentTermDays: 3,
        })).toBe(true);
        (0, globals_1.expect)((0, paymentConfigValidator_1.isCustomerPaymentConfigValid)({
            paymentType: "weekly",
            closingDays: [],
            paymentTermDays: 3,
        })).toBe(false);
        (0, globals_1.expect)((0, paymentConfigValidator_1.isCustomerPaymentConfigValid)({
            paymentType: "monthly",
            closingDays: [],
            paymentTermDays: 3,
        })).toBe(false);
        (0, globals_1.expect)((0, paymentConfigValidator_1.isCustomerPaymentConfigValid)({
            paymentType: "monthly",
            closingDays: [15],
            paymentTermDays: 0,
        })).toBe(true);
        (0, globals_1.expect)((0, paymentConfigValidator_1.isCustomerPaymentConfigValid)({
            paymentType: "custom_days",
            closingDays: [10, 25],
            paymentTermDays: 3,
        })).toBe(true);
    });
});
(0, globals_1.describe)("evaluateOrderApprovalRules - 7 trạng thái, ưu tiên & giá trị biên", () => {
    const originalEnv = { ...process.env };
    (0, globals_1.beforeEach)(() => {
        globals_1.jest.clearAllMocks();
        process.env = {
            ...originalEnv,
            MANAGER_CREDIT_LIMIT_THRESHOLD: "50000000",
            MANAGER_MAX_PAYMENT_TERM_DAYS: "3",
            MIN_DEPOSIT_RATE: "0.3",
            MANAGER_MAX_OVERDUE_DAYS: "5",
            OVERDUE_DEBT_TOLERANCE_AMOUNT: "50000",
        };
        mockedDebtRepo.hasOverdueOutbound.mockResolvedValue(false);
        mockedDebtRepo.getCustomerOverdueSummary.mockResolvedValue({
            hasOverdueDebt: false,
            maxOverdueDays: 0,
            totalOverdueAmount: 0,
            overdueOutboundCount: 0,
        });
        mockedDebtRepo.getGroupTotalByOrderGroup.mockResolvedValue({
            totalPriceVAT: 100_000_000,
            itemCount: 3,
        });
        mockedDebtRepo.getApprovedDepositByOrderGroup.mockResolvedValue(0);
        mockedDebtRepo.getCustomerCurrentDebt.mockResolvedValue(0);
        mockedDebtRepo.getCustomerPendingOutboundDebt.mockResolvedValue(0);
        mockedDebtRepo.getCustomersPendingOutboundBreakdown.mockResolvedValue({
            pendingDebtByCustomer: new Map(),
            unexportedByGroup: new Map(),
        });
        mockedDebtRepo.getAvailableOrderDepositsByGroups.mockResolvedValue(new Map());
    });
    (0, globals_1.afterAll)(() => {
        process.env = originalEnv;
    });
    (0, globals_1.describe)("Ưu tiên 1: Quá hạn thanh toán (CUSTOMER_PAYMENT_OVERDUE - ngày quá hạn > tổng tiền)", () => {
        (0, globals_1.it)("chặn khi quá hạn > 5 ngày (biên 6 ngày) DÙ tổng nợ quá hạn chỉ còn 0.2đ (ưu tiên ngày cao hơn tiền)", async () => {
            mockedDebtRepo.getCustomerOverdueSummary.mockResolvedValue({
                hasOverdueDebt: true,
                maxOverdueDays: 6,
                totalOverdueAmount: 0.2,
                overdueOutboundCount: 1,
            });
            const res = await (0, orderApprovalHelper_1.evaluateOrderApprovalRules)({
                order: makeOrder({
                    payment: {
                        hasCredit: true,
                        paymentType: "daily",
                        paymentTermDays: 0,
                        debtLimit: 50_000_000,
                    },
                }),
            });
            (0, globals_1.expect)(res.allowed).toBe(false);
            (0, globals_1.expect)(res.code).toBe("CUSTOMER_PAYMENT_OVERDUE");
            (0, globals_1.expect)(res.httpStatus).toBe(400);
            (0, globals_1.expect)(res.message).toContain("6 ngày");
            (0, globals_1.expect)(res.message).toContain("(còn nợ 0,2đ)");
            (0, globals_1.expect)(res.metrics.maxOverdueDays).toBe(6);
            (0, globals_1.expect)(res.metrics.totalOverdueAmount).toBe(0.2);
        });
        (0, globals_1.it)("chặn khách MỚI và khách CŨ khi quá hạn <= 5 ngày nhưng tổng nợ các PXK quá hạn > 50,000đ (biên 50,001đ)", async () => {
            mockedDebtRepo.getCustomerOverdueSummary.mockResolvedValue({
                hasOverdueDebt: true,
                maxOverdueDays: 3,
                totalOverdueAmount: 50_001,
                overdueOutboundCount: 2,
            });
            mockedDebtRepo.getApprovedDepositByOrderGroup.mockResolvedValue(50_000_000);
            const newCustRes = await (0, orderApprovalHelper_1.evaluateOrderApprovalRules)({
                order: makeOrder({ payment: { hasCredit: false } }),
            });
            (0, globals_1.expect)(newCustRes.allowed).toBe(false);
            (0, globals_1.expect)(newCustRes.code).toBe("CUSTOMER_PAYMENT_OVERDUE");
            (0, globals_1.expect)(newCustRes.httpStatus).toBe(400);
            (0, globals_1.expect)(newCustRes.message).toContain("3 ngày");
            const oldCustZeroPriceRes = await (0, orderApprovalHelper_1.evaluateOrderApprovalRules)({
                order: makeOrder({
                    totalPrice: 0,
                    totalPriceVAT: 0,
                    payment: {
                        hasCredit: true,
                        paymentType: "daily",
                        paymentTermDays: 0,
                        debtLimit: 50_000_000,
                    },
                }),
            });
            (0, globals_1.expect)(oldCustZeroPriceRes.allowed).toBe(false);
            (0, globals_1.expect)(oldCustZeroPriceRes.code).toBe("CUSTOMER_PAYMENT_OVERDUE");
        });
        (0, globals_1.it)("cho phép QLKD duyệt khi quá hạn <= 5 ngày (biên 5 ngày) VÀ tổng nợ quá hạn <= 50,000đ (0.2đ hoặc 50,000đ)", async () => {
            mockedDebtRepo.getCustomerOverdueSummary.mockResolvedValue({
                hasOverdueDebt: true,
                maxOverdueDays: 5,
                totalOverdueAmount: 50_000,
                overdueOutboundCount: 2,
            });
            const okOldCust = await (0, orderApprovalHelper_1.evaluateOrderApprovalRules)({
                order: makeOrder({
                    totalPriceVAT: 10_000_000,
                    payment: {
                        hasCredit: true,
                        paymentType: "daily",
                        paymentTermDays: 0,
                        debtLimit: 50_000_000,
                    },
                }),
            });
            (0, globals_1.expect)(okOldCust.allowed).toBe(true);
            (0, globals_1.expect)(okOldCust.metrics.maxOverdueDays).toBe(5);
            (0, globals_1.expect)(okOldCust.metrics.totalOverdueAmount).toBe(50_000);
            // Nếu vượt qua bước quá hạn (<= 5 ngày & <= 50k) nhưng đơn vượt hạn mức -> vẫn bị chặn DEBT_LIMIT_EXCEEDED
            mockedDebtRepo.getCustomerOverdueSummary.mockResolvedValue({
                hasOverdueDebt: true,
                maxOverdueDays: 2,
                totalOverdueAmount: 0.2,
                overdueOutboundCount: 1,
            });
            mockedDebtRepo.getCustomerCurrentDebt.mockResolvedValue(45_000_000);
            const overLimitRes = await (0, orderApprovalHelper_1.evaluateOrderApprovalRules)({
                order: makeOrder({
                    totalPriceVAT: 10_000_000,
                    payment: {
                        hasCredit: true,
                        paymentType: "daily",
                        paymentTermDays: 0,
                        debtLimit: 50_000_000,
                    },
                }),
            });
            (0, globals_1.expect)(overLimitRes.allowed).toBe(false);
            (0, globals_1.expect)(overLimitRes.code).toBe("DEBT_LIMIT_EXCEEDED");
        });
    });
    (0, globals_1.describe)("Ưu tiên 2: Đơn giá 0đ (REQUIRE_OTP_CONFIRMATION)", () => {
        (0, globals_1.it)("chặn khi totalPrice <= 0 hoặc totalPriceVAT <= 0", async () => {
            const zeroTotal = await (0, orderApprovalHelper_1.evaluateOrderApprovalRules)({
                order: makeOrder({ totalPrice: 0, totalPriceVAT: 10_000_000 }),
            });
            (0, globals_1.expect)(zeroTotal).toMatchObject({
                allowed: false,
                code: "REQUIRE_OTP_CONFIRMATION",
                httpStatus: 400,
            });
            const zeroVat = await (0, orderApprovalHelper_1.evaluateOrderApprovalRules)({
                order: makeOrder({ totalPrice: 10_000_000, totalPriceVAT: 0 }),
            });
            (0, globals_1.expect)(zeroVat).toMatchObject({
                allowed: false,
                code: "REQUIRE_OTP_CONFIRMATION",
            });
            const negativeTotal = await (0, orderApprovalHelper_1.evaluateOrderApprovalRules)({
                order: makeOrder({ totalPrice: -1, totalPriceVAT: 100 }),
            });
            (0, globals_1.expect)(negativeTotal.code).toBe("REQUIRE_OTP_CONFIRMATION");
        });
        (0, globals_1.it)("qua bước 0đ khi biên dương nhỏ nhất (totalPrice = 1, totalPriceVAT = 1)", async () => {
            mockedDebtRepo.getGroupTotalByOrderGroup.mockResolvedValue({
                totalPriceVAT: 1,
                itemCount: 1,
            });
            mockedDebtRepo.getApprovedDepositByOrderGroup.mockResolvedValue(0);
            const res = await (0, orderApprovalHelper_1.evaluateOrderApprovalRules)({
                order: makeOrder({ totalPrice: 1, totalPriceVAT: 1, payment: null }),
            });
            (0, globals_1.expect)(res.code).toBe("ORDER_DEPOSIT_REQUIRED");
        });
    });
    (0, globals_1.describe)("Ưu tiên 3: Khách hàng mới (!hasCredit) - cọc >= 30% tổng đơn nhóm", () => {
        (0, globals_1.it)("chặn khi chưa có cọc (0đ) hoặc biên dưới 30% - 1đ (29,999,999 / 30,000,000)", async () => {
            mockedDebtRepo.getApprovedDepositByOrderGroup.mockResolvedValue(0);
            const noDeposit = await (0, orderApprovalHelper_1.evaluateOrderApprovalRules)({
                order: makeOrder({ totalPriceVAT: 20_000_000, payment: { hasCredit: false } }),
            });
            (0, globals_1.expect)(noDeposit.allowed).toBe(false);
            (0, globals_1.expect)(noDeposit.code).toBe("ORDER_DEPOSIT_REQUIRED");
            (0, globals_1.expect)(noDeposit.metrics.groupTotalPrice).toBe(100_000_000);
            (0, globals_1.expect)(noDeposit.metrics.requiredDeposit).toBe(30_000_000);
            mockedDebtRepo.getApprovedDepositByOrderGroup.mockResolvedValue(29_999_999);
            const belowBoundary = await (0, orderApprovalHelper_1.evaluateOrderApprovalRules)({
                order: makeOrder({ totalPriceVAT: 20_000_000, payment: { hasCredit: false } }),
            });
            (0, globals_1.expect)(belowBoundary.allowed).toBe(false);
            (0, globals_1.expect)(belowBoundary.code).toBe("ORDER_DEPOSIT_REQUIRED");
        });
        (0, globals_1.it)("cho duyệt ở biên đúng 30% (30,000,000) kể cả tổng đơn lớn (> 50tr còn lại)", async () => {
            mockedDebtRepo.getGroupTotalByOrderGroup.mockResolvedValue({
                totalPriceVAT: 200_000_000,
                itemCount: 2,
            });
            mockedDebtRepo.getApprovedDepositByOrderGroup.mockResolvedValue(60_000_000);
            const item1 = await (0, orderApprovalHelper_1.evaluateOrderApprovalRules)({
                order: makeOrder({
                    orderId: "100/26/12/D001",
                    totalPriceVAT: 80_000_000,
                    payment: { hasCredit: false },
                }),
            });
            const item2 = await (0, orderApprovalHelper_1.evaluateOrderApprovalRules)({
                order: makeOrder({
                    orderId: "100/26/12/D002",
                    totalPriceVAT: 120_000_000,
                    payment: { hasCredit: false },
                }),
            });
            (0, globals_1.expect)(item1.allowed).toBe(true);
            (0, globals_1.expect)(item2.allowed).toBe(true);
        });
        (0, globals_1.it)("xử lý đúng làm tròn Math.round(total * 0.3) ở giá trị lẻ và MIN_DEPOSIT_RATE động", async () => {
            mockedDebtRepo.getGroupTotalByOrderGroup.mockResolvedValue({
                totalPriceVAT: 100_001, // * 0.3 = 30000.3 -> round = 30000
                itemCount: 1,
            });
            mockedDebtRepo.getApprovedDepositByOrderGroup.mockResolvedValue(30_000);
            const passRoundDown = await (0, orderApprovalHelper_1.evaluateOrderApprovalRules)({
                order: makeOrder({ totalPriceVAT: 100_001, payment: null }),
            });
            (0, globals_1.expect)(passRoundDown.allowed).toBe(true);
            mockedDebtRepo.getGroupTotalByOrderGroup.mockResolvedValue({
                totalPriceVAT: 100_002, // * 0.3 = 30000.6 -> round = 30001
                itemCount: 1,
            });
            mockedDebtRepo.getApprovedDepositByOrderGroup.mockResolvedValue(30_000);
            const failRoundUp = await (0, orderApprovalHelper_1.evaluateOrderApprovalRules)({
                order: makeOrder({ totalPriceVAT: 100_002, payment: null }),
            });
            (0, globals_1.expect)(failRoundUp.allowed).toBe(false);
            (0, globals_1.expect)(failRoundUp.code).toBe("ORDER_DEPOSIT_REQUIRED");
            process.env.MIN_DEPOSIT_RATE = "0.4";
            mockedDebtRepo.getGroupTotalByOrderGroup.mockResolvedValue({
                totalPriceVAT: 100_000_000,
                itemCount: 1,
            });
            mockedDebtRepo.getApprovedDepositByOrderGroup.mockResolvedValue(39_999_999);
            const envRateFail = await (0, orderApprovalHelper_1.evaluateOrderApprovalRules)({
                order: makeOrder({ totalPriceVAT: 100_000_000, payment: null }),
            });
            (0, globals_1.expect)(envRateFail.code).toBe("ORDER_DEPOSIT_REQUIRED");
            (0, globals_1.expect)(envRateFail.metrics.requiredDeposit).toBe(40_000_000);
        });
    });
    (0, globals_1.describe)("Ưu tiên 4: Khách cũ thiếu cấu hình thanh toán (MISSING_PAYMENT_TERM)", () => {
        (0, globals_1.it)("chặn khi weekly/monthly/custom_days thiếu closingDays hoặc paymentTermDays <= 0", async () => {
            const res = await (0, orderApprovalHelper_1.evaluateOrderApprovalRules)({
                order: makeOrder({
                    payment: {
                        hasCredit: true,
                        paymentType: "monthly",
                        closingDays: [],
                        paymentTermDays: 3,
                        debtLimit: 50_000_000,
                    },
                }),
            });
            (0, globals_1.expect)(res.allowed).toBe(false);
            (0, globals_1.expect)(res.code).toBe("MISSING_PAYMENT_TERM");
            (0, globals_1.expect)(res.httpStatus).toBe(400);
        });
    });
    (0, globals_1.describe)("Ưu tiên 5: Trần hạn mức công nợ + pendingOutboundDebt (DEBT_LIMIT_EXCEEDED)", () => {
        (0, globals_1.it)("case lỗ hổng 80tr + 20tr + 15tr trên HM 100tr: mã 1 chạm biên 100tr (duyệt), mã 2 thành 115tr (chặn)", async () => {
            const payment = {
                hasCredit: true,
                paymentType: "custom_days",
                closingDays: [15, 30],
                paymentTermDays: 3,
                debtLimit: 100_000_000,
            };
            // Mã 1 (20tr): currentDebt = 80tr, pendingOutboundDebt = 0 -> 100tr == 100tr (biên bằng HM)
            process.env.MANAGER_CREDIT_LIMIT_THRESHOLD = "100000000";
            mockedDebtRepo.getCustomerCurrentDebt.mockResolvedValue(80_000_000);
            mockedDebtRepo.getCustomerPendingOutboundDebt.mockResolvedValue(0);
            const item1 = await (0, orderApprovalHelper_1.evaluateOrderApprovalRules)({
                order: makeOrder({ orderId: "200/26/12/D001", totalPriceVAT: 20_000_000, payment }),
            });
            (0, globals_1.expect)(item1.allowed).toBe(true);
            // Mã 2 (15tr): Mã 1 vừa duyệt chưa xuất kho -> pendingOutboundDebt = 20tr -> 80 + 20 + 15 = 115tr
            mockedDebtRepo.getCustomerPendingOutboundDebt.mockResolvedValue(20_000_000);
            mockedDebtRepo.getCustomersPendingOutboundBreakdown.mockResolvedValue({
                pendingDebtByCustomer: new Map([["KH00000001", 20_000_000]]),
                unexportedByGroup: new Map([["KH00000001::200/26/12/D", 20_000_000]]),
            });
            const item2 = await (0, orderApprovalHelper_1.evaluateOrderApprovalRules)({
                order: makeOrder({ orderId: "200/26/12/D002", totalPriceVAT: 15_000_000, payment }),
            });
            (0, globals_1.expect)(item2.allowed).toBe(false);
            (0, globals_1.expect)(item2.code).toBe("DEBT_LIMIT_EXCEEDED");
            (0, globals_1.expect)(item2.metrics.debtToCheck).toBe(115_000_000);
        });
        (0, globals_1.it)("chặn ở biên vượt +1đ (DEBT_LIMIT_EXCEEDED)", async () => {
            // debtLimit = 100tr, tổng nợ = 100,000,001 (> 100tr)
            mockedDebtRepo.getCustomerCurrentDebt.mockResolvedValue(80_000_000);
            mockedDebtRepo.getCustomerPendingOutboundDebt.mockResolvedValue(0);
            const res = await (0, orderApprovalHelper_1.evaluateOrderApprovalRules)({
                order: makeOrder({
                    totalPriceVAT: 20_000_001,
                    payment: {
                        hasCredit: true,
                        paymentType: "daily",
                        paymentTermDays: 0,
                        debtLimit: 100_000_000,
                    },
                }),
            });
            (0, globals_1.expect)(res.allowed).toBe(false);
            (0, globals_1.expect)(res.code).toBe("DEBT_LIMIT_EXCEEDED");
            (0, globals_1.expect)(res.metrics.debtToCheck).toBe(100_000_001);
        });
        (0, globals_1.it)("khách sắp vượt HM (29,667,762 / 30,000,000) lên đơn 5,360,472đ và cọc 100% hoặc 95% (>= 30%) -> cho phép duyệt", async () => {
            const payment = {
                hasCredit: true,
                paymentType: "daily",
                paymentTermDays: 0,
                debtLimit: 30_000_000,
            };
            mockedDebtRepo.getCustomerCurrentDebt.mockResolvedValue(0);
            mockedDebtRepo.getCustomersPendingOutboundBreakdown.mockResolvedValue({
                pendingDebtByCustomer: new Map([["KH00000001", 29_667_762]]),
                unexportedByGroup: new Map(),
            });
            mockedDebtRepo.getGroupTotalByOrderGroup.mockResolvedValue({
                totalPriceVAT: 5_360_472,
                itemCount: 1,
            });
            // Cọc 100% (5,360,472đ)
            mockedDebtRepo.getApprovedDepositByOrderGroup.mockResolvedValue(5_360_472);
            mockedDebtRepo.getAvailableOrderDepositsByGroups.mockResolvedValue(new Map([["KH00000001::648/12/26/D", 5_360_472]]));
            const fullDepositRes = await (0, orderApprovalHelper_1.evaluateOrderApprovalRules)({
                order: makeOrder({
                    orderId: "648/12/26/D001",
                    totalPriceVAT: 5_360_472,
                    payment,
                }),
            });
            (0, globals_1.expect)(fullDepositRes.allowed).toBe(true);
            (0, globals_1.expect)(fullDepositRes.metrics.isFullyDeposited).toBe(true);
            (0, globals_1.expect)(fullDepositRes.metrics.netOrderPrice).toBe(0);
            (0, globals_1.expect)(fullDepositRes.metrics.debtToCheck).toBe(29_667_762);
            // Cọc 95% (5,100,000đ >= 30%) -> netOrderPrice = 260,472 -> tổng 29,928,234 <= 30,000,000
            mockedDebtRepo.getApprovedDepositByOrderGroup.mockResolvedValue(5_100_000);
            mockedDebtRepo.getAvailableOrderDepositsByGroups.mockResolvedValue(new Map([["KH00000001::648/12/26/D", 5_100_000]]));
            const partialDepositRes = await (0, orderApprovalHelper_1.evaluateOrderApprovalRules)({
                order: makeOrder({
                    orderId: "648/12/26/D001",
                    totalPriceVAT: 5_360_472,
                    payment,
                }),
            });
            (0, globals_1.expect)(partialDepositRes.allowed).toBe(true);
            (0, globals_1.expect)(partialDepositRes.metrics.isFullyDeposited).toBe(false);
            (0, globals_1.expect)(partialDepositRes.metrics.appliedDeposit).toBe(5_100_000);
            (0, globals_1.expect)(partialDepositRes.metrics.netOrderPrice).toBe(260_472);
            (0, globals_1.expect)(partialDepositRes.metrics.debtToCheck).toBe(29_928_234);
        });
        (0, globals_1.it)("không trừ cọc nếu cọc chưa đạt ngưỡng tối thiểu 30% của tổng nhóm đơn", async () => {
            const payment = {
                hasCredit: true,
                paymentType: "daily",
                paymentTermDays: 0,
                debtLimit: 30_000_000,
            };
            mockedDebtRepo.getCustomerCurrentDebt.mockResolvedValue(26_000_000);
            mockedDebtRepo.getGroupTotalByOrderGroup.mockResolvedValue({
                totalPriceVAT: 5_000_000,
                itemCount: 1,
            });
            // Cọc 1,200,000đ (24% < 30% = 1,500,000đ) -> không áp dụng giảm trừ -> 26tr + 5tr = 31tr > 30tr
            mockedDebtRepo.getApprovedDepositByOrderGroup.mockResolvedValue(1_200_000);
            mockedDebtRepo.getAvailableOrderDepositsByGroups.mockResolvedValue(new Map([["KH00000001::648/12/26/D", 1_200_000]]));
            const res = await (0, orderApprovalHelper_1.evaluateOrderApprovalRules)({
                order: makeOrder({
                    orderId: "648/12/26/D001",
                    totalPriceVAT: 5_000_000,
                    payment,
                }),
            });
            (0, globals_1.expect)(res.allowed).toBe(false);
            (0, globals_1.expect)(res.code).toBe("DEBT_LIMIT_EXCEEDED");
            (0, globals_1.expect)(res.metrics.appliedDeposit).toBe(0);
            (0, globals_1.expect)(res.metrics.debtToCheck).toBe(31_000_000);
        });
        (0, globals_1.it)("khách đang vượt sẵn HM (32tr/30tr): đơn mới cọc 100% được duyệt riêng đơn đó, đơn cọc 80% hoặc mã con thứ 2 hết cọc vẫn bị chặn", async () => {
            const payment = {
                hasCredit: true,
                paymentType: "daily",
                paymentTermDays: 0,
                debtLimit: 30_000_000,
            };
            mockedDebtRepo.getCustomerCurrentDebt.mockResolvedValue(32_000_000);
            // Nhóm 2 mã: D001 (5tr) + D002 (5tr) = 10tr, khách cọc 5tr (50% >= 30%)
            mockedDebtRepo.getGroupTotalByOrderGroup.mockResolvedValue({
                totalPriceVAT: 10_000_000,
                itemCount: 2,
            });
            mockedDebtRepo.getApprovedDepositByOrderGroup.mockResolvedValue(5_000_000);
            mockedDebtRepo.getAvailableOrderDepositsByGroups.mockResolvedValue(new Map([["KH00000001::700/12/26/D", 5_000_000]]));
            // Duyệt D001 (5tr): usableDeposit = 5tr >= 5tr -> isFullyDeposited = true -> cho phép duyệt
            const d1 = await (0, orderApprovalHelper_1.evaluateOrderApprovalRules)({
                order: makeOrder({
                    orderId: "700/12/26/D001",
                    totalPriceVAT: 5_000_000,
                    payment,
                }),
            });
            (0, globals_1.expect)(d1.allowed).toBe(true);
            (0, globals_1.expect)(d1.metrics.isFullyDeposited).toBe(true);
            // Sau khi D001 duyệt: groupUnexportedApproved = 5tr -> D002 còn usableDeposit = 0 -> chặn!
            mockedDebtRepo.getCustomersPendingOutboundBreakdown.mockResolvedValue({
                pendingDebtByCustomer: new Map([["KH00000001", 0]]),
                unexportedByGroup: new Map([["KH00000001::700/12/26/D", 5_000_000]]),
            });
            const d2 = await (0, orderApprovalHelper_1.evaluateOrderApprovalRules)({
                order: makeOrder({
                    orderId: "700/12/26/D002",
                    totalPriceVAT: 5_000_000,
                    payment,
                }),
            });
            (0, globals_1.expect)(d2.allowed).toBe(false);
            (0, globals_1.expect)(d2.code).toBe("DEBT_LIMIT_EXCEEDED");
            (0, globals_1.expect)(d2.metrics.usableDeposit).toBe(0);
            (0, globals_1.expect)(d2.metrics.appliedDeposit).toBe(0);
            // Đơn mới lẻ 5tr nhưng chỉ cọc 80% (4tr) khi đang 32tr/30tr -> vẫn chặn (32tr + 1tr = 33tr)
            mockedDebtRepo.getCustomersPendingOutboundBreakdown.mockResolvedValue({
                pendingDebtByCustomer: new Map(),
                unexportedByGroup: new Map(),
            });
            mockedDebtRepo.getGroupTotalByOrderGroup.mockResolvedValue({
                totalPriceVAT: 5_000_000,
                itemCount: 1,
            });
            mockedDebtRepo.getApprovedDepositByOrderGroup.mockResolvedValue(4_000_000);
            mockedDebtRepo.getAvailableOrderDepositsByGroups.mockResolvedValue(new Map([["KH00000001::701/12/26/D", 4_000_000]]));
            const partialOver = await (0, orderApprovalHelper_1.evaluateOrderApprovalRules)({
                order: makeOrder({
                    orderId: "701/12/26/D001",
                    totalPriceVAT: 5_000_000,
                    payment,
                }),
            });
            (0, globals_1.expect)(partialOver.allowed).toBe(false);
            (0, globals_1.expect)(partialOver.code).toBe("DEBT_LIMIT_EXCEEDED");
            (0, globals_1.expect)(partialOver.metrics.debtToCheck).toBe(33_000_000);
        });
    });
    (0, globals_1.describe)("Ưu tiên 6: Case hợp lệ (không còn giới hạn quyền hạn QLKD khi duyệt đơn)", () => {
        (0, globals_1.it)("cho phép duyệt đơn khi paymentTermDays > 3 hoặc debtLimit > 50tr nếu trong hạn mức nợ", async () => {
            const res = await (0, orderApprovalHelper_1.evaluateOrderApprovalRules)({
                order: makeOrder({
                    totalPriceVAT: 20_000_000,
                    payment: {
                        hasCredit: true,
                        paymentType: "weekly",
                        closingDays: [1],
                        paymentTermDays: 10,
                        debtLimit: 100_000_000,
                    },
                }),
            });
            (0, globals_1.expect)(res.allowed).toBe(true);
        });
        (0, globals_1.it)("khi debtLimit == 0 (không giới hạn HM), cho phép duyệt đơn kể cả orderPrice > 50tr", async () => {
            const res = await (0, orderApprovalHelper_1.evaluateOrderApprovalRules)({
                order: makeOrder({
                    totalPriceVAT: 80_000_000,
                    payment: {
                        hasCredit: true,
                        paymentType: "daily",
                        paymentTermDays: 0,
                        debtLimit: 0,
                    },
                }),
            });
            (0, globals_1.expect)(res.allowed).toBe(true);
        });
    });
});
(0, globals_1.describe)("adminService.updateStatusOrder - Admin bypass, Phân quyền & OTP Snapshot", () => {
    (0, globals_1.beforeEach)(() => {
        globals_1.jest.clearAllMocks();
        customer_1.Customer.findByPk.mockResolvedValue({ customerId: "KH00000001" });
        orderApproved_1.OrderApproved.create.mockResolvedValue({});
        inventoryService_1.inventoryService.createNewInventory.mockResolvedValue({ inventoryId: 1 });
    });
    (0, globals_1.it)("Admin duyệt thẳng dù khách mới thiếu cọc và đang có công nợ quá hạn", async () => {
        const order = makeOrder({ payment: { hasCredit: false } });
        mockedAdminRepo.findByOrderId.mockResolvedValue(order);
        mockedDebtRepo.getCustomerOverdueSummary.mockResolvedValue({
            hasOverdueDebt: true,
            maxOverdueDays: 20,
            totalOverdueAmount: 15_000_000,
            overdueOutboundCount: 1,
        });
        const res = await adminService_1.adminService.updateStatusOrder({
            req: { user: { role: "admin", department: "Admin", fullName: "Boss" } },
            orderId: order.orderId,
            newStatus: "accept",
            rejectReason: "",
            senderId: 1,
        });
        (0, globals_1.expect)(res.message).toBe("Order status updated successfully");
        (0, globals_1.expect)(mockedDebtRepo.getCustomerOverdueSummary).not.toHaveBeenCalled();
        (0, globals_1.expect)(order.set).toHaveBeenCalledWith(globals_1.expect.objectContaining({ status: "accept" }));
    });
    (0, globals_1.it)("User thường (không phải admin / manager Sale) bị chặn FORBIDDEN_ACTION", async () => {
        const order = makeOrder({ payment: { hasCredit: false } });
        mockedAdminRepo.findByOrderId.mockResolvedValue(order);
        await (0, globals_1.expect)(adminService_1.adminService.updateStatusOrder({
            req: { user: { role: "user", department: "Sale", fullName: "Staff" } },
            orderId: order.orderId,
            newStatus: "accept",
            rejectReason: "",
            senderId: 2,
        })).rejects.toMatchObject({ errorCode: "FORBIDDEN_ACTION", statusCode: 403 });
    });
    (0, globals_1.it)("QLKD duyệt bằng OTP khớp snapshot thành công & xóa OTP; lệch snapshot bị chặn INVALID_OTP", async () => {
        const order = makeOrder({
            customerId: "KH00000001",
            price: 0,
            totalPrice: 0,
            totalPriceVAT: 20_000_000,
        });
        mockedAdminRepo.findByOrderId.mockResolvedValue(order);
        mockedRedis.get.mockResolvedValueOnce(JSON.stringify({
            code: 1234,
            customerId: "KH00000001",
            totalPriceVAT: 20_000_000,
            price: 0,
        }));
        const ok = await adminService_1.adminService.updateStatusOrder({
            req: { user: { role: "manager", department: "Sale", fullName: "Manager Sale" } },
            orderId: order.orderId,
            newStatus: "accept",
            rejectReason: "",
            senderId: 3,
            confirmationOTP: 1234,
        });
        (0, globals_1.expect)(ok.message).toBe("Order status updated successfully");
        (0, globals_1.expect)(mockedRedis.del).toHaveBeenCalledWith(`order_otp_code:${order.orderId}`);
        // Thay đổi giá trị đơn sau khi xin OTP -> INVALID_OTP
        mockedRedis.get.mockResolvedValueOnce(JSON.stringify({
            code: 1234,
            customerId: "KH00000001",
            totalPriceVAT: 15_000_000,
            price: 0,
        }));
        await (0, globals_1.expect)(adminService_1.adminService.updateStatusOrder({
            req: { user: { role: "manager", department: "Sale", fullName: "Manager Sale" } },
            orderId: order.orderId,
            newStatus: "accept",
            rejectReason: "",
            senderId: 3,
            confirmationOTP: 1234,
        })).rejects.toMatchObject({ errorCode: "INVALID_OTP", statusCode: 400 });
    });
});
//# sourceMappingURL=orderApprovalRules.test.js.map