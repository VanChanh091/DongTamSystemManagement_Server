"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const globals_1 = require("@jest/globals");
globals_1.jest.mock("../assets/configs/connect/redis.connect", () => {
    const client = { get: globals_1.jest.fn(), set: globals_1.jest.fn(), del: globals_1.jest.fn() };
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
globals_1.jest.mock("../utils/helper/transactionHelper", () => ({
    runInTransaction: globals_1.jest.fn(async (cb) => cb({ LOCK: { UPDATE: "UPDATE" } })),
}));
globals_1.jest.mock("../utils/helper/cache/cacheManager", () => ({
    CacheManager: {
        check: globals_1.jest.fn(),
        clear: globals_1.jest.fn(async () => undefined),
        clearByPrefix: globals_1.jest.fn(async () => undefined),
    },
}));
globals_1.jest.mock("../service/system/meiliService", () => ({
    meiliService: {
        syncOrUpdateMeiliData: globals_1.jest.fn(async () => undefined),
        deleteMeiliData: globals_1.jest.fn(async () => undefined),
    },
}));
globals_1.jest.mock("../utils/helper/modelHelper/surplusHelper", () => ({
    saveCustomerSurpluses: globals_1.jest.fn(),
}));
globals_1.jest.mock("../repository/debt/paymentAllocationRepository", () => ({
    paymentAllocationRepository: {
        getOutboundAllocationHistory: globals_1.jest.fn(),
        buildAllocationQuery: globals_1.jest.fn(),
        getAllocationsByOutboundId: globals_1.jest.fn(),
        findOutboundByPkForUpdate: globals_1.jest.fn(),
        deleteAllocationsByOutboundId: globals_1.jest.fn(),
    },
}));
globals_1.jest.mock("../repository/debt/debtRepository", () => ({
    debtRepository: {
        bulkCreatePaymentAllocation: globals_1.jest.fn(),
    },
}));
globals_1.jest.mock("../repository/debt/customerSurplusRepository", () => ({
    customerSurplusRepo: {
        getSurplusByIds: globals_1.jest.fn(),
    },
}));
globals_1.jest.mock("../repository/debt/debtDeductionRepository", () => ({
    debtDeductionRepository: {
        getDepositOrderGroupsByIds: globals_1.jest.fn(),
    },
}));
globals_1.jest.mock("../repository/warehouse/warehouseRepository", () => ({
    warehouseRepository: {
        syncOutboundForMeili: globals_1.jest.fn(),
    },
}));
const redis_connect_1 = require("../assets/configs/connect/redis.connect");
const cacheManager_1 = require("../utils/helper/cache/cacheManager");
const meiliService_1 = require("../service/system/meiliService");
const surplusHelper_1 = require("../utils/helper/modelHelper/surplusHelper");
const paymentAllocationRepository_1 = require("../repository/debt/paymentAllocationRepository");
const debtRepository_1 = require("../repository/debt/debtRepository");
const customerSurplusRepository_1 = require("../repository/debt/customerSurplusRepository");
const debtDeductionRepository_1 = require("../repository/debt/debtDeductionRepository");
const warehouseRepository_1 = require("../repository/warehouse/warehouseRepository");
const paymentAllocationService_1 = require("../service/debt/paymentAllocationService");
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
const makeOutbound = (overrides = {}) => {
    const outbound = {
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
    outbound.update = globals_1.jest.fn(async (values) => {
        Object.assign(outbound, values);
        return outbound;
    });
    return outbound;
};
(0, globals_1.describe)("paymentAllocationService.reverseOutboundPayments", () => {
    (0, globals_1.beforeEach)(() => {
        globals_1.jest.clearAllMocks();
        customerSurplusRepository_1.customerSurplusRepo.getSurplusByIds.mockResolvedValue([]);
        debtDeductionRepository_1.debtDeductionRepository.getDepositOrderGroupsByIds.mockResolvedValue([]);
        surplusHelper_1.saveCustomerSurpluses.mockImplementation(async ({ items }) => items.map((item, idx) => ({ ...item, surplusId: 88 + idx })));
        debtRepository_1.debtRepository.bulkCreatePaymentAllocation.mockResolvedValue([]);
        warehouseRepository_1.warehouseRepository.syncOutboundForMeili.mockResolvedValue({
            outboundId: 501,
            dateOutbound: new Date("2026-11-15T08:00:00.000Z"),
            outboundSlipCode: "XKBH26120015",
            status: "unpaid",
            detail: [],
        });
    });
    (0, globals_1.it)("blocks non-admin / non-chief-accountant users with FORBIDDEN_ACTION", async () => {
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
            await (0, globals_1.expect)(paymentAllocationService_1.paymentAllocationService.reverseOutboundPayments({
                outboundId: 501,
                reason: "Thanh toán nhầm",
                currentUser: user,
            })).rejects.toMatchObject({ errorCode: "FORBIDDEN_ACTION" });
        }
    });
    (0, globals_1.it)("validates outboundId and required reason", async () => {
        await (0, globals_1.expect)(paymentAllocationService_1.paymentAllocationService.reverseOutboundPayments({
            outboundId: 0,
            reason: "Nhầm phiếu",
            currentUser: adminUser,
        })).rejects.toMatchObject({ errorCode: "MISSING_OUTBOUND_ID" });
        await (0, globals_1.expect)(paymentAllocationService_1.paymentAllocationService.reverseOutboundPayments({
            outboundId: 501,
            reason: "   ",
            currentUser: adminUser,
        })).rejects.toMatchObject({ errorCode: "REVERSAL_REASON_REQUIRED" });
    });
    (0, globals_1.it)("throws OUTBOUND_NOT_FOUND when outbound does not exist", async () => {
        paymentAllocationRepository_1.paymentAllocationRepository.findOutboundByPkForUpdate.mockResolvedValue(null);
        await (0, globals_1.expect)(paymentAllocationService_1.paymentAllocationService.reverseOutboundPayments({
            outboundId: 999,
            reason: "Nhầm phiếu",
            currentUser: chiefAccountant,
        })).rejects.toMatchObject({ errorCode: "OUTBOUND_NOT_FOUND" });
    });
    (0, globals_1.it)("blocks write-off outbounds (both legacy writeOffAmount > 0 and paymentMethod = write_off)", async () => {
        const legacyWriteOffOutbound = makeOutbound({
            paidAmount: 2_000_000,
            writeOffAmount: 8_000_000,
            remainingAmount: 0,
            status: "paid",
        });
        paymentAllocationRepository_1.paymentAllocationRepository.findOutboundByPkForUpdate.mockResolvedValue(legacyWriteOffOutbound);
        await (0, globals_1.expect)(paymentAllocationService_1.paymentAllocationService.reverseOutboundPayments({
            outboundId: 501,
            reason: "Gỡ nhầm",
            currentUser: adminUser,
        })).rejects.toMatchObject({ errorCode: "OUTBOUND_HAS_WRITE_OFF" });
        const newWriteOffOutbound = makeOutbound({ writeOffAmount: 0 });
        paymentAllocationRepository_1.paymentAllocationRepository.findOutboundByPkForUpdate.mockResolvedValue(newWriteOffOutbound);
        paymentAllocationRepository_1.paymentAllocationRepository.getAllocationsByOutboundId.mockResolvedValue([
            { allocationId: 10, amountAllocation: 10_000_000, paymentMethod: "write_off" },
        ]);
        await (0, globals_1.expect)(paymentAllocationService_1.paymentAllocationService.reverseOutboundPayments({
            outboundId: 501,
            reason: "Gỡ nhầm",
            currentUser: adminUser,
        })).rejects.toMatchObject({ errorCode: "OUTBOUND_HAS_WRITE_OFF" });
    });
    (0, globals_1.it)("blocks unpaid outbound or outbound already reversed", async () => {
        const unpaidOutbound = makeOutbound({
            paidAmount: 0,
            remainingAmount: 10_000_000,
            status: "unpaid",
        });
        paymentAllocationRepository_1.paymentAllocationRepository.findOutboundByPkForUpdate.mockResolvedValue(unpaidOutbound);
        paymentAllocationRepository_1.paymentAllocationRepository.getAllocationsByOutboundId.mockResolvedValue([
            { allocationId: 1, amountAllocation: 5_000_000, paymentMethod: "IMPORT" },
            { allocationId: 2, amountAllocation: -5_000_000, paymentMethod: "reversal", surplusId: 77 },
        ]);
        await (0, globals_1.expect)(paymentAllocationService_1.paymentAllocationService.reverseOutboundPayments({
            outboundId: 501,
            reason: "Bấm đúp",
            currentUser: chiefAccountant,
        })).rejects.toMatchObject({ errorCode: "OUTBOUND_NO_PAYMENT_TO_REVERSE" });
    });
    (0, globals_1.it)("blocks when active allocation sum mismatches outbound.paidAmount", async () => {
        const outbound = makeOutbound({ paidAmount: 6_000_000, remainingAmount: 4_000_000, status: "partial" });
        paymentAllocationRepository_1.paymentAllocationRepository.findOutboundByPkForUpdate.mockResolvedValue(outbound);
        paymentAllocationRepository_1.paymentAllocationRepository.getAllocationsByOutboundId.mockResolvedValue([
            { allocationId: 1, amountAllocation: 5_000_000, paymentMethod: "MANUAL" },
        ]);
        await (0, globals_1.expect)(paymentAllocationService_1.paymentAllocationService.reverseOutboundPayments({
            outboundId: 501,
            reason: "Kiểm tra lệch",
            currentUser: adminUser,
        })).rejects.toMatchObject({ errorCode: "ALLOCATION_AMOUNT_MISMATCH" });
    });
    (0, globals_1.it)("blocks when active allocation sum is < 1 even if paidAmount is 1 (rounding dust guard)", async () => {
        const outbound = makeOutbound({
            paidAmount: 1,
            remainingAmount: 9_999_999,
            status: "partial",
        });
        paymentAllocationRepository_1.paymentAllocationRepository.findOutboundByPkForUpdate.mockResolvedValue(outbound);
        paymentAllocationRepository_1.paymentAllocationRepository.getAllocationsByOutboundId.mockResolvedValue([
            { allocationId: 1, amountAllocation: 0.5, paymentMethod: "MANUAL" },
        ]);
        await (0, globals_1.expect)(paymentAllocationService_1.paymentAllocationService.reverseOutboundPayments({
            outboundId: 501,
            reason: "Kiểm tra số lẻ dưới 1đ",
            currentUser: adminUser,
        })).rejects.toMatchObject({ errorCode: "OUTBOUND_NO_PAYMENT_TO_REVERSE" });
        (0, globals_1.expect)(surplusHelper_1.saveCustomerSurpluses).not.toHaveBeenCalled();
    });
    (0, globals_1.it)("refunds ORDER_DEPOSIT allocation back to ORDER_DEPOSIT with original orderGroupCode (keeps deposit locked even if PXK is deleted)", async () => {
        const outbound = makeOutbound({ paidAmount: 4_000_000, remainingAmount: 6_000_000, status: "partial" });
        paymentAllocationRepository_1.paymentAllocationRepository.findOutboundByPkForUpdate.mockResolvedValue(outbound);
        paymentAllocationRepository_1.paymentAllocationRepository.getAllocationsByOutboundId.mockResolvedValue([
            {
                allocationId: 11,
                requestId: 100,
                amountAllocation: 4_000_000,
                paymentMethod: "bank_transfer",
                surplusId: 25,
            },
        ]);
        customerSurplusRepository_1.customerSurplusRepo.getSurplusByIds.mockResolvedValue([
            {
                surplusId: 25,
                sourceType: "ORDER_DEPOSIT",
                orderGroupCode: "990/12/26/D",
                requestId: 100,
                paymentMethod: "bank_transfer",
            },
        ]);
        const res = await paymentAllocationService_1.paymentAllocationService.reverseOutboundPayments({
            outboundId: 501,
            reason: "Xuất nhầm SL cần xóa PXK",
            currentUser: chiefAccountant,
        });
        (0, globals_1.expect)(surplusHelper_1.saveCustomerSurpluses).toHaveBeenCalledWith(globals_1.expect.objectContaining({
            customerId: "KH001",
            items: [
                globals_1.expect.objectContaining({
                    amount: 4_000_000,
                    sourceType: "ORDER_DEPOSIT",
                    orderGroupCode: "990/12/26/D",
                    requestId: 100,
                    paymentMethod: "bank_transfer",
                    note: "Hoàn cọc đơn 990/12/26/D từ PXK XKBH26120015 (Nguyễn Kế Toán Trưởng): Xuất nhầm SL cần xóa PXK",
                }),
            ],
        }));
        (0, globals_1.expect)(debtRepository_1.debtRepository.bulkCreatePaymentAllocation).toHaveBeenCalledWith([
            globals_1.expect.objectContaining({
                outboundId: 501,
                customerId: "KH001",
                surplusId: 88,
                amountAllocation: -4_000_000,
                paymentMethod: "reversal",
            }),
        ], globals_1.expect.anything());
        (0, globals_1.expect)(outbound.status).toBe("unpaid");
        (0, globals_1.expect)(outbound.paidAmount).toBe(0);
        (0, globals_1.expect)(outbound.remainingAmount).toBe(10_000_000);
        (0, globals_1.expect)(res.data).toMatchObject({
            reversedAmount: 4_000_000,
            refundedDepositAmount: 4_000_000,
            refundedFreeSurplusAmount: 0,
            surplusId: 88,
        });
    });
    (0, globals_1.it)("splits mixed ORDER_DEPOSIT and regular payment into separate ORDER_DEPOSIT and PAYMENT_REVERSAL surpluses", async () => {
        const outbound = makeOutbound({
            paidAmount: 10_000_000,
            remainingAmount: 0,
            status: "paid",
        });
        paymentAllocationRepository_1.paymentAllocationRepository.findOutboundByPkForUpdate.mockResolvedValue(outbound);
        paymentAllocationRepository_1.paymentAllocationRepository.getAllocationsByOutboundId.mockResolvedValue([
            {
                allocationId: 11,
                requestId: 100,
                surplusId: 25,
                amountAllocation: 3_000_000,
                paymentMethod: "surplus",
            },
            { allocationId: 12, requestId: null, surplusId: null, amountAllocation: 7_000_000, paymentMethod: "IMPORT" },
        ]);
        customerSurplusRepository_1.customerSurplusRepo.getSurplusByIds.mockResolvedValue([
            {
                surplusId: 25,
                sourceType: "ORDER_DEPOSIT",
                orderGroupCode: "990/12/26/D",
                requestId: 100,
                paymentMethod: "surplus",
            },
        ]);
        const res = await paymentAllocationService_1.paymentAllocationService.reverseOutboundPayments({
            outboundId: 501,
            reason: "Import nhầm phiếu có cọc",
            currentUser: chiefAccountant,
        });
        (0, globals_1.expect)(surplusHelper_1.saveCustomerSurpluses).toHaveBeenCalledWith(globals_1.expect.objectContaining({
            customerId: "KH001",
            items: [
                globals_1.expect.objectContaining({
                    amount: 3_000_000,
                    sourceType: "ORDER_DEPOSIT",
                    orderGroupCode: "990/12/26/D",
                    requestId: 100,
                    paymentMethod: "surplus",
                }),
                globals_1.expect.objectContaining({
                    amount: 7_000_000,
                    sourceType: "PAYMENT_REVERSAL",
                    paymentMethod: "MANUAL",
                    note: "Hoàn từ PXK XKBH26120015 (Nguyễn Kế Toán Trưởng): Import nhầm phiếu có cọc",
                }),
            ],
        }));
        (0, globals_1.expect)(debtRepository_1.debtRepository.bulkCreatePaymentAllocation).toHaveBeenCalledWith([
            globals_1.expect.objectContaining({
                surplusId: 88,
                amountAllocation: -3_000_000,
                paymentMethod: "reversal",
            }),
            globals_1.expect.objectContaining({
                surplusId: 89,
                amountAllocation: -7_000_000,
                paymentMethod: "reversal",
            }),
        ], globals_1.expect.anything());
        (0, globals_1.expect)(res.data).toMatchObject({
            reversedAmount: 10_000_000,
            refundedDepositAmount: 3_000_000,
            refundedFreeSurplusAmount: 7_000_000,
            surplusId: 89,
            surplusIds: [88, 89],
        });
    });
    (0, globals_1.it)("refunds legacy ORDER_DEPOSIT (no surplusId, only requestId) back to ORDER_DEPOSIT with orderGroupCode", async () => {
        const outbound = makeOutbound({ paidAmount: 5_000_000, remainingAmount: 5_000_000, status: "partial" });
        paymentAllocationRepository_1.paymentAllocationRepository.findOutboundByPkForUpdate.mockResolvedValue(outbound);
        paymentAllocationRepository_1.paymentAllocationRepository.getAllocationsByOutboundId.mockResolvedValue([
            {
                allocationId: 15,
                requestId: 205,
                surplusId: null,
                amountAllocation: 5_000_000,
                paymentMethod: "bank_transfer",
            },
        ]);
        debtDeductionRepository_1.debtDeductionRepository.getDepositOrderGroupsByIds.mockResolvedValue([
            { requestId: 205, orderGroupCode: "991/12/26/D" },
        ]);
        const res = await paymentAllocationService_1.paymentAllocationService.reverseOutboundPayments({
            outboundId: 501,
            reason: "Hoàn cọc legacy",
            currentUser: adminUser,
        });
        (0, globals_1.expect)(surplusHelper_1.saveCustomerSurpluses).toHaveBeenCalledWith(globals_1.expect.objectContaining({
            customerId: "KH001",
            items: [
                globals_1.expect.objectContaining({
                    amount: 5_000_000,
                    sourceType: "ORDER_DEPOSIT",
                    orderGroupCode: "991/12/26/D",
                    requestId: 205,
                    paymentMethod: "bank_transfer",
                }),
            ],
        }));
        (0, globals_1.expect)(res.data).toMatchObject({
            reversedAmount: 5_000_000,
            refundedDepositAmount: 5_000_000,
            refundedFreeSurplusAmount: 0,
        });
    });
    (0, globals_1.it)("clears exact month revenue_daily cache using raw getDataValue(dateOutbound) without double +7h shift at month-end", async () => {
        // PXK thực tế xuất lúc 2026-11-30 22:00:00 giờ VN (UTC = 2026-11-30T15:00:00.000Z).
        // Getter của OutboundHistory trên server UTC+7 trả chuỗi ISO đã cộng +7h: "2026-11-30T22:00:00.000Z".
        // Nếu dùng trực tiếp outbound.dateOutbound rồi .tz(VN_TZ) sẽ nhảy sang 2026-12-01 05:00 -> xóa nhầm tháng 12!
        const rawUtcDate = new Date("2026-11-30T15:00:00.000Z");
        const outbound = makeOutbound({
            paidAmount: 2_000_000,
            remainingAmount: 8_000_000,
            status: "partial",
            dateOutbound: "2026-11-30T22:00:00.000Z",
            getDataValue: globals_1.jest.fn((field) => (field === "dateOutbound" ? rawUtcDate : undefined)),
        });
        paymentAllocationRepository_1.paymentAllocationRepository.findOutboundByPkForUpdate.mockResolvedValue(outbound);
        paymentAllocationRepository_1.paymentAllocationRepository.getAllocationsByOutboundId.mockResolvedValue([
            { allocationId: 1, amountAllocation: 2_000_000, paymentMethod: "MANUAL", surplusId: null },
        ]);
        await paymentAllocationService_1.paymentAllocationService.reverseOutboundPayments({
            outboundId: 501,
            reason: "Kiểm tra cache cuối tháng",
            currentUser: adminUser,
        });
        (0, globals_1.expect)(cacheManager_1.CacheManager.clearByPrefix).toHaveBeenCalledWith("report:revenue_daily:2026-11:");
        (0, globals_1.expect)(cacheManager_1.CacheManager.clearByPrefix).not.toHaveBeenCalledWith("report:revenue_daily:2026-12:");
        (0, globals_1.expect)(cacheManager_1.CacheManager.clearByPrefix).toHaveBeenCalledWith("report:revenue_yearly:");
    });
    (0, globals_1.it)("reverses multiple active allocations into 1 new PAYMENT_REVERSAL surplus, 1 negative allocation, resets outbound, syncs Meili & clears caches", async () => {
        const outbound = makeOutbound({
            paidAmount: 10_000_000,
            remainingAmount: 0,
            status: "paid",
            dateOutbound: "2026-11-15T08:00:00.000Z",
        });
        paymentAllocationRepository_1.paymentAllocationRepository.findOutboundByPkForUpdate.mockResolvedValue(outbound);
        paymentAllocationRepository_1.paymentAllocationRepository.getAllocationsByOutboundId.mockResolvedValue([
            { allocationId: 1, amountAllocation: 4_000_000, paymentMethod: "IMPORT", surplusId: null },
            { allocationId: 2, amountAllocation: 3_500_000, paymentMethod: "MANUAL", surplusId: null },
            { allocationId: 3, amountAllocation: 2_500_000, paymentMethod: "surplus", surplusId: 19 },
        ]);
        customerSurplusRepository_1.customerSurplusRepo.getSurplusByIds.mockResolvedValue([
            { surplusId: 19, sourceType: "DIRECT_PAYMENT", orderGroupCode: null },
        ]);
        const res = await paymentAllocationService_1.paymentAllocationService.reverseOutboundPayments({
            outboundId: 501,
            reason: "Import sai mã phiếu",
            currentUser: chiefAccountant,
        });
        (0, globals_1.expect)(surplusHelper_1.saveCustomerSurpluses).toHaveBeenCalledWith(globals_1.expect.objectContaining({
            customerId: "KH001",
            items: [
                globals_1.expect.objectContaining({
                    amount: 10_000_000,
                    sourceType: "PAYMENT_REVERSAL",
                    paymentMethod: "MANUAL",
                    note: "Hoàn từ PXK XKBH26120015 (Nguyễn Kế Toán Trưởng): Import sai mã phiếu",
                }),
            ],
        }));
        (0, globals_1.expect)(debtRepository_1.debtRepository.bulkCreatePaymentAllocation).toHaveBeenCalledWith([
            globals_1.expect.objectContaining({
                outboundId: 501,
                customerId: "KH001",
                surplusId: 88,
                amountAllocation: -10_000_000,
                paymentMethod: "reversal",
            }),
        ], globals_1.expect.anything());
        (0, globals_1.expect)(outbound.update).toHaveBeenCalledWith({
            paidAmount: 0,
            remainingAmount: 10_000_000,
            status: "unpaid",
        }, globals_1.expect.anything());
        (0, globals_1.expect)(meiliService_1.meiliService.syncOrUpdateMeiliData).toHaveBeenCalled();
        (0, globals_1.expect)(cacheManager_1.CacheManager.clear).toHaveBeenCalledWith("outbound");
        (0, globals_1.expect)(redis_connect_1.safeRedis.del).toHaveBeenCalledWith("outbound:grand_total");
        (0, globals_1.expect)(cacheManager_1.CacheManager.clearByPrefix).toHaveBeenCalledWith("report:revenue_daily:2026-11:");
        (0, globals_1.expect)(res.data).toMatchObject({
            outboundId: 501,
            outboundSlipCode: "XKBH26120015",
            customerId: "KH001",
            reversedAmount: 10_000_000,
            surplusId: 88,
        });
    });
    (0, globals_1.it)("handles second reversal cycle properly (only sums allocations after previous reversal)", async () => {
        const outbound = makeOutbound({
            paidAmount: 3_000_000,
            remainingAmount: 7_000_000,
            status: "partial",
        });
        paymentAllocationRepository_1.paymentAllocationRepository.findOutboundByPkForUpdate.mockResolvedValue(outbound);
        paymentAllocationRepository_1.paymentAllocationRepository.getAllocationsByOutboundId.mockResolvedValue([
            { allocationId: 1, amountAllocation: 5_000_000, paymentMethod: "IMPORT" },
            { allocationId: 2, amountAllocation: -5_000_000, paymentMethod: "reversal", surplusId: 70 },
            { allocationId: 3, amountAllocation: 3_000_000, paymentMethod: "MANUAL" },
        ]);
        const res = await paymentAllocationService_1.paymentAllocationService.reverseOutboundPayments({
            outboundId: 501,
            reason: "Hoàn đợt thanh toán lại",
            currentUser: adminUser,
        });
        (0, globals_1.expect)(res.data.reversedAmount).toBe(3_000_000);
        (0, globals_1.expect)(surplusHelper_1.saveCustomerSurpluses).toHaveBeenCalledWith(globals_1.expect.objectContaining({
            customerId: "KH001",
            items: [
                globals_1.expect.objectContaining({
                    amount: 3_000_000,
                    sourceType: "PAYMENT_REVERSAL",
                }),
            ],
        }));
        (0, globals_1.expect)(debtRepository_1.debtRepository.bulkCreatePaymentAllocation).toHaveBeenCalledWith([globals_1.expect.objectContaining({ amountAllocation: -3_000_000, paymentMethod: "reversal" })], globals_1.expect.anything());
    });
    (0, globals_1.it)("maps reversal note from linked surplus in getPaymentAlocationHistory", async () => {
        paymentAllocationRepository_1.paymentAllocationRepository.getOutboundAllocationHistory.mockResolvedValue([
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
        const res = await paymentAllocationService_1.paymentAllocationService.getPaymentAlocationHistory({ outboundId: 501 });
        (0, globals_1.expect)(res.data[0].note).toBeNull();
        (0, globals_1.expect)(res.data[1].note).toBe("Hoàn từ PXK XKBH26120015 (Admin User): Nhầm phiếu");
    });
});
//# sourceMappingURL=paymentAllocationReversal.test.js.map