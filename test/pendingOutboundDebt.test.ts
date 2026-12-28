import { Order } from "../models/order/order";
import { CustomerSurplus } from "../models/customer/customerSurplus";
import { OutboundDetail } from "../models/warehouse/outbound/outboundDetail";
import { OutboundHistory } from "../models/warehouse/outbound/outboundHistory";
import { dayjsUtc, VN_TZ } from "../assets/configs/dayjs/dayjs.config";
import { debtRepository } from "../repository/debt/debtRepository";
import { jest, describe, it, expect, beforeEach } from "@jest/globals";

jest.mock("../models/customer/customerPayment", () => ({ CustomerPayment: {} }));
jest.mock("../models/customer/customerSurplus", () => ({
  CustomerSurplus: { findAll: jest.fn() },
}));
jest.mock("../models/warehouse/outbound/outboundHistory", () => ({
  OutboundHistory: { findAll: jest.fn() },
}));
jest.mock("../models/customer/customer", () => ({ Customer: {} }));
jest.mock("../models/warehouse/payment/paymentAllocation", () => ({ PaymentAllocation: {} }));
jest.mock("../models/debt/debtDeductionRequest", () => ({ DebtDeductionRequest: {} }));
jest.mock("../models/order/order", () => ({ Order: { findAll: jest.fn() } }));
jest.mock("../models/warehouse/inventory/inventory", () => ({ Inventory: {} }));
jest.mock("../models/warehouse/outbound/outboundDetail", () => ({
  OutboundDetail: { findAll: jest.fn() },
}));

describe("debtRepository.getCustomersPendingOutboundDebt", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.mocked(CustomerSurplus.findAll).mockResolvedValue([] as any);
  });

  it("chưa xuất (0 / 15,000) giữ nguyên 15,000,000đ; xuất âm trước khi nhập kho 10,000 còn 5,000,000đ", async () => {
    jest.mocked(Order.findAll).mockResolvedValueOnce([
      {
        orderId: "100/26/12/D001",
        customerId: "KH01",
        quantityCustomer: 15000,
        vat: 8,
        totalPriceVAT: 15_000_000,
        Inventory: { totalQtyInbound: 0, totalQtyOutbound: 0, qtyInventory: 0, valueInventory: 0 },
      },
    ] as any);
    jest.mocked(OutboundDetail.findAll).mockResolvedValueOnce([] as any);

    const beforeExport = await debtRepository.getCustomersPendingOutboundDebt(["KH01"]);
    expect(beforeExport.get("KH01")).toBe(15_000_000);

    // Xuất âm trước khi nhập kho (totalQtyInbound = 0, qtyInventory = -10,000)
    jest.mocked(Order.findAll).mockResolvedValueOnce([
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
    ] as any);
    jest
      .mocked(OutboundDetail.findAll)
      .mockResolvedValueOnce([{ orderId: "100/26/12/D001", totalOutbound: 10000 }] as any);

    const afterNegativeExport = await debtRepository.getCustomersPendingOutboundDebt(["KH01"]);
    expect(afterNegativeExport.get("KH01")).toBe(5_000_000);
  });

  it("xuất âm đủ hoặc vượt 15,000 trước khi nhập kho thì còn 0đ", async () => {
    jest.mocked(Order.findAll).mockResolvedValueOnce([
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
    ] as any);
    jest
      .mocked(OutboundDetail.findAll)
      .mockResolvedValueOnce([{ orderId: "100/26/12/D001", totalOutbound: 16000 }] as any);

    const map = await debtRepository.getCustomersPendingOutboundDebt(["KH01"]);
    expect(map.get("KH01") ?? 0).toBe(0);
  });

  it("nhập kho 1 phần (5,000 < 15,000, chưa xuất) vẫn giữ đủ 15,000,000đ", async () => {
    jest.mocked(Order.findAll).mockResolvedValueOnce([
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
    ] as any);
    jest.mocked(OutboundDetail.findAll).mockResolvedValueOnce([] as any);

    const map = await debtRepository.getCustomersPendingOutboundDebt(["KH01"]);
    expect(map.get("KH01")).toBe(15_000_000);
  });

  it("đã nhập đủ/dư (48,490 >= 48,450): lấy đúng valueInventory * (1 + vat/100) = 37,327,716đ", async () => {
    jest.mocked(Order.findAll).mockResolvedValueOnce([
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
    ] as any);
    jest
      .mocked(OutboundDetail.findAll)
      .mockResolvedValueOnce([{ orderId: "128/12/26/D001", totalOutbound: 25540 }] as any);

    const map = await debtRepository.getCustomersPendingOutboundDebt(["DUONGPHONG0721"]);
    expect(map.get("DUONGPHONG0721")).toBe(37_327_716);
  });

  it("đã nhập đủ và xuất hết (qtyInventory <= 0) thì tiền chưa xuất còn 0đ", async () => {
    jest.mocked(Order.findAll).mockResolvedValueOnce([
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
    ] as any);
    jest
      .mocked(OutboundDetail.findAll)
      .mockResolvedValueOnce([{ orderId: "100/26/12/D001", totalOutbound: 15000 }] as any);

    const map = await debtRepository.getCustomersPendingOutboundDebt(["KH01"]);
    expect(map.get("KH01") ?? 0).toBe(0);
  });

  it("vẫn giảm xuống 5,000,000đ nếu Inventory.totalQtyOutbound = 0 nhưng OutboundDetail đã xuất 10,000", async () => {
    jest.mocked(Order.findAll).mockResolvedValueOnce([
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
    ] as any);
    jest
      .mocked(OutboundDetail.findAll)
      .mockResolvedValueOnce([{ orderId: "100/26/12/D001", totalOutbound: 10000 }] as any);

    const map = await debtRepository.getCustomersPendingOutboundDebt(["KH01"]);
    expect(map.get("KH01")).toBe(5_000_000);
  });

  it("trừ tiền cọc ORDER_DEPOSIT còn khả dụng đúng theo từng nhóm đơn và không trừ lấn sang nhóm khác", async () => {
    jest.mocked(Order.findAll).mockResolvedValueOnce([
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
    ] as any);
    jest.mocked(OutboundDetail.findAll).mockResolvedValueOnce([] as any);
    // Nhóm 100/26/12/D cọc dư 20tr (> 15tr), nhóm 101/26/12/D chưa cọc -> chỉ nhóm 100 về 0, nhóm 101 vẫn giữ 10tr
    jest.mocked(CustomerSurplus.findAll).mockResolvedValueOnce([
      { customerId: "KH01", orderGroupCode: "100/26/12/D", totalRemaining: 20_000_000 },
    ] as any);

    const breakdown = await debtRepository.getCustomersPendingOutboundBreakdown(["KH01"]);
    expect(breakdown.pendingDebtByCustomer.get("KH01")).toBe(10_000_000);
    expect(breakdown.unexportedByGroup.get("KH01::100/26/12/D")).toBe(15_000_000);
    expect(breakdown.unexportedByGroup.get("KH01::101/26/12/D")).toBe(10_000_000);
  });

  it("trừ cọc một phần đúng cho nhóm đơn đã duyệt chưa xuất", async () => {
    jest.mocked(Order.findAll).mockResolvedValueOnce([
      {
        orderId: "100/26/12/D001",
        customerId: "KH01",
        quantityCustomer: 1000,
        vat: 0,
        totalPriceVAT: 15_000_000,
        Inventory: { totalQtyInbound: 0, totalQtyOutbound: 0, qtyInventory: 0, valueInventory: 0 },
      },
    ] as any);
    jest.mocked(OutboundDetail.findAll).mockResolvedValueOnce([] as any);
    jest.mocked(CustomerSurplus.findAll).mockResolvedValueOnce([
      { customerId: "KH01", orderGroupCode: "100/26/12/D", totalRemaining: 5_000_000 },
    ] as any);

    const map = await debtRepository.getCustomersPendingOutboundDebt(["KH01"]);
    expect(map.get("KH01")).toBe(10_000_000);
  });
});

describe("debtRepository.getCustomersOverdueSummary & getCustomerOverdueSummary", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("trả map rỗng / EMPTY_OVERDUE_SUMMARY khi mảng rỗng hoặc không có PXK quá hạn", async () => {
    expect((await debtRepository.getCustomersOverdueSummary([])).size).toBe(0);
    expect(await debtRepository.getCustomerOverdueSummary("")).toEqual({
      hasOverdueDebt: false,
      maxOverdueDays: 0,
      totalOverdueAmount: 0,
      overdueOutboundCount: 0,
    });
    expect(OutboundHistory.findAll).not.toHaveBeenCalled();

    jest.mocked(OutboundHistory.findAll).mockResolvedValueOnce([] as any);
    expect(await debtRepository.getCustomerOverdueSummary("KH_CLEAN")).toEqual({
      hasOverdueDebt: false,
      maxOverdueDays: 0,
      totalOverdueAmount: 0,
      overdueOutboundCount: 0,
    });
  });

  it("tính đúng maxOverdueDays từ MIN(dueDate) cho cả Date lẫn chuỗi MySQL và giữ chính xác 0.2đ", async () => {
    const todayStart = dayjsUtc.tz(new Date(), VN_TZ).startOf("day");
    const threeDaysAgoDate = todayStart.subtract(3, "day").endOf("day").toDate();
    const twelveDaysAgoMySqlStr = todayStart
      .subtract(12, "day")
      .endOf("day")
      .format("YYYY-MM-DD HH:mm:ss");

    jest.mocked(OutboundHistory.findAll).mockResolvedValueOnce([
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
    ] as any);

    const map = await debtRepository.getCustomersOverdueSummary(["KH_3DAYS", "KH_12DAYS_TINY"]);

    expect(map.get("KH_3DAYS")).toEqual({
      hasOverdueDebt: true,
      maxOverdueDays: 3,
      totalOverdueAmount: 15000.5,
      overdueOutboundCount: 2,
    });
    expect(map.get("KH_12DAYS_TINY")).toEqual({
      hasOverdueDebt: true,
      maxOverdueDays: 12,
      totalOverdueAmount: 0.2,
      overdueOutboundCount: 1,
    });
  });
});
