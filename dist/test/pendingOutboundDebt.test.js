"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const order_1 = require("../models/order/order");
const customerSurplus_1 = require("../models/customer/customerSurplus");
const outboundDetail_1 = require("../models/warehouse/outbound/outboundDetail");
const outboundHistory_1 = require("../models/warehouse/outbound/outboundHistory");
const dayjs_config_1 = require("../assets/configs/dayjs/dayjs.config");
const debtRepository_1 = require("../repository/debt/debtRepository");
const globals_1 = require("@jest/globals");
globals_1.jest.mock("../models/customer/customerPayment", () => ({ CustomerPayment: {} }));
globals_1.jest.mock("../models/customer/customerSurplus", () => ({
    CustomerSurplus: { findAll: globals_1.jest.fn() },
}));
globals_1.jest.mock("../models/warehouse/outbound/outboundHistory", () => ({
    OutboundHistory: { findAll: globals_1.jest.fn() },
}));
globals_1.jest.mock("../models/customer/customer", () => ({ Customer: {} }));
globals_1.jest.mock("../models/warehouse/payment/paymentAllocation", () => ({ PaymentAllocation: {} }));
globals_1.jest.mock("../models/debt/debtDeductionRequest", () => ({ DebtDeductionRequest: {} }));
globals_1.jest.mock("../models/order/order", () => ({ Order: { findAll: globals_1.jest.fn() } }));
globals_1.jest.mock("../models/warehouse/inventory/inventory", () => ({ Inventory: {} }));
globals_1.jest.mock("../models/warehouse/outbound/outboundDetail", () => ({
    OutboundDetail: { findAll: globals_1.jest.fn() },
}));
(0, globals_1.describe)("debtRepository.getCustomersPendingOutboundDebt", () => {
    (0, globals_1.beforeEach)(() => {
        globals_1.jest.clearAllMocks();
        globals_1.jest.mocked(customerSurplus_1.CustomerSurplus.findAll).mockResolvedValue([]);
    });
    (0, globals_1.it)("chưa xuất (0 / 15,000) giữ nguyên 15,000,000đ; xuất âm trước khi nhập kho 10,000 còn 5,000,000đ", async () => {
        globals_1.jest.mocked(order_1.Order.findAll).mockResolvedValueOnce([
            {
                orderId: "100/26/12/D001",
                customerId: "KH01",
                quantityCustomer: 15000,
                vat: 8,
                totalPriceVAT: 15_000_000,
                Inventory: { totalQtyInbound: 0, totalQtyOutbound: 0, qtyInventory: 0, valueInventory: 0 },
            },
        ]);
        globals_1.jest.mocked(outboundDetail_1.OutboundDetail.findAll).mockResolvedValueOnce([]);
        const beforeExport = await debtRepository_1.debtRepository.getCustomersPendingOutboundDebt(["KH01"]);
        (0, globals_1.expect)(beforeExport.get("KH01")).toBe(15_000_000);
        // Xuất âm trước khi nhập kho (totalQtyInbound = 0, qtyInventory = -10,000)
        globals_1.jest.mocked(order_1.Order.findAll).mockResolvedValueOnce([
            {
                orderId: "100/26/12/D001",
                customerId: "KH01",
                quantityCustomer: 15000,
                vat: 8,
                totalPriceVAT: 15_000_000,
                Inventory: {
                    totalQtyInbound: 0,
                    totalQtyOutbound: 10000,
                    qtyInventory: -10000,
                    valueInventory: 0,
                },
            },
        ]);
        globals_1.jest
            .mocked(outboundDetail_1.OutboundDetail.findAll)
            .mockResolvedValueOnce([{ orderId: "100/26/12/D001", totalOutbound: 10000 }]);
        const afterNegativeExport = await debtRepository_1.debtRepository.getCustomersPendingOutboundDebt(["KH01"]);
        (0, globals_1.expect)(afterNegativeExport.get("KH01")).toBe(5_000_000);
    });
    (0, globals_1.it)("xuất âm đủ hoặc vượt 15,000 trước khi nhập kho thì còn 0đ", async () => {
        globals_1.jest.mocked(order_1.Order.findAll).mockResolvedValueOnce([
            {
                orderId: "100/26/12/D001",
                customerId: "KH01",
                quantityCustomer: 15000,
                vat: 8,
                totalPriceVAT: 15_000_000,
                Inventory: {
                    totalQtyInbound: 0,
                    totalQtyOutbound: 16000,
                    qtyInventory: -16000,
                    valueInventory: 0,
                },
            },
        ]);
        globals_1.jest
            .mocked(outboundDetail_1.OutboundDetail.findAll)
            .mockResolvedValueOnce([{ orderId: "100/26/12/D001", totalOutbound: 16000 }]);
        const map = await debtRepository_1.debtRepository.getCustomersPendingOutboundDebt(["KH01"]);
        (0, globals_1.expect)(map.get("KH01") ?? 0).toBe(0);
    });
    (0, globals_1.it)("nhập kho 1 phần (5,000 < 15,000, chưa xuất) vẫn giữ đủ 15,000,000đ", async () => {
        globals_1.jest.mocked(order_1.Order.findAll).mockResolvedValueOnce([
            {
                orderId: "100/26/12/D001",
                customerId: "KH01",
                quantityCustomer: 15000,
                vat: 0,
                totalPriceVAT: 15_000_000,
                Inventory: {
                    totalQtyInbound: 5000,
                    totalQtyOutbound: 0,
                    qtyInventory: 5000,
                    valueInventory: 5_000_000,
                },
            },
        ]);
        globals_1.jest.mocked(outboundDetail_1.OutboundDetail.findAll).mockResolvedValueOnce([]);
        const map = await debtRepository_1.debtRepository.getCustomersPendingOutboundDebt(["KH01"]);
        (0, globals_1.expect)(map.get("KH01")).toBe(15_000_000);
    });
    (0, globals_1.it)("đã nhập đủ/dư (48,490 >= 48,450): lấy đúng valueInventory * (1 + vat/100) = 37,327,716đ", async () => {
        globals_1.jest.mocked(order_1.Order.findAll).mockResolvedValueOnce([
            {
                orderId: "128/12/26/D001",
                customerId: "DUONGPHONG0721",
                quantityCustomer: 48450,
                vat: 8,
                totalPriceVAT: 78_802_956,
                Inventory: {
                    totalQtyInbound: 48490,
                    totalQtyOutbound: 25540,
                    qtyInventory: 22950,
                    valueInventory: 34_562_700,
                },
            },
        ]);
        globals_1.jest
            .mocked(outboundDetail_1.OutboundDetail.findAll)
            .mockResolvedValueOnce([{ orderId: "128/12/26/D001", totalOutbound: 25540 }]);
        const map = await debtRepository_1.debtRepository.getCustomersPendingOutboundDebt(["DUONGPHONG0721"]);
        (0, globals_1.expect)(map.get("DUONGPHONG0721")).toBe(37_327_716);
    });
    (0, globals_1.it)("đã nhập đủ và xuất hết (qtyInventory <= 0) thì tiền chưa xuất còn 0đ", async () => {
        globals_1.jest.mocked(order_1.Order.findAll).mockResolvedValueOnce([
            {
                orderId: "100/26/12/D001",
                customerId: "KH01",
                quantityCustomer: 15000,
                vat: 8,
                totalPriceVAT: 16_200_000,
                Inventory: {
                    totalQtyInbound: 15000,
                    totalQtyOutbound: 15000,
                    qtyInventory: 0,
                    valueInventory: 0,
                },
            },
        ]);
        globals_1.jest
            .mocked(outboundDetail_1.OutboundDetail.findAll)
            .mockResolvedValueOnce([{ orderId: "100/26/12/D001", totalOutbound: 15000 }]);
        const map = await debtRepository_1.debtRepository.getCustomersPendingOutboundDebt(["KH01"]);
        (0, globals_1.expect)(map.get("KH01") ?? 0).toBe(0);
    });
    (0, globals_1.it)("vẫn giảm xuống 5,000,000đ nếu Inventory.totalQtyOutbound = 0 nhưng OutboundDetail đã xuất 10,000", async () => {
        globals_1.jest.mocked(order_1.Order.findAll).mockResolvedValueOnce([
            {
                orderId: "100/26/12/D001",
                customerId: "KH01",
                quantityCustomer: 15000,
                vat: 0,
                totalPriceVAT: 15_000_000,
                Inventory: {
                    totalQtyInbound: 0,
                    totalQtyOutbound: 0,
                    qtyInventory: 0,
                    valueInventory: 0,
                },
            },
        ]);
        globals_1.jest
            .mocked(outboundDetail_1.OutboundDetail.findAll)
            .mockResolvedValueOnce([{ orderId: "100/26/12/D001", totalOutbound: 10000 }]);
        const map = await debtRepository_1.debtRepository.getCustomersPendingOutboundDebt(["KH01"]);
        (0, globals_1.expect)(map.get("KH01")).toBe(5_000_000);
    });
    (0, globals_1.it)("trừ tiền cọc ORDER_DEPOSIT còn khả dụng đúng theo từng nhóm đơn và không trừ lấn sang nhóm khác", async () => {
        globals_1.jest.mocked(order_1.Order.findAll).mockResolvedValueOnce([
            {
                orderId: "100/26/12/D001",
                customerId: "KH01",
                quantityCustomer: 1000,
                vat: 0,
                totalPriceVAT: 15_000_000,
                Inventory: { totalQtyInbound: 0, totalQtyOutbound: 0, qtyInventory: 0, valueInventory: 0 },
            },
            {
                orderId: "101/26/12/D001",
                customerId: "KH01",
                quantityCustomer: 1000,
                vat: 0,
                totalPriceVAT: 10_000_000,
                Inventory: { totalQtyInbound: 0, totalQtyOutbound: 0, qtyInventory: 0, valueInventory: 0 },
            },
        ]);
        globals_1.jest.mocked(outboundDetail_1.OutboundDetail.findAll).mockResolvedValueOnce([]);
        // Nhóm 100/26/12/D cọc dư 20tr (> 15tr), nhóm 101/26/12/D chưa cọc -> chỉ nhóm 100 về 0, nhóm 101 vẫn giữ 10tr
        globals_1.jest.mocked(customerSurplus_1.CustomerSurplus.findAll).mockResolvedValueOnce([
            { customerId: "KH01", orderGroupCode: "100/26/12/D", totalRemaining: 20_000_000 },
        ]);
        const breakdown = await debtRepository_1.debtRepository.getCustomersPendingOutboundBreakdown(["KH01"]);
        (0, globals_1.expect)(breakdown.pendingDebtByCustomer.get("KH01")).toBe(10_000_000);
        (0, globals_1.expect)(breakdown.unexportedByGroup.get("KH01::100/26/12/D")).toBe(15_000_000);
        (0, globals_1.expect)(breakdown.unexportedByGroup.get("KH01::101/26/12/D")).toBe(10_000_000);
    });
    (0, globals_1.it)("trừ cọc một phần đúng cho nhóm đơn đã duyệt chưa xuất", async () => {
        globals_1.jest.mocked(order_1.Order.findAll).mockResolvedValueOnce([
            {
                orderId: "100/26/12/D001",
                customerId: "KH01",
                quantityCustomer: 1000,
                vat: 0,
                totalPriceVAT: 15_000_000,
                Inventory: { totalQtyInbound: 0, totalQtyOutbound: 0, qtyInventory: 0, valueInventory: 0 },
            },
        ]);
        globals_1.jest.mocked(outboundDetail_1.OutboundDetail.findAll).mockResolvedValueOnce([]);
        globals_1.jest.mocked(customerSurplus_1.CustomerSurplus.findAll).mockResolvedValueOnce([
            { customerId: "KH01", orderGroupCode: "100/26/12/D", totalRemaining: 5_000_000 },
        ]);
        const map = await debtRepository_1.debtRepository.getCustomersPendingOutboundDebt(["KH01"]);
        (0, globals_1.expect)(map.get("KH01")).toBe(10_000_000);
    });
});
(0, globals_1.describe)("debtRepository.getCustomersOverdueSummary & getCustomerOverdueSummary", () => {
    (0, globals_1.beforeEach)(() => {
        globals_1.jest.clearAllMocks();
    });
    (0, globals_1.it)("trả map rỗng / EMPTY_OVERDUE_SUMMARY khi mảng rỗng hoặc không có PXK quá hạn", async () => {
        (0, globals_1.expect)((await debtRepository_1.debtRepository.getCustomersOverdueSummary([])).size).toBe(0);
        (0, globals_1.expect)(await debtRepository_1.debtRepository.getCustomerOverdueSummary("")).toEqual({
            hasOverdueDebt: false,
            maxOverdueDays: 0,
            totalOverdueAmount: 0,
            overdueOutboundCount: 0,
        });
        (0, globals_1.expect)(outboundHistory_1.OutboundHistory.findAll).not.toHaveBeenCalled();
        globals_1.jest.mocked(outboundHistory_1.OutboundHistory.findAll).mockResolvedValueOnce([]);
        (0, globals_1.expect)(await debtRepository_1.debtRepository.getCustomerOverdueSummary("KH_CLEAN")).toEqual({
            hasOverdueDebt: false,
            maxOverdueDays: 0,
            totalOverdueAmount: 0,
            overdueOutboundCount: 0,
        });
    });
    (0, globals_1.it)("tính đúng maxOverdueDays từ MIN(dueDate) cho cả Date lẫn chuỗi MySQL và giữ chính xác 0.2đ", async () => {
        const todayStart = dayjs_config_1.dayjsUtc.tz(new Date(), dayjs_config_1.VN_TZ).startOf("day");
        const threeDaysAgoDate = todayStart.subtract(3, "day").endOf("day").toDate();
        const twelveDaysAgoMySqlStr = todayStart
            .subtract(12, "day")
            .endOf("day")
            .format("YYYY-MM-DD HH:mm:ss");
        globals_1.jest.mocked(outboundHistory_1.OutboundHistory.findAll).mockResolvedValueOnce([
            {
                customerId: "KH_3DAYS",
                oldestDueDate: threeDaysAgoDate,
                totalOverdueAmount: 15000.5,
                overdueOutboundCount: 2,
            },
            {
                customerId: "KH_12DAYS_TINY",
                oldestDueDate: twelveDaysAgoMySqlStr,
                totalOverdueAmount: 0.1 + 0.1, // kiểm tra round2 giữ 0.2
                overdueOutboundCount: 1,
            },
        ]);
        const map = await debtRepository_1.debtRepository.getCustomersOverdueSummary(["KH_3DAYS", "KH_12DAYS_TINY"]);
        (0, globals_1.expect)(map.get("KH_3DAYS")).toEqual({
            hasOverdueDebt: true,
            maxOverdueDays: 3,
            totalOverdueAmount: 15000.5,
            overdueOutboundCount: 2,
        });
        (0, globals_1.expect)(map.get("KH_12DAYS_TINY")).toEqual({
            hasOverdueDebt: true,
            maxOverdueDays: 12,
            totalOverdueAmount: 0.2,
            overdueOutboundCount: 1,
        });
    });
});
//# sourceMappingURL=pendingOutboundDebt.test.js.map