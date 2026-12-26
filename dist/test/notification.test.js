"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const user_1 = require("../models/user/user");
const planningPaper_1 = require("../models/planning/planningPaper");
const order_1 = require("../models/order/order");
const notification_1 = require("../models/notification/notification");
const userNotifications_1 = require("../models/notification/userNotifications");
const notificationRepository_1 = require("../repository/notificationRepository");
const cacheManager_1 = require("../utils/helper/cache/cacheManager");
const socket_1 = require("../utils/socket/socket");
const notificationService_1 = require("../service/notification/notificationService");
const orderService_notification_1 = require("../service/notification/orderService.notification");
const planningService_notification_1 = require("../service/notification/planningService.notification");
const requestType_1 = require("../service/notification/requestType");
const globals_1 = require("@jest/globals");
globals_1.jest.mock("../utils/helper/transactionHelper", () => ({
    runInTransaction: globals_1.jest.fn(async (cb) => cb({ LOCK: { UPDATE: "UPDATE" } })),
}));
globals_1.jest.mock("../utils/helper/cache/cacheManager", () => ({
    CacheManager: { clear: globals_1.jest.fn() },
}));
globals_1.jest.mock("../utils/socket/socket", () => ({
    getIO: globals_1.jest.fn(() => ({ to: globals_1.jest.fn(() => ({ emit: globals_1.jest.fn() })) })),
}));
globals_1.jest.mock("../models/user/user", () => ({ User: { findOne: globals_1.jest.fn(), findAll: globals_1.jest.fn() } }));
globals_1.jest.mock("../models/planning/planningPaper", () => ({
    PlanningPaper: { findByPk: globals_1.jest.fn(), findOne: globals_1.jest.fn() },
}));
globals_1.jest.mock("../models/order/order", () => ({ Order: { update: globals_1.jest.fn(), findByPk: globals_1.jest.fn() } }));
globals_1.jest.mock("../models/notification/notification", () => ({
    NotificationModel: { findOne: globals_1.jest.fn(), findByPk: globals_1.jest.fn(), create: globals_1.jest.fn() },
}));
globals_1.jest.mock("../models/notification/userNotifications", () => ({
    UserNotifications: {
        create: globals_1.jest.fn(),
        bulkCreate: globals_1.jest.fn(),
        update: globals_1.jest.fn(),
        findAll: globals_1.jest.fn(),
    },
}));
globals_1.jest.mock("../repository/notificationRepository", () => ({
    notificationRepository: {
        getMyNotifications: globals_1.jest.fn(),
        findByDepartment: globals_1.jest.fn(),
        createNotification: globals_1.jest.fn(async () => ({ notificationId: 10 })),
        createUserNotification: globals_1.jest.fn(async () => ({})),
    },
}));
(0, globals_1.describe)("requestType.normalizeDeliveryDate", () => {
    (0, globals_1.it)("chuẩn hóa ngày hợp lệ, lệch múi giờ UTC->VN và xử lý rỗng/không hợp lệ", () => {
        (0, globals_1.expect)((0, requestType_1.normalizeDeliveryDate)("2026-12-15")).toBe("2026-12-15");
        (0, globals_1.expect)((0, requestType_1.normalizeDeliveryDate)("2026-12-15T20:00:00Z")).toBe("2026-12-16");
        (0, globals_1.expect)((0, requestType_1.normalizeDeliveryDate)("")).toBeNull();
        (0, globals_1.expect)((0, requestType_1.normalizeDeliveryDate)("   ")).toBeNull();
        (0, globals_1.expect)((0, requestType_1.normalizeDeliveryDate)(null)).toBeNull();
        (0, globals_1.expect)(() => (0, requestType_1.normalizeDeliveryDate)("invalid-date")).toThrow(RangeError);
    });
});
(0, globals_1.describe)("notificationService", () => {
    (0, globals_1.beforeEach)(() => {
        globals_1.jest.clearAllMocks();
    });
    (0, globals_1.it)("getMyNofitications làm phẳng object notification và bắt lỗi 500", async () => {
        globals_1.jest
            .mocked(notificationRepository_1.notificationRepository.getMyNotifications)
            .mockResolvedValueOnce([
            { isRead: false, notification: { toJSON: () => ({ notificationId: 1, title: "Test" }) } },
        ]);
        const res = await notificationService_1.notificationService.getMyNofitications({ user: { userId: 5 } });
        (0, globals_1.expect)(res.data[0]).toEqual({ notificationId: 1, title: "Test", isRead: false });
        globals_1.jest
            .mocked(notificationRepository_1.notificationRepository.getMyNotifications)
            .mockRejectedValueOnce(new Error("DB error"));
        await (0, globals_1.expect)(notificationService_1.notificationService.getMyNofitications({ user: { userId: 5 } })).rejects.toMatchObject({ statusCode: 500 });
    });
    (0, globals_1.it)("confirmRequestChanging xử lý 404, INSPECTION_REQUEST chỉ mark read, và ORDER_CHANGE_DATE cập nhật payload confirmed", async () => {
        globals_1.jest.mocked(notification_1.NotificationModel.findOne).mockResolvedValueOnce(null);
        await (0, globals_1.expect)(notificationService_1.notificationService.confirmRequestChanging({ notificationId: 1, userId: 2 })).rejects.toMatchObject({
            statusCode: 404,
            errorCode: "NOTIFICATION_NOT_FOUND",
        });
        const updateNotif = globals_1.jest.fn();
        globals_1.jest.mocked(notification_1.NotificationModel.findOne).mockResolvedValueOnce({
            notificationId: 2,
            type: requestType_1.RequestType.INSPECTION_REQUEST,
            payload: {},
            update: updateNotif,
        });
        await notificationService_1.notificationService.confirmRequestChanging({ notificationId: 2, userId: 3 });
        (0, globals_1.expect)(updateNotif).not.toHaveBeenCalled();
        (0, globals_1.expect)(userNotifications_1.UserNotifications.update).toHaveBeenCalledWith({ isRead: true }, { where: { notificationId: 2, receiverId: 3 }, transaction: globals_1.expect.anything() });
        globals_1.jest.mocked(notification_1.NotificationModel.findOne).mockResolvedValueOnce({
            notificationId: 3,
            type: requestType_1.RequestType.ORDER_CHANGE_DATE,
            payload: { orderId: "DH1" },
            update: updateNotif,
        });
        await notificationService_1.notificationService.confirmRequestChanging({ notificationId: 3, userId: 3 });
        (0, globals_1.expect)(updateNotif).toHaveBeenCalledWith({
            payload: globals_1.expect.objectContaining({
                status: "confirmed",
                requestType: requestType_1.RequestType.ORDER_CONFIRM,
            }),
        }, globals_1.expect.anything());
    });
    (0, globals_1.it)("confirmAllNotifications validate input, bỏ qua planning pending, đánh dấu đã đọc và cập nhật payload", async () => {
        await (0, globals_1.expect)(notificationService_1.notificationService.confirmAllNotifications({ notificationIds: [], userId: 7 })).rejects.toMatchObject({
            statusCode: 400,
            errorCode: "NOTIFICATION_IDS_REQUIRED",
        });
        const updatePendingPlanning = globals_1.jest.fn();
        const updateInspection = globals_1.jest.fn();
        const updateApprovedResponse = globals_1.jest.fn();
        globals_1.jest.mocked(userNotifications_1.UserNotifications.findAll).mockResolvedValueOnce([
            {
                notification: {
                    notificationId: 10,
                    type: requestType_1.RequestType.ORDER_CHANGE_DATE,
                    payload: { status: "pending", action: "REQUEST" },
                    update: updatePendingPlanning,
                },
            },
            {
                notification: {
                    notificationId: 11,
                    type: requestType_1.RequestType.INSPECTION_REQUEST,
                    payload: { status: "pending" },
                    update: updateInspection,
                },
            },
            {
                notification: {
                    notificationId: 12,
                    type: requestType_1.RequestType.ORDER_CONFIRM,
                    payload: { status: "approved", action: "RESPONSE" },
                    update: updateApprovedResponse,
                },
            },
        ]);
        const res = await notificationService_1.notificationService.confirmAllNotifications({
            notificationIds: [10, 11, 12, 12],
            userId: 7,
        });
        (0, globals_1.expect)(res).toMatchObject({
            confirmedNotificationIds: [11, 12],
            confirmedCount: 2,
        });
        (0, globals_1.expect)(userNotifications_1.UserNotifications.update).toHaveBeenCalledWith({ isRead: true }, {
            where: {
                notificationId: globals_1.expect.anything(),
                receiverId: 7,
                isRead: false,
            },
            transaction: globals_1.expect.anything(),
        });
        (0, globals_1.expect)(updatePendingPlanning).not.toHaveBeenCalled();
        (0, globals_1.expect)(updateInspection).not.toHaveBeenCalled();
        (0, globals_1.expect)(updateApprovedResponse).toHaveBeenCalledWith({
            payload: globals_1.expect.objectContaining({
                status: "confirmed",
                requestType: requestType_1.RequestType.ORDER_CONFIRM,
            }),
        }, globals_1.expect.anything());
    });
    (0, globals_1.it)("notiffyQcDepartment emit NEW_INSPECTION_REQUEST, tạo thông báo cho QC và trả undefined khi không có nhân sự QC", async () => {
        const emitMock = globals_1.jest.fn();
        globals_1.jest.mocked(socket_1.getIO).mockReturnValue({ to: globals_1.jest.fn(() => ({ emit: emitMock })) });
        globals_1.jest.mocked(user_1.User.findAll).mockResolvedValueOnce([]);
        const emptyRes = await notificationService_1.notificationService.notiffyQcDepartment({
            planningId: 1,
            inspectionId: 9,
            machine: "Máy 1800",
            requestedBy: "An",
            requestedAt: new Date(),
        });
        (0, globals_1.expect)(emptyRes).toBeUndefined();
        (0, globals_1.expect)(emitMock).toHaveBeenCalledWith("NEW_INSPECTION_REQUEST", globals_1.expect.objectContaining({ inspectionId: 9 }));
        globals_1.jest.mocked(user_1.User.findAll).mockResolvedValueOnce([{ userId: 11, department: "QC" }]);
        globals_1.jest.mocked(planningPaper_1.PlanningPaper.findByPk).mockResolvedValueOnce({ orderId: "DH1" });
        globals_1.jest.mocked(user_1.User.findOne).mockResolvedValueOnce({ userId: 5, department: "Production" });
        globals_1.jest.mocked(notification_1.NotificationModel.create).mockResolvedValueOnce({ notificationId: 50 });
        const created = await notificationService_1.notificationService.notiffyQcDepartment({
            planningId: 1,
            inspectionId: 9,
            machine: "Máy 1800",
            requestedBy: "An",
            requestedAt: new Date(),
        });
        (0, globals_1.expect)(userNotifications_1.UserNotifications.bulkCreate).toHaveBeenCalled();
        (0, globals_1.expect)(created).toMatchObject({ notificationId: 50 });
    });
});
(0, globals_1.describe)("orderNotificationService & planningServiceNotification", () => {
    (0, globals_1.beforeEach)(() => {
        globals_1.jest.clearAllMocks();
    });
    (0, globals_1.it)("requestChangeInfoOrder kiểm tra lỗi đầu vào 400, thiếu receiver 404 và gửi thông báo thành công", async () => {
        await (0, globals_1.expect)(orderService_notification_1.orderNotificationService.requestChangeInfoOrder({
            req: { body: { requestType: "BAD", orderId: "DH1" } },
            senderId: 1,
            receiverId: 2,
        })).rejects.toMatchObject({ statusCode: 400, errorCode: "INVALID_REQUEST_TYPE" });
        await (0, globals_1.expect)(orderService_notification_1.orderNotificationService.requestChangeInfoOrder({
            req: { body: { requestType: requestType_1.RequestType.ORDER_CHANGE_DATE, orderId: "" } },
            senderId: 1,
            receiverId: 2,
        })).rejects.toMatchObject({ statusCode: 400, errorCode: "ORDER_ID_REQUIRED" });
        await (0, globals_1.expect)(orderService_notification_1.orderNotificationService.requestChangeInfoOrder({
            req: {
                body: { requestType: requestType_1.RequestType.ORDER_CHANGE_DATE, orderId: "DH1", newDeliveryDate: "" },
            },
            senderId: 1,
            receiverId: 2,
        })).rejects.toMatchObject({ statusCode: 400, errorCode: "NEW_DELIVERY_DATE_REQUIRED" });
        await (0, globals_1.expect)(orderService_notification_1.orderNotificationService.requestChangeInfoOrder({
            req: {
                body: {
                    requestType: requestType_1.RequestType.ORDER_CHANGE_DATE,
                    orderId: "DH1",
                    newDeliveryDate: "   ",
                },
            },
            senderId: 1,
            receiverId: 2,
        })).rejects.toMatchObject({ statusCode: 400, errorCode: "INVALID_NEW_DELIVERY_DATE" });
        globals_1.jest.mocked(user_1.User.findOne).mockResolvedValueOnce(null);
        globals_1.jest.mocked(order_1.Order.findByPk).mockResolvedValueOnce({ orderId: "DH1", status: "planning" });
        globals_1.jest.mocked(planningPaper_1.PlanningPaper.findOne).mockResolvedValueOnce(null);
        await (0, globals_1.expect)(orderService_notification_1.orderNotificationService.requestChangeInfoOrder({
            req: {
                body: {
                    requestType: requestType_1.RequestType.ORDER_CHANGE_DATE,
                    orderId: "DH1",
                    newDeliveryDate: "2026-12-20",
                },
            },
            senderId: 1,
            receiverId: 99,
        })).rejects.toMatchObject({ statusCode: 404, errorCode: "USER_NOT_FOUND" });
        globals_1.jest.mocked(user_1.User.findOne).mockResolvedValueOnce({ userId: 2, department: "Plan" });
        globals_1.jest.mocked(order_1.Order.findByPk).mockResolvedValueOnce(null);
        globals_1.jest.mocked(planningPaper_1.PlanningPaper.findOne).mockResolvedValueOnce(null);
        await (0, globals_1.expect)(orderService_notification_1.orderNotificationService.requestChangeInfoOrder({
            req: {
                body: {
                    requestType: requestType_1.RequestType.ORDER_CHANGE_DATE,
                    orderId: "DH1",
                    newDeliveryDate: "2026-12-20",
                },
            },
            senderId: 1,
            receiverId: 2,
        })).rejects.toMatchObject({ statusCode: 404, errorCode: "ORDER_NOT_FOUND" });
        globals_1.jest.mocked(user_1.User.findOne).mockResolvedValueOnce({ userId: 2, department: "Plan" });
        globals_1.jest
            .mocked(order_1.Order.findByPk)
            .mockResolvedValueOnce({ orderId: "DH1", status: "completed" });
        globals_1.jest.mocked(planningPaper_1.PlanningPaper.findOne).mockResolvedValueOnce(null);
        await (0, globals_1.expect)(orderService_notification_1.orderNotificationService.requestChangeInfoOrder({
            req: {
                body: {
                    requestType: requestType_1.RequestType.ORDER_CHANGE_DATE,
                    orderId: "DH1",
                    newDeliveryDate: "2026-12-20",
                },
            },
            senderId: 1,
            receiverId: 2,
        })).rejects.toMatchObject({ statusCode: 400, errorCode: "ORDER_ALREADY_COMPLETED" });
        globals_1.jest.mocked(user_1.User.findOne).mockResolvedValueOnce({ userId: 2, department: "Plan" });
        globals_1.jest
            .mocked(order_1.Order.findByPk)
            .mockResolvedValueOnce({ orderId: "DH1", status: "planning" });
        globals_1.jest.mocked(planningPaper_1.PlanningPaper.findOne).mockResolvedValueOnce({ planningId: 1 });
        await (0, globals_1.expect)(orderService_notification_1.orderNotificationService.requestChangeInfoOrder({
            req: {
                body: {
                    requestType: requestType_1.RequestType.ORDER_CHANGE_DATE,
                    orderId: "DH1",
                    newDeliveryDate: "2026-12-20",
                },
            },
            senderId: 1,
            receiverId: 2,
        })).rejects.toMatchObject({ statusCode: 400, errorCode: "ORDER_ALREADY_PRODUCED" });
        globals_1.jest.mocked(user_1.User.findOne).mockResolvedValueOnce({ userId: 2, department: "Plan" });
        globals_1.jest
            .mocked(order_1.Order.findByPk)
            .mockResolvedValueOnce({ orderId: "DH1", status: "planning" });
        globals_1.jest.mocked(planningPaper_1.PlanningPaper.findOne).mockResolvedValueOnce(null);
        globals_1.jest.mocked(notification_1.NotificationModel.create).mockResolvedValueOnce({ notificationId: 100 });
        const emitMock = globals_1.jest.fn();
        const res = await orderService_notification_1.orderNotificationService.requestChangeInfoOrder({
            req: {
                user: { fullName: "Sale", department: "Sale" },
                body: {
                    requestType: requestType_1.RequestType.ORDER_CHANGE_DATE,
                    orderId: "DH1",
                    newDeliveryDate: "2026-12-20",
                },
                io: { to: globals_1.jest.fn(() => ({ emit: emitMock })) },
            },
            senderId: 1,
            receiverId: 2,
        });
        (0, globals_1.expect)(emitMock).toHaveBeenCalledWith("new-notification", globals_1.expect.anything());
        (0, globals_1.expect)(res.message).toContain("thành công");
    });
    (0, globals_1.it)("handleRequestChangeInfoOrder xử lý 404, INVALID_NEW_DELIVERY_DATE, ORDER_NOT_FOUND và duyệt đổi ngày + notify Accountant", async () => {
        globals_1.jest.mocked(notification_1.NotificationModel.findOne).mockResolvedValueOnce(null);
        await (0, globals_1.expect)(planningService_notification_1.planningServiceNotification.handleRequestChangeInfoOrder({
            req: { user: {} },
            notificationId: 1,
            senderId: 2,
            action: "approved",
        })).rejects.toMatchObject({ statusCode: 404, errorCode: "NOTIFICATION_NOT_FOUND" });
        globals_1.jest.mocked(notification_1.NotificationModel.findOne).mockResolvedValueOnce({
            notificationId: 2,
            type: requestType_1.RequestType.ORDER_CHANGE_DATE,
            senderId: 5,
            payload: { orderId: "DH1", newDeliveryDate: "2026-12-25", status: "pending" },
            update: globals_1.jest.fn(),
        });
        globals_1.jest.mocked(order_1.Order.update).mockResolvedValueOnce([0]);
        await (0, globals_1.expect)(planningService_notification_1.planningServiceNotification.handleRequestChangeInfoOrder({
            req: { user: { fullName: "Plan", department: "Plan" } },
            notificationId: 2,
            senderId: 3,
            action: "approved",
        })).rejects.toMatchObject({ statusCode: 404, errorCode: "ORDER_NOT_FOUND" });
        globals_1.jest.mocked(notification_1.NotificationModel.findOne).mockResolvedValueOnce({
            notificationId: 2,
            type: requestType_1.RequestType.ORDER_CHANGE_DATE,
            senderId: 5,
            payload: { orderId: "DH1", newDeliveryDate: "2026-12-25", status: "pending" },
            update: globals_1.jest.fn(),
        });
        globals_1.jest.mocked(order_1.Order.update).mockResolvedValueOnce([1]);
        globals_1.jest.mocked(notification_1.NotificationModel.create).mockResolvedValue({ notificationId: 10 });
        globals_1.jest.mocked(user_1.User.findAll).mockResolvedValueOnce([{ userId: 20 }]);
        const res = await planningService_notification_1.planningServiceNotification.handleRequestChangeInfoOrder({
            req: {
                user: { fullName: "Plan", department: "Plan" },
                io: { to: globals_1.jest.fn(() => ({ emit: globals_1.jest.fn() })) },
            },
            notificationId: 2,
            senderId: 3,
            action: "approved",
        });
        (0, globals_1.expect)(order_1.Order.update).toHaveBeenCalledWith({ dateRequestShipping: globals_1.expect.any(Date) }, globals_1.expect.objectContaining({ where: { orderId: "DH1" } }));
        (0, globals_1.expect)(cacheManager_1.CacheManager.clear).toHaveBeenCalledWith("planningPaper");
        (0, globals_1.expect)(userNotifications_1.UserNotifications.bulkCreate).toHaveBeenCalled();
        (0, globals_1.expect)(res.message).toContain("Xác nhận thay đổi");
    });
});
//# sourceMappingURL=notification.test.js.map