"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const globals_1 = require("@jest/globals");
globals_1.jest.mock("../models/warehouse/payment/paymentAllocation", () => ({
    PaymentAllocation: {
        findAll: globals_1.jest.fn(),
    },
}));
globals_1.jest.mock("../models/warehouse/outbound/outboundHistory", () => ({
    OutboundHistory: {
        findAll: globals_1.jest.fn(),
    },
}));
globals_1.jest.mock("../models/customer/customer", () => ({ Customer: {} }));
globals_1.jest.mock("../models/customer/customerPayment", () => ({ CustomerPayment: {} }));
globals_1.jest.mock("../models/order/order", () => ({ Order: {} }));
globals_1.jest.mock("../models/warehouse/inventory/inventory", () => ({ Inventory: {} }));
globals_1.jest.mock("../models/warehouse/outbound/outboundDetail", () => ({ OutboundDetail: {} }));
globals_1.jest.mock("../models/debt/debtDeductionRequest", () => ({ DebtDeductionRequest: {} }));
const paymentAllocation_1 = require("../models/warehouse/payment/paymentAllocation");
const outboundHistory_1 = require("../models/warehouse/outbound/outboundHistory");
const debtRepository_1 = require("../repository/debt/debtRepository");
(0, globals_1.describe)("debtRepository.findOutboundUnpaid historical query with negative reversal allocations", () => {
    (0, globals_1.beforeEach)(() => {
        globals_1.jest.clearAllMocks();
    });
    (0, globals_1.it)("reconstructs zero debt on historical date when full payment was later reversed", async () => {
        // PXK 10tr xuất 01/12, trả đủ 10tr ngày 05/12, hoàn 10tr ngày 20/12.
        // Hiện tại remainingAmount = 10tr, paidAmount = 0.
        // Truy vấn tại ngày 10/12 -> futureAllocations (> 10/12) có tổng = -10tr.
        paymentAllocation_1.PaymentAllocation.findAll.mockResolvedValue([
            { outboundId: 101, totalAfterTarget: -10_000_000 },
        ]);
        outboundHistory_1.OutboundHistory.findAll.mockResolvedValue([
            {
                outboundId: 101,
                customerId: "KH001",
                totalPricePayment: 10_000_000,
                paidAmount: 0,
                remainingAmount: 10_000_000,
                status: "unpaid",
            },
        ]);
        const result = await debtRepository_1.debtRepository.findOutboundUnpaid({
            targetDate: "2026-12-10",
            includeCustomer: false,
        });
        // Tại ngày 10/12 PXK đã trả hết -> reconstructedRemaining = 0 -> bị loại khỏi danh sách nợ
        (0, globals_1.expect)(result).toHaveLength(0);
    });
    (0, globals_1.it)("reconstructs partial historical debt accurately when partial payment was later reversed", async () => {
        // PXK 10tr xuất 01/12, trả 6tr ngày 05/12, hoàn 6tr ngày 20/12.
        // Hiện tại remainingAmount = 10tr, paidAmount = 0.
        // Truy vấn tại ngày 10/12 -> futureAllocations (> 10/12) = -6tr -> nợ tại ngày 10/12 phải là 4tr, đã trả 6tr.
        paymentAllocation_1.PaymentAllocation.findAll.mockResolvedValue([
            { outboundId: 102, totalAfterTarget: -6_000_000 },
        ]);
        outboundHistory_1.OutboundHistory.findAll.mockResolvedValue([
            {
                outboundId: 102,
                customerId: "KH001",
                totalPricePayment: 10_000_000,
                paidAmount: 0,
                remainingAmount: 10_000_000,
                status: "unpaid",
            },
        ]);
        const result = await debtRepository_1.debtRepository.findOutboundUnpaid({
            targetDate: "2026-12-10",
            includeCustomer: false,
        });
        (0, globals_1.expect)(result).toHaveLength(1);
        (0, globals_1.expect)(result[0].remainingAmount).toBe(4_000_000);
        (0, globals_1.expect)(result[0].paidAmount).toBe(6_000_000);
    });
});
//# sourceMappingURL=historicalDebtReversal.test.js.map