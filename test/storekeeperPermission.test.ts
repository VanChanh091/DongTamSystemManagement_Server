import { jest, describe, it, expect, beforeEach } from "@jest/globals";

jest.mock("../middlewares/authMiddleware", () => ({
  __esModule: true,
  default: (_req: any, _res: any, next: any) => next(),
}));
jest.mock("../controller/user/scrap/scrapReportController", () => ({
  getAllScrapReports: (_req: any, res: any) => res.status(200).json({ ok: true }),
  createScrapReport: (_req: any, res: any) => res.status(201).json({ ok: true }),
  updateScrapReport: (_req: any, res: any) => res.status(200).json({ ok: true }),
  deleteScrapReport: (_req: any, res: any) => res.status(200).json({ ok: true }),
  exportExcelScrapReports: (_req: any, res: any) => res.status(200).json({ ok: true }),
  handleUpdateScrapReport: (_req: any, res: any) => res.status(200).json({ ok: true }),
}));
jest.mock("../controller/user/scrap/scrapPalletController", () => ({
  listScrapPalletReports: (_req: any, res: any) => res.status(200).json({ ok: true }),
  createScrapPalletReport: (_req: any, res: any) => res.status(201).json({ ok: true }),
  updateScrapPalletReport: (_req: any, res: any) => res.status(200).json({ ok: true }),
  deleteScrapPalletReport: (_req: any, res: any) => res.status(200).json({ ok: true }),
  rejectScrapPalletReport: (_req: any, res: any) => res.status(200).json({ ok: true }),
  allocateScrapPalletReport: (_req: any, res: any) => res.status(200).json({ ok: true }),
}));
jest.mock("../controller/user/QC/qcController", () => ({
  endShift: (_req: any, res: any) => res.status(200).json({ ok: true }),
  getCurrentShiftActive: (_req: any, res: any) => res.status(200).json({ ok: true }),
  startShift: (_req: any, res: any) => res.status(200).json({ ok: true }),
  submitQC: (_req: any, res: any) => res.status(200).json({ ok: true }),
}));
jest.mock("../controller/user/QC/qcInspectionController", () => ({
  checkingInspection: (_req: any, res: any) => res.status(200).json({ ok: true }),
  getQcInspectionErr: (_req: any, res: any) => res.status(200).json({ ok: true }),
}));
jest.mock("../controller/user/QC/inspectionRequestController", () => ({
  createInspectionRequest: (_req: any, res: any) => res.status(200).json({ ok: true }),
  getInspectionRequest: (_req: any, res: any) => res.status(200).json({ ok: true }),
  getPendingInspectionRequests: (_req: any, res: any) => res.status(200).json({ ok: true }),
  qcReceivedRequest: (_req: any, res: any) => res.status(200).json({ ok: true }),
  updateInspectionRequest: (_req: any, res: any) => res.status(200).json({ ok: true }),
}));
jest.mock("../controller/badge/badgeController", () => ({
  countOrderPending: (_req: any, res: any) => res.status(200).json({ ok: true }),
  countOrderPendingPlanning: (_req: any, res: any) => res.status(200).json({ ok: true }),
  countPlanDeliveryConfirm: (_req: any, res: any) => res.status(200).json({ ok: true }),
  countPlanningStop: (_req: any, res: any) => res.status(200).json({ ok: true }),
  countWaitingCheck: (_req: any, res: any) => res.status(200).json({ ok: true }),
  countScrapPending: (_req: any, res: any) => res.status(200).json({ ok: true }),
  countScrapRejected: (_req: any, res: any) => res.status(200).json({ ok: true }),
  countDeliveryRequest: (_req: any, res: any) => res.status(200).json({ ok: true }),
  countRequestPrepareGoods: (_req: any, res: any) => res.status(200).json({ ok: true }),
  countDebtDeduction: (_req: any, res: any) => res.status(200).json({ ok: true }),
  countCreditRequest: (_req: any, res: any) => res.status(200).json({ ok: true }),
}));

import scrapReportRoutes from "../routes/productionRouter/scrapReportRoutes";
import qualityControlRoutes from "../routes/productionRouter/qualityControlRoutes";
import badgeRoutes from "../routes/badgeRouter/badgeRoutes";

type MockUser = {
  userId: number;
  role: string;
  department: string;
  permissions: string[];
};

const getStack = (router: any) => router.stack ?? router._router?.stack ?? [];

const runRouteMiddlewares = (router: any, method: string, path: string, user: MockUser) => {
  const layer = getStack(router).find(
    (item: any) => item.route?.path === path && item.route?.methods?.[method.toLowerCase()],
  );
  if (!layer) {
    throw new Error(`Route not found: ${method.toUpperCase()} ${path}`);
  }

  let statusCode = 200;
  let body: any = null;
  let handlerCalled = false;

  const req: any = {
    method: method.toUpperCase(),
    path,
    user,
  };
  const res: any = {
    status(code: number) {
      statusCode = code;
      return this;
    },
    json(payload: any) {
      body = payload;
      return this;
    },
  };

  const handlers = layer.route.stack.map((s: any) => s.handle);
  let idx = 0;

  const next = (err?: any) => {
    if (err) throw err;
    const fn = handlers[idx++];
    if (!fn) return;
    if (idx === handlers.length) {
      handlerCalled = true;
    }
    fn(req, res, next);
  };

  next();

  return { statusCode, body, handlerCalled };
};

describe("scrapReportRoutes, qualityControlRoutes & badgeRoutes permissions", () => {
  const admin: MockUser = { userId: 1, role: "admin", department: "Operation", permissions: [] };
  const auditor: MockUser = { userId: 2, role: "auditor", department: "Operation", permissions: [] };
  const storekeeper: MockUser = {
    userId: 3,
    role: "user",
    department: "Delivery",
    permissions: ["storekeeper"],
  };
  const deliveryManager: MockUser = {
    userId: 4,
    role: "manager",
    department: "Delivery",
    permissions: [],
  };
  const deliveryNoPerm: MockUser = {
    userId: 5,
    role: "user",
    department: "Delivery",
    permissions: ["delivery"],
  };
  const qcUser: MockUser = { userId: 6, role: "user", department: "QC", permissions: ["QC"] };
  const prodManager: MockUser = {
    userId: 7,
    role: "manager",
    department: "Production",
    permissions: [],
  };
  const prodUser: MockUser = {
    userId: 8,
    role: "user",
    department: "Production",
    permissions: ["production"],
  };

  const readRoutes: Array<[string, string]> = [
    ["GET", "/"],
    ["GET", "/pallet"],
  ];

  const storekeeperWriteRoutes: Array<[string, string]> = [
    ["POST", "/"],
    ["PUT", "/"],
    ["DELETE", "/"],
    ["POST", "/export"],
    ["POST", "/pallet"],
    ["PUT", "/pallet"],
    ["DELETE", "/pallet"],
  ];

  const approvalRoutes: Array<[string, string]> = [
    ["PUT", "/review"],
    ["POST", "/pallet/reject"],
    ["POST", "/pallet/allocate"],
  ];

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("gỡ hoàn toàn 3 route phế liệu khỏi qualityControlRoutes", () => {
    const qcPaths = getStack(qualityControlRoutes)
      .map((item: any) => item.route?.path)
      .filter(Boolean);
    expect(qcPaths).not.toContain("/scrap-report");
    expect(qcPaths).not.toContain("/scrap-pallet/reject");
    expect(qcPaths).not.toContain("/scrap-pallet/allocate");
  });

  it("admin được qua toàn bộ; auditor chỉ được đọc (GET & badges) và bị chặn 403 READ_ONLY_ROLE khi ghi/duyệt", () => {
    for (const [method, path] of [...readRoutes, ...storekeeperWriteRoutes, ...approvalRoutes]) {
      expect(runRouteMiddlewares(scrapReportRoutes, method, path, admin).handlerCalled).toBe(true);
    }
    expect(runRouteMiddlewares(badgeRoutes, "GET", "/count-scrap-rejected", admin).handlerCalled).toBe(true);
    expect(runRouteMiddlewares(badgeRoutes, "GET", "/count-scrap-pending", admin).handlerCalled).toBe(true);

    for (const [method, path] of readRoutes) {
      expect(runRouteMiddlewares(scrapReportRoutes, method, path, auditor).handlerCalled).toBe(true);
    }
    expect(runRouteMiddlewares(badgeRoutes, "GET", "/count-scrap-rejected", auditor).handlerCalled).toBe(true);
    expect(runRouteMiddlewares(badgeRoutes, "GET", "/count-scrap-pending", auditor).handlerCalled).toBe(true);

    for (const [method, path] of [...storekeeperWriteRoutes, ...approvalRoutes]) {
      const res = runRouteMiddlewares(scrapReportRoutes, method, path, auditor);
      expect(res.handlerCalled).toBe(false);
      expect(res.statusCode).toBe(403);
      expect(res.body?.errorCode).toBe("READ_ONLY_ROLE");
    }
  });

  it("Thủ kho (Delivery+storekeeper) và Delivery manager: đọc/nhập/sửa/xóa/export được, nhưng bị chặn duyệt và badge pending", () => {
    for (const user of [storekeeper, deliveryManager]) {
      for (const [method, path] of [...readRoutes, ...storekeeperWriteRoutes]) {
        expect(runRouteMiddlewares(scrapReportRoutes, method, path, user).handlerCalled).toBe(true);
      }
      expect(runRouteMiddlewares(badgeRoutes, "GET", "/count-scrap-rejected", user).handlerCalled).toBe(true);

      for (const [method, path] of approvalRoutes) {
        const res = runRouteMiddlewares(scrapReportRoutes, method, path, user);
        expect(res.handlerCalled).toBe(false);
        expect(res.statusCode).toBe(403);
      }
      const pendingBadge = runRouteMiddlewares(badgeRoutes, "GET", "/count-scrap-pending", user);
      expect(pendingBadge.handlerCalled).toBe(false);
      expect(pendingBadge.statusCode).toBe(403);
    }
  });

  it("Quản lý Sản xuất (Production manager): đọc/duyệt/từ chối/phân bổ và badge pending được, bị chặn nhập/sửa/xóa/export và badge rejected", () => {
    for (const [method, path] of [...readRoutes, ...approvalRoutes]) {
      expect(runRouteMiddlewares(scrapReportRoutes, method, path, prodManager).handlerCalled).toBe(true);
    }
    expect(runRouteMiddlewares(badgeRoutes, "GET", "/count-scrap-pending", prodManager).handlerCalled).toBe(true);

    for (const [method, path] of storekeeperWriteRoutes) {
      const res = runRouteMiddlewares(scrapReportRoutes, method, path, prodManager);
      expect(res.handlerCalled).toBe(false);
      expect(res.statusCode).toBe(403);
    }
    const rejectedBadge = runRouteMiddlewares(badgeRoutes, "GET", "/count-scrap-rejected", prodManager);
    expect(rejectedBadge.handlerCalled).toBe(false);
    expect(rejectedBadge.statusCode).toBe(403);
  });

  it("QC, Production user thường và Delivery không có storekeeper bị chặn 403 toàn bộ", () => {
    for (const user of [qcUser, prodUser, deliveryNoPerm]) {
      for (const [method, path] of [...readRoutes, ...storekeeperWriteRoutes, ...approvalRoutes]) {
        const res = runRouteMiddlewares(scrapReportRoutes, method, path, user);
        expect(res.handlerCalled).toBe(false);
        expect(res.statusCode).toBe(403);
      }
      expect(runRouteMiddlewares(badgeRoutes, "GET", "/count-scrap-rejected", user).statusCode).toBe(403);
      expect(runRouteMiddlewares(badgeRoutes, "GET", "/count-scrap-pending", user).statusCode).toBe(403);
    }
  });
});
