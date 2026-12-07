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

import { PaymentAllocation } from "../models/warehouse/payment/paymentAllocation";
import { debtDeductionRepository } from "../repository/debt/debtDeductionRepository";
import { paymentAllocationRepository } from "../repository/debt/paymentAllocationRepository";
import {
  accumulateGroupAmount,
  recalculateOutboundDeposits,
} from "../utils/helper/modelHelper/warehouseHelper";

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

  it("recalculates deposit down when reducing outbound qty (10M w/ 8M deposit -> 6M)", async () => {
    const outbound = makeOutbound({
      paidAmount: 8_000_000,
      remainingAmount: 2_000_000,
      status: "partial",
    });

    (paymentAllocationRepository.getAllocationsByOutboundId as jest.Mock<any>).mockResolvedValue([
      { allocationId: 11, requestId: 50, amountAllocation: 8_000_000 },
    ]);
    (debtDeductionRepository.getDepositRequestIdsByIds as jest.Mock<any>).mockResolvedValue([50]);
    (paymentAllocationRepository.deleteAllocationsByIds as jest.Mock<any>).mockResolvedValue(1);
    (debtDeductionRepository.getDebtDeductionByOrderGroup as jest.Mock<any>).mockResolvedValue([
      { requestId: 50, orderGroupCode: "990/12/26/D", amountRequested: 8_000_000 },
    ]);
    // Sau khi xóa allocation cũ của PXK này, không còn PXK nào khác dùng cọc #50
    (paymentAllocationRepository.getPaymentAllocationById as jest.Mock<any>).mockResolvedValue([]);

    const groupAmountMap = new Map<string, number>([["990/12/26/D", 6_000_000]]);

    await recalculateOutboundDeposits({
      outbound,
      groupAmountMap,
      customerId: "KH001",
      totalPriceOrder: 6_000_000,
      totalPriceVAT: 0,
      totalPricePayment: 6_000_000,
      totalOutboundQty: 300,
      updatedBy: "tester",
      transaction: mockTransaction,
    });

    expect(paymentAllocationRepository.deleteAllocationsByIds).toHaveBeenCalledWith({
      allocationIds: [11],
      transaction: mockTransaction,
    });
    expect(PaymentAllocation.bulkCreate).toHaveBeenCalledWith(
      [
        {
          outboundId: 101,
          requestId: 50,
          customerId: "KH001",
          amountAllocation: 6_000_000,
          paymentMethod: "MANUAL",
        },
      ],
      { transaction: mockTransaction },
    );
    expect(outbound.totalPricePayment).toBe(6_000_000);
    expect(outbound.paidAmount).toBe(6_000_000);
    expect(outbound.remainingAmount).toBe(0);
    expect(outbound.status).toBe("paid");
  });

  it("consumes remaining deposit when increasing outbound qty (6M -> 10M with 8M deposit)", async () => {
    const outbound = makeOutbound({
      totalPricePayment: 6_000_000,
      paidAmount: 6_000_000,
      remainingAmount: 0,
      status: "paid",
    });

    (paymentAllocationRepository.getAllocationsByOutboundId as jest.Mock<any>).mockResolvedValue([
      { allocationId: 12, requestId: 50, amountAllocation: 6_000_000 },
    ]);
    (debtDeductionRepository.getDepositRequestIdsByIds as jest.Mock<any>).mockResolvedValue([50]);
    (paymentAllocationRepository.deleteAllocationsByIds as jest.Mock<any>).mockResolvedValue(1);
    (debtDeductionRepository.getDebtDeductionByOrderGroup as jest.Mock<any>).mockResolvedValue([
      { requestId: 50, orderGroupCode: "990/12/26/D", amountRequested: 8_000_000 },
    ]);
    (paymentAllocationRepository.getPaymentAllocationById as jest.Mock<any>).mockResolvedValue([]);

    const groupAmountMap = new Map<string, number>([["990/12/26/D", 10_000_000]]);

    await recalculateOutboundDeposits({
      outbound,
      groupAmountMap,
      customerId: "KH001",
      totalPriceOrder: 10_000_000,
      totalPriceVAT: 0,
      totalPricePayment: 10_000_000,
      totalOutboundQty: 500,
      updatedBy: "tester",
      transaction: mockTransaction,
    });

    expect(PaymentAllocation.bulkCreate).toHaveBeenCalledWith(
      [
        {
          outboundId: 101,
          requestId: 50,
          customerId: "KH001",
          amountAllocation: 8_000_000,
          paymentMethod: "MANUAL",
        },
      ],
      { transaction: mockTransaction },
    );
    expect(outbound.paidAmount).toBe(8_000_000);
    expect(outbound.remainingAmount).toBe(2_000_000);
    expect(outbound.status).toBe("partial");
  });

  it("preserves non-deposit payments and caps deposit to remaining amount", async () => {
    // Tổng đã trả = 6M cọc + 2M thu nợ = 8M
    const outbound = makeOutbound({
      totalPricePayment: 10_000_000,
      paidAmount: 8_000_000,
      remainingAmount: 2_000_000,
      status: "partial",
    });

    (paymentAllocationRepository.getAllocationsByOutboundId as jest.Mock<any>).mockResolvedValue([
      { allocationId: 13, requestId: 50, amountAllocation: 6_000_000 },
      { allocationId: 14, requestId: null, amountAllocation: 2_000_000 },
    ]);
    (debtDeductionRepository.getDepositRequestIdsByIds as jest.Mock<any>).mockResolvedValue([50]);
    (paymentAllocationRepository.deleteAllocationsByIds as jest.Mock<any>).mockResolvedValue(1);
    (debtDeductionRepository.getDebtDeductionByOrderGroup as jest.Mock<any>).mockResolvedValue([
      { requestId: 50, orderGroupCode: "990/12/26/D", amountRequested: 6_000_000 },
    ]);
    (paymentAllocationRepository.getPaymentAllocationById as jest.Mock<any>).mockResolvedValue([]);

    const groupAmountMap = new Map<string, number>([["990/12/26/D", 5_000_000]]);

    await recalculateOutboundDeposits({
      outbound,
      groupAmountMap,
      customerId: "KH001",
      totalPriceOrder: 5_000_000,
      totalPriceVAT: 0,
      totalPricePayment: 5_000_000,
      totalOutboundQty: 250,
      updatedBy: "tester",
      transaction: mockTransaction,
    });

    // Chỉ xóa allocation cọc (#13), giữ allocation thu nợ (#14)
    expect(paymentAllocationRepository.deleteAllocationsByIds).toHaveBeenCalledWith({
      allocationIds: [13],
      transaction: mockTransaction,
    });
    expect(PaymentAllocation.bulkCreate).toHaveBeenCalledWith(
      [
        {
          outboundId: 101,
          requestId: 50,
          customerId: "KH001",
          amountAllocation: 3_000_000,
          paymentMethod: "MANUAL",
        },
      ],
      { transaction: mockTransaction },
    );
    expect(outbound.paidAmount).toBe(5_000_000);
    expect(outbound.remainingAmount).toBe(0);
    expect(outbound.status).toBe("paid");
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

  it("releases all old deposit allocations when deposit order group is removed from outbound", async () => {
    const outbound = makeOutbound({
      totalPricePayment: 8_000_000,
      paidAmount: 8_000_000,
      remainingAmount: 0,
      status: "paid",
    });

    (paymentAllocationRepository.getAllocationsByOutboundId as jest.Mock<any>).mockResolvedValue([
      { allocationId: 16, requestId: 50, amountAllocation: 8_000_000 },
    ]);
    (debtDeductionRepository.getDepositRequestIdsByIds as jest.Mock<any>).mockResolvedValue([50]);
    (paymentAllocationRepository.deleteAllocationsByIds as jest.Mock<any>).mockResolvedValue(1);
    (debtDeductionRepository.getDebtDeductionByOrderGroup as jest.Mock<any>).mockResolvedValue([]);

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

    expect(paymentAllocationRepository.deleteAllocationsByIds).toHaveBeenCalledWith({
      allocationIds: [16],
      transaction: mockTransaction,
    });
    expect(PaymentAllocation.bulkCreate).not.toHaveBeenCalled();
    expect(outbound.paidAmount).toBe(0);
    expect(outbound.remainingAmount).toBe(4_000_000);
    expect(outbound.status).toBe("unpaid");
  });
});
