import { jest, describe, it, expect, beforeEach, afterEach, afterAll } from "@jest/globals";

jest.mock("../assets/configs/connect/redis.connect", () => ({
  __esModule: true,
  default: {
    get: jest.fn(),
    set: jest.fn(),
    del: jest.fn(),
  },
}));

jest.mock("../repository/debt/debtRepository", () => ({
  debtRepository: {
    hasOverdueOutbound: jest.fn(),
    getGroupTotalByOrderGroup: jest.fn(),
    getApprovedDepositByOrderGroup: jest.fn(),
    getCustomerCurrentDebt: jest.fn(),
    getCustomerPendingOutboundDebt: jest.fn(),
    getCustomersCurrentDebt: jest.fn(),
    getCustomersPendingOutboundDebt: jest.fn(),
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

import redisCache from "../assets/configs/connect/redis.connect";
import { Customer } from "../models/customer/customer";
import { OrderApproved } from "../models/order/orderApproved";
import { adminRepository } from "../repository/admin/adminRepository";
import { debtRepository } from "../repository/debt/debtRepository";
import { adminService } from "../service/admin/adminService";
import { inventoryService } from "../service/inventory/inventoryService";
import { extractOrderGroupPrefix } from "../utils/helper/modelHelper/orderHelpers";
import { evaluateOrderApprovalRules } from "../utils/helper/modelHelper/orderApprovalHelper";
import {
  getManagerCreditLimitThreshold,
  getManagerMaxPaymentTermDays,
  getMinDepositRate,
  isCustomerPaymentConfigValid,
} from "../utils/helper/paymentConfigValidator";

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

    expect(getManagerCreditLimitThreshold()).toBe(50_000_000);
    expect(getManagerMaxPaymentTermDays()).toBe(3);
    expect(getMinDepositRate()).toBe(0.3);

    process.env.MANAGER_CREDIT_LIMIT_THRESHOLD = "75000000";
    process.env.MANAGER_MAX_PAYMENT_TERM_DAYS = "5";
    process.env.MIN_DEPOSIT_RATE = "0.4";

    expect(getManagerCreditLimitThreshold()).toBe(75_000_000);
    expect(getManagerMaxPaymentTermDays()).toBe(5);
    expect(getMinDepositRate()).toBe(0.4);

    process.env.MIN_DEPOSIT_RATE = "1.5";
    expect(getMinDepositRate()).toBe(0.3);
    process.env.MIN_DEPOSIT_RATE = "0";
    expect(getMinDepositRate()).toBe(0.3);
  });

  it("validate đúng cấu hình thanh toán cho daily, weekly, monthly, custom_days", () => {
    expect(isCustomerPaymentConfigValid(undefined)).toBe(false);
    expect(isCustomerPaymentConfigValid(null as any)).toBe(false);
    expect(isCustomerPaymentConfigValid({ paymentType: "daily", paymentTermDays: 0 })).toBe(true);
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
    };

    mockedDebtRepo.hasOverdueOutbound.mockResolvedValue(false);
    mockedDebtRepo.getGroupTotalByOrderGroup.mockResolvedValue({
      totalPriceVAT: 100_000_000,
      itemCount: 3,
    });
    mockedDebtRepo.getApprovedDepositByOrderGroup.mockResolvedValue(0);
    mockedDebtRepo.getCustomerCurrentDebt.mockResolvedValue(0);
    mockedDebtRepo.getCustomerPendingOutboundDebt.mockResolvedValue(0);
  });

  afterAll(() => {
    process.env = originalEnv;
  });

  describe("Ưu tiên 1: Quá hạn thanh toán (CUSTOMER_PAYMENT_OVERDUE)", () => {
    it("chặn khách MỚI nếu đang quá hạn thanh toán dù đã cọc đủ >= 30%", async () => {
      mockedDebtRepo.hasOverdueOutbound.mockResolvedValue(true);
      mockedDebtRepo.getApprovedDepositByOrderGroup.mockResolvedValue(50_000_000);

      const res = await evaluateOrderApprovalRules({
        order: makeOrder({ payment: { hasCredit: false } }),
      });

      expect(res.allowed).toBe(false);
      expect(res.code).toBe("CUSTOMER_PAYMENT_OVERDUE");
      expect(res.httpStatus).toBe(400);
    });

    it("chặn khách CŨ nếu quá hạn và ưu tiên cao hơn cả đơn 0đ lẫn vượt hạn mức", async () => {
      mockedDebtRepo.hasOverdueOutbound.mockResolvedValue(true);
      mockedDebtRepo.getCustomerCurrentDebt.mockResolvedValue(200_000_000);

      const res = await evaluateOrderApprovalRules({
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

      expect(res.allowed).toBe(false);
      expect(res.code).toBe("CUSTOMER_PAYMENT_OVERDUE");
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
      const item2 = await evaluateOrderApprovalRules({
        order: makeOrder({ orderId: "200/26/12/D002", totalPriceVAT: 15_000_000, payment }),
      });
      expect(item2.allowed).toBe(false);
      expect(item2.code).toBe("DEBT_LIMIT_EXCEEDED");
      expect(item2.metrics.debtToCheck).toBe(115_000_000);
    });

    it("chặn ở biên vượt +1đ và ưu tiên DEBT_LIMIT_EXCEEDED trước EXCEED_MANAGER_APPROVAL_LIMIT", async () => {
      // debtLimit = 100tr (> 50tr ngưỡng QLKD), tổng nợ = 100,000,001 (> 100tr)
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
  });

  describe("Ưu tiên 6: Quyền hạn QLKD (EXCEED_MANAGER_APPROVAL_LIMIT) & Case hợp lệ", () => {
    it("kiểm tra biên paymentTermDays (3 vs 4) và biên debtLimit (50tr vs 50tr + 1đ)", async () => {
      const term3Pass = await evaluateOrderApprovalRules({
        order: makeOrder({
          totalPriceVAT: 20_000_000,
          payment: {
            hasCredit: true,
            paymentType: "weekly",
            closingDays: [1],
            paymentTermDays: 3,
            debtLimit: 50_000_000,
          },
        }),
      });
      expect(term3Pass.allowed).toBe(true);

      const term4Fail = await evaluateOrderApprovalRules({
        order: makeOrder({
          totalPriceVAT: 20_000_000,
          payment: {
            hasCredit: true,
            paymentType: "weekly",
            closingDays: [1],
            paymentTermDays: 4,
            debtLimit: 50_000_000,
          },
        }),
      });
      expect(term4Fail).toMatchObject({
        allowed: false,
        code: "EXCEED_MANAGER_APPROVAL_LIMIT",
        httpStatus: 403,
      });

      const limitPlus1Fail = await evaluateOrderApprovalRules({
        order: makeOrder({
          totalPriceVAT: 10_000_000,
          payment: {
            hasCredit: true,
            paymentType: "weekly",
            closingDays: [1],
            paymentTermDays: 3,
            debtLimit: 50_000_001,
          },
        }),
      });
      expect(limitPlus1Fail).toMatchObject({
        allowed: false,
        code: "EXCEED_MANAGER_APPROVAL_LIMIT",
        httpStatus: 403,
      });
    });

    it("khi debtLimit == 0 (không giới hạn HM), kiểm tra orderPrice ở biên 50tr vs 50tr + 1đ", async () => {
      const passAt50M = await evaluateOrderApprovalRules({
        order: makeOrder({
          totalPriceVAT: 50_000_000,
          payment: {
            hasCredit: true,
            paymentType: "daily",
            paymentTermDays: 0,
            debtLimit: 0,
          },
        }),
      });
      expect(passAt50M.allowed).toBe(true);

      const failAt50MPlus1 = await evaluateOrderApprovalRules({
        order: makeOrder({
          totalPriceVAT: 50_000_001,
          payment: {
            hasCredit: true,
            paymentType: "daily",
            paymentTermDays: 0,
            debtLimit: 0,
          },
        }),
      });
      expect(failAt50MPlus1).toMatchObject({
        allowed: false,
        code: "EXCEED_MANAGER_APPROVAL_LIMIT",
        httpStatus: 403,
      });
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
    mockedDebtRepo.hasOverdueOutbound.mockResolvedValue(true);

    const res = await adminService.updateStatusOrder({
      req: { user: { role: "admin", department: "Admin", fullName: "Boss" } } as any,
      orderId: order.orderId,
      newStatus: "accept",
      rejectReason: "",
      senderId: 1,
    });

    expect(res.message).toBe("Order status updated successfully");
    expect(mockedDebtRepo.hasOverdueOutbound).not.toHaveBeenCalled();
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
