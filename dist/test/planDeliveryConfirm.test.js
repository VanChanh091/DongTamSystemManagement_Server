"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
const globals_1 = require("@jest/globals");
const order_1 = require("../models/order/order");
const orderDeliveryConfirmation_1 = require("../models/order/orderDeliveryConfirmation");
const meiliService_1 = require("../service/system/meiliService");
const cacheManager_1 = require("../utils/helper/cache/cacheManager");
const notificationRepository_1 = require("../repository/notificationRepository");
const deliveryLeadTimeHelper_1 = require("../utils/helper/modelHelper/order/deliveryLeadTimeHelper");
const transactionHelper_1 = require("../utils/helper/transactionHelper");
const requestType_1 = require("../service/notification/requestType");
const planDeliveryConfirmService_1 = require("../service/planning/planDeliveryConfirmService");
const planningRoutes_1 = __importStar(require("../routes/productionRouter/planningRoutes"));
globals_1.jest.mock("../middlewares/authMiddleware", () => ({
    __esModule: true,
    default: (_req, _res, next) => next(),
}));
globals_1.jest.mock("../controller/user/planning/planningPaperController", () => ({
    exportExcelPlanningPaper: globals_1.jest.fn(),
    getPlanningPapers: globals_1.jest.fn(),
    notifyUpdatePlanning: globals_1.jest.fn(),
    updateIndex_TimeRunning: globals_1.jest.fn(),
    handleUpdatePlanningPapers: globals_1.jest.fn(),
}));
globals_1.jest.mock("../controller/user/planning/planningBoxController", () => ({
    getPlanningBoxes: globals_1.jest.fn(),
    updateIndex_TimeRunningBox: globals_1.jest.fn(),
    updatePlanningBoxes: globals_1.jest.fn(),
}));
globals_1.jest.mock("../controller/user/planning/planningStatusController", () => ({
    getOrderAccept: globals_1.jest.fn(),
    getPlanningStop: globals_1.jest.fn(),
    planningOrder: globals_1.jest.fn(),
    cancelOrContinuePlannning: globals_1.jest.fn(),
    backOrderToReject: globals_1.jest.fn(),
}));
globals_1.jest.mock("../controller/user/planning/paperRequirementController", () => ({
    calculateSummaryByGhepKho: globals_1.jest.fn(),
    getPaperRequirements: globals_1.jest.fn(),
}));
globals_1.jest.mock("../controller/user/planning/planDeliveryConfirmController", () => ({
    getOrdersWaitingPlanConfirm: globals_1.jest.fn(),
    handlePlanDeliveryConfirmation: globals_1.jest.fn(),
}));
globals_1.jest.mock("../assets/configs/connect/redis.connect", () => ({
    __esModule: true,
    default: {},
    safeRedis: { get: globals_1.jest.fn(), set: globals_1.jest.fn(), del: globals_1.jest.fn() },
}));
globals_1.jest.mock("../assets/configs/connect/meilisearch.connect", () => ({
    meiliClient: { index: globals_1.jest.fn() },
}));
globals_1.jest.mock("../utils/helper/transactionHelper", () => ({
    runInTransaction: globals_1.jest.fn(async (cb) => cb({ LOCK: { UPDATE: "UPDATE" } })),
}));
globals_1.jest.mock("../utils/helper/cache/cacheManager", () => ({
    CacheManager: { check: globals_1.jest.fn(), clear: globals_1.jest.fn(async () => undefined) },
}));
globals_1.jest.mock("../service/system/meiliService", () => ({
    meiliService: { syncOrUpdateMeiliData: globals_1.jest.fn(async () => undefined) },
}));
globals_1.jest.mock("../repository/notificationRepository", () => ({
    notificationRepository: {
        createNotification: globals_1.jest.fn(),
        createUserNotification: globals_1.jest.fn(async () => undefined),
    },
}));
globals_1.jest.mock("../utils/helper/modelHelper/order/deliveryLeadTimeHelper", () => ({
    getLatestDeliveryConfirmationsMap: globals_1.jest.fn(),
}));
globals_1.jest.mock("../models/order/order", () => ({
    Order: {
        findAll: globals_1.jest.fn(),
        findOne: globals_1.jest.fn(),
        count: globals_1.jest.fn(),
    },
}));
globals_1.jest.mock("../models/order/orderDeliveryConfirmation", () => ({
    OrderDeliveryConfirmation: {
        findOne: globals_1.jest.fn(),
        create: globals_1.jest.fn(),
    },
}));
globals_1.jest.mock("../models/order/box", () => ({ Box: {} }));
globals_1.jest.mock("../models/user/user", () => ({ User: {} }));
globals_1.jest.mock("../models/product/product", () => ({ Product: {} }));
globals_1.jest.mock("../models/customer/customer", () => ({ Customer: {} }));
globals_1.jest.mock("../models/order/orderImage", () => ({ OrderImage: {} }));
const mockOrder = (overrides = {}) => {
    const state = {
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
        set: globals_1.jest.fn((patch) => {
            Object.assign(state, patch);
        }),
        save: globals_1.jest.fn(async () => state),
        toJSON: () => ({ ...state }),
        getCurrentState: () => state,
    };
};
const mockConfirmation = (overrides = {}) => {
    const state = {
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
        update: globals_1.jest.fn(async (patch) => {
            Object.assign(state, patch);
            return state;
        }),
        toJSON: () => ({ ...state }),
        getCurrentState: () => state,
    };
};
const makeReq = (overrides = {}) => {
    const emit = globals_1.jest.fn();
    const to = globals_1.jest.fn(() => ({ emit }));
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
        },
        to,
        emit,
    };
};
const runMiddleware = (req) => {
    const res = {
        statusCode: 200,
        body: null,
        status: globals_1.jest.fn((code) => {
            res.statusCode = code;
            return res;
        }),
        json: globals_1.jest.fn((payload) => {
            res.body = payload;
            return res;
        }),
    };
    const next = globals_1.jest.fn();
    (0, planningRoutes_1.authorizePlanConfirmAccess)(req, res, next);
    return { res, next };
};
const asMock = (fn) => fn;
(0, globals_1.describe)("planDeliveryConfirmService - Happy Path, Exceptions & Boundary", () => {
    (0, globals_1.beforeEach)(() => {
        globals_1.jest.clearAllMocks();
        asMock(transactionHelper_1.runInTransaction).mockImplementation(async (cb) => cb({ LOCK: { UPDATE: "UPDATE" } }));
        asMock(notificationRepository_1.notificationRepository.createNotification).mockResolvedValue({
            notificationId: 99,
            title: "notif",
        });
        asMock(orderDeliveryConfirmation_1.OrderDeliveryConfirmation.create).mockResolvedValue({});
    });
    (0, globals_1.it)("HP-04 & HP-05: confirm chuyển đơn sang pending, cập nhật confirmation, gửi noti & không emit REJECTED_ORDER", async () => {
        const order = mockOrder({ rejectReason: "cũ" });
        const conf = mockConfirmation();
        asMock(order_1.Order.findOne).mockResolvedValue(order);
        asMock(orderDeliveryConfirmation_1.OrderDeliveryConfirmation.findOne).mockResolvedValue(conf);
        const { req, to, emit } = makeReq();
        const result = await planDeliveryConfirmService_1.planDeliveryConfirmService.handlePlanDeliveryConfirmation({
            req,
            orderId: "DH001/12/26/D001",
            action: "confirm",
        });
        (0, globals_1.expect)(result.message).toContain("chờ duyệt");
        (0, globals_1.expect)(order.getCurrentState().status).toBe("pending");
        (0, globals_1.expect)(order.getCurrentState().rejectReason).toBeNull();
        (0, globals_1.expect)(order.save).toHaveBeenCalledTimes(1);
        (0, globals_1.expect)(conf.getCurrentState().status).toBe("confirmed");
        (0, globals_1.expect)(conf.getCurrentState().handledBy).toBe("Planner B");
        (0, globals_1.expect)(conf.getCurrentState().handledAt).toBeInstanceOf(Date);
        (0, globals_1.expect)(conf.getCurrentState().rejectReason).toBeNull();
        (0, globals_1.expect)(notificationRepository_1.notificationRepository.createNotification).toHaveBeenCalledWith(globals_1.expect.objectContaining({
            type: requestType_1.RequestType.ORDER_DELIVERY_CONFIRM_APPROVED,
            status: "approved",
            payload: globals_1.expect.objectContaining({
                orderId: "DH001/12/26/D001",
                action: requestType_1.RequestAction.RESPONSE,
                reason: undefined,
            }),
        }));
        (0, globals_1.expect)(notificationRepository_1.notificationRepository.createUserNotification).toHaveBeenCalledWith(globals_1.expect.objectContaining({
            notificationId: 99,
            receiverId: 42,
            receiverDept: "Sale",
        }));
        (0, globals_1.expect)(meiliService_1.meiliService.syncOrUpdateMeiliData).toHaveBeenCalledWith(globals_1.expect.objectContaining({
            data: { orderSortValue: 261200010001, status: "pending" },
            isUpdate: true,
        }));
        (0, globals_1.expect)(cacheManager_1.CacheManager.clear).toHaveBeenCalledWith("orderPendingReject", "all");
        (0, globals_1.expect)(cacheManager_1.CacheManager.clear).toHaveBeenCalledWith("orderPendingReject", "userId:42");
        (0, globals_1.expect)(to).toHaveBeenCalledWith("user-42");
        (0, globals_1.expect)(emit).toHaveBeenCalledWith("new-notification", globals_1.expect.any(Object));
        (0, globals_1.expect)(to).not.toHaveBeenCalledWith("reject-order-42");
        (0, globals_1.expect)(emit).not.toHaveBeenCalledWith("updateBadgeCount", globals_1.expect.anything());
    });
    (0, globals_1.it)("HP-07 & HP-08: reject trim lý do, chuyển đơn sang reject, cập nhật confirmation & emit REJECTED_ORDER badge", async () => {
        const order = mockOrder();
        const conf = mockConfirmation();
        asMock(order_1.Order.findOne).mockResolvedValue(order);
        asMock(orderDeliveryConfirmation_1.OrderDeliveryConfirmation.findOne).mockResolvedValue(conf);
        asMock(order_1.Order.count).mockResolvedValue(5);
        const { req, to, emit } = makeReq();
        const result = await planDeliveryConfirmService_1.planDeliveryConfirmService.handlePlanDeliveryConfirmation({
            req,
            orderId: "DH001/12/26/D001",
            action: "reject",
            rejectReason: "  Lịch máy sóng kín, sớm nhất giao 28/12  ",
        });
        (0, globals_1.expect)(result.message).toContain("từ chối");
        (0, globals_1.expect)(order.getCurrentState().status).toBe("reject");
        (0, globals_1.expect)(order.getCurrentState().rejectReason).toBe("Lịch máy sóng kín, sớm nhất giao 28/12");
        (0, globals_1.expect)(conf.getCurrentState().status).toBe("rejected");
        (0, globals_1.expect)(conf.getCurrentState().rejectReason).toBe("Lịch máy sóng kín, sớm nhất giao 28/12");
        (0, globals_1.expect)(conf.getCurrentState().handledBy).toBe("Planner B");
        (0, globals_1.expect)(notificationRepository_1.notificationRepository.createNotification).toHaveBeenCalledWith(globals_1.expect.objectContaining({
            type: requestType_1.RequestType.ORDER_DELIVERY_CONFIRM_REJECTED,
            status: "rejected",
            payload: globals_1.expect.objectContaining({
                orderId: "DH001/12/26/D001",
                reason: "Lịch máy sóng kín, sớm nhất giao 28/12",
                action: requestType_1.RequestAction.RESPONSE,
            }),
        }));
        (0, globals_1.expect)(order_1.Order.count).toHaveBeenCalledWith({
            where: { status: "reject", userId: 42 },
            transaction: globals_1.expect.anything(),
        });
        (0, globals_1.expect)(to).toHaveBeenCalledWith("user-42");
        (0, globals_1.expect)(to).toHaveBeenCalledWith("reject-order-42");
        (0, globals_1.expect)(emit).toHaveBeenCalledWith("updateBadgeCount", {
            type: "REJECTED_ORDER",
            count: 5,
        });
        (0, globals_1.expect)(meiliService_1.meiliService.syncOrUpdateMeiliData).toHaveBeenCalledWith(globals_1.expect.objectContaining({
            data: { orderSortValue: 261200010001, status: "reject" },
            isUpdate: true,
        }));
        (0, globals_1.expect)(cacheManager_1.CacheManager.clear).toHaveBeenCalledWith("orderPendingReject", "all");
        (0, globals_1.expect)(cacheManager_1.CacheManager.clear).toHaveBeenCalledWith("orderPendingReject", "userId:42");
    });
    (0, globals_1.it)("EX-03: thiếu orderId -> 400 ORDER_ID_REQUIRED", async () => {
        const { req } = makeReq();
        await (0, globals_1.expect)(planDeliveryConfirmService_1.planDeliveryConfirmService.handlePlanDeliveryConfirmation({
            req,
            orderId: "",
            action: "confirm",
        })).rejects.toMatchObject({ statusCode: 400, errorCode: "ORDER_ID_REQUIRED" });
    });
    globals_1.it.each(["", "approve", "CONFIRM", null])("EX-04: action không hợp lệ (%p) -> 400 INVALID_ACTION", async (badAction) => {
        const { req } = makeReq();
        await (0, globals_1.expect)(planDeliveryConfirmService_1.planDeliveryConfirmService.handlePlanDeliveryConfirmation({
            req,
            orderId: "DH001/12/26/D001",
            action: badAction,
        })).rejects.toMatchObject({ statusCode: 400, errorCode: "INVALID_ACTION" });
    });
    (0, globals_1.it)("EX-05: reject thiếu lý do / toàn khoảng trắng -> 400 REASON_REQUIRED", async () => {
        const { req } = makeReq();
        await (0, globals_1.expect)(planDeliveryConfirmService_1.planDeliveryConfirmService.handlePlanDeliveryConfirmation({
            req,
            orderId: "DH001/12/26/D001",
            action: "reject",
            rejectReason: "   \n\t  ",
        })).rejects.toMatchObject({ statusCode: 400, errorCode: "REASON_REQUIRED" });
    });
    (0, globals_1.it)("EX-06: không tìm thấy đơn -> 404 ORDER_NOT_FOUND", async () => {
        asMock(order_1.Order.findOne).mockResolvedValue(null);
        const { req } = makeReq();
        await (0, globals_1.expect)(planDeliveryConfirmService_1.planDeliveryConfirmService.handlePlanDeliveryConfirmation({
            req,
            orderId: "MISSING",
            action: "confirm",
        })).rejects.toMatchObject({ statusCode: 404, errorCode: "ORDER_NOT_FOUND" });
    });
    globals_1.it.each(["pending", "accept", "reject", "planning", "completed"])("EX-07: đơn trạng thái %s -> 400 ORDER_NOT_WAITING_PLAN_CONFIRM", async (status) => {
        asMock(order_1.Order.findOne).mockResolvedValue(mockOrder({ status }));
        const { req } = makeReq();
        await (0, globals_1.expect)(planDeliveryConfirmService_1.planDeliveryConfirmService.handlePlanDeliveryConfirmation({
            req,
            orderId: "DH001/12/26/D001",
            action: "confirm",
        })).rejects.toMatchObject({
            statusCode: 400,
            errorCode: "ORDER_NOT_WAITING_PLAN_CONFIRM",
        });
        (0, globals_1.expect)(notificationRepository_1.notificationRepository.createNotification).not.toHaveBeenCalled();
        (0, globals_1.expect)(orderDeliveryConfirmation_1.OrderDeliveryConfirmation.create).not.toHaveBeenCalled();
    });
    (0, globals_1.it)("EX-08: race condition 2 request song song -> chỉ 1 thành công, 1 nhận ORDER_NOT_WAITING_PLAN_CONFIRM", async () => {
        // Serialize transaction execution to simulate SELECT ... FOR UPDATE lock
        let chain = Promise.resolve();
        asMock(transactionHelper_1.runInTransaction).mockImplementation((cb) => {
            const next = chain.then(() => cb({ LOCK: { UPDATE: "UPDATE" } }));
            chain = next.catch(() => undefined);
            return next;
        });
        const sharedState = {
            orderId: "DH001/12/26/D001",
            userId: 42,
            status: "waiting_plan_confirm",
            rejectReason: null,
            orderSortValue: 1,
            dateRequestShipping: new Date(),
            User: { department: "Sale" },
        };
        const makeSharedOrder = () => ({
            ...sharedState,
            get status() {
                return sharedState.status;
            },
            set: (patch) => Object.assign(sharedState, patch),
            save: async () => sharedState,
        });
        asMock(order_1.Order.findOne).mockImplementation(async () => makeSharedOrder());
        asMock(orderDeliveryConfirmation_1.OrderDeliveryConfirmation.findOne).mockResolvedValue(mockConfirmation());
        const { req: req1 } = makeReq();
        const { req: req2 } = makeReq();
        const outcomes = await Promise.allSettled([
            planDeliveryConfirmService_1.planDeliveryConfirmService.handlePlanDeliveryConfirmation({
                req: req1,
                orderId: "DH001/12/26/D001",
                action: "confirm",
            }),
            planDeliveryConfirmService_1.planDeliveryConfirmService.handlePlanDeliveryConfirmation({
                req: req2,
                orderId: "DH001/12/26/D001",
                action: "reject",
                rejectReason: "Không kịp lịch",
            }),
        ]);
        const fulfilled = outcomes.filter((o) => o.status === "fulfilled");
        const rejected = outcomes.filter((o) => o.status === "rejected");
        (0, globals_1.expect)(fulfilled).toHaveLength(1);
        (0, globals_1.expect)(rejected).toHaveLength(1);
        (0, globals_1.expect)(rejected[0].reason).toMatchObject({
            statusCode: 400,
            errorCode: "ORDER_NOT_WAITING_PLAN_CONFIRM",
        });
        (0, globals_1.expect)(notificationRepository_1.notificationRepository.createNotification).toHaveBeenCalledTimes(1);
    });
    (0, globals_1.it)("EX-12: lỗi khi tạo notification -> không clear cache, không emit socket, trả 500", async () => {
        asMock(order_1.Order.findOne).mockResolvedValue(mockOrder());
        asMock(orderDeliveryConfirmation_1.OrderDeliveryConfirmation.findOne).mockResolvedValue(mockConfirmation());
        asMock(notificationRepository_1.notificationRepository.createNotification).mockRejectedValue(new Error("DB error"));
        const { req, emit } = makeReq();
        await (0, globals_1.expect)(planDeliveryConfirmService_1.planDeliveryConfirmService.handlePlanDeliveryConfirmation({
            req,
            orderId: "DH001/12/26/D001",
            action: "confirm",
        })).rejects.toMatchObject({ statusCode: 500 });
        (0, globals_1.expect)(cacheManager_1.CacheManager.clear).not.toHaveBeenCalled();
        (0, globals_1.expect)(emit).not.toHaveBeenCalled();
    });
    (0, globals_1.it)("BD-02: không có row pending -> tạo row OrderDeliveryConfirmation mới", async () => {
        asMock(order_1.Order.findOne).mockResolvedValue(mockOrder());
        asMock(orderDeliveryConfirmation_1.OrderDeliveryConfirmation.findOne).mockResolvedValue(mockConfirmation({ status: "confirmed", minRequiredDays: 4 }));
        const { req } = makeReq();
        await planDeliveryConfirmService_1.planDeliveryConfirmService.handlePlanDeliveryConfirmation({
            req,
            orderId: "DH001/12/26/D001",
            action: "confirm",
        });
        (0, globals_1.expect)(orderDeliveryConfirmation_1.OrderDeliveryConfirmation.create).toHaveBeenCalledWith(globals_1.expect.objectContaining({
            orderId: "DH001/12/26/D001",
            minRequiredDays: 4,
            status: "confirmed",
            handledBy: "Planner B",
            rejectReason: null,
        }), globals_1.expect.anything());
    });
    (0, globals_1.it)("BD-08: rejectReason tiếng Việt, nhiều dòng, ký tự đặc biệt lưu an toàn và đã trim", async () => {
        const order = mockOrder();
        const conf = mockConfirmation();
        asMock(order_1.Order.findOne).mockResolvedValue(order);
        asMock(orderDeliveryConfirmation_1.OrderDeliveryConfirmation.findOne).mockResolvedValue(conf);
        asMock(order_1.Order.count).mockResolvedValue(1);
        const { req } = makeReq();
        const raw = `  Máy kín lịch\n"'; -- <script>alert(1)</script> 😅 ${"a".repeat(300)}  `;
        await planDeliveryConfirmService_1.planDeliveryConfirmService.handlePlanDeliveryConfirmation({
            req,
            orderId: "DH001/12/26/D001",
            action: "reject",
            rejectReason: raw,
        });
        (0, globals_1.expect)(order.getCurrentState().rejectReason).toBe(raw.trim());
        (0, globals_1.expect)(conf.getCurrentState().rejectReason).toBe(raw.trim());
    });
    (0, globals_1.it)("BD-10: confirm kèm rejectReason rác -> bỏ qua lý do", async () => {
        const order = mockOrder();
        const conf = mockConfirmation();
        asMock(order_1.Order.findOne).mockResolvedValue(order);
        asMock(orderDeliveryConfirmation_1.OrderDeliveryConfirmation.findOne).mockResolvedValue(conf);
        const { req } = makeReq();
        await planDeliveryConfirmService_1.planDeliveryConfirmService.handlePlanDeliveryConfirmation({
            req,
            orderId: "DH001/12/26/D001",
            action: "confirm",
            rejectReason: "abc rác",
        });
        (0, globals_1.expect)(order.getCurrentState().rejectReason).toBeNull();
        (0, globals_1.expect)(conf.getCurrentState().rejectReason).toBeNull();
        (0, globals_1.expect)(notificationRepository_1.notificationRepository.createNotification).toHaveBeenCalledWith(globals_1.expect.objectContaining({
            payload: globals_1.expect.objectContaining({ reason: undefined }),
        }));
    });
    (0, globals_1.it)("BD-11: order.User = null -> receiverDept: null không throw", async () => {
        asMock(order_1.Order.findOne).mockResolvedValue(mockOrder({ User: null }));
        asMock(orderDeliveryConfirmation_1.OrderDeliveryConfirmation.findOne).mockResolvedValue(mockConfirmation());
        const { req } = makeReq();
        await planDeliveryConfirmService_1.planDeliveryConfirmService.handlePlanDeliveryConfirmation({
            req,
            orderId: "DH001/12/26/D001",
            action: "confirm",
        });
        (0, globals_1.expect)(notificationRepository_1.notificationRepository.createUserNotification).toHaveBeenCalledWith(globals_1.expect.objectContaining({ receiverDept: null }));
    });
    (0, globals_1.it)("BD-12: getOrdersWaitingPlanConfirm danh sách rỗng -> trả []", async () => {
        asMock(order_1.Order.findAll).mockResolvedValue([]);
        asMock(deliveryLeadTimeHelper_1.getLatestDeliveryConfirmationsMap).mockResolvedValue(new Map());
        const res = await planDeliveryConfirmService_1.planDeliveryConfirmService.getOrdersWaitingPlanConfirm();
        (0, globals_1.expect)(res.data).toEqual([]);
    });
});
(0, globals_1.describe)("authorizePlanConfirmAccess & Route Contract (PM-01..07, EX-13)", () => {
    (0, globals_1.it)("PM-01: admin được GET và PUT", () => {
        for (const method of ["GET", "PUT"]) {
            const { next, res } = runMiddleware({
                method,
                user: { role: "admin", department: "Admin", permissions: [] },
            });
            (0, globals_1.expect)(next).toHaveBeenCalledTimes(1);
            (0, globals_1.expect)(res.status).not.toHaveBeenCalled();
        }
    });
    (0, globals_1.it)("PM-02: Operation + plan (role user) được GET và PUT", () => {
        for (const method of ["GET", "PUT"]) {
            const { next } = runMiddleware({
                method,
                user: { role: "user", department: "Operation", permissions: ["plan"] },
            });
            (0, globals_1.expect)(next).toHaveBeenCalledTimes(1);
        }
    });
    (0, globals_1.it)("PM-03: auditor được GET, bị 403 READ_ONLY_ROLE khi PUT", () => {
        const getRes = runMiddleware({
            method: "GET",
            user: { role: "auditor", department: "Audit", permissions: [] },
        });
        (0, globals_1.expect)(getRes.next).toHaveBeenCalledTimes(1);
        const putRes = runMiddleware({
            method: "PUT",
            user: { role: "auditor", department: "Audit", permissions: [] },
        });
        (0, globals_1.expect)(putRes.next).not.toHaveBeenCalled();
        (0, globals_1.expect)(putRes.res.statusCode).toBe(403);
        (0, globals_1.expect)(putRes.res.body.errorCode).toBe("READ_ONLY_ROLE");
    });
    (0, globals_1.it)("PM-04: Operation manager thiếu permission plan -> bị 403 ACCESS_DENIED (đã đồng bộ FE)", () => {
        for (const method of ["GET", "PUT"]) {
            const { next, res } = runMiddleware({
                method,
                user: { role: "manager", department: "Operation", permissions: [] },
            });
            (0, globals_1.expect)(next).not.toHaveBeenCalled();
            (0, globals_1.expect)(res.statusCode).toBe(403);
            (0, globals_1.expect)(res.body.errorCode).toBe("ACCESS_DENIED");
        }
    });
    (0, globals_1.it)("PM-05: Operation user thiếu permission plan -> bị 403 ACCESS_DENIED", () => {
        const { next, res } = runMiddleware({
            method: "GET",
            user: { role: "user", department: "Operation", permissions: [] },
        });
        (0, globals_1.expect)(next).not.toHaveBeenCalled();
        (0, globals_1.expect)(res.statusCode).toBe(403);
        (0, globals_1.expect)(res.body.errorCode).toBe("ACCESS_DENIED");
    });
    globals_1.it.each(["Sale", "QC", "Delivery", "Accountant"])("PM-06: phòng ban %s -> 403 DEPARTMENT_RESTRICTED", (department) => {
        const { next, res } = runMiddleware({
            method: "PUT",
            user: { role: "user", department, permissions: ["plan"] },
        });
        (0, globals_1.expect)(next).not.toHaveBeenCalled();
        (0, globals_1.expect)(res.statusCode).toBe(403);
        (0, globals_1.expect)(res.body.errorCode).toBe("DEPARTMENT_RESTRICTED");
    });
    (0, globals_1.it)("PM-07: không có req.user -> 401", () => {
        const { next, res } = runMiddleware({ method: "GET", user: undefined });
        (0, globals_1.expect)(next).not.toHaveBeenCalled();
        (0, globals_1.expect)(res.statusCode).toBe(401);
    });
    (0, globals_1.it)("EX-13: route /delivery-confirmations không định nghĩa dynamic param", () => {
        const routePaths = planningRoutes_1.default.stack
            .filter((layer) => layer.route)
            .map((layer) => layer.route.path);
        (0, globals_1.expect)(routePaths).toContain("/delivery-confirmations");
        (0, globals_1.expect)(routePaths.some((p) => p.includes("/delivery-confirmations/:"))).toBe(false);
    });
});
//# sourceMappingURL=planDeliveryConfirm.test.js.map