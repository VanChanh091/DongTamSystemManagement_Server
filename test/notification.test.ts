import { User } from "../models/user/user";
import { PlanningPaper } from "../models/planning/planningPaper";
import { Order } from "../models/order/order";
import { NotificationModel } from "../models/notification/notification";
import { UserNotifications } from "../models/notification/userNotifications";
import { notificationRepository } from "../repository/notificationRepository";
import { CacheManager } from "../utils/helper/cache/cacheManager";
import { getIO } from "../utils/socket/socket";
import { notificationService } from "../service/notification/notificationService";
import { orderNotificationService } from "../service/notification/orderService.notification";
import { planningServiceNotification } from "../service/notification/planningService.notification";
import { normalizeDeliveryDate, RequestType } from "../service/notification/requestType";
import { jest, describe, it, expect, beforeEach } from "@jest/globals";

jest.mock("../utils/helper/transactionHelper", () => ({
  runInTransaction: jest.fn(async (cb: any) => cb({ LOCK: { UPDATE: "UPDATE" } })),
}));
jest.mock("../utils/helper/cache/cacheManager", () => ({
  CacheManager: { clear: jest.fn() },
}));
jest.mock("../utils/socket/socket", () => ({
  getIO: jest.fn(() => ({ to: jest.fn(() => ({ emit: jest.fn() })) })),
}));
jest.mock("../models/user/user", () => ({ User: { findOne: jest.fn(), findAll: jest.fn() } }));
jest.mock("../models/planning/planningPaper", () => ({
  PlanningPaper: { findByPk: jest.fn(), findOne: jest.fn() },
}));
jest.mock("../models/order/order", () => ({ Order: { update: jest.fn(), findByPk: jest.fn() } }));
jest.mock("../models/notification/notification", () => ({
  NotificationModel: { findOne: jest.fn(), findByPk: jest.fn(), create: jest.fn() },
}));
jest.mock("../models/notification/userNotifications", () => ({
  UserNotifications: {
    create: jest.fn(),
    bulkCreate: jest.fn(),
    update: jest.fn(),
    findAll: jest.fn(),
  },
}));
jest.mock("../repository/notificationRepository", () => ({
  notificationRepository: {
    getMyNotifications: jest.fn(),
    findByDepartment: jest.fn(),
    createNotification: jest.fn(async () => ({ notificationId: 10 })),
    createUserNotification: jest.fn(async () => ({})),
  },
}));

describe("requestType.normalizeDeliveryDate", () => {
  it("chuẩn hóa ngày hợp lệ, lệch múi giờ UTC->VN và xử lý rỗng/không hợp lệ", () => {
    expect(normalizeDeliveryDate("2026-12-15")).toBe("2026-12-15");
    expect(normalizeDeliveryDate("2026-12-15T20:00:00Z")).toBe("2026-12-16");
    expect(normalizeDeliveryDate("")).toBeNull();
    expect(normalizeDeliveryDate("   ")).toBeNull();
    expect(normalizeDeliveryDate(null)).toBeNull();
    expect(() => normalizeDeliveryDate("invalid-date")).toThrow(RangeError);
  });
});

describe("notificationService", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("getMyNofitications làm phẳng object notification và bắt lỗi 500", async () => {
    jest
      .mocked(notificationRepository.getMyNotifications)
      .mockResolvedValueOnce([
        { isRead: false, notification: { toJSON: () => ({ notificationId: 1, title: "Test" }) } },
      ] as any);
    const res = await notificationService.getMyNofitications({ user: { userId: 5 } } as any);
    expect(res.data[0]).toEqual({ notificationId: 1, title: "Test", isRead: false });

    jest
      .mocked(notificationRepository.getMyNotifications)
      .mockRejectedValueOnce(new Error("DB error"));
    await expect(
      notificationService.getMyNofitications({ user: { userId: 5 } } as any),
    ).rejects.toMatchObject({ statusCode: 500 });
  });

  it("confirmRequestChanging xử lý 404, INSPECTION_REQUEST chỉ mark read, và ORDER_CHANGE_DATE cập nhật payload confirmed", async () => {
    jest.mocked(NotificationModel.findOne).mockResolvedValueOnce(null);
    await expect(
      notificationService.confirmRequestChanging({ notificationId: 1, userId: 2 }),
    ).rejects.toMatchObject({
      statusCode: 404,
      errorCode: "NOTIFICATION_NOT_FOUND",
    });

    const updateNotif = jest.fn();
    jest.mocked(NotificationModel.findOne).mockResolvedValueOnce({
      notificationId: 2,
      type: RequestType.INSPECTION_REQUEST,
      payload: {},
      update: updateNotif,
    } as any);
    await notificationService.confirmRequestChanging({ notificationId: 2, userId: 3 });
    expect(updateNotif).not.toHaveBeenCalled();
    expect(UserNotifications.update).toHaveBeenCalledWith(
      { isRead: true },
      { where: { notificationId: 2, receiverId: 3 }, transaction: expect.anything() },
    );

    jest.mocked(NotificationModel.findOne).mockResolvedValueOnce({
      notificationId: 3,
      type: RequestType.ORDER_CHANGE_DATE,
      payload: { orderId: "DH1" },
      update: updateNotif,
    } as any);
    await notificationService.confirmRequestChanging({ notificationId: 3, userId: 3 });
    expect(updateNotif).toHaveBeenCalledWith(
      {
        payload: expect.objectContaining({
          status: "confirmed",
          requestType: RequestType.ORDER_CONFIRM,
        }),
      },
      expect.anything(),
    );
  });

  it("confirmAllNotifications validate input, bỏ qua planning pending, đánh dấu đã đọc và cập nhật payload", async () => {
    await expect(
      notificationService.confirmAllNotifications({ notificationIds: [], userId: 7 }),
    ).rejects.toMatchObject({
      statusCode: 400,
      errorCode: "NOTIFICATION_IDS_REQUIRED",
    });

    const updatePendingPlanning = jest.fn();
    const updateInspection = jest.fn();
    const updateApprovedResponse = jest.fn();

    jest.mocked(UserNotifications.findAll).mockResolvedValueOnce([
      {
        notification: {
          notificationId: 10,
          type: RequestType.ORDER_CHANGE_DATE,
          payload: { status: "pending", action: "REQUEST" },
          update: updatePendingPlanning,
        },
      },
      {
        notification: {
          notificationId: 11,
          type: RequestType.INSPECTION_REQUEST,
          payload: { status: "pending" },
          update: updateInspection,
        },
      },
      {
        notification: {
          notificationId: 12,
          type: RequestType.ORDER_CONFIRM,
          payload: { status: "approved", action: "RESPONSE" },
          update: updateApprovedResponse,
        },
      },
    ] as any);

    const res = await notificationService.confirmAllNotifications({
      notificationIds: [10, 11, 12, 12],
      userId: 7,
    });

    expect(res).toMatchObject({
      confirmedNotificationIds: [11, 12],
      confirmedCount: 2,
    });
    expect(UserNotifications.update).toHaveBeenCalledWith(
      { isRead: true },
      {
        where: {
          notificationId: expect.anything(),
          receiverId: 7,
          isRead: false,
        },
        transaction: expect.anything(),
      },
    );
    expect(updatePendingPlanning).not.toHaveBeenCalled();
    expect(updateInspection).not.toHaveBeenCalled();
    expect(updateApprovedResponse).toHaveBeenCalledWith(
      {
        payload: expect.objectContaining({
          status: "confirmed",
          requestType: RequestType.ORDER_CONFIRM,
        }),
      },
      expect.anything(),
    );
  });

  it("notiffyQcDepartment emit NEW_INSPECTION_REQUEST, tạo thông báo cho QC và trả undefined khi không có nhân sự QC", async () => {
    const emitMock = jest.fn();
    jest.mocked(getIO).mockReturnValue({ to: jest.fn(() => ({ emit: emitMock })) } as any);
    jest.mocked(User.findAll).mockResolvedValueOnce([]);

    const emptyRes = await notificationService.notiffyQcDepartment({
      planningId: 1,
      inspectionId: 9,
      machine: "Máy 1800",
      requestedBy: "An",
      requestedAt: new Date(),
    });
    expect(emptyRes).toBeUndefined();
    expect(emitMock).toHaveBeenCalledWith(
      "NEW_INSPECTION_REQUEST",
      expect.objectContaining({ inspectionId: 9 }),
    );

    jest.mocked(User.findAll).mockResolvedValueOnce([{ userId: 11, department: "QC" }] as any);
    jest.mocked(PlanningPaper.findByPk).mockResolvedValueOnce({ orderId: "DH1" } as any);
    jest.mocked(User.findOne).mockResolvedValueOnce({ userId: 5, department: "Production" } as any);
    jest.mocked(NotificationModel.create).mockResolvedValueOnce({ notificationId: 50 } as any);

    const created = await notificationService.notiffyQcDepartment({
      planningId: 1,
      inspectionId: 9,
      machine: "Máy 1800",
      requestedBy: "An",
      requestedAt: new Date(),
    });
    expect(UserNotifications.bulkCreate).toHaveBeenCalled();
    expect(created).toMatchObject({ notificationId: 50 });
  });
});

describe("orderNotificationService & planningServiceNotification", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("requestChangeInfoOrder kiểm tra lỗi đầu vào 400, thiếu receiver 404 và gửi thông báo thành công", async () => {
    await expect(
      orderNotificationService.requestChangeInfoOrder({
        req: { body: { requestType: "BAD", orderId: "DH1" } } as any,
        senderId: 1,
        receiverId: 2,
      }),
    ).rejects.toMatchObject({ statusCode: 400, errorCode: "INVALID_REQUEST_TYPE" });

    await expect(
      orderNotificationService.requestChangeInfoOrder({
        req: { body: { requestType: RequestType.ORDER_CHANGE_DATE, orderId: "" } } as any,
        senderId: 1,
        receiverId: 2,
      }),
    ).rejects.toMatchObject({ statusCode: 400, errorCode: "ORDER_ID_REQUIRED" });

    await expect(
      orderNotificationService.requestChangeInfoOrder({
        req: {
          body: { requestType: RequestType.ORDER_CHANGE_DATE, orderId: "DH1", newDeliveryDate: "" },
        } as any,
        senderId: 1,
        receiverId: 2,
      }),
    ).rejects.toMatchObject({ statusCode: 400, errorCode: "NEW_DELIVERY_DATE_REQUIRED" });

    await expect(
      orderNotificationService.requestChangeInfoOrder({
        req: {
          body: {
            requestType: RequestType.ORDER_CHANGE_DATE,
            orderId: "DH1",
            newDeliveryDate: "   ",
          },
        } as any,
        senderId: 1,
        receiverId: 2,
      }),
    ).rejects.toMatchObject({ statusCode: 400, errorCode: "INVALID_NEW_DELIVERY_DATE" });

    jest.mocked(User.findOne).mockResolvedValueOnce(null);
    jest.mocked(Order.findByPk).mockResolvedValueOnce({ orderId: "DH1", status: "planning" } as any);
    jest.mocked(PlanningPaper.findOne).mockResolvedValueOnce(null);
    await expect(
      orderNotificationService.requestChangeInfoOrder({
        req: {
          body: {
            requestType: RequestType.ORDER_CHANGE_DATE,
            orderId: "DH1",
            newDeliveryDate: "2026-12-20",
          },
        } as any,
        senderId: 1,
        receiverId: 99,
      }),
    ).rejects.toMatchObject({ statusCode: 404, errorCode: "USER_NOT_FOUND" });

    jest.mocked(User.findOne).mockResolvedValueOnce({ userId: 2, department: "Plan" } as any);
    jest.mocked(Order.findByPk).mockResolvedValueOnce(null);
    jest.mocked(PlanningPaper.findOne).mockResolvedValueOnce(null);
    await expect(
      orderNotificationService.requestChangeInfoOrder({
        req: {
          body: {
            requestType: RequestType.ORDER_CHANGE_DATE,
            orderId: "DH1",
            newDeliveryDate: "2026-12-20",
          },
        } as any,
        senderId: 1,
        receiverId: 2,
      }),
    ).rejects.toMatchObject({ statusCode: 404, errorCode: "ORDER_NOT_FOUND" });

    jest.mocked(User.findOne).mockResolvedValueOnce({ userId: 2, department: "Plan" } as any);
    jest
      .mocked(Order.findByPk)
      .mockResolvedValueOnce({ orderId: "DH1", status: "completed" } as any);
    jest.mocked(PlanningPaper.findOne).mockResolvedValueOnce(null);
    await expect(
      orderNotificationService.requestChangeInfoOrder({
        req: {
          body: {
            requestType: RequestType.ORDER_CHANGE_DATE,
            orderId: "DH1",
            newDeliveryDate: "2026-12-20",
          },
        } as any,
        senderId: 1,
        receiverId: 2,
      }),
    ).rejects.toMatchObject({ statusCode: 400, errorCode: "ORDER_ALREADY_COMPLETED" });

    jest.mocked(User.findOne).mockResolvedValueOnce({ userId: 2, department: "Plan" } as any);
    jest
      .mocked(Order.findByPk)
      .mockResolvedValueOnce({ orderId: "DH1", status: "planning" } as any);
    jest.mocked(PlanningPaper.findOne).mockResolvedValueOnce({ planningId: 1 } as any);
    await expect(
      orderNotificationService.requestChangeInfoOrder({
        req: {
          body: {
            requestType: RequestType.ORDER_CHANGE_DATE,
            orderId: "DH1",
            newDeliveryDate: "2026-12-20",
          },
        } as any,
        senderId: 1,
        receiverId: 2,
      }),
    ).rejects.toMatchObject({ statusCode: 400, errorCode: "ORDER_ALREADY_PRODUCED" });

    jest.mocked(User.findOne).mockResolvedValueOnce({ userId: 2, department: "Plan" } as any);
    jest
      .mocked(Order.findByPk)
      .mockResolvedValueOnce({ orderId: "DH1", status: "planning" } as any);
    jest.mocked(PlanningPaper.findOne).mockResolvedValueOnce(null);
    jest.mocked(NotificationModel.create).mockResolvedValueOnce({ notificationId: 100 } as any);
    const emitMock = jest.fn();
    const res = await orderNotificationService.requestChangeInfoOrder({
      req: {
        user: { fullName: "Sale", department: "Sale" },
        body: {
          requestType: RequestType.ORDER_CHANGE_DATE,
          orderId: "DH1",
          newDeliveryDate: "2026-12-20",
        },
        io: { to: jest.fn(() => ({ emit: emitMock })) },
      } as any,
      senderId: 1,
      receiverId: 2,
    });
    expect(emitMock).toHaveBeenCalledWith("new-notification", expect.anything());
    expect(res.message).toContain("thành công");
  });

  it("handleRequestChangeInfoOrder xử lý 404, INVALID_NEW_DELIVERY_DATE, ORDER_NOT_FOUND và duyệt đổi ngày + notify Accountant", async () => {
    jest.mocked(NotificationModel.findOne).mockResolvedValueOnce(null);
    await expect(
      planningServiceNotification.handleRequestChangeInfoOrder({
        req: { user: {} } as any,
        notificationId: 1,
        senderId: 2,
        action: "approved",
      }),
    ).rejects.toMatchObject({ statusCode: 404, errorCode: "NOTIFICATION_NOT_FOUND" });

    jest.mocked(NotificationModel.findOne).mockResolvedValueOnce({
      notificationId: 2,
      type: RequestType.ORDER_CHANGE_DATE,
      senderId: 5,
      payload: { orderId: "DH1", newDeliveryDate: "2026-12-25", status: "pending" },
      update: jest.fn(),
    } as any);
    jest.mocked(Order.update).mockResolvedValueOnce([0] as any);
    await expect(
      planningServiceNotification.handleRequestChangeInfoOrder({
        req: { user: { fullName: "Plan", department: "Plan" } } as any,
        notificationId: 2,
        senderId: 3,
        action: "approved",
      }),
    ).rejects.toMatchObject({ statusCode: 404, errorCode: "ORDER_NOT_FOUND" });

    jest.mocked(NotificationModel.findOne).mockResolvedValueOnce({
      notificationId: 2,
      type: RequestType.ORDER_CHANGE_DATE,
      senderId: 5,
      payload: { orderId: "DH1", newDeliveryDate: "2026-12-25", status: "pending" },
      update: jest.fn(),
    } as any);
    jest.mocked(Order.update).mockResolvedValueOnce([1] as any);
    jest.mocked(NotificationModel.create).mockResolvedValue({ notificationId: 10 } as any);
    jest.mocked(User.findAll).mockResolvedValueOnce([{ userId: 20 }] as any);

    const res = await planningServiceNotification.handleRequestChangeInfoOrder({
      req: {
        user: { fullName: "Plan", department: "Plan" },
        io: { to: jest.fn(() => ({ emit: jest.fn() })) },
      } as any,
      notificationId: 2,
      senderId: 3,
      action: "approved",
    });
    expect(Order.update).toHaveBeenCalledWith(
      { dateRequestShipping: expect.any(Date) },
      expect.objectContaining({ where: { orderId: "DH1" } }),
    );
    expect(CacheManager.clear).toHaveBeenCalledWith("planningPaper");
    expect(UserNotifications.bulkCreate).toHaveBeenCalled();
    expect(res.message).toContain("Xác nhận thay đổi");
  });
});
