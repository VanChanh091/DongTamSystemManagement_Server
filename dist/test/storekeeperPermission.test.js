"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const globals_1 = require("@jest/globals");
globals_1.jest.mock("../middlewares/authMiddleware", () => ({
    __esModule: true,
    default: (_req, _res, next) => next(),
}));
globals_1.jest.mock("../controller/user/scrap/scrapReportController", () => ({
    getAllScrapReports: (_req, res) => res.status(200).json({ ok: true }),
    createScrapReport: (_req, res) => res.status(201).json({ ok: true }),
    updateScrapReport: (_req, res) => res.status(200).json({ ok: true }),
    deleteScrapReport: (_req, res) => res.status(200).json({ ok: true }),
    exportExcelScrapReports: (_req, res) => res.status(200).json({ ok: true }),
    handleUpdateScrapReport: (_req, res) => res.status(200).json({ ok: true }),
}));
globals_1.jest.mock("../controller/user/scrap/scrapPalletController", () => ({
    listScrapPalletReports: (_req, res) => res.status(200).json({ ok: true }),
    createScrapPalletReport: (_req, res) => res.status(201).json({ ok: true }),
    updateScrapPalletReport: (_req, res) => res.status(200).json({ ok: true }),
    deleteScrapPalletReport: (_req, res) => res.status(200).json({ ok: true }),
    rejectScrapPalletReport: (_req, res) => res.status(200).json({ ok: true }),
    allocateScrapPalletReport: (_req, res) => res.status(200).json({ ok: true }),
}));
globals_1.jest.mock("../controller/user/QC/qcController", () => ({
    endShift: (_req, res) => res.status(200).json({ ok: true }),
    getCurrentShiftActive: (_req, res) => res.status(200).json({ ok: true }),
    startShift: (_req, res) => res.status(200).json({ ok: true }),
    submitQC: (_req, res) => res.status(200).json({ ok: true }),
}));
globals_1.jest.mock("../controller/user/QC/qcInspectionController", () => ({
    checkingInspection: (_req, res) => res.status(200).json({ ok: true }),
    getQcInspectionErr: (_req, res) => res.status(200).json({ ok: true }),
}));
globals_1.jest.mock("../controller/user/QC/inspectionRequestController", () => ({
    createInspectionRequest: (_req, res) => res.status(200).json({ ok: true }),
    getInspectionRequest: (_req, res) => res.status(200).json({ ok: true }),
    getPendingInspectionRequests: (_req, res) => res.status(200).json({ ok: true }),
    qcReceivedRequest: (_req, res) => res.status(200).json({ ok: true }),
    updateInspectionRequest: (_req, res) => res.status(200).json({ ok: true }),
}));
globals_1.jest.mock("../controller/badge/badgeController", () => ({
    countOrderPending: (_req, res) => res.status(200).json({ ok: true }),
    countOrderPendingPlanning: (_req, res) => res.status(200).json({ ok: true }),
    countPlanDeliveryConfirm: (_req, res) => res.status(200).json({ ok: true }),
    countPlanningStop: (_req, res) => res.status(200).json({ ok: true }),
    countWaitingCheck: (_req, res) => res.status(200).json({ ok: true }),
    countScrapPending: (_req, res) => res.status(200).json({ ok: true }),
    countScrapRejected: (_req, res) => res.status(200).json({ ok: true }),
    countDeliveryRequest: (_req, res) => res.status(200).json({ ok: true }),
    countRequestPrepareGoods: (_req, res) => res.status(200).json({ ok: true }),
    countDebtDeduction: (_req, res) => res.status(200).json({ ok: true }),
    countCreditRequest: (_req, res) => res.status(200).json({ ok: true }),
}));
const scrapReportRoutes_1 = __importDefault(require("../routes/productionRouter/scrapReportRoutes"));
const qualityControlRoutes_1 = __importDefault(require("../routes/productionRouter/qualityControlRoutes"));
const badgeRoutes_1 = __importDefault(require("../routes/badgeRouter/badgeRoutes"));
const getStack = (router) => router.stack ?? router._router?.stack ?? [];
const runRouteMiddlewares = (router, method, path, user) => {
    const layer = getStack(router).find((item) => item.route?.path === path && item.route?.methods?.[method.toLowerCase()]);
    if (!layer) {
        throw new Error(`Route not found: ${method.toUpperCase()} ${path}`);
    }
    let statusCode = 200;
    let body = null;
    let handlerCalled = false;
    const req = {
        method: method.toUpperCase(),
        path,
        user,
    };
    const res = {
        status(code) {
            statusCode = code;
            return this;
        },
        json(payload) {
            body = payload;
            return this;
        },
    };
    const handlers = layer.route.stack.map((s) => s.handle);
    let idx = 0;
    const next = (err) => {
        if (err)
            throw err;
        const fn = handlers[idx++];
        if (!fn)
            return;
        if (idx === handlers.length) {
            handlerCalled = true;
        }
        fn(req, res, next);
    };
    next();
    return { statusCode, body, handlerCalled };
};
(0, globals_1.describe)("scrapReportRoutes, qualityControlRoutes & badgeRoutes permissions", () => {
    const admin = { userId: 1, role: "admin", department: "Operation", permissions: [] };
    const auditor = { userId: 2, role: "auditor", department: "Operation", permissions: [] };
    const storekeeper = {
        userId: 3,
        role: "user",
        department: "Delivery",
        permissions: ["storekeeper"],
    };
    const deliveryManager = {
        userId: 4,
        role: "manager",
        department: "Delivery",
        permissions: [],
    };
    const deliveryNoPerm = {
        userId: 5,
        role: "user",
        department: "Delivery",
        permissions: ["delivery"],
    };
    const qcUser = { userId: 6, role: "user", department: "QC", permissions: ["QC"] };
    const prodManager = {
        userId: 7,
        role: "manager",
        department: "Production",
        permissions: [],
    };
    const prodUser = {
        userId: 8,
        role: "user",
        department: "Production",
        permissions: ["production"],
    };
    const readRoutes = [
        ["GET", "/"],
        ["GET", "/pallet"],
    ];
    const storekeeperWriteRoutes = [
        ["POST", "/"],
        ["PUT", "/"],
        ["DELETE", "/"],
        ["POST", "/export"],
        ["POST", "/pallet"],
        ["PUT", "/pallet"],
        ["DELETE", "/pallet"],
    ];
    const approvalRoutes = [
        ["PUT", "/review"],
        ["POST", "/pallet/reject"],
        ["POST", "/pallet/allocate"],
    ];
    (0, globals_1.beforeEach)(() => {
        globals_1.jest.clearAllMocks();
    });
    (0, globals_1.it)("gỡ hoàn toàn 3 route phế liệu khỏi qualityControlRoutes", () => {
        const qcPaths = getStack(qualityControlRoutes_1.default)
            .map((item) => item.route?.path)
            .filter(Boolean);
        (0, globals_1.expect)(qcPaths).not.toContain("/scrap-report");
        (0, globals_1.expect)(qcPaths).not.toContain("/scrap-pallet/reject");
        (0, globals_1.expect)(qcPaths).not.toContain("/scrap-pallet/allocate");
    });
    (0, globals_1.it)("admin được qua toàn bộ; auditor chỉ được đọc (GET & badges) và bị chặn 403 READ_ONLY_ROLE khi ghi/duyệt", () => {
        for (const [method, path] of [...readRoutes, ...storekeeperWriteRoutes, ...approvalRoutes]) {
            (0, globals_1.expect)(runRouteMiddlewares(scrapReportRoutes_1.default, method, path, admin).handlerCalled).toBe(true);
        }
        (0, globals_1.expect)(runRouteMiddlewares(badgeRoutes_1.default, "GET", "/count-scrap-rejected", admin).handlerCalled).toBe(true);
        (0, globals_1.expect)(runRouteMiddlewares(badgeRoutes_1.default, "GET", "/count-scrap-pending", admin).handlerCalled).toBe(true);
        for (const [method, path] of readRoutes) {
            (0, globals_1.expect)(runRouteMiddlewares(scrapReportRoutes_1.default, method, path, auditor).handlerCalled).toBe(true);
        }
        (0, globals_1.expect)(runRouteMiddlewares(badgeRoutes_1.default, "GET", "/count-scrap-rejected", auditor).handlerCalled).toBe(true);
        (0, globals_1.expect)(runRouteMiddlewares(badgeRoutes_1.default, "GET", "/count-scrap-pending", auditor).handlerCalled).toBe(true);
        for (const [method, path] of [...storekeeperWriteRoutes, ...approvalRoutes]) {
            const res = runRouteMiddlewares(scrapReportRoutes_1.default, method, path, auditor);
            (0, globals_1.expect)(res.handlerCalled).toBe(false);
            (0, globals_1.expect)(res.statusCode).toBe(403);
            (0, globals_1.expect)(res.body?.errorCode).toBe("READ_ONLY_ROLE");
        }
    });
    (0, globals_1.it)("Thủ kho (Delivery+storekeeper) và Delivery manager: đọc/nhập/sửa/xóa/export được, nhưng bị chặn duyệt và badge pending", () => {
        for (const user of [storekeeper, deliveryManager]) {
            for (const [method, path] of [...readRoutes, ...storekeeperWriteRoutes]) {
                (0, globals_1.expect)(runRouteMiddlewares(scrapReportRoutes_1.default, method, path, user).handlerCalled).toBe(true);
            }
            (0, globals_1.expect)(runRouteMiddlewares(badgeRoutes_1.default, "GET", "/count-scrap-rejected", user).handlerCalled).toBe(true);
            for (const [method, path] of approvalRoutes) {
                const res = runRouteMiddlewares(scrapReportRoutes_1.default, method, path, user);
                (0, globals_1.expect)(res.handlerCalled).toBe(false);
                (0, globals_1.expect)(res.statusCode).toBe(403);
            }
            const pendingBadge = runRouteMiddlewares(badgeRoutes_1.default, "GET", "/count-scrap-pending", user);
            (0, globals_1.expect)(pendingBadge.handlerCalled).toBe(false);
            (0, globals_1.expect)(pendingBadge.statusCode).toBe(403);
        }
    });
    (0, globals_1.it)("Quản lý Sản xuất (Production manager): đọc/duyệt/từ chối/phân bổ và badge pending được, bị chặn nhập/sửa/xóa/export và badge rejected", () => {
        for (const [method, path] of [...readRoutes, ...approvalRoutes]) {
            (0, globals_1.expect)(runRouteMiddlewares(scrapReportRoutes_1.default, method, path, prodManager).handlerCalled).toBe(true);
        }
        (0, globals_1.expect)(runRouteMiddlewares(badgeRoutes_1.default, "GET", "/count-scrap-pending", prodManager).handlerCalled).toBe(true);
        for (const [method, path] of storekeeperWriteRoutes) {
            const res = runRouteMiddlewares(scrapReportRoutes_1.default, method, path, prodManager);
            (0, globals_1.expect)(res.handlerCalled).toBe(false);
            (0, globals_1.expect)(res.statusCode).toBe(403);
        }
        const rejectedBadge = runRouteMiddlewares(badgeRoutes_1.default, "GET", "/count-scrap-rejected", prodManager);
        (0, globals_1.expect)(rejectedBadge.handlerCalled).toBe(false);
        (0, globals_1.expect)(rejectedBadge.statusCode).toBe(403);
    });
    (0, globals_1.it)("QC, Production user thường và Delivery không có storekeeper bị chặn 403 toàn bộ", () => {
        for (const user of [qcUser, prodUser, deliveryNoPerm]) {
            for (const [method, path] of [...readRoutes, ...storekeeperWriteRoutes, ...approvalRoutes]) {
                const res = runRouteMiddlewares(scrapReportRoutes_1.default, method, path, user);
                (0, globals_1.expect)(res.handlerCalled).toBe(false);
                (0, globals_1.expect)(res.statusCode).toBe(403);
            }
            (0, globals_1.expect)(runRouteMiddlewares(badgeRoutes_1.default, "GET", "/count-scrap-rejected", user).statusCode).toBe(403);
            (0, globals_1.expect)(runRouteMiddlewares(badgeRoutes_1.default, "GET", "/count-scrap-pending", user).statusCode).toBe(403);
        }
    });
});
//# sourceMappingURL=storekeeperPermission.test.js.map