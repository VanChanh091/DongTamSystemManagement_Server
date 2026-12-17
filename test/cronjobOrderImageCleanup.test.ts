import { jest, describe, it, expect, beforeEach } from "@jest/globals";
import cloudinary from "../assets/configs/connect/cloudinary.connect";
import { OrderImage } from "../models/order/orderImage";
import { cleanupOldOrderImages } from "../utils/cronJob/cronjob";

jest.mock("node-cron", () => ({
  __esModule: true,
  default: { schedule: jest.fn() },
}));

jest.mock("../assets/configs/connect/cloudinary.connect", () => ({
  __esModule: true,
  default: {
    api: {
      resources: jest.fn(),
      delete_resources: jest.fn(async () => ({ deleted: {} })),
    },
  },
}));

jest.mock("../models/order/orderImage", () => ({
  OrderImage: {
    findAll: jest.fn(async () => []),
    destroy: jest.fn(async () => 0),
  },
}));

jest.mock("../service/debt/debtManagementService", () => ({
  debtManagementService: { processAutoDebtClosing: jest.fn() },
}));

jest.mock("../service/admin/actionPlanService", () => ({
  actionPlanService: { captureDebtSnapshot: jest.fn() },
}));

jest.mock("../models/qualityControl/qcShift", () => ({
  QcShift: { update: jest.fn() },
}));

describe("cleanupOldOrderImages cronjob", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("chỉ xóa ảnh quá 30 ngày trong folder orders/, bỏ qua ảnh mới và các folder khác, đồng thời chia batch <= 100", async () => {
    const oldDate = new Date(Date.now() - 45 * 24 * 60 * 60 * 1000).toISOString();
    const recentDate = new Date(Date.now() - 5 * 24 * 60 * 60 * 1000).toISOString();

    const page1OldOrders = Array.from({ length: 105 }, (_, i) => ({
      public_id: `orders/old_${i}`,
      created_at: oldDate,
    }));

    jest
      .mocked(cloudinary.api.resources)
      .mockResolvedValueOnce({
        resources: [
          ...page1OldOrders,
          { public_id: "orders/recent_1", created_at: recentDate },
          // Kể cả trường hợp API trả nhầm folder khác vẫn phải bị chặn bởi startsWith("orders/")
          { public_id: "customer_credits/cc_1", created_at: oldDate },
        ],
        next_cursor: "cursor_2",
      } as any)
      .mockResolvedValueOnce({
        resources: [{ public_id: "orders/old_page2", created_at: oldDate }],
      } as any);

    jest
      .mocked(OrderImage.findAll)
      .mockResolvedValueOnce([
        { publicId: "orders/old_db_only" },
        { publicId: "customer_credits/should_not_delete" },
      ] as any);

    const deletedCount = await cleanupOldOrderImages();

    expect(cloudinary.api.resources).toHaveBeenNthCalledWith(1, {
      type: "upload",
      prefix: "orders/",
      max_results: 500,
    });
    expect(cloudinary.api.resources).toHaveBeenNthCalledWith(2, {
      type: "upload",
      prefix: "orders/",
      max_results: 500,
      next_cursor: "cursor_2",
    });

    // 105 (page 1) + 1 (page 2) + 1 (db only) = 107 ảnh orders/ quá 30 ngày
    expect(deletedCount).toBe(107);
    expect(cloudinary.api.delete_resources).toHaveBeenCalledTimes(2);
    expect(jest.mocked(cloudinary.api.delete_resources).mock.calls[0][0]).toHaveLength(100);
    expect(jest.mocked(cloudinary.api.delete_resources).mock.calls[1][0]).toHaveLength(7);

    const allDeletedIds = jest
      .mocked(cloudinary.api.delete_resources)
      .mock.calls.flatMap((call) => call[0] as string[]);
    expect(allDeletedIds.every((id) => id.startsWith("orders/"))).toBe(true);
    expect(allDeletedIds).not.toContain("orders/recent_1");
    expect(allDeletedIds).not.toContain("customer_credits/cc_1");
    expect(allDeletedIds).not.toContain("customer_credits/should_not_delete");

    expect(OrderImage.destroy).toHaveBeenCalledTimes(2);
  });

  it("trả về 0 và không gọi delete_resources khi không có ảnh quá 30 ngày trong orders/", async () => {
    const recentDate = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString();
    jest.mocked(cloudinary.api.resources).mockResolvedValueOnce({
      resources: [{ public_id: "orders/fresh_1", created_at: recentDate }],
    } as any);
    jest.mocked(OrderImage.findAll).mockResolvedValueOnce([]);

    const deletedCount = await cleanupOldOrderImages();

    expect(deletedCount).toBe(0);
    expect(cloudinary.api.delete_resources).not.toHaveBeenCalled();
    expect(OrderImage.destroy).not.toHaveBeenCalled();
  });
});
