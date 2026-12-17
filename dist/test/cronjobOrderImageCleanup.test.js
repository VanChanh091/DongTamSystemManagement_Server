"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const globals_1 = require("@jest/globals");
const cloudinary_connect_1 = __importDefault(require("../assets/configs/connect/cloudinary.connect"));
const orderImage_1 = require("../models/order/orderImage");
const cronjob_1 = require("../utils/cronJob/cronjob");
globals_1.jest.mock("node-cron", () => ({
    __esModule: true,
    default: { schedule: globals_1.jest.fn() },
}));
globals_1.jest.mock("../assets/configs/connect/cloudinary.connect", () => ({
    __esModule: true,
    default: {
        api: {
            resources: globals_1.jest.fn(),
            delete_resources: globals_1.jest.fn(async () => ({ deleted: {} })),
        },
    },
}));
globals_1.jest.mock("../models/order/orderImage", () => ({
    OrderImage: {
        findAll: globals_1.jest.fn(async () => []),
        destroy: globals_1.jest.fn(async () => 0),
    },
}));
globals_1.jest.mock("../service/debt/debtManagementService", () => ({
    debtManagementService: { processAutoDebtClosing: globals_1.jest.fn() },
}));
globals_1.jest.mock("../service/admin/actionPlanService", () => ({
    actionPlanService: { captureDebtSnapshot: globals_1.jest.fn() },
}));
globals_1.jest.mock("../models/qualityControl/qcShift", () => ({
    QcShift: { update: globals_1.jest.fn() },
}));
(0, globals_1.describe)("cleanupOldOrderImages cronjob", () => {
    (0, globals_1.beforeEach)(() => {
        globals_1.jest.clearAllMocks();
    });
    (0, globals_1.it)("chỉ xóa ảnh quá 30 ngày trong folder orders/, bỏ qua ảnh mới và các folder khác, đồng thời chia batch <= 100", async () => {
        const oldDate = new Date(Date.now() - 45 * 24 * 60 * 60 * 1000).toISOString();
        const recentDate = new Date(Date.now() - 5 * 24 * 60 * 60 * 1000).toISOString();
        const page1OldOrders = Array.from({ length: 105 }, (_, i) => ({
            public_id: `orders/old_${i}`,
            created_at: oldDate,
        }));
        globals_1.jest
            .mocked(cloudinary_connect_1.default.api.resources)
            .mockResolvedValueOnce({
            resources: [
                ...page1OldOrders,
                { public_id: "orders/recent_1", created_at: recentDate },
                // Kể cả trường hợp API trả nhầm folder khác vẫn phải bị chặn bởi startsWith("orders/")
                { public_id: "customer_credits/cc_1", created_at: oldDate },
            ],
            next_cursor: "cursor_2",
        })
            .mockResolvedValueOnce({
            resources: [{ public_id: "orders/old_page2", created_at: oldDate }],
        });
        globals_1.jest
            .mocked(orderImage_1.OrderImage.findAll)
            .mockResolvedValueOnce([
            { publicId: "orders/old_db_only" },
            { publicId: "customer_credits/should_not_delete" },
        ]);
        const deletedCount = await (0, cronjob_1.cleanupOldOrderImages)();
        (0, globals_1.expect)(cloudinary_connect_1.default.api.resources).toHaveBeenNthCalledWith(1, {
            type: "upload",
            prefix: "orders/",
            max_results: 500,
        });
        (0, globals_1.expect)(cloudinary_connect_1.default.api.resources).toHaveBeenNthCalledWith(2, {
            type: "upload",
            prefix: "orders/",
            max_results: 500,
            next_cursor: "cursor_2",
        });
        // 105 (page 1) + 1 (page 2) + 1 (db only) = 107 ảnh orders/ quá 30 ngày
        (0, globals_1.expect)(deletedCount).toBe(107);
        (0, globals_1.expect)(cloudinary_connect_1.default.api.delete_resources).toHaveBeenCalledTimes(2);
        (0, globals_1.expect)(globals_1.jest.mocked(cloudinary_connect_1.default.api.delete_resources).mock.calls[0][0]).toHaveLength(100);
        (0, globals_1.expect)(globals_1.jest.mocked(cloudinary_connect_1.default.api.delete_resources).mock.calls[1][0]).toHaveLength(7);
        const allDeletedIds = globals_1.jest
            .mocked(cloudinary_connect_1.default.api.delete_resources)
            .mock.calls.flatMap((call) => call[0]);
        (0, globals_1.expect)(allDeletedIds.every((id) => id.startsWith("orders/"))).toBe(true);
        (0, globals_1.expect)(allDeletedIds).not.toContain("orders/recent_1");
        (0, globals_1.expect)(allDeletedIds).not.toContain("customer_credits/cc_1");
        (0, globals_1.expect)(allDeletedIds).not.toContain("customer_credits/should_not_delete");
        (0, globals_1.expect)(orderImage_1.OrderImage.destroy).toHaveBeenCalledTimes(2);
    });
    (0, globals_1.it)("trả về 0 và không gọi delete_resources khi không có ảnh quá 30 ngày trong orders/", async () => {
        const recentDate = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString();
        globals_1.jest.mocked(cloudinary_connect_1.default.api.resources).mockResolvedValueOnce({
            resources: [{ public_id: "orders/fresh_1", created_at: recentDate }],
        });
        globals_1.jest.mocked(orderImage_1.OrderImage.findAll).mockResolvedValueOnce([]);
        const deletedCount = await (0, cronjob_1.cleanupOldOrderImages)();
        (0, globals_1.expect)(deletedCount).toBe(0);
        (0, globals_1.expect)(cloudinary_connect_1.default.api.delete_resources).not.toHaveBeenCalled();
        (0, globals_1.expect)(orderImage_1.OrderImage.destroy).not.toHaveBeenCalled();
    });
});
//# sourceMappingURL=cronjobOrderImageCleanup.test.js.map