import { jest, describe, it, expect, beforeEach } from "@jest/globals";

jest.mock("../assets/configs/connect/redis.connect", () => {
  const client = { get: jest.fn(), set: jest.fn(), del: jest.fn() };
  return {
    __esModule: true,
    default: client,
    safeRedis: {
      get: client.get,
      set: client.set,
      del: client.del,
    },
  };
});

jest.mock("../utils/helper/transactionHelper", () => ({
  runInTransaction: jest.fn(async (cb: any) => cb({ LOCK: { UPDATE: "UPDATE" } })),
}));

jest.mock("../utils/helper/cache/cacheManager", () => ({
  CacheManager: {
    check: jest.fn(),
    clear: jest.fn(async () => undefined),
    clearByPrefix: jest.fn(async () => undefined),
  },
}));

jest.mock("../service/system/meiliService", () => ({
  meiliService: {
    syncOrUpdateMeiliData: jest.fn(async () => undefined),
    deleteMeiliData: jest.fn(async () => undefined),
  },
}));

jest.mock("../utils/helper/modelHelper/surplusHelper", () => ({
  saveCustomerSurpluses: jest.fn(),
}));

jest.mock("../repository/debt/paymentAllocationRepository", () => ({
  paymentAllocationRepository: {
    getOutboundAllocationHistory: jest.fn(),
    buildAllocationQuery: jest.fn(),
    getAllocationsByOutboundId: jest.fn(),
    findOutboundByPkForUpdate: jest.fn(),
    deleteAllocationsByOutboundId: jest.fn(),
  },
}));

jest.mock("../repository/debt/debtRepository", () => ({
  debtRepository: {
    bulkCreatePaymentAllocation: jest.fn(),
  },
}));

jest.mock("../repository/debt/customerSurplusRepository", () => ({
  customerSurplusRepo: {
    getSurplusByIds: jest.fn(),
  },
}));

jest.mock("../repository/debt/debtDeductionRepository", () => ({
  debtDeductionRepository: {
    getDepositOrderGroupsByIds: jest.fn(),
  },
}));

jest.mock("../repository/warehouse/warehouseRepository", () => ({
  warehouseRepository: {
    syncOutboundForMeili: jest.fn(),
  },
}));

import { safeRedis } from "../assets/configs/connect/redis.connect";
import { CacheManager } from "../utils/helper/cache/cacheManager";
import { meiliService } from "../service/system/meiliService";
import { saveCustomerSurpluses } from "../utils/helper/modelHelper/surplusHelper";
import { paymentAllocationRepository } from "../repository/debt/paymentAllocationRepository";
import { debtRepository } from "../repository/debt/debtRepository";
import { customerSurplusRepo } from "../repository/debt/customerSurplusRepository";
import { debtDeductionRepository } from "../repository/debt/debtDeductionRepository";
import { warehouseRepository } from "../repository/warehouse/warehouseRepository";
import { paymentAllocationService } from "../service/debt/paymentAllocationService";

const adminUser = {
  userId: 1,
  role: "admin",
  department: "Admin",
  fullName: "Admin User",
};

const chiefAccountant = {
  userId: 2,
  role: "manager",
  department: "Accountant",
  fullName: "Nguyễn Kế Toán Trưởng",
};

const makeOutbound = (overrides: Partial<any> = {}) => {
  const outbound: any = {
    outboundId: 501,
    outboundSlipCode: "XKBH26120015",
    customerId: "KH001",
    dateOutbound: "2026-11-15T08:00:00.000Z",
    totalPricePayment: 10_000_000,
    paidAmount: 10_000_000,
    remainingAmount: 0,
    writeOffAmount: 0,
    status: "paid",
    ...overrides,
  };
  outbound.update = jest.fn(async (values: Record<string, any>) => {
    Object.assign(outbound, values);
    return outbound;
  });
  return outbound;
};

describe("paymentAllocationService.reverseOutboundPayments", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (customerSurplusRepo.getSurplusByIds as jest.Mock<any>).mockResolvedValue([]);
    (debtDeductionRepository.getDepositOrderGroupsByIds as jest.Mock<any>).mockResolvedValue([]);
    (saveCustomerSurpluses as jest.Mock<any>).mockImplementation(
      async ({ items }: { items: any[] }) =>
        items.map((item, idx) => ({ ...item, surplusId: 88 + idx })),
    );
    (debtRepository.bulkCreatePaymentAllocation as jest.Mock<any>).mockResolvedValue([]);
    (warehouseRepository.syncOutboundForMeili as jest.Mock<any>).mockResolvedValue({
      outboundId: 501,
      dateOutbound: new Date("2026-11-15T08:00:00.000Z"),
      outboundSlipCode: "XKBH26120015",
      status: "unpaid",
      detail: [],
    });
  });

  it("blocks non-admin / non-chief-accountant users with FORBIDDEN_ACTION", async () => {
    const staffAccountant = {
      userId: 3,
      role: "user",
      department: "Accountant",
      fullName: "NV Kế Toán",
    };
    const saleManager = {
      userId: 4,
      role: "manager",
      department: "Sale",
      fullName: "Sale Manager",
    };
    const auditor = {
      userId: 5,
      role: "auditor",
      department: "Accountant",
      fullName: "Auditor",
    };

    for (const user of [staffAccountant, saleManager, auditor]) {
      await expect(
        paymentAllocationService.reverseOutboundPayments({
          outboundId: 501,
          reason: "Thanh toán nhầm",
          currentUser: user,
        }),
      ).rejects.toMatchObject({ errorCode: "FORBIDDEN_ACTION" });
    }
  });

  it("validates outboundId and required reason", async () => {
    await expect(
      paymentAllocationService.reverseOutboundPayments({
        outboundId: 0,
        reason: "Nhầm phiếu",
        currentUser: adminUser,
      }),
    ).rejects.toMatchObject({ errorCode: "MISSING_OUTBOUND_ID" });

    await expect(
      paymentAllocationService.reverseOutboundPayments({
        outboundId: 501,
        reason: "   ",
        currentUser: adminUser,
      }),
    ).rejects.toMatchObject({ errorCode: "REVERSAL_REASON_REQUIRED" });
  });

  it("throws OUTBOUND_NOT_FOUND when outbound does not exist", async () => {
    (paymentAllocationRepository.findOutboundByPkForUpdate as jest.Mock<any>).mockResolvedValue(
      null,
    );

    await expect(
      paymentAllocationService.reverseOutboundPayments({
        outboundId: 999,
        reason: "Nhầm phiếu",
        currentUser: chiefAccountant,
      }),
    ).rejects.toMatchObject({ errorCode: "OUTBOUND_NOT_FOUND" });
  });

  it("blocks write-off outbounds (both legacy writeOffAmount > 0 and paymentMethod = write_off)", async () => {
    const legacyWriteOffOutbound = makeOutbound({
      paidAmount: 2_000_000,
      writeOffAmount: 8_000_000,
      remainingAmount: 0,
      status: "paid",
    });
    (paymentAllocationRepository.findOutboundByPkForUpdate as jest.Mock<any>).mockResolvedValue(
      legacyWriteOffOutbound,
    );

    await expect(
      paymentAllocationService.reverseOutboundPayments({
        outboundId: 501,
        reason: "Gỡ nhầm",
        currentUser: adminUser,
      }),
    ).rejects.toMatchObject({ errorCode: "OUTBOUND_HAS_WRITE_OFF" });

    const newWriteOffOutbound = makeOutbound({ writeOffAmount: 0 });
    (paymentAllocationRepository.findOutboundByPkForUpdate as jest.Mock<any>).mockResolvedValue(
      newWriteOffOutbound,
    );
    (paymentAllocationRepository.getAllocationsByOutboundId as jest.Mock<any>).mockResolvedValue([
      { allocationId: 10, amountAllocation: 10_000_000, paymentMethod: "write_off" },
    ]);

    await expect(
      paymentAllocationService.reverseOutboundPayments({
        outboundId: 501,
        reason: "Gỡ nhầm",
        currentUser: adminUser,
      }),
    ).rejects.toMatchObject({ errorCode: "OUTBOUND_HAS_WRITE_OFF" });
  });

  it("blocks unpaid outbound or outbound already reversed", async () => {
    const unpaidOutbound = makeOutbound({
      paidAmount: 0,
      remainingAmount: 10_000_000,
      status: "unpaid",
    });
    (paymentAllocationRepository.findOutboundByPkForUpdate as jest.Mock<any>).mockResolvedValue(
      unpaidOutbound,
    );
    (paymentAllocationRepository.getAllocationsByOutboundId as jest.Mock<any>).mockResolvedValue([
      { allocationId: 1, amountAllocation: 5_000_000, paymentMethod: "IMPORT" },
      { allocationId: 2, amountAllocation: -5_000_000, paymentMethod: "reversal", surplusId: 77 },
    ]);

    await expect(
      paymentAllocationService.reverseOutboundPayments({
        outboundId: 501,
        reason: "Bấm đúp",
        currentUser: chiefAccountant,
      }),
    ).rejects.toMatchObject({ errorCode: "OUTBOUND_NO_PAYMENT_TO_REVERSE" });
  });

  it("blocks when active allocation sum mismatches outbound.paidAmount", async () => {
    const outbound = makeOutbound({ paidAmount: 6_000_000, remainingAmount: 4_000_000, status: "partial" });
    (paymentAllocationRepository.findOutboundByPkForUpdate as jest.Mock<any>).mockResolvedValue(
      outbound,
    );
    (paymentAllocationRepository.getAllocationsByOutboundId as jest.Mock<any>).mockResolvedValue([
      { allocationId: 1, amountAllocation: 5_000_000, paymentMethod: "MANUAL" },
    ]);

    await expect(
      paymentAllocationService.reverseOutboundPayments({
        outboundId: 501,
        reason: "Kiểm tra lệch",
        currentUser: adminUser,
      }),
    ).rejects.toMatchObject({ errorCode: "ALLOCATION_AMOUNT_MISMATCH" });
  });

  it("blocks when active allocation sum is < 1 even if paidAmount is 1 (rounding dust guard)", async () => {
    const outbound = makeOutbound({
      paidAmount: 1,
      remainingAmount: 9_999_999,
      status: "partial",
    });
    (paymentAllocationRepository.findOutboundByPkForUpdate as jest.Mock<any>).mockResolvedValue(
      outbound,
    );
    (paymentAllocationRepository.getAllocationsByOutboundId as jest.Mock<any>).mockResolvedValue([
      { allocationId: 1, amountAllocation: 0.5, paymentMethod: "MANUAL" },
    ]);

    await expect(
      paymentAllocationService.reverseOutboundPayments({
        outboundId: 501,
        reason: "Kiểm tra số lẻ dưới 1đ",
        currentUser: adminUser,
      }),
    ).rejects.toMatchObject({ errorCode: "OUTBOUND_NO_PAYMENT_TO_REVERSE" });

    expect(saveCustomerSurpluses).not.toHaveBeenCalled();
  });

  it("refunds ORDER_DEPOSIT allocation back to ORDER_DEPOSIT with original orderGroupCode (keeps deposit locked even if PXK is deleted)", async () => {
    const outbound = makeOutbound({ paidAmount: 4_000_000, remainingAmount: 6_000_000, status: "partial" });
    (paymentAllocationRepository.findOutboundByPkForUpdate as jest.Mock<any>).mockResolvedValue(
      outbound,
    );
    (paymentAllocationRepository.getAllocationsByOutboundId as jest.Mock<any>).mockResolvedValue([
      {
        allocationId: 11,
        requestId: 100,
        amountAllocation: 4_000_000,
        paymentMethod: "bank_transfer",
        surplusId: 25,
      },
    ]);
    (customerSurplusRepo.getSurplusByIds as jest.Mock<any>).mockResolvedValue([
      {
        surplusId: 25,
        sourceType: "ORDER_DEPOSIT",
        orderGroupCode: "990/12/26/D",
        requestId: 100,
        paymentMethod: "bank_transfer",
      },
    ]);

    const res = await paymentAllocationService.reverseOutboundPayments({
      outboundId: 501,
      reason: "Xuất nhầm SL cần xóa PXK",
      currentUser: chiefAccountant,
    });

    expect(saveCustomerSurpluses).toHaveBeenCalledWith(
      expect.objectContaining({
        customerId: "KH001",
        items: [
          expect.objectContaining({
            amount: 4_000_000,
            sourceType: "ORDER_DEPOSIT",
            orderGroupCode: "990/12/26/D",
            requestId: 100,
            paymentMethod: "bank_transfer",
            note: "Hoàn cọc đơn 990/12/26/D từ PXK XKBH26120015 (Nguyễn Kế Toán Trưởng): Xuất nhầm SL cần xóa PXK",
          }),
        ],
      }),
    );
    expect(debtRepository.bulkCreatePaymentAllocation).toHaveBeenCalledWith(
      [
        expect.objectContaining({
          outboundId: 501,
          customerId: "KH001",
          surplusId: 88,
          amountAllocation: -4_000_000,
          paymentMethod: "reversal",
        }),
      ],
      expect.anything(),
    );
    expect(outbound.status).toBe("unpaid");
    expect(outbound.paidAmount).toBe(0);
    expect(outbound.remainingAmount).toBe(10_000_000);
    expect(res.data).toMatchObject({
      reversedAmount: 4_000_000,
      refundedDepositAmount: 4_000_000,
      refundedFreeSurplusAmount: 0,
      surplusId: 88,
    });
  });

  it("splits mixed ORDER_DEPOSIT and regular payment into separate ORDER_DEPOSIT and PAYMENT_REVERSAL surpluses", async () => {
    const outbound = makeOutbound({
      paidAmount: 10_000_000,
      remainingAmount: 0,
      status: "paid",
    });
    (paymentAllocationRepository.findOutboundByPkForUpdate as jest.Mock<any>).mockResolvedValue(
      outbound,
    );
    (paymentAllocationRepository.getAllocationsByOutboundId as jest.Mock<any>).mockResolvedValue([
      {
        allocationId: 11,
        requestId: 100,
        surplusId: 25,
        amountAllocation: 3_000_000,
        paymentMethod: "surplus",
      },
      { allocationId: 12, requestId: null, surplusId: null, amountAllocation: 7_000_000, paymentMethod: "IMPORT" },
    ]);
    (customerSurplusRepo.getSurplusByIds as jest.Mock<any>).mockResolvedValue([
      {
        surplusId: 25,
        sourceType: "ORDER_DEPOSIT",
        orderGroupCode: "990/12/26/D",
        requestId: 100,
        paymentMethod: "surplus",
      },
    ]);

    const res = await paymentAllocationService.reverseOutboundPayments({
      outboundId: 501,
      reason: "Import nhầm phiếu có cọc",
      currentUser: chiefAccountant,
    });

    expect(saveCustomerSurpluses).toHaveBeenCalledWith(
      expect.objectContaining({
        customerId: "KH001",
        items: [
          expect.objectContaining({
            amount: 3_000_000,
            sourceType: "ORDER_DEPOSIT",
            orderGroupCode: "990/12/26/D",
            requestId: 100,
            paymentMethod: "surplus",
          }),
          expect.objectContaining({
            amount: 7_000_000,
            sourceType: "PAYMENT_REVERSAL",
            paymentMethod: "MANUAL",
            note: "Hoàn từ PXK XKBH26120015 (Nguyễn Kế Toán Trưởng): Import nhầm phiếu có cọc",
          }),
        ],
      }),
    );
    expect(debtRepository.bulkCreatePaymentAllocation).toHaveBeenCalledWith(
      [
        expect.objectContaining({
          surplusId: 88,
          amountAllocation: -3_000_000,
          paymentMethod: "reversal",
        }),
        expect.objectContaining({
          surplusId: 89,
          amountAllocation: -7_000_000,
          paymentMethod: "reversal",
        }),
      ],
      expect.anything(),
    );
    expect(res.data).toMatchObject({
      reversedAmount: 10_000_000,
      refundedDepositAmount: 3_000_000,
      refundedFreeSurplusAmount: 7_000_000,
      surplusId: 89,
      surplusIds: [88, 89],
    });
  });

  it("refunds legacy ORDER_DEPOSIT (no surplusId, only requestId) back to ORDER_DEPOSIT with orderGroupCode", async () => {
    const outbound = makeOutbound({ paidAmount: 5_000_000, remainingAmount: 5_000_000, status: "partial" });
    (paymentAllocationRepository.findOutboundByPkForUpdate as jest.Mock<any>).mockResolvedValue(
      outbound,
    );
    (paymentAllocationRepository.getAllocationsByOutboundId as jest.Mock<any>).mockResolvedValue([
      {
        allocationId: 15,
        requestId: 205,
        surplusId: null,
        amountAllocation: 5_000_000,
        paymentMethod: "bank_transfer",
      },
    ]);
    (debtDeductionRepository.getDepositOrderGroupsByIds as jest.Mock<any>).mockResolvedValue([
      { requestId: 205, orderGroupCode: "991/12/26/D" },
    ]);

    const res = await paymentAllocationService.reverseOutboundPayments({
      outboundId: 501,
      reason: "Hoàn cọc legacy",
      currentUser: adminUser,
    });

    expect(saveCustomerSurpluses).toHaveBeenCalledWith(
      expect.objectContaining({
        customerId: "KH001",
        items: [
          expect.objectContaining({
            amount: 5_000_000,
            sourceType: "ORDER_DEPOSIT",
            orderGroupCode: "991/12/26/D",
            requestId: 205,
            paymentMethod: "bank_transfer",
          }),
        ],
      }),
    );
    expect(res.data).toMatchObject({
      reversedAmount: 5_000_000,
      refundedDepositAmount: 5_000_000,
      refundedFreeSurplusAmount: 0,
    });
  });

  it("clears exact month revenue_daily cache using raw getDataValue(dateOutbound) without double +7h shift at month-end", async () => {
    // PXK thực tế xuất lúc 2026-11-30 22:00:00 giờ VN (UTC = 2026-11-30T15:00:00.000Z).
    // Getter của OutboundHistory trên server UTC+7 trả chuỗi ISO đã cộng +7h: "2026-11-30T22:00:00.000Z".
    // Nếu dùng trực tiếp outbound.dateOutbound rồi .tz(VN_TZ) sẽ nhảy sang 2026-12-01 05:00 -> xóa nhầm tháng 12!
    const rawUtcDate = new Date("2026-11-30T15:00:00.000Z");
    const outbound = makeOutbound({
      paidAmount: 2_000_000,
      remainingAmount: 8_000_000,
      status: "partial",
      dateOutbound: "2026-11-30T22:00:00.000Z",
      getDataValue: jest.fn((field: string) => (field === "dateOutbound" ? rawUtcDate : undefined)),
    });
    (paymentAllocationRepository.findOutboundByPkForUpdate as jest.Mock<any>).mockResolvedValue(
      outbound,
    );
    (paymentAllocationRepository.getAllocationsByOutboundId as jest.Mock<any>).mockResolvedValue([
      { allocationId: 1, amountAllocation: 2_000_000, paymentMethod: "MANUAL", surplusId: null },
    ]);

    await paymentAllocationService.reverseOutboundPayments({
      outboundId: 501,
      reason: "Kiểm tra cache cuối tháng",
      currentUser: adminUser,
    });

    expect(CacheManager.clearByPrefix).toHaveBeenCalledWith("report:revenue_daily:2026-11:");
    expect(CacheManager.clearByPrefix).not.toHaveBeenCalledWith("report:revenue_daily:2026-12:");
    expect(CacheManager.clearByPrefix).toHaveBeenCalledWith("report:revenue_yearly:");
  });

  it("reverses multiple active allocations into 1 new PAYMENT_REVERSAL surplus, 1 negative allocation, resets outbound, syncs Meili & clears caches", async () => {
    const outbound = makeOutbound({
      paidAmount: 10_000_000,
      remainingAmount: 0,
      status: "paid",
      dateOutbound: "2026-11-15T08:00:00.000Z",
    });
    (paymentAllocationRepository.findOutboundByPkForUpdate as jest.Mock<any>).mockResolvedValue(
      outbound,
    );
    (paymentAllocationRepository.getAllocationsByOutboundId as jest.Mock<any>).mockResolvedValue([
      { allocationId: 1, amountAllocation: 4_000_000, paymentMethod: "IMPORT", surplusId: null },
      { allocationId: 2, amountAllocation: 3_500_000, paymentMethod: "MANUAL", surplusId: null },
      { allocationId: 3, amountAllocation: 2_500_000, paymentMethod: "surplus", surplusId: 19 },
    ]);
    (customerSurplusRepo.getSurplusByIds as jest.Mock<any>).mockResolvedValue([
      { surplusId: 19, sourceType: "DIRECT_PAYMENT", orderGroupCode: null },
    ]);

    const res = await paymentAllocationService.reverseOutboundPayments({
      outboundId: 501,
      reason: "Import sai mã phiếu",
      currentUser: chiefAccountant,
    });

    expect(saveCustomerSurpluses).toHaveBeenCalledWith(
      expect.objectContaining({
        customerId: "KH001",
        items: [
          expect.objectContaining({
            amount: 10_000_000,
            sourceType: "PAYMENT_REVERSAL",
            paymentMethod: "MANUAL",
            note: "Hoàn từ PXK XKBH26120015 (Nguyễn Kế Toán Trưởng): Import sai mã phiếu",
          }),
        ],
      }),
    );

    expect(debtRepository.bulkCreatePaymentAllocation).toHaveBeenCalledWith(
      [
        expect.objectContaining({
          outboundId: 501,
          customerId: "KH001",
          surplusId: 88,
          amountAllocation: -10_000_000,
          paymentMethod: "reversal",
        }),
      ],
      expect.anything(),
    );

    expect(outbound.update).toHaveBeenCalledWith(
      {
        paidAmount: 0,
        remainingAmount: 10_000_000,
        status: "unpaid",
      },
      expect.anything(),
    );

    expect(meiliService.syncOrUpdateMeiliData).toHaveBeenCalled();
    expect(CacheManager.clear).toHaveBeenCalledWith("outbound");
    expect(safeRedis.del).toHaveBeenCalledWith("outbound:grand_total");
    expect(CacheManager.clearByPrefix).toHaveBeenCalledWith("report:revenue_daily:2026-11:");
    expect(res.data).toMatchObject({
      outboundId: 501,
      outboundSlipCode: "XKBH26120015",
      customerId: "KH001",
      reversedAmount: 10_000_000,
      surplusId: 88,
    });
  });

  it("handles second reversal cycle properly (only sums allocations after previous reversal)", async () => {
    const outbound = makeOutbound({
      paidAmount: 3_000_000,
      remainingAmount: 7_000_000,
      status: "partial",
    });
    (paymentAllocationRepository.findOutboundByPkForUpdate as jest.Mock<any>).mockResolvedValue(
      outbound,
    );
    (paymentAllocationRepository.getAllocationsByOutboundId as jest.Mock<any>).mockResolvedValue([
      { allocationId: 1, amountAllocation: 5_000_000, paymentMethod: "IMPORT" },
      { allocationId: 2, amountAllocation: -5_000_000, paymentMethod: "reversal", surplusId: 70 },
      { allocationId: 3, amountAllocation: 3_000_000, paymentMethod: "MANUAL" },
    ]);

    const res = await paymentAllocationService.reverseOutboundPayments({
      outboundId: 501,
      reason: "Hoàn đợt thanh toán lại",
      currentUser: adminUser,
    });

    expect(res.data.reversedAmount).toBe(3_000_000);
    expect(saveCustomerSurpluses).toHaveBeenCalledWith(
      expect.objectContaining({
        customerId: "KH001",
        items: [
          expect.objectContaining({
            amount: 3_000_000,
            sourceType: "PAYMENT_REVERSAL",
          }),
        ],
      }),
    );
    expect(debtRepository.bulkCreatePaymentAllocation).toHaveBeenCalledWith(
      [expect.objectContaining({ amountAllocation: -3_000_000, paymentMethod: "reversal" })],
      expect.anything(),
    );
  });

  it("maps reversal note from linked surplus in getPaymentAlocationHistory", async () => {
    (paymentAllocationRepository.getOutboundAllocationHistory as jest.Mock<any>).mockResolvedValue([
      {
        allocationId: 1,
        surplusId: 19,
        amountAllocation: 5_000_000,
        paymentMethod: "surplus",
        createdAt: new Date("2026-12-05T08:00:00.000Z"),
        surplus: { note: "Tiền dư tự do cũ" },
      },
      {
        allocationId: 2,
        surplusId: 88,
        amountAllocation: -5_000_000,
        paymentMethod: "reversal",
        createdAt: new Date("2026-12-20T09:00:00.000Z"),
        surplus: { note: "Hoàn từ PXK XKBH26120015 (Admin User): Nhầm phiếu" },
      },
    ]);

    const res = await paymentAllocationService.getPaymentAlocationHistory({ outboundId: 501 });
    expect(res.data[0].note).toBeNull();
    expect(res.data[1].note).toBe("Hoàn từ PXK XKBH26120015 (Admin User): Nhầm phiếu");
  });
});
