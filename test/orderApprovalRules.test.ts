import redisCache from "../assets/configs/connect/redis.connect";
import { Customer } from "../models/customer/customer";
import { OrderApproved } from "../models/order/orderApproved";
import { adminRepository } from "../repository/admin/adminRepository";
import { debtRepository } from "../repository/debt/debtRepository";
import { adminService } from "../service/admin/adminService";
import { inventoryService } from "../service/inventory/inventoryService";
import { extractOrderGroupPrefix } from "../utils/helper/modelHelper/order/orderHelpers";
import { evaluateOrderApprovalRules } from "../utils/helper/modelHelper/order/orderApprovalHelper";
import {
  getManagerCreditLimitThreshold,
  getManagerMaxOverdueDays,
  getManagerMaxPaymentTermDays,
  getMinDepositRate,
  getOverdueDebtToleranceAmount,
  isCustomerPaymentConfigValid,
  validateAndNormalizePaymentConfig,
} from "../utils/helper/paymentConfigValidator";
import { jest, describe, it, expect, beforeEach, afterEach, afterAll } from "@jest/globals";

jest.mock("../assets/configs/connect/redis.connect", () => {
  const client = {
    get: jest.fn(),
    set: jest.fn(),
    del: jest.fn(),
  };

  return {
    __esModule: true,
    default: client,
    execRedisOtp: jest.fn(async (fn: () => Promise<any>) => fn()),
    safeRedis: {
      get: (...args: any[]) => client.get(...args),
      set: (...args: any[]) => client.set(...args),
      del: (...args: any[]) => client.del(...args),
    },
  };
});

jest.mock("../repository/debt/debtRepository", () => ({
  debtRepository: {
    hasOverdueOutbound: jest.fn(),
    getCustomerOverdueSummary: jest.fn(),
    getCustomersOverdueSummary: jest.fn(),
    getGroupTotalByOrderGroup: jest.fn(),
    getApprovedDepositByOrderGroup: jest.fn(),
    getCustomerCurrentDebt: jest.fn(),
    getCustomerPendingOutboundDebt: jest.fn(),
    getCustomersCurrentDebt: jest.fn(),
    getCustomersPendingOutboundDebt: jest.fn(),
    getCustomersPendingOutboundBreakdown: jest.fn(),
    getAvailableOrderDepositsByGroups: jest.fn(),
    getOverdueCustomerIds: jest.fn(),
    getGroupTotalsByOrderGroups: jest.fn(),
    getApprovedDepositsByOrderGroups: jest.fn(),
  },
}));

jest.mock("../repository/admin/adminRepository", () => ({
  adminRepository: {
    findByOrderId: jest.fn(),
    findOrderPending: jest.fn(),
  },
}));

jest.mock("../utils/helper/transactionHelper", () => ({
  runInTransaction: jest.fn(async (cb: any) => cb({ LOCK: { UPDATE: "UPDATE" } })),
}));

jest.mock("../service/system/meiliService", () => ({
  meiliService: {
    syncOrUpdateMeiliData: jest.fn(),
  },
}));

jest.mock("../service/inventory/inventoryService", () => ({
  inventoryService: {
    createNewInventory: jest.fn(),
  },
}));

jest.mock("../repository/warehouse/inventoryRepository", () => ({
  inventoryRepository: {
    syncInventoryForMeili: jest.fn(),
  },
}));

jest.mock("../utils/telegram/telegramSendAlert", () => ({
  sendTelegramAlertOtp: jest.fn(),
}));

jest.mock("../models/customer/customer", () => ({
  Customer: {
    findByPk: jest.fn(),
  },
}));

jest.mock("../models/order/orderApproved", () => ({
  OrderApproved: {
    create: jest.fn(),
  },
}));

jest.mock("../models/warehouse/inventory/inventory", () => ({
  Inventory: {
    create: jest.fn(),
  },
}));

jest.mock("../models/user/user", () => ({
  User: {
    findOne: jest.fn(),
    findAll: jest.fn(),
  },
}));

jest.mock("../models/notification/notification", () => ({
  NotificationModel: {
    create: jest.fn(),
  },
}));

jest.mock("../models/notification/userNotifications", () => ({
  UserNotifications: {
    create: jest.fn(),
    bulkCreate: jest.fn(),
  },
}));

const mockedDebtRepo = jest.mocked(debtRepository);
const mockedAdminRepo = jest.mocked(adminRepository);
const mockedRedis = redisCache as unknown as {
  get: jest.Mock<(...args: any[]) => Promise<any>>;
  set: jest.Mock<(...args: any[]) => Promise<any>>;
  del: jest.Mock<(...args: any[]) => Promise<any>>;
};

const makeOrder = ({
  orderId = "100/26/12/D001",
  customerId = "KH00000001",
  totalPrice = 20_000_000,
  totalPriceVAT = 20_000_000,
  price = 10_000,
  status = "pending",
  typeProduct = "Thùng carton",
  payment = null as any,
}: {
  orderId?: string;
  customerId?: string;
  totalPrice?: number;
  totalPriceVAT?: number;
  price?: number;
  status?: string;
  typeProduct?: string;
  payment?: any;
} = {}) => ({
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
  set: jest.fn(),
  save: jest.fn(),
});

describe("extractOrderGroupPrefix", () => {
  it("cắt đúng 3 số cuối sau /D cho cả 3 chữ số và 4 chữ số", () => {
    expect(extractOrderGroupPrefix("100/26/11/D001")).toBe("100/26/11/D");
    expect(extractOrderGroupPrefix("100/26/11/D999")).toBe("100/26/11/D");
    expect(extractOrderGroupPrefix("100/26/11/D1000")).toBe("100/26/11/D");
  });

  it("giữ nguyên nếu đã là prefix tổng và xử lý fallback/rỗng", () => {
    expect(extractOrderGroupPrefix("  100/26/11/D  ")).toBe("100/26/11/D");
    expect(extractOrderGroupPrefix("DH001")).toBe("DH");
    expect(extractOrderGroupPrefix("")).toBe("");
  });
});

describe("paymentConfigValidator - cấu hình env & điều kiện thanh toán", () => {
  const originalEnv = { ...process.env };

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  it("đọc đúng ngưỡng .env và fallback về mặc định khi giá trị không hợp lệ", () => {
    delete process.env.MANAGER_CREDIT_LIMIT_THRESHOLD;
    delete process.env.MANAGER_MAX_PAYMENT_TERM_DAYS;
    delete process.env.MIN_DEPOSIT_RATE;
    delete process.env.MANAGER_MAX_OVERDUE_DAYS;
    delete process.env.OVERDUE_DEBT_TOLERANCE_AMOUNT;

    expect(getManagerCreditLimitThreshold()).toBe(50_000_000);
    expect(getManagerMaxPaymentTermDays()).toBe(3);
    expect(getMinDepositRate()).toBe(0.3);
    expect(getManagerMaxOverdueDays()).toBe(5);
    expect(getOverdueDebtToleranceAmount()).toBe(50_000);

    process.env.MANAGER_CREDIT_LIMIT_THRESHOLD = "75000000";
    process.env.MANAGER_MAX_PAYMENT_TERM_DAYS = "5";
    process.env.MIN_DEPOSIT_RATE = "0.4";
    process.env.MANAGER_MAX_OVERDUE_DAYS = "7";
    process.env.OVERDUE_DEBT_TOLERANCE_AMOUNT = "100000";

    expect(getManagerCreditLimitThreshold()).toBe(75_000_000);
    expect(getManagerMaxPaymentTermDays()).toBe(5);
    expect(getMinDepositRate()).toBe(0.4);
    expect(getManagerMaxOverdueDays()).toBe(7);
    expect(getOverdueDebtToleranceAmount()).toBe(100_000);

    process.env.MIN_DEPOSIT_RATE = "1.5";
    expect(getMinDepositRate()).toBe(0.3);
    process.env.MIN_DEPOSIT_RATE = "0";
    expect(getMinDepositRate()).toBe(0.3);
    process.env.MANAGER_MAX_OVERDUE_DAYS = "-2";
    expect(getManagerMaxOverdueDays()).toBe(5);
    process.env.OVERDUE_DEBT_TOLERANCE_AMOUNT = "-100";
    expect(getOverdueDebtToleranceAmount()).toBe(50_000);
  });

  it("validate đúng cấu hình thanh toán cho daily, weekly, monthly, custom_days", () => {
    expect(isCustomerPaymentConfigValid(undefined)).toBe(false);
    expect(isCustomerPaymentConfigValid(null as any)).toBe(false);
    expect(isCustomerPaymentConfigValid({ paymentType: "daily", paymentTermDays: 0 })).toBe(true);
    expect(isCustomerPaymentConfigValid({ paymentType: "daily", paymentTermDays: 7 })).toBe(true);
    expect(
      validateAndNormalizePaymentConfig({
        debtLimit: 50_000_000,
        paymentType: "daily",
        closingDays: [15],
        paymentTermDays: 7,
      }),
    ).toEqual({
      debtLimit: 50_000_000,
      paymentType: "daily",
      closingDays: [],
      paymentTermDays: 7,
    });
    expect(
      isCustomerPaymentConfigValid({
        paymentType: "weekly",
        closingDays: [1],
        paymentTermDays: 3,
      }),
    ).toBe(true);
    expect(
      isCustomerPaymentConfigValid({
        paymentType: "weekly",
        closingDays: [],
        paymentTermDays: 3,
      }),
    ).toBe(false);
    expect(
      isCustomerPaymentConfigValid({
        paymentType: "monthly",
        closingDays: [],
        paymentTermDays: 3,
      }),
    ).toBe(false);
    expect(
      isCustomerPaymentConfigValid({
        paymentType: "monthly",
        closingDays: [15],
        paymentTermDays: 0,
      }),
    ).toBe(true);
    expect(
      isCustomerPaymentConfigValid({
        paymentType: "custom_days",
        closingDays: [10, 25],
        paymentTermDays: 3,
      }),
    ).toBe(true);
  });
});

describe("evaluateOrderApprovalRules - 7 trạng thái, ưu tiên & giá trị biên", () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    jest.clearAllMocks();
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

  afterAll(() => {
    process.env = originalEnv;
  });

  describe("Ưu tiên 1: Quá hạn thanh toán (CUSTOMER_PAYMENT_OVERDUE - ngày quá hạn > tổng tiền)", () => {
    it("chặn khi quá hạn > 5 ngày (biên 6 ngày) DÙ tổng nợ quá hạn chỉ còn 0.2đ (ưu tiên ngày cao hơn tiền)", async () => {
      mockedDebtRepo.getCustomerOverdueSummary.mockResolvedValue({
        hasOverdueDebt: true,
        maxOverdueDays: 6,
        totalOverdueAmount: 0.2,
        overdueOutboundCount: 1,
      });

      const res = await evaluateOrderApprovalRules({
        order: makeOrder({
          payment: {
            hasCredit: true,
            paymentType: "daily",
            paymentTermDays: 0,
            debtLimit: 50_000_000,
          },
        }),
      });

      expect(res.allowed).toBe(false);
      expect(res.code).toBe("CUSTOMER_PAYMENT_OVERDUE");
      expect(res.httpStatus).toBe(400);
      expect(res.message).toContain("6 ngày");
      expect(res.message).toContain("(còn nợ 0,2đ)");
      expect(res.metrics.maxOverdueDays).toBe(6);
      expect(res.metrics.totalOverdueAmount).toBe(0.2);
    });

    it("chặn khách MỚI và khách CŨ khi quá hạn <= 5 ngày nhưng tổng nợ các PXK quá hạn > 50,000đ (biên 50,001đ)", async () => {
      mockedDebtRepo.getCustomerOverdueSummary.mockResolvedValue({
        hasOverdueDebt: true,
        maxOverdueDays: 3,
        totalOverdueAmount: 50_001,
        overdueOutboundCount: 2,
      });
      mockedDebtRepo.getApprovedDepositByOrderGroup.mockResolvedValue(50_000_000);

      const newCustRes = await evaluateOrderApprovalRules({
        order: makeOrder({ payment: { hasCredit: false } }),
      });
      expect(newCustRes.allowed).toBe(false);
      expect(newCustRes.code).toBe("CUSTOMER_PAYMENT_OVERDUE");
      expect(newCustRes.httpStatus).toBe(400);
      expect(newCustRes.message).toContain("3 ngày");

      const oldCustZeroPriceRes = await evaluateOrderApprovalRules({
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
      expect(oldCustZeroPriceRes.allowed).toBe(false);
      expect(oldCustZeroPriceRes.code).toBe("CUSTOMER_PAYMENT_OVERDUE");
    });

    it("cho phép QLKD duyệt khi quá hạn <= 5 ngày (biên 5 ngày) VÀ tổng nợ quá hạn <= 50,000đ (0.2đ hoặc 50,000đ)", async () => {
      mockedDebtRepo.getCustomerOverdueSummary.mockResolvedValue({
        hasOverdueDebt: true,
        maxOverdueDays: 5,
        totalOverdueAmount: 50_000,
        overdueOutboundCount: 2,
      });

      const okOldCust = await evaluateOrderApprovalRules({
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
      expect(okOldCust.allowed).toBe(true);
      expect(okOldCust.metrics.maxOverdueDays).toBe(5);
      expect(okOldCust.metrics.totalOverdueAmount).toBe(50_000);

      // Nếu vượt qua bước quá hạn (<= 5 ngày & <= 50k) nhưng đơn vượt hạn mức -> vẫn bị chặn DEBT_LIMIT_EXCEEDED
      mockedDebtRepo.getCustomerOverdueSummary.mockResolvedValue({
        hasOverdueDebt: true,
        maxOverdueDays: 2,
        totalOverdueAmount: 0.2,
        overdueOutboundCount: 1,
      });
      mockedDebtRepo.getCustomerCurrentDebt.mockResolvedValue(45_000_000);

      const overLimitRes = await evaluateOrderApprovalRules({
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
      expect(overLimitRes.allowed).toBe(false);
      expect(overLimitRes.code).toBe("DEBT_LIMIT_EXCEEDED");
    });
  });

  describe("Ưu tiên 2: Đơn giá 0đ (REQUIRE_OTP_CONFIRMATION)", () => {
    it("chặn khi totalPrice <= 0 hoặc totalPriceVAT <= 0", async () => {
      const zeroTotal = await evaluateOrderApprovalRules({
        order: makeOrder({ totalPrice: 0, totalPriceVAT: 10_000_000 }),
      });
      expect(zeroTotal).toMatchObject({
        allowed: false,
        code: "REQUIRE_OTP_CONFIRMATION",
        httpStatus: 400,
      });

      const zeroVat = await evaluateOrderApprovalRules({
        order: makeOrder({ totalPrice: 10_000_000, totalPriceVAT: 0 }),
      });
      expect(zeroVat).toMatchObject({
        allowed: false,
        code: "REQUIRE_OTP_CONFIRMATION",
      });

      const negativeTotal = await evaluateOrderApprovalRules({
        order: makeOrder({ totalPrice: -1, totalPriceVAT: 100 }),
      });
      expect(negativeTotal.code).toBe("REQUIRE_OTP_CONFIRMATION");
    });

    it("qua bước 0đ khi biên dương nhỏ nhất (totalPrice = 1, totalPriceVAT = 1)", async () => {
      mockedDebtRepo.getGroupTotalByOrderGroup.mockResolvedValue({
        totalPriceVAT: 1,
        itemCount: 1,
      });
      mockedDebtRepo.getApprovedDepositByOrderGroup.mockResolvedValue(0);

      const res = await evaluateOrderApprovalRules({
        order: makeOrder({ totalPrice: 1, totalPriceVAT: 1, payment: null }),
      });

      expect(res.code).toBe("ORDER_DEPOSIT_REQUIRED");
    });
  });

  describe("Ưu tiên 3: Khách hàng mới (!hasCredit) - cọc >= 30% tổng đơn nhóm", () => {
    it("chặn khi chưa có cọc (0đ) hoặc biên dưới 30% - 1đ (29,999,999 / 30,000,000)", async () => {
      mockedDebtRepo.getApprovedDepositByOrderGroup.mockResolvedValue(0);
      const noDeposit = await evaluateOrderApprovalRules({
        order: makeOrder({ totalPriceVAT: 20_000_000, payment: { hasCredit: false } }),
      });
      expect(noDeposit.allowed).toBe(false);
      expect(noDeposit.code).toBe("ORDER_DEPOSIT_REQUIRED");
      expect(noDeposit.metrics.groupTotalPrice).toBe(100_000_000);
      expect(noDeposit.metrics.requiredDeposit).toBe(30_000_000);

      mockedDebtRepo.getApprovedDepositByOrderGroup.mockResolvedValue(29_999_999);
      const belowBoundary = await evaluateOrderApprovalRules({
        order: makeOrder({ totalPriceVAT: 20_000_000, payment: { hasCredit: false } }),
      });
      expect(belowBoundary.allowed).toBe(false);
      expect(belowBoundary.code).toBe("ORDER_DEPOSIT_REQUIRED");
    });

    it("cho duyệt ở biên đúng 30% (30,000,000) kể cả tổng đơn lớn (> 50tr còn lại)", async () => {
      mockedDebtRepo.getGroupTotalByOrderGroup.mockResolvedValue({
        totalPriceVAT: 200_000_000,
        itemCount: 2,
      });
      mockedDebtRepo.getApprovedDepositByOrderGroup.mockResolvedValue(60_000_000);

      const item1 = await evaluateOrderApprovalRules({
        order: makeOrder({
          orderId: "100/26/12/D001",
          totalPriceVAT: 80_000_000,
          payment: { hasCredit: false },
        }),
      });
      const item2 = await evaluateOrderApprovalRules({
        order: makeOrder({
          orderId: "100/26/12/D002",
          totalPriceVAT: 120_000_000,
          payment: { hasCredit: false },
        }),
      });

      expect(item1.allowed).toBe(true);
      expect(item2.allowed).toBe(true);
    });

    it("xử lý đúng làm tròn Math.round(total * 0.3) ở giá trị lẻ và MIN_DEPOSIT_RATE động", async () => {
      mockedDebtRepo.getGroupTotalByOrderGroup.mockResolvedValue({
        totalPriceVAT: 100_001, // * 0.3 = 30000.3 -> round = 30000
        itemCount: 1,
      });
      mockedDebtRepo.getApprovedDepositByOrderGroup.mockResolvedValue(30_000);
      const passRoundDown = await evaluateOrderApprovalRules({
        order: makeOrder({ totalPriceVAT: 100_001, payment: null }),
      });
      expect(passRoundDown.allowed).toBe(true);

      mockedDebtRepo.getGroupTotalByOrderGroup.mockResolvedValue({
        totalPriceVAT: 100_002, // * 0.3 = 30000.6 -> round = 30001
        itemCount: 1,
      });
      mockedDebtRepo.getApprovedDepositByOrderGroup.mockResolvedValue(30_000);
      const failRoundUp = await evaluateOrderApprovalRules({
        order: makeOrder({ totalPriceVAT: 100_002, payment: null }),
      });
      expect(failRoundUp.allowed).toBe(false);
      expect(failRoundUp.code).toBe("ORDER_DEPOSIT_REQUIRED");

      process.env.MIN_DEPOSIT_RATE = "0.4";
      mockedDebtRepo.getGroupTotalByOrderGroup.mockResolvedValue({
        totalPriceVAT: 100_000_000,
        itemCount: 1,
      });
      mockedDebtRepo.getApprovedDepositByOrderGroup.mockResolvedValue(39_999_999);
      const envRateFail = await evaluateOrderApprovalRules({
        order: makeOrder({ totalPriceVAT: 100_000_000, payment: null }),
      });
      expect(envRateFail.code).toBe("ORDER_DEPOSIT_REQUIRED");
      expect(envRateFail.metrics.requiredDeposit).toBe(40_000_000);
    });
  });

  describe("Ưu tiên 4: Khách cũ thiếu cấu hình thanh toán (MISSING_PAYMENT_TERM)", () => {
    it("chặn khi weekly/monthly/custom_days thiếu closingDays hoặc paymentTermDays <= 0", async () => {
      const res = await evaluateOrderApprovalRules({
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

      expect(res.allowed).toBe(false);
      expect(res.code).toBe("MISSING_PAYMENT_TERM");
      expect(res.httpStatus).toBe(400);
    });
  });

  describe("Ưu tiên 5: Trần hạn mức công nợ + pendingOutboundDebt (DEBT_LIMIT_EXCEEDED)", () => {
    it("case lỗ hổng 80tr + 20tr + 15tr trên HM 100tr: mã 1 chạm biên 100tr (duyệt), mã 2 thành 115tr (chặn)", async () => {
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

      const item1 = await evaluateOrderApprovalRules({
        order: makeOrder({ orderId: "200/26/12/D001", totalPriceVAT: 20_000_000, payment }),
      });
      expect(item1.allowed).toBe(true);

      // Mã 2 (15tr): Mã 1 vừa duyệt chưa xuất kho -> pendingOutboundDebt = 20tr -> 80 + 20 + 15 = 115tr
      mockedDebtRepo.getCustomerPendingOutboundDebt.mockResolvedValue(20_000_000);
      mockedDebtRepo.getCustomersPendingOutboundBreakdown.mockResolvedValue({
        pendingDebtByCustomer: new Map([["KH00000001", 20_000_000]]),
        unexportedByGroup: new Map([["KH00000001::200/26/12/D", 20_000_000]]),
      });
      const item2 = await evaluateOrderApprovalRules({
        order: makeOrder({ orderId: "200/26/12/D002", totalPriceVAT: 15_000_000, payment }),
      });
      expect(item2.allowed).toBe(false);
      expect(item2.code).toBe("DEBT_LIMIT_EXCEEDED");
      expect(item2.metrics.debtToCheck).toBe(115_000_000);
    });

    it("chặn ở biên vượt +1đ (DEBT_LIMIT_EXCEEDED)", async () => {
      // debtLimit = 100tr, tổng nợ = 100,000,001 (> 100tr)
      mockedDebtRepo.getCustomerCurrentDebt.mockResolvedValue(80_000_000);
      mockedDebtRepo.getCustomerPendingOutboundDebt.mockResolvedValue(0);

      const res = await evaluateOrderApprovalRules({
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

      expect(res.allowed).toBe(false);
      expect(res.code).toBe("DEBT_LIMIT_EXCEEDED");
      expect(res.metrics.debtToCheck).toBe(100_000_001);
    });

    it("khách sắp vượt HM (29,667,762 / 30,000,000) lên đơn 5,360,472đ và cọc 100% hoặc 95% (>= 30%) -> cho phép duyệt", async () => {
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
      mockedDebtRepo.getAvailableOrderDepositsByGroups.mockResolvedValue(
        new Map([["KH00000001::648/12/26/D", 5_360_472]]),
      );
      const fullDepositRes = await evaluateOrderApprovalRules({
        order: makeOrder({
          orderId: "648/12/26/D001",
          totalPriceVAT: 5_360_472,
          payment,
        }),
      });
      expect(fullDepositRes.allowed).toBe(true);
      expect(fullDepositRes.metrics.isFullyDeposited).toBe(true);
      expect(fullDepositRes.metrics.netOrderPrice).toBe(0);
      expect(fullDepositRes.metrics.debtToCheck).toBe(29_667_762);

      // Cọc 95% (5,100,000đ >= 30%) -> netOrderPrice = 260,472 -> tổng 29,928,234 <= 30,000,000
      mockedDebtRepo.getApprovedDepositByOrderGroup.mockResolvedValue(5_100_000);
      mockedDebtRepo.getAvailableOrderDepositsByGroups.mockResolvedValue(
        new Map([["KH00000001::648/12/26/D", 5_100_000]]),
      );
      const partialDepositRes = await evaluateOrderApprovalRules({
        order: makeOrder({
          orderId: "648/12/26/D001",
          totalPriceVAT: 5_360_472,
          payment,
        }),
      });
      expect(partialDepositRes.allowed).toBe(true);
      expect(partialDepositRes.metrics.isFullyDeposited).toBe(false);
      expect(partialDepositRes.metrics.appliedDeposit).toBe(5_100_000);
      expect(partialDepositRes.metrics.netOrderPrice).toBe(260_472);
      expect(partialDepositRes.metrics.debtToCheck).toBe(29_928_234);
    });

    it("không trừ cọc nếu cọc chưa đạt ngưỡng tối thiểu 30% của tổng nhóm đơn", async () => {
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
      mockedDebtRepo.getAvailableOrderDepositsByGroups.mockResolvedValue(
        new Map([["KH00000001::648/12/26/D", 1_200_000]]),
      );

      const res = await evaluateOrderApprovalRules({
        order: makeOrder({
          orderId: "648/12/26/D001",
          totalPriceVAT: 5_000_000,
          payment,
        }),
      });
      expect(res.allowed).toBe(false);
      expect(res.code).toBe("DEBT_LIMIT_EXCEEDED");
      expect(res.metrics.appliedDeposit).toBe(0);
      expect(res.metrics.debtToCheck).toBe(31_000_000);
    });

    it("khách đang vượt sẵn HM (32tr/30tr): đơn mới cọc 100% được duyệt riêng đơn đó, đơn cọc 80% hoặc mã con thứ 2 hết cọc vẫn bị chặn", async () => {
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
      mockedDebtRepo.getAvailableOrderDepositsByGroups.mockResolvedValue(
        new Map([["KH00000001::700/12/26/D", 5_000_000]]),
      );

      // Duyệt D001 (5tr): usableDeposit = 5tr >= 5tr -> isFullyDeposited = true -> cho phép duyệt
      const d1 = await evaluateOrderApprovalRules({
        order: makeOrder({
          orderId: "700/12/26/D001",
          totalPriceVAT: 5_000_000,
          payment,
        }),
      });
      expect(d1.allowed).toBe(true);
      expect(d1.metrics.isFullyDeposited).toBe(true);

      // Sau khi D001 duyệt: groupUnexportedApproved = 5tr -> D002 còn usableDeposit = 0 -> chặn!
      mockedDebtRepo.getCustomersPendingOutboundBreakdown.mockResolvedValue({
        pendingDebtByCustomer: new Map([["KH00000001", 0]]),
        unexportedByGroup: new Map([["KH00000001::700/12/26/D", 5_000_000]]),
      });
      const d2 = await evaluateOrderApprovalRules({
        order: makeOrder({
          orderId: "700/12/26/D002",
          totalPriceVAT: 5_000_000,
          payment,
        }),
      });
      expect(d2.allowed).toBe(false);
      expect(d2.code).toBe("DEBT_LIMIT_EXCEEDED");
      expect(d2.metrics.usableDeposit).toBe(0);
      expect(d2.metrics.appliedDeposit).toBe(0);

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
      mockedDebtRepo.getAvailableOrderDepositsByGroups.mockResolvedValue(
        new Map([["KH00000001::701/12/26/D", 4_000_000]]),
      );
      const partialOver = await evaluateOrderApprovalRules({
        order: makeOrder({
          orderId: "701/12/26/D001",
          totalPriceVAT: 5_000_000,
          payment,
        }),
      });
      expect(partialOver.allowed).toBe(false);
      expect(partialOver.code).toBe("DEBT_LIMIT_EXCEEDED");
      expect(partialOver.metrics.debtToCheck).toBe(33_000_000);
    });
  });

  describe("Ưu tiên 6: Case hợp lệ (không còn giới hạn quyền hạn QLKD khi duyệt đơn)", () => {
    it("cho phép duyệt đơn khi paymentTermDays > 3 hoặc debtLimit > 50tr nếu trong hạn mức nợ", async () => {
      const res = await evaluateOrderApprovalRules({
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
      expect(res.allowed).toBe(true);
    });

    it("khi debtLimit == 0 (không giới hạn HM), cho phép duyệt đơn kể cả orderPrice > 50tr", async () => {
      const res = await evaluateOrderApprovalRules({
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
      expect(res.allowed).toBe(true);
    });
  });
});

describe("adminService.updateStatusOrder - Admin bypass, Phân quyền & OTP Snapshot", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (Customer.findByPk as jest.Mock<any>).mockResolvedValue({ customerId: "KH00000001" });
    (OrderApproved.create as jest.Mock<any>).mockResolvedValue({});
    (inventoryService.createNewInventory as jest.Mock<any>).mockResolvedValue({ inventoryId: 1 });
  });

  it("Admin duyệt thẳng dù khách mới thiếu cọc và đang có công nợ quá hạn", async () => {
    const order = makeOrder({ payment: { hasCredit: false } });
    mockedAdminRepo.findByOrderId.mockResolvedValue(order as any);
    mockedDebtRepo.getCustomerOverdueSummary.mockResolvedValue({
      hasOverdueDebt: true,
      maxOverdueDays: 20,
      totalOverdueAmount: 15_000_000,
      overdueOutboundCount: 1,
    });

    const res = await adminService.updateStatusOrder({
      req: { user: { role: "admin", department: "Admin", fullName: "Boss" } } as any,
      orderId: order.orderId,
      newStatus: "accept",
      rejectReason: "",
      senderId: 1,
    });

    expect(res.message).toBe("Order status updated successfully");
    expect(mockedDebtRepo.getCustomerOverdueSummary).not.toHaveBeenCalled();
    expect(order.set).toHaveBeenCalledWith(expect.objectContaining({ status: "accept" }));
  });

  it("User thường (không phải admin / manager Sale) bị chặn FORBIDDEN_ACTION", async () => {
    const order = makeOrder({ payment: { hasCredit: false } });
    mockedAdminRepo.findByOrderId.mockResolvedValue(order as any);

    await expect(
      adminService.updateStatusOrder({
        req: { user: { role: "user", department: "Sale", fullName: "Staff" } } as any,
        orderId: order.orderId,
        newStatus: "accept",
        rejectReason: "",
        senderId: 2,
      }),
    ).rejects.toMatchObject({ errorCode: "FORBIDDEN_ACTION", statusCode: 403 });
  });

  it("QLKD duyệt bằng OTP khớp snapshot thành công & xóa OTP; lệch snapshot bị chặn INVALID_OTP", async () => {
    const order = makeOrder({
      customerId: "KH00000001",
      price: 0,
      totalPrice: 0,
      totalPriceVAT: 20_000_000,
    });
    mockedAdminRepo.findByOrderId.mockResolvedValue(order as any);

    mockedRedis.get.mockResolvedValueOnce(
      JSON.stringify({
        code: 1234,
        customerId: "KH00000001",
        totalPriceVAT: 20_000_000,
        price: 0,
      }),
    );

    const ok = await adminService.updateStatusOrder({
      req: { user: { role: "manager", department: "Sale", fullName: "Manager Sale" } } as any,
      orderId: order.orderId,
      newStatus: "accept",
      rejectReason: "",
      senderId: 3,
      confirmationOTP: 1234,
    });
    expect(ok.message).toBe("Order status updated successfully");
    expect(mockedRedis.del).toHaveBeenCalledWith(`order_otp_code:${order.orderId}`);

    // Thay đổi giá trị đơn sau khi xin OTP -> INVALID_OTP
    mockedRedis.get.mockResolvedValueOnce(
      JSON.stringify({
        code: 1234,
        customerId: "KH00000001",
        totalPriceVAT: 15_000_000,
        price: 0,
      }),
    );
    await expect(
      adminService.updateStatusOrder({
        req: { user: { role: "manager", department: "Sale", fullName: "Manager Sale" } } as any,
        orderId: order.orderId,
        newStatus: "accept",
        rejectReason: "",
        senderId: 3,
        confirmationOTP: 1234,
      }),
    ).rejects.toMatchObject({ errorCode: "INVALID_OTP", statusCode: 400 });
  });
});
