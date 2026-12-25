import { jest, describe, it, expect, beforeEach } from "@jest/globals";
import { Order } from "../models/order/order";
import { OrderDeliveryConfirmation } from "../models/order/orderDeliveryConfirmation";
import { meiliService } from "../service/system/meiliService";
import { CacheManager } from "../utils/helper/cache/cacheManager";
import { notificationRepository } from "../repository/notificationRepository";
import { getLatestDeliveryConfirmationsMap } from "../utils/helper/modelHelper/order/deliveryLeadTimeHelper";
import { runInTransaction } from "../utils/helper/transactionHelper";
import { RequestType, RequestAction } from "../service/notification/requestType";
import { planDeliveryConfirmService } from "../service/planning/planDeliveryConfirmService";
import planningRoutes, {
  authorizePlanConfirmAccess,
} from "../routes/productionRouter/planningRoutes";

jest.mock("../middlewares/authMiddleware", () => ({
  __esModule: true,
  default: (_req: any, _res: any, next: any) => next(),
}));
jest.mock("../controller/user/planning/planningPaperController", () => ({
  exportExcelPlanningPaper: jest.fn(),
  getPlanningPapers: jest.fn(),
  notifyUpdatePlanning: jest.fn(),
  updateIndex_TimeRunning: jest.fn(),
  handleUpdatePlanningPapers: jest.fn(),
}));
jest.mock("../controller/user/planning/planningBoxController", () => ({
  getPlanningBoxes: jest.fn(),
  updateIndex_TimeRunningBox: jest.fn(),
  updatePlanningBoxes: jest.fn(),
}));
jest.mock("../controller/user/planning/planningStatusController", () => ({
  getOrderAccept: jest.fn(),
  getPlanningStop: jest.fn(),
  planningOrder: jest.fn(),
  cancelOrContinuePlannning: jest.fn(),
  backOrderToReject: jest.fn(),
}));
jest.mock("../controller/user/planning/paperRequirementController", () => ({
  calculateSummaryByGhepKho: jest.fn(),
  getPaperRequirements: jest.fn(),
}));
jest.mock("../controller/user/planning/planDeliveryConfirmController", () => ({
  getOrdersWaitingPlanConfirm: jest.fn(),
  handlePlanDeliveryConfirmation: jest.fn(),
}));
jest.mock("../assets/configs/connect/redis.connect", () => ({
  __esModule: true,
  default: {},
  safeRedis: { get: jest.fn(), set: jest.fn(), del: jest.fn() },
}));
jest.mock("../assets/configs/connect/meilisearch.connect", () => ({
  meiliClient: { index: jest.fn() },
}));
jest.mock("../utils/helper/transactionHelper", () => ({
  runInTransaction: jest.fn(async (cb: any) => cb({ LOCK: { UPDATE: "UPDATE" } })),
}));
jest.mock("../utils/helper/cache/cacheManager", () => ({
  CacheManager: { check: jest.fn(), clear: jest.fn(async () => undefined) },
}));
jest.mock("../service/system/meiliService", () => ({
  meiliService: { syncOrUpdateMeiliData: jest.fn(async () => undefined) },
}));
jest.mock("../repository/notificationRepository", () => ({
  notificationRepository: {
    createNotification: jest.fn(),
    createUserNotification: jest.fn(async () => undefined),
  },
}));
jest.mock("../utils/helper/modelHelper/order/deliveryLeadTimeHelper", () => ({
  getLatestDeliveryConfirmationsMap: jest.fn(),
}));

jest.mock("../models/order/order", () => ({
  Order: {
    findAll: jest.fn(),
    findOne: jest.fn(),
    count: jest.fn(),
  },
}));
jest.mock("../models/order/orderDeliveryConfirmation", () => ({
  OrderDeliveryConfirmation: {
    findOne: jest.fn(),
    create: jest.fn(),
  },
}));
jest.mock("../models/order/box", () => ({ Box: {} }));
jest.mock("../models/user/user", () => ({ User: {} }));
jest.mock("../models/product/product", () => ({ Product: {} }));
jest.mock("../models/customer/customer", () => ({ Customer: {} }));
jest.mock("../models/order/orderImage", () => ({ OrderImage: {} }));

const mockOrder = (overrides: Record<string, any> = {}) => {
  const state: Record<string, any> = {
    orderId: "DH001/12/26/D001",
    userId: 42,
    status: "waiting_plan_confirm",
    rejectReason: null,
    orderSortValue: 261200010001,
    dateRequestShipping: new Date("2026-12-26T08:00:00.000Z"),
    User: { userId: 42, fullName: "Sale A", department: "Sale" },
    ...overrides,
  };
  return {
    ...state,
    set: jest.fn((patch: Record<string, any>) => {
      Object.assign(state, patch);
    }),
    save: jest.fn(async () => state),
    toJSON: () => ({ ...state }),
    getCurrentState: () => state,
  };
};

const mockConfirmation = (overrides: Record<string, any> = {}) => {
  const state: Record<string, any> = {
    confirmationId: 10,
    orderId: "DH001/12/26/D001",
    minRequiredDays: 3,
    status: "pending",
    handledBy: null,
    handledAt: null,
    rejectReason: null,
    ...overrides,
  };
  return {
    ...state,
    update: jest.fn(async (patch: Record<string, any>) => {
      Object.assign(state, patch);
      return state;
    }),
    toJSON: () => ({ ...state }),
    getCurrentState: () => state,
  };
};

const makeReq = (overrides: Record<string, any> = {}) => {
  const emit = jest.fn<any>();
  const to = jest.fn<any>(() => ({ emit }));
  return {
    req: {
      user: {
        userId: 7,
        fullName: "Planner B",
        department: "Operation",
        role: "user",
        permissions: ["plan"],
      },
      io: { to },
      ...overrides,
    } as any,
    to,
    emit,
  };
};

const runMiddleware = (req: any) => {
  const res: any = {
    statusCode: 200,
    body: null,
    status: jest.fn((code: number) => {
      res.statusCode = code;
      return res;
    }),
    json: jest.fn((payload: any) => {
      res.body = payload;
      return res;
    }),
  };
  const next = jest.fn();
  authorizePlanConfirmAccess(req, res, next);
  return { res, next };
};

const asMock = (fn: unknown) => fn as jest.Mock<any>;

describe("planDeliveryConfirmService - Happy Path, Exceptions & Boundary", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    asMock(runInTransaction).mockImplementation(async (cb: any) =>
      cb({ LOCK: { UPDATE: "UPDATE" } }),
    );
    asMock(notificationRepository.createNotification).mockResolvedValue({
      notificationId: 99,
      title: "notif",
    });
    asMock(OrderDeliveryConfirmation.create).mockResolvedValue({});
  });

  it("HP-04 & HP-05: confirm chuyển đơn sang pending, cập nhật confirmation, gửi noti & không emit REJECTED_ORDER", async () => {
    const order = mockOrder({ rejectReason: "cũ" });
    const conf = mockConfirmation();
    asMock(Order.findOne).mockResolvedValue(order);
    asMock(OrderDeliveryConfirmation.findOne).mockResolvedValue(conf);
    const { req, to, emit } = makeReq();

    const result = await planDeliveryConfirmService.handlePlanDeliveryConfirmation({
      req,
      orderId: "DH001/12/26/D001",
      action: "confirm",
    });

    expect(result.message).toContain("chờ duyệt");
    expect(order.getCurrentState().status).toBe("pending");
    expect(order.getCurrentState().rejectReason).toBeNull();
    expect(order.save).toHaveBeenCalledTimes(1);

    expect(conf.getCurrentState().status).toBe("confirmed");
    expect(conf.getCurrentState().handledBy).toBe("Planner B");
    expect(conf.getCurrentState().handledAt).toBeInstanceOf(Date);
    expect(conf.getCurrentState().rejectReason).toBeNull();

    expect(notificationRepository.createNotification).toHaveBeenCalledWith(
      expect.objectContaining({
        type: RequestType.ORDER_DELIVERY_CONFIRM_APPROVED,
        status: "approved",
        payload: expect.objectContaining({
          orderId: "DH001/12/26/D001",
          action: RequestAction.RESPONSE,
          reason: undefined,
        }),
      }),
    );
    expect(notificationRepository.createUserNotification).toHaveBeenCalledWith(
      expect.objectContaining({
        notificationId: 99,
        receiverId: 42,
        receiverDept: "Sale",
      }),
    );
    expect(meiliService.syncOrUpdateMeiliData).toHaveBeenCalledWith(
      expect.objectContaining({
        data: { orderSortValue: 261200010001, status: "pending" },
        isUpdate: true,
      }),
    );
    expect(CacheManager.clear).toHaveBeenCalledWith("orderPendingReject", "all");
    expect(CacheManager.clear).toHaveBeenCalledWith("orderPendingReject", "userId:42");
    expect(to).toHaveBeenCalledWith("user-42");
    expect(emit).toHaveBeenCalledWith("new-notification", expect.any(Object));
    expect(to).not.toHaveBeenCalledWith("reject-order-42");
    expect(emit).not.toHaveBeenCalledWith("updateBadgeCount", expect.anything());
  });

  it("HP-07 & HP-08: reject trim lý do, chuyển đơn sang reject, cập nhật confirmation & emit REJECTED_ORDER badge", async () => {
    const order = mockOrder();
    const conf = mockConfirmation();
    asMock(Order.findOne).mockResolvedValue(order);
    asMock(OrderDeliveryConfirmation.findOne).mockResolvedValue(conf);
    asMock(Order.count).mockResolvedValue(5);
    const { req, to, emit } = makeReq();

    const result = await planDeliveryConfirmService.handlePlanDeliveryConfirmation({
      req,
      orderId: "DH001/12/26/D001",
      action: "reject",
      rejectReason: "  Lịch máy sóng kín, sớm nhất giao 28/12  ",
    });

    expect(result.message).toContain("từ chối");
    expect(order.getCurrentState().status).toBe("reject");
    expect(order.getCurrentState().rejectReason).toBe("Lịch máy sóng kín, sớm nhất giao 28/12");
    expect(conf.getCurrentState().status).toBe("rejected");
    expect(conf.getCurrentState().rejectReason).toBe("Lịch máy sóng kín, sớm nhất giao 28/12");
    expect(conf.getCurrentState().handledBy).toBe("Planner B");

    expect(notificationRepository.createNotification).toHaveBeenCalledWith(
      expect.objectContaining({
        type: RequestType.ORDER_DELIVERY_CONFIRM_REJECTED,
        status: "rejected",
        payload: expect.objectContaining({
          orderId: "DH001/12/26/D001",
          reason: "Lịch máy sóng kín, sớm nhất giao 28/12",
          action: RequestAction.RESPONSE,
        }),
      }),
    );
    expect(Order.count).toHaveBeenCalledWith({
      where: { status: "reject", userId: 42 },
      transaction: expect.anything(),
    });
    expect(to).toHaveBeenCalledWith("user-42");
    expect(to).toHaveBeenCalledWith("reject-order-42");
    expect(emit).toHaveBeenCalledWith("updateBadgeCount", {
      type: "REJECTED_ORDER",
      count: 5,
    });
    expect(meiliService.syncOrUpdateMeiliData).toHaveBeenCalledWith(
      expect.objectContaining({
        data: { orderSortValue: 261200010001, status: "reject" },
        isUpdate: true,
      }),
    );
    expect(CacheManager.clear).toHaveBeenCalledWith("orderPendingReject", "all");
    expect(CacheManager.clear).toHaveBeenCalledWith("orderPendingReject", "userId:42");
  });

  it("EX-03: thiếu orderId -> 400 ORDER_ID_REQUIRED", async () => {
    const { req } = makeReq();
    await expect(
      planDeliveryConfirmService.handlePlanDeliveryConfirmation({
        req,
        orderId: "",
        action: "confirm",
      }),
    ).rejects.toMatchObject({ statusCode: 400, errorCode: "ORDER_ID_REQUIRED" });
  });

  it.each(["", "approve", "CONFIRM", null as any])(
    "EX-04: action không hợp lệ (%p) -> 400 INVALID_ACTION",
    async (badAction) => {
      const { req } = makeReq();
      await expect(
        planDeliveryConfirmService.handlePlanDeliveryConfirmation({
          req,
          orderId: "DH001/12/26/D001",
          action: badAction,
        }),
      ).rejects.toMatchObject({ statusCode: 400, errorCode: "INVALID_ACTION" });
    },
  );

  it("EX-05: reject thiếu lý do / toàn khoảng trắng -> 400 REASON_REQUIRED", async () => {
    const { req } = makeReq();
    await expect(
      planDeliveryConfirmService.handlePlanDeliveryConfirmation({
        req,
        orderId: "DH001/12/26/D001",
        action: "reject",
        rejectReason: "   \n\t  ",
      }),
    ).rejects.toMatchObject({ statusCode: 400, errorCode: "REASON_REQUIRED" });
  });

  it("EX-06: không tìm thấy đơn -> 404 ORDER_NOT_FOUND", async () => {
    asMock(Order.findOne).mockResolvedValue(null);
    const { req } = makeReq();
    await expect(
      planDeliveryConfirmService.handlePlanDeliveryConfirmation({
        req,
        orderId: "MISSING",
        action: "confirm",
      }),
    ).rejects.toMatchObject({ statusCode: 404, errorCode: "ORDER_NOT_FOUND" });
  });

  it.each(["pending", "accept", "reject", "planning", "completed"])(
    "EX-07: đơn trạng thái %s -> 400 ORDER_NOT_WAITING_PLAN_CONFIRM",
    async (status) => {
      asMock(Order.findOne).mockResolvedValue(mockOrder({ status }));
      const { req } = makeReq();
      await expect(
        planDeliveryConfirmService.handlePlanDeliveryConfirmation({
          req,
          orderId: "DH001/12/26/D001",
          action: "confirm",
        }),
      ).rejects.toMatchObject({
        statusCode: 400,
        errorCode: "ORDER_NOT_WAITING_PLAN_CONFIRM",
      });
      expect(notificationRepository.createNotification).not.toHaveBeenCalled();
      expect(OrderDeliveryConfirmation.create).not.toHaveBeenCalled();
    },
  );

  it("EX-08: race condition 2 request song song -> chỉ 1 thành công, 1 nhận ORDER_NOT_WAITING_PLAN_CONFIRM", async () => {
    // Serialize transaction execution to simulate SELECT ... FOR UPDATE lock
    let chain = Promise.resolve();
    asMock(runInTransaction).mockImplementation((cb: any) => {
      const next = chain.then(() => cb({ LOCK: { UPDATE: "UPDATE" } }));
      chain = next.catch(() => undefined);
      return next;
    });

    const sharedState = {
      orderId: "DH001/12/26/D001",
      userId: 42,
      status: "waiting_plan_confirm",
      rejectReason: null as string | null,
      orderSortValue: 1,
      dateRequestShipping: new Date(),
      User: { department: "Sale" },
    };
    const makeSharedOrder = () => ({
      ...sharedState,
      get status() {
        return sharedState.status;
      },
      set: (patch: Record<string, any>) => Object.assign(sharedState, patch),
      save: async () => sharedState,
    });

    asMock(Order.findOne).mockImplementation(async () => makeSharedOrder());
    asMock(OrderDeliveryConfirmation.findOne).mockResolvedValue(mockConfirmation());

    const { req: req1 } = makeReq();
    const { req: req2 } = makeReq();

    const outcomes = await Promise.allSettled([
      planDeliveryConfirmService.handlePlanDeliveryConfirmation({
        req: req1,
        orderId: "DH001/12/26/D001",
        action: "confirm",
      }),
      planDeliveryConfirmService.handlePlanDeliveryConfirmation({
        req: req2,
        orderId: "DH001/12/26/D001",
        action: "reject",
        rejectReason: "Không kịp lịch",
      }),
    ]);

    const fulfilled = outcomes.filter((o) => o.status === "fulfilled");
    const rejected = outcomes.filter((o) => o.status === "rejected") as PromiseRejectedResult[];
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect(rejected[0].reason).toMatchObject({
      statusCode: 400,
      errorCode: "ORDER_NOT_WAITING_PLAN_CONFIRM",
    });
    expect(notificationRepository.createNotification).toHaveBeenCalledTimes(1);
  });

  it("EX-12: lỗi khi tạo notification -> không clear cache, không emit socket, trả 500", async () => {
    asMock(Order.findOne).mockResolvedValue(mockOrder());
    asMock(OrderDeliveryConfirmation.findOne).mockResolvedValue(mockConfirmation());
    asMock(notificationRepository.createNotification).mockRejectedValue(
      new Error("DB error"),
    );
    const { req, emit } = makeReq();

    await expect(
      planDeliveryConfirmService.handlePlanDeliveryConfirmation({
        req,
        orderId: "DH001/12/26/D001",
        action: "confirm",
      }),
    ).rejects.toMatchObject({ statusCode: 500 });

    expect(CacheManager.clear).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
  });

  it("BD-02: không có row pending -> tạo row OrderDeliveryConfirmation mới", async () => {
    asMock(Order.findOne).mockResolvedValue(mockOrder());
    asMock(OrderDeliveryConfirmation.findOne).mockResolvedValue(
      mockConfirmation({ status: "confirmed", minRequiredDays: 4 }),
    );
    const { req } = makeReq();

    await planDeliveryConfirmService.handlePlanDeliveryConfirmation({
      req,
      orderId: "DH001/12/26/D001",
      action: "confirm",
    });

    expect(OrderDeliveryConfirmation.create).toHaveBeenCalledWith(
      expect.objectContaining({
        orderId: "DH001/12/26/D001",
        minRequiredDays: 4,
        status: "confirmed",
        handledBy: "Planner B",
        rejectReason: null,
      }),
      expect.anything(),
    );
  });

  it("BD-08: rejectReason tiếng Việt, nhiều dòng, ký tự đặc biệt lưu an toàn và đã trim", async () => {
    const order = mockOrder();
    const conf = mockConfirmation();
    asMock(Order.findOne).mockResolvedValue(order);
    asMock(OrderDeliveryConfirmation.findOne).mockResolvedValue(conf);
    asMock(Order.count).mockResolvedValue(1);
    const { req } = makeReq();
    const raw = `  Máy kín lịch\n"'; -- <script>alert(1)</script> 😅 ${"a".repeat(300)}  `;

    await planDeliveryConfirmService.handlePlanDeliveryConfirmation({
      req,
      orderId: "DH001/12/26/D001",
      action: "reject",
      rejectReason: raw,
    });

    expect(order.getCurrentState().rejectReason).toBe(raw.trim());
    expect(conf.getCurrentState().rejectReason).toBe(raw.trim());
  });

  it("BD-10: confirm kèm rejectReason rác -> bỏ qua lý do", async () => {
    const order = mockOrder();
    const conf = mockConfirmation();
    asMock(Order.findOne).mockResolvedValue(order);
    asMock(OrderDeliveryConfirmation.findOne).mockResolvedValue(conf);
    const { req } = makeReq();

    await planDeliveryConfirmService.handlePlanDeliveryConfirmation({
      req,
      orderId: "DH001/12/26/D001",
      action: "confirm",
      rejectReason: "abc rác",
    });

    expect(order.getCurrentState().rejectReason).toBeNull();
    expect(conf.getCurrentState().rejectReason).toBeNull();
    expect(notificationRepository.createNotification).toHaveBeenCalledWith(
      expect.objectContaining({
        payload: expect.objectContaining({ reason: undefined }),
      }),
    );
  });

  it("BD-11: order.User = null -> receiverDept: null không throw", async () => {
    asMock(Order.findOne).mockResolvedValue(mockOrder({ User: null }));
    asMock(OrderDeliveryConfirmation.findOne).mockResolvedValue(mockConfirmation());
    const { req } = makeReq();

    await planDeliveryConfirmService.handlePlanDeliveryConfirmation({
      req,
      orderId: "DH001/12/26/D001",
      action: "confirm",
    });

    expect(notificationRepository.createUserNotification).toHaveBeenCalledWith(
      expect.objectContaining({ receiverDept: null }),
    );
  });

  it("BD-12: getOrdersWaitingPlanConfirm danh sách rỗng -> trả []", async () => {
    asMock(Order.findAll).mockResolvedValue([]);
    asMock(getLatestDeliveryConfirmationsMap).mockResolvedValue(new Map());

    const res = await planDeliveryConfirmService.getOrdersWaitingPlanConfirm();
    expect(res.data).toEqual([]);
  });
});

describe("authorizePlanConfirmAccess & Route Contract (PM-01..07, EX-13)", () => {
  it("PM-01: admin được GET và PUT", () => {
    for (const method of ["GET", "PUT"]) {
      const { next, res } = runMiddleware({
        method,
        user: { role: "admin", department: "Admin", permissions: [] },
      });
      expect(next).toHaveBeenCalledTimes(1);
      expect(res.status).not.toHaveBeenCalled();
    }
  });

  it("PM-02: Operation + plan (role user) được GET và PUT", () => {
    for (const method of ["GET", "PUT"]) {
      const { next } = runMiddleware({
        method,
        user: { role: "user", department: "Operation", permissions: ["plan"] },
      });
      expect(next).toHaveBeenCalledTimes(1);
    }
  });

  it("PM-03: auditor được GET, bị 403 READ_ONLY_ROLE khi PUT", () => {
    const getRes = runMiddleware({
      method: "GET",
      user: { role: "auditor", department: "Audit", permissions: [] },
    });
    expect(getRes.next).toHaveBeenCalledTimes(1);

    const putRes = runMiddleware({
      method: "PUT",
      user: { role: "auditor", department: "Audit", permissions: [] },
    });
    expect(putRes.next).not.toHaveBeenCalled();
    expect(putRes.res.statusCode).toBe(403);
    expect(putRes.res.body.errorCode).toBe("READ_ONLY_ROLE");
  });

  it("PM-04: Operation manager thiếu permission plan -> bị 403 ACCESS_DENIED (đã đồng bộ FE)", () => {
    for (const method of ["GET", "PUT"]) {
      const { next, res } = runMiddleware({
        method,
        user: { role: "manager", department: "Operation", permissions: [] },
      });
      expect(next).not.toHaveBeenCalled();
      expect(res.statusCode).toBe(403);
      expect(res.body.errorCode).toBe("ACCESS_DENIED");
    }
  });

  it("PM-05: Operation user thiếu permission plan -> bị 403 ACCESS_DENIED", () => {
    const { next, res } = runMiddleware({
      method: "GET",
      user: { role: "user", department: "Operation", permissions: [] },
    });
    expect(next).not.toHaveBeenCalled();
    expect(res.statusCode).toBe(403);
    expect(res.body.errorCode).toBe("ACCESS_DENIED");
  });

  it.each(["Sale", "QC", "Delivery", "Accountant"])(
    "PM-06: phòng ban %s -> 403 DEPARTMENT_RESTRICTED",
    (department) => {
      const { next, res } = runMiddleware({
        method: "PUT",
        user: { role: "user", department, permissions: ["plan"] },
      });
      expect(next).not.toHaveBeenCalled();
      expect(res.statusCode).toBe(403);
      expect(res.body.errorCode).toBe("DEPARTMENT_RESTRICTED");
    },
  );

  it("PM-07: không có req.user -> 401", () => {
    const { next, res } = runMiddleware({ method: "GET", user: undefined });
    expect(next).not.toHaveBeenCalled();
    expect(res.statusCode).toBe(401);
  });

  it("EX-13: route /delivery-confirmations không định nghĩa dynamic param", () => {
    const routePaths = planningRoutes.stack
      .filter((layer: any) => layer.route)
      .map((layer: any) => layer.route.path);
    expect(routePaths).toContain("/delivery-confirmations");
    expect(routePaths.some((p: string) => p.includes("/delivery-confirmations/:"))).toBe(false);
  });
});
