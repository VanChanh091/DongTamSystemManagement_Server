"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const paymentAllocation_1 = require("../models/warehouse/payment/paymentAllocation");
const debtDeductionRepository_1 = require("../repository/debt/debtDeductionRepository");
const paymentAllocationRepository_1 = require("../repository/debt/paymentAllocationRepository");
const warehouseHelper_1 = require("../utils/helper/modelHelper/warehouseHelper");
const surplusHelper_1 = require("../utils/helper/modelHelper/surplusHelper");
const customerSurplusRepository_1 = require("../repository/debt/customerSurplusRepository");
const globals_1 = require("@jest/globals");
globals_1.jest.mock("../models/warehouse/payment/paymentAllocation", () => ({
    PaymentAllocation: {
        bulkCreate: globals_1.jest.fn(),
    },
}));
globals_1.jest.mock("../models/order/order", () => ({ Order: {} }));
globals_1.jest.mock("../models/customer/customer", () => ({ Customer: {} }));
globals_1.jest.mock("../models/warehouse/outbound/outboundDetail", () => ({ OutboundDetail: {} }));
globals_1.jest.mock("../models/warehouse/outbound/outboundHistory", () => ({ OutboundHistory: {} }));
globals_1.jest.mock("../repository/warehouse/warehouseRepository", () => ({
    warehouseRepository: {},
}));
globals_1.jest.mock("../repository/warehouse/inventoryRepository", () => ({
    inventoryRepository: {},
}));
globals_1.jest.mock("../service/system/meiliService", () => ({
    meiliService: {},
}));
globals_1.jest.mock("../repository/debt/debtDeductionRepository", () => ({
    debtDeductionRepository: {
        getDepositRequestIdsByIds: globals_1.jest.fn(),
        getDebtDeductionByOrderGroup: globals_1.jest.fn(),
    },
}));
globals_1.jest.mock("../repository/debt/paymentAllocationRepository", () => ({
    paymentAllocationRepository: {
        getAllocationsByOutboundId: globals_1.jest.fn(),
        deleteAllocationsByIds: globals_1.jest.fn(),
        getPaymentAllocationById: globals_1.jest.fn(),
    },
}));
globals_1.jest.mock("../repository/debt/customerSurplusRepository", () => ({
    customerSurplusRepo: {
        sumReleasedByRequestIds: globals_1.jest.fn(async () => new Map()),
    },
}));
globals_1.jest.mock("../utils/helper/modelHelper/surplusHelper", () => ({
    applyCustomerSurplusToOutbound: globals_1.jest.fn(async () => 0),
    restoreSurplusAllocations: globals_1.jest.fn(async () => undefined),
}));
const mockTransaction = { LOCK: { UPDATE: "UPDATE" } };
const makeOutbound = (overrides = {}) => {
    const outbound = {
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
    outbound.update = globals_1.jest.fn(async (values) => {
        Object.assign(outbound, values);
        return outbound;
    });
    return outbound;
};
(0, globals_1.describe)("recalculateOutboundDeposits & accumulateGroupAmount", () => {
    (0, globals_1.beforeEach)(() => {
        globals_1.jest.clearAllMocks();
    });
    (0, globals_1.it)("accumulates totals by orderGroupCode prefix", () => {
        const map = new Map();
        (0, warehouseHelper_1.accumulateGroupAmount)(map, "990/12/26/D001", 3_000_000);
        (0, warehouseHelper_1.accumulateGroupAmount)(map, "990/12/26/D002", 2_500_000);
        (0, globals_1.expect)(map.get("990/12/26/D")).toBe(5_500_000);
    });
    (0, globals_1.it)("recalculates deposit down when reducing outbound qty (10M w/ 8M deposit -> 6M)", async () => {
        const outbound = makeOutbound({
            paidAmount: 8_000_000,
            remainingAmount: 2_000_000,
            status: "partial",
        });
        paymentAllocationRepository_1.paymentAllocationRepository.getAllocationsByOutboundId.mockResolvedValue([
            { allocationId: 11, requestId: 50, amountAllocation: 8_000_000 },
        ]);
        debtDeductionRepository_1.debtDeductionRepository.getDepositRequestIdsByIds.mockResolvedValue([50]);
        paymentAllocationRepository_1.paymentAllocationRepository.deleteAllocationsByIds.mockResolvedValue(1);
        debtDeductionRepository_1.debtDeductionRepository.getDebtDeductionByOrderGroup.mockResolvedValue([
            { requestId: 50, orderGroupCode: "990/12/26/D", amountRequested: 8_000_000 },
        ]);
        // Sau khi xóa allocation cũ của PXK này, không còn PXK nào khác dùng cọc #50
        paymentAllocationRepository_1.paymentAllocationRepository.getPaymentAllocationById.mockResolvedValue([]);
        const groupAmountMap = new Map([["990/12/26/D", 6_000_000]]);
        await (0, warehouseHelper_1.recalculateOutboundDeposits)({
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
        (0, globals_1.expect)(paymentAllocationRepository_1.paymentAllocationRepository.deleteAllocationsByIds).toHaveBeenCalledWith({
            allocationIds: [11],
            transaction: mockTransaction,
        });
        (0, globals_1.expect)(paymentAllocation_1.PaymentAllocation.bulkCreate).toHaveBeenCalledWith([
            {
                outboundId: 101,
                requestId: 50,
                customerId: "KH001",
                amountAllocation: 6_000_000,
                paymentMethod: "MANUAL",
                allocatedAt: globals_1.expect.any(Date),
            },
        ], { transaction: mockTransaction });
        (0, globals_1.expect)(outbound.totalPricePayment).toBe(6_000_000);
        (0, globals_1.expect)(outbound.paidAmount).toBe(6_000_000);
        (0, globals_1.expect)(outbound.remainingAmount).toBe(0);
        (0, globals_1.expect)(outbound.status).toBe("paid");
    });
    (0, globals_1.it)("consumes remaining deposit when increasing outbound qty (6M -> 10M with 8M deposit)", async () => {
        const outbound = makeOutbound({
            totalPricePayment: 6_000_000,
            paidAmount: 6_000_000,
            remainingAmount: 0,
            status: "paid",
        });
        paymentAllocationRepository_1.paymentAllocationRepository.getAllocationsByOutboundId.mockResolvedValue([
            { allocationId: 12, requestId: 50, amountAllocation: 6_000_000 },
        ]);
        debtDeductionRepository_1.debtDeductionRepository.getDepositRequestIdsByIds.mockResolvedValue([50]);
        paymentAllocationRepository_1.paymentAllocationRepository.deleteAllocationsByIds.mockResolvedValue(1);
        debtDeductionRepository_1.debtDeductionRepository.getDebtDeductionByOrderGroup.mockResolvedValue([
            { requestId: 50, orderGroupCode: "990/12/26/D", amountRequested: 8_000_000 },
        ]);
        paymentAllocationRepository_1.paymentAllocationRepository.getPaymentAllocationById.mockResolvedValue([]);
        const groupAmountMap = new Map([["990/12/26/D", 10_000_000]]);
        await (0, warehouseHelper_1.recalculateOutboundDeposits)({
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
        (0, globals_1.expect)(paymentAllocation_1.PaymentAllocation.bulkCreate).toHaveBeenCalledWith([
            {
                outboundId: 101,
                requestId: 50,
                customerId: "KH001",
                amountAllocation: 8_000_000,
                paymentMethod: "MANUAL",
                allocatedAt: globals_1.expect.any(Date),
            },
        ], { transaction: mockTransaction });
        (0, globals_1.expect)(outbound.paidAmount).toBe(8_000_000);
        (0, globals_1.expect)(outbound.remainingAmount).toBe(2_000_000);
        (0, globals_1.expect)(outbound.status).toBe("partial");
    });
    (0, globals_1.it)("preserves non-deposit payments and caps deposit to remaining amount", async () => {
        // Tổng đã trả = 6M cọc + 2M thu nợ = 8M
        const outbound = makeOutbound({
            totalPricePayment: 10_000_000,
            paidAmount: 8_000_000,
            remainingAmount: 2_000_000,
            status: "partial",
        });
        paymentAllocationRepository_1.paymentAllocationRepository.getAllocationsByOutboundId.mockResolvedValue([
            { allocationId: 13, requestId: 50, amountAllocation: 6_000_000 },
            { allocationId: 14, requestId: null, amountAllocation: 2_000_000 },
        ]);
        debtDeductionRepository_1.debtDeductionRepository.getDepositRequestIdsByIds.mockResolvedValue([50]);
        paymentAllocationRepository_1.paymentAllocationRepository.deleteAllocationsByIds.mockResolvedValue(1);
        debtDeductionRepository_1.debtDeductionRepository.getDebtDeductionByOrderGroup.mockResolvedValue([
            { requestId: 50, orderGroupCode: "990/12/26/D", amountRequested: 6_000_000 },
        ]);
        paymentAllocationRepository_1.paymentAllocationRepository.getPaymentAllocationById.mockResolvedValue([]);
        const groupAmountMap = new Map([["990/12/26/D", 5_000_000]]);
        await (0, warehouseHelper_1.recalculateOutboundDeposits)({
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
        (0, globals_1.expect)(paymentAllocationRepository_1.paymentAllocationRepository.deleteAllocationsByIds).toHaveBeenCalledWith({
            allocationIds: [13],
            transaction: mockTransaction,
        });
        (0, globals_1.expect)(paymentAllocation_1.PaymentAllocation.bulkCreate).toHaveBeenCalledWith([
            {
                outboundId: 101,
                requestId: 50,
                customerId: "KH001",
                amountAllocation: 3_000_000,
                paymentMethod: "MANUAL",
                allocatedAt: globals_1.expect.any(Date),
            },
        ], { transaction: mockTransaction });
        (0, globals_1.expect)(outbound.paidAmount).toBe(5_000_000);
        (0, globals_1.expect)(outbound.remainingAmount).toBe(0);
        (0, globals_1.expect)(outbound.status).toBe("paid");
    });
    (0, globals_1.it)("throws OUTBOUND_PAYMENT_EXCEEDED if updated total is below non-deposit paid amount", async () => {
        const outbound = makeOutbound({
            totalPricePayment: 10_000_000,
            paidAmount: 4_000_000,
            remainingAmount: 6_000_000,
            status: "partial",
        });
        paymentAllocationRepository_1.paymentAllocationRepository.getAllocationsByOutboundId.mockResolvedValue([
            { allocationId: 15, requestId: null, amountAllocation: 4_000_000 },
        ]);
        debtDeductionRepository_1.debtDeductionRepository.getDepositRequestIdsByIds.mockResolvedValue([]);
        await (0, globals_1.expect)((0, warehouseHelper_1.recalculateOutboundDeposits)({
            outbound,
            groupAmountMap: new Map([["990/12/26/D", 3_000_000]]),
            customerId: "KH001",
            totalPriceOrder: 3_000_000,
            totalPriceVAT: 0,
            totalPricePayment: 3_000_000,
            totalOutboundQty: 150,
            updatedBy: "tester",
            transaction: mockTransaction,
        })).rejects.toMatchObject({ errorCode: "OUTBOUND_PAYMENT_EXCEEDED" });
    });
    (0, globals_1.it)("releases all old deposit allocations when deposit order group is removed from outbound", async () => {
        const outbound = makeOutbound({
            totalPricePayment: 8_000_000,
            paidAmount: 8_000_000,
            remainingAmount: 0,
            status: "paid",
        });
        paymentAllocationRepository_1.paymentAllocationRepository.getAllocationsByOutboundId.mockResolvedValue([
            { allocationId: 16, requestId: 50, amountAllocation: 8_000_000 },
        ]);
        debtDeductionRepository_1.debtDeductionRepository.getDepositRequestIdsByIds.mockResolvedValue([50]);
        paymentAllocationRepository_1.paymentAllocationRepository.deleteAllocationsByIds.mockResolvedValue(1);
        debtDeductionRepository_1.debtDeductionRepository.getDebtDeductionByOrderGroup.mockResolvedValue([]);
        await (0, warehouseHelper_1.recalculateOutboundDeposits)({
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
        (0, globals_1.expect)(paymentAllocationRepository_1.paymentAllocationRepository.deleteAllocationsByIds).toHaveBeenCalledWith({
            allocationIds: [16],
            transaction: mockTransaction,
        });
        (0, globals_1.expect)(paymentAllocation_1.PaymentAllocation.bulkCreate).not.toHaveBeenCalled();
        (0, globals_1.expect)(outbound.paidAmount).toBe(0);
        (0, globals_1.expect)(outbound.remainingAmount).toBe(4_000_000);
        (0, globals_1.expect)(outbound.status).toBe("unpaid");
    });
    (0, globals_1.it)("does not double-spend deposit amount already released to CustomerSurplus", async () => {
        const outbound = makeOutbound({
            totalPricePayment: 10_000_000,
            paidAmount: 0,
            remainingAmount: 10_000_000,
            status: "unpaid",
        });
        debtDeductionRepository_1.debtDeductionRepository.getDebtDeductionByOrderGroup.mockResolvedValue([
            { requestId: 50, orderGroupCode: "990/12/26/D", amountRequested: 10_000_000 },
        ]);
        paymentAllocationRepository_1.paymentAllocationRepository.getPaymentAllocationById.mockResolvedValue([
            { requestId: 50, totalAllocated: 6_000_000 },
        ]);
        // 4tr còn lại đã từng được xả sang CustomerSurplus -> không còn cọc để áp cho nhóm nữa
        customerSurplusRepository_1.customerSurplusRepo.sumReleasedByRequestIds.mockResolvedValue(new Map([[50, 4_000_000]]));
        await (0, warehouseHelper_1.applyOrderDepositsToOutbound)({
            outbound,
            groupAmountMap: new Map([["990/12/26/D", 10_000_000]]),
            customerId: "KH001",
            transaction: mockTransaction,
        });
        (0, globals_1.expect)(paymentAllocation_1.PaymentAllocation.bulkCreate).not.toHaveBeenCalled();
        (0, globals_1.expect)(outbound.remainingAmount).toBe(10_000_000);
    });
    (0, globals_1.it)("restores surplus allocations and re-applies deposit then surplus when editing outbound", async () => {
        // Tổng đã trả = 3M cọc (#50) + 4M tiền dư (surplusId #9) + 1M thu nợ ngoài (#18) = 8M
        const outbound = makeOutbound({
            totalPricePayment: 10_000_000,
            paidAmount: 8_000_000,
            remainingAmount: 2_000_000,
            status: "partial",
        });
        const allocatedDate = new Date("2026-12-10T08:00:00Z");
        paymentAllocationRepository_1.paymentAllocationRepository.getAllocationsByOutboundId.mockResolvedValue([
            { allocationId: 17, requestId: 50, surplusId: null, amountAllocation: 3_000_000, allocatedAt: allocatedDate },
            { allocationId: 18, requestId: null, surplusId: null, amountAllocation: 1_000_000 },
            { allocationId: 19, requestId: 101, surplusId: 9, amountAllocation: 4_000_000, allocatedAt: allocatedDate },
        ]);
        debtDeductionRepository_1.debtDeductionRepository.getDepositRequestIdsByIds.mockResolvedValue([50]);
        paymentAllocationRepository_1.paymentAllocationRepository.deleteAllocationsByIds.mockResolvedValue(2);
        debtDeductionRepository_1.debtDeductionRepository.getDebtDeductionByOrderGroup.mockResolvedValue([
            { requestId: 50, orderGroupCode: "990/12/26/D", amountRequested: 3_000_000 },
        ]);
        paymentAllocationRepository_1.paymentAllocationRepository.getPaymentAllocationById.mockResolvedValue([]);
        customerSurplusRepository_1.customerSurplusRepo.sumReleasedByRequestIds.mockResolvedValue(new Map());
        await (0, warehouseHelper_1.recalculateOutboundDeposits)({
            outbound,
            groupAmountMap: new Map([["990/12/26/D", 9_000_000]]),
            customerId: "KH001",
            totalPriceOrder: 9_000_000,
            totalPriceVAT: 0,
            totalPricePayment: 9_000_000,
            totalOutboundQty: 450,
            updatedBy: "tester",
            transaction: mockTransaction,
        });
        (0, globals_1.expect)(paymentAllocationRepository_1.paymentAllocationRepository.deleteAllocationsByIds).toHaveBeenCalledWith({
            allocationIds: [17, 19],
            transaction: mockTransaction,
        });
        (0, globals_1.expect)(surplusHelper_1.restoreSurplusAllocations).toHaveBeenCalledWith({
            surplusAllocations: [
                globals_1.expect.objectContaining({ allocationId: 19, surplusId: 9, amountAllocation: 4_000_000 }),
            ],
            customerId: "KH001",
            transaction: mockTransaction,
        });
        (0, globals_1.expect)(surplusHelper_1.applyCustomerSurplusToOutbound).toHaveBeenCalledWith({
            outbound,
            customerId: "KH001",
            transaction: mockTransaction,
            preservedAllocatedAtMap: new Map([[9, allocatedDate]]),
        });
    });
});
//# sourceMappingURL=outboundDepositUpdate.test.js.map