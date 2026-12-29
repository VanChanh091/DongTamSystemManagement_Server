import { debtDeductionRepository } from "../repository/debt/debtDeductionRepository";
import { paymentAllocationRepository } from "../repository/debt/paymentAllocationRepository";
import {
  accumulateGroupAmount,
  recalculateOutboundDeposits,
} from "../utils/helper/modelHelper/warehouseHelper";
import {
  applyCustomerSurplusToOutbound,
  restoreSurplusAllocations,
} from "../utils/helper/modelHelper/surplusHelper";
import { jest, describe, it, expect, beforeEach } from "@jest/globals";

jest.mock("../models/warehouse/payment/paymentAllocation", () => ({
  PaymentAllocation: {
    bulkCreate: jest.fn(),
  },
}));

jest.mock("../models/order/order", () => ({ Order: {} }));
jest.mock("../models/customer/customer", () => ({ Customer: {} }));
jest.mock("../models/warehouse/outbound/outboundDetail", () => ({ OutboundDetail: {} }));
jest.mock("../models/warehouse/outbound/outboundHistory", () => ({ OutboundHistory: {} }));

jest.mock("../repository/warehouse/warehouseRepository", () => ({
  warehouseRepository: {},
}));
jest.mock("../repository/warehouse/inventoryRepository", () => ({
  inventoryRepository: {},
}));
jest.mock("../service/system/meiliService", () => ({
  meiliService: {},
}));

jest.mock("../repository/debt/debtDeductionRepository", () => ({
  debtDeductionRepository: {
    getDepositRequestIdsByIds: jest.fn(),
    getDebtDeductionByOrderGroup: jest.fn(),
  },
}));

jest.mock("../repository/debt/paymentAllocationRepository", () => ({
  paymentAllocationRepository: {
    getAllocationsByOutboundId: jest.fn(),
    deleteAllocationsByIds: jest.fn(),
    getPaymentAllocationById: jest.fn(),
  },
}));

jest.mock("../utils/helper/modelHelper/surplusHelper", () => ({
  applyCustomerSurplusToOutbound: jest.fn(async () => 0),
  restoreSurplusAllocations: jest.fn(async () => undefined),
}));

const mockTransaction = { LOCK: { UPDATE: "UPDATE" } } as any;

const makeOutbound = (overrides: Partial<any> = {}) => {
  const outbound: any = {
    outboundId: 101,
    customerId: "KH001",
    totalPriceOrder: 10_000_000,
    totalPriceVAT: 0,
    totalPricePayment: 10_000_000,
    paidAmount: 8_000_000,
    remainingAmount: 2_000_000,
    writeOffAmount: 0,
    status: "partial",
    ...overrides,
  };
  outbound.update = jest.fn(async (values: Record<string, any>) => {
    Object.assign(outbound, values);
    return outbound;
  });
  return outbound;
};

describe("recalculateOutboundDeposits & accumulateGroupAmount", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("accumulates totals by orderGroupCode prefix", () => {
    const map = new Map<string, number>();
    accumulateGroupAmount(map, "990/12/26/D001", 3_000_000);
    accumulateGroupAmount(map, "990/12/26/D002", 2_500_000);
    expect(map.get("990/12/26/D")).toBe(5_500_000);
  });

  it("throws OUTBOUND_PAYMENT_EXCEEDED if updated total is below non-deposit paid amount", async () => {
    const outbound = makeOutbound({
      totalPricePayment: 10_000_000,
      paidAmount: 4_000_000,
      remainingAmount: 6_000_000,
      status: "partial",
    });

    (paymentAllocationRepository.getAllocationsByOutboundId as jest.Mock<any>).mockResolvedValue([
      { allocationId: 15, requestId: null, amountAllocation: 4_000_000 },
    ]);
    (debtDeductionRepository.getDepositRequestIdsByIds as jest.Mock<any>).mockResolvedValue([]);

    await expect(
      recalculateOutboundDeposits({
        outbound,
        groupAmountMap: new Map([["990/12/26/D", 3_000_000]]),
        customerId: "KH001",
        totalPriceOrder: 3_000_000,
        totalPriceVAT: 0,
        totalPricePayment: 3_000_000,
        totalOutboundQty: 150,
        updatedBy: "tester",
        transaction: mockTransaction,
      }),
    ).rejects.toMatchObject({ errorCode: "OUTBOUND_PAYMENT_EXCEEDED" });
  });

  it("restores surplus allocations and re-applies CustomerSurplus (including ORDER_DEPOSIT) when editing outbound", async () => {
    // Tổng đã trả = 3M cọc legacy (#50) + 4M tiền dư/cọc (surplusId #9) + 1M thu nợ ngoài (#18) = 8M
    const outbound = makeOutbound({
      totalPricePayment: 10_000_000,
      paidAmount: 8_000_000,
      remainingAmount: 2_000_000,
      status: "partial",
    });

    const allocatedDate = new Date("2026-12-10T08:00:00Z");
    (paymentAllocationRepository.getAllocationsByOutboundId as jest.Mock<any>).mockResolvedValue([
      { allocationId: 17, requestId: 50, surplusId: null, amountAllocation: 3_000_000, allocatedAt: allocatedDate },
      { allocationId: 18, requestId: null, surplusId: null, amountAllocation: 1_000_000 },
      { allocationId: 19, requestId: 101, surplusId: 9, amountAllocation: 4_000_000, allocatedAt: allocatedDate },
    ]);
    (debtDeductionRepository.getDepositRequestIdsByIds as jest.Mock<any>).mockResolvedValue([50]);
    (paymentAllocationRepository.deleteAllocationsByIds as jest.Mock<any>).mockResolvedValue(2);

    const groupAmountMap = new Map([["990/12/26/D", 9_000_000]]);
    await recalculateOutboundDeposits({
      outbound,
      groupAmountMap,
      customerId: "KH001",
      totalPriceOrder: 9_000_000,
      totalPriceVAT: 0,
      totalPricePayment: 9_000_000,
      totalOutboundQty: 450,
      updatedBy: "tester",
      transaction: mockTransaction,
    });

    expect(paymentAllocationRepository.deleteAllocationsByIds).toHaveBeenCalledWith({
      allocationIds: [17, 19],
      transaction: mockTransaction,
    });
    expect(restoreSurplusAllocations).toHaveBeenCalledWith({
      surplusAllocations: [
        expect.objectContaining({ allocationId: 19, surplusId: 9, amountAllocation: 4_000_000 }),
      ],
      customerId: "KH001",
      transaction: mockTransaction,
    });
    expect(applyCustomerSurplusToOutbound).toHaveBeenCalledWith({
      outbound,
      customerId: "KH001",
      groupAmountMap,
      transaction: mockTransaction,
      preservedAllocatedAtMap: new Map([[9, allocatedDate]]),
    });
    expect(outbound.paidAmount).toBe(1_000_000);
    expect(outbound.remainingAmount).toBe(8_000_000);
    expect(outbound.status).toBe("partial");
  });

  it("skips applyCustomerSurplusToOutbound when non-surplus payments already cover full updated total", async () => {
    const outbound = makeOutbound({
      totalPricePayment: 8_000_000,
      paidAmount: 8_000_000,
      remainingAmount: 0,
      status: "paid",
    });

    (paymentAllocationRepository.getAllocationsByOutboundId as jest.Mock<any>).mockResolvedValue([
      { allocationId: 20, requestId: null, surplusId: null, amountAllocation: 4_000_000 },
      { allocationId: 21, requestId: 105, surplusId: 12, amountAllocation: 4_000_000 },
    ]);
    (debtDeductionRepository.getDepositRequestIdsByIds as jest.Mock<any>).mockResolvedValue([]);
    (paymentAllocationRepository.deleteAllocationsByIds as jest.Mock<any>).mockResolvedValue(1);

    await recalculateOutboundDeposits({
      outbound,
      groupAmountMap: new Map([["991/12/26/D", 4_000_000]]),
      customerId: "KH001",
      totalPriceOrder: 4_000_000,
      totalPriceVAT: 0,
      totalPricePayment: 4_000_000,
      totalOutboundQty: 200,
      updatedBy: "tester",
      transaction: mockTransaction,
    });

    expect(restoreSurplusAllocations).toHaveBeenCalled();
    expect(applyCustomerSurplusToOutbound).not.toHaveBeenCalled();
    expect(outbound.paidAmount).toBe(4_000_000);
    expect(outbound.remainingAmount).toBe(0);
    expect(outbound.status).toBe("paid");
  });

  it("ignores allocations before last reversal so editing outbound after reversal never double-restores surplus", async () => {
    const outbound = makeOutbound({
      totalPricePayment: 10_000_000,
      paidAmount: 0,
      remainingAmount: 10_000_000,
      status: "unpaid",
    });

    (paymentAllocationRepository.getAllocationsByOutboundId as jest.Mock<any>).mockResolvedValue([
      { allocationId: 30, requestId: 200, surplusId: 9, amountAllocation: 4_000_000, paymentMethod: "surplus" },
      { allocationId: 31, requestId: null, surplusId: 88, amountAllocation: -4_000_000, paymentMethod: "reversal" },
    ]);
    (debtDeductionRepository.getDepositRequestIdsByIds as jest.Mock<any>).mockResolvedValue([]);

    await recalculateOutboundDeposits({
      outbound,
      groupAmountMap: new Map([["992/12/26/D", 8_000_000]]),
      customerId: "KH001",
      totalPriceOrder: 8_000_000,
      totalPriceVAT: 0,
      totalPricePayment: 8_000_000,
      totalOutboundQty: 400,
      updatedBy: "tester",
      transaction: mockTransaction,
    });

    expect(paymentAllocationRepository.deleteAllocationsByIds).not.toHaveBeenCalled();
    expect(restoreSurplusAllocations).not.toHaveBeenCalled();
    expect(outbound.paidAmount).toBe(0);
    expect(outbound.remainingAmount).toBe(8_000_000);
    expect(outbound.status).toBe("unpaid");
  });
});
