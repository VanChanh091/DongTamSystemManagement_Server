import { jest, describe, it, expect, beforeEach } from "@jest/globals";

jest.mock("../models/warehouse/payment/paymentAllocation", () => ({
  PaymentAllocation: {
    findAll: jest.fn(),
  },
}));

jest.mock("../models/warehouse/outbound/outboundHistory", () => ({
  OutboundHistory: {
    findAll: jest.fn(),
  },
}));

jest.mock("../models/customer/customer", () => ({ Customer: {} }));
jest.mock("../models/customer/customerPayment", () => ({ CustomerPayment: {} }));
jest.mock("../models/order/order", () => ({ Order: {} }));
jest.mock("../models/warehouse/inventory/inventory", () => ({ Inventory: {} }));
jest.mock("../models/warehouse/outbound/outboundDetail", () => ({ OutboundDetail: {} }));
jest.mock("../models/debt/debtDeductionRequest", () => ({ DebtDeductionRequest: {} }));

import { PaymentAllocation } from "../models/warehouse/payment/paymentAllocation";
import { OutboundHistory } from "../models/warehouse/outbound/outboundHistory";
import { debtRepository } from "../repository/debt/debtRepository";

describe("debtRepository.findOutboundUnpaid historical query with negative reversal allocations", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("reconstructs zero debt on historical date when full payment was later reversed", async () => {
    // PXK 10tr xuất 01/12, trả đủ 10tr ngày 05/12, hoàn 10tr ngày 20/12.
    // Hiện tại remainingAmount = 10tr, paidAmount = 0.
    // Truy vấn tại ngày 10/12 -> futureAllocations (> 10/12) có tổng = -10tr.
    (PaymentAllocation.findAll as jest.Mock<any>).mockResolvedValue([
      { outboundId: 101, totalAfterTarget: -10_000_000 },
    ]);
    (OutboundHistory.findAll as jest.Mock<any>).mockResolvedValue([
      {
        outboundId: 101,
        customerId: "KH001",
        totalPricePayment: 10_000_000,
        paidAmount: 0,
        remainingAmount: 10_000_000,
        status: "unpaid",
      },
    ]);

    const result = await debtRepository.findOutboundUnpaid({
      targetDate: "2026-12-10",
      includeCustomer: false,
    });

    // Tại ngày 10/12 PXK đã trả hết -> reconstructedRemaining = 0 -> bị loại khỏi danh sách nợ
    expect(result).toHaveLength(0);
  });

  it("reconstructs partial historical debt accurately when partial payment was later reversed", async () => {
    // PXK 10tr xuất 01/12, trả 6tr ngày 05/12, hoàn 6tr ngày 20/12.
    // Hiện tại remainingAmount = 10tr, paidAmount = 0.
    // Truy vấn tại ngày 10/12 -> futureAllocations (> 10/12) = -6tr -> nợ tại ngày 10/12 phải là 4tr, đã trả 6tr.
    (PaymentAllocation.findAll as jest.Mock<any>).mockResolvedValue([
      { outboundId: 102, totalAfterTarget: -6_000_000 },
    ]);
    (OutboundHistory.findAll as jest.Mock<any>).mockResolvedValue([
      {
        outboundId: 102,
        customerId: "KH001",
        totalPricePayment: 10_000_000,
        paidAmount: 0,
        remainingAmount: 10_000_000,
        status: "unpaid",
      },
    ]);

    const result = await debtRepository.findOutboundUnpaid({
      targetDate: "2026-12-10",
      includeCustomer: false,
    });

    expect(result).toHaveLength(1);
    expect((result[0] as any).remainingAmount).toBe(4_000_000);
    expect((result[0] as any).paidAmount).toBe(6_000_000);
  });
});
