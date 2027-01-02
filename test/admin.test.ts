import { jest, describe, it, expect, beforeEach } from "@jest/globals";
import redisCache, { safeRedis } from "../assets/configs/connect/redis.connect";
import { Order } from "../models/order/order";
import { User } from "../models/user/user";
import { NotificationModel } from "../models/notification/notification";
import { Suppliers } from "../models/admin/paperClassifications/suppliers";
import { SupplierPaperCodes } from "../models/admin/paperClassifications/supplierPaperCodes";
import { PaperClassifications } from "../models/admin/paperClassifications/paperClassifications";
import { PaperBasisWeights } from "../models/admin/paperClassifications/paperBasisWeights";
import { ActionPlanTarget } from "../models/admin/actionPlan/actionPlanTarget";
import { ActionPlanDebtSnapshot } from "../models/admin/actionPlan/actionPlanDebtSnapshot";
import { MasterDictionary } from "../models/admin/masterDictionary";
import { adminRepository } from "../repository/admin/adminRepository";
import { actionPlanRepository } from "../repository/admin/actionPlanRepository";
import { notificationRepository } from "../repository/notificationRepository";
import { debtRepository } from "../repository/debt/debtRepository";
import { qcRepository } from "../repository/production/qcRepository";
import { CrudHelper } from "../repository/helper/crud.helper.repository";
import { adminService } from "../service/admin/adminService";
import { adminPaperCodeService } from "../service/admin/adminPaperCodeService";
import { adminCriteriaService } from "../service/admin/adminCriteriaService";
import { adminCriteriaCheckService } from "../service/admin/adminCriteriaCheckService";
import { actionPlanService } from "../service/admin/actionPlanService";

jest.mock("bcrypt", () => ({
  __esModule: true,
  default: { hash: jest.fn(async () => "hashed_pw") },
}));
jest.mock("../assets/configs/connect/redis.connect", () => {
  const client = { get: jest.fn(), set: jest.fn(), del: jest.fn() };
  return {
    __esModule: true,
    default: client,
    isRedisCacheReady: jest.fn(() => false),
    execRedisOtp: jest.fn(async (fn: () => Promise<any>) => fn()),
    safeRedis: { get: jest.fn(), set: jest.fn(), del: jest.fn() },
  };
});
jest.mock("../utils/helper/transactionHelper", () => ({
  runInTransaction: jest.fn(async (cb: any) => cb({ LOCK: { UPDATE: "UPDATE" } })),
}));
jest.mock("../service/system/meiliService", () => ({
  meiliService: { syncOrUpdateMeiliData: jest.fn(), deleteMeiliData: jest.fn() },
}));
jest.mock("../service/inventory/inventoryService", () => ({
  inventoryService: { createNewInventory: jest.fn() },
}));
jest.mock("../utils/telegram/telegramSendAlert", () => ({ sendTelegramAlertOtp: jest.fn() }));

jest.mock("../models/user/user", () => ({ User: { findOne: jest.fn(), findAll: jest.fn() } }));
jest.mock("../models/customer/customer", () => ({ Customer: { findByPk: jest.fn() } }));
jest.mock("../models/customer/customerPayment", () => ({ CustomerPayment: {} }));
jest.mock("../models/order/order", () => ({ Order: { findByPk: jest.fn() } }));
jest.mock("../models/order/orderApproved", () => ({ OrderApproved: { create: jest.fn() } }));
jest.mock("../models/warehouse/inventory/inventory", () => ({ Inventory: { create: jest.fn() } }));
jest.mock("../models/notification/notification", () => ({
  NotificationModel: { create: jest.fn() },
}));
jest.mock("../models/notification/userNotifications", () => ({
  UserNotifications: { create: jest.fn(), bulkCreate: jest.fn() },
}));
jest.mock("../models/admin/paperClassifications/suppliers", () => ({
  Suppliers: { findByPk: jest.fn(), findAll: jest.fn() },
}));
jest.mock("../models/admin/paperClassifications/supplierPaperCodes", () => ({
  SupplierPaperCodes: { findAll: jest.fn(), bulkCreate: jest.fn(), update: jest.fn() },
}));
jest.mock("../models/admin/paperClassifications/paperClassifications", () => ({
  PaperClassifications: { findAll: jest.fn(), bulkCreate: jest.fn(), update: jest.fn() },
}));
jest.mock("../models/admin/paperClassifications/paperTypes", () => ({
  PaperTypes: { findAll: jest.fn() },
}));
jest.mock("../models/admin/paperClassifications/paperBasisWeights", () => ({
  PaperBasisWeights: { findAll: jest.fn() },
}));
jest.mock("../models/admin/masterDictionary", () => ({
  MasterDictionary: {
    findAll: jest.fn(() => Promise.resolve([])),
    findOne: jest.fn(() => Promise.resolve(null)),
    findByPk: jest.fn(() => Promise.resolve(null)),
    create: jest.fn((data: any) => Promise.resolve({ dictionaryId: 1, ...data })),
    destroy: jest.fn(() => Promise.resolve(1)),
  },
}));
jest.mock("../models/admin/actionPlan/actionPlanTarget", () => ({
  ActionPlanTarget: { bulkCreate: jest.fn() },
}));
jest.mock("../models/admin/actionPlan/actionPlanDebtSnapshot", () => ({
  ActionPlanDebtSnapshot: { upsert: jest.fn() },
}));

jest.mock("../repository/admin/adminRepository", () => ({
  adminRepository: {
    findOrderPending: jest.fn(),
    findByOrderId: jest.fn(),
    getAllUser: jest.fn(),
    getUserByPk: jest.fn(),
    getAllSupplierPaperCode: jest.fn(),
    getPaperClassification: jest.fn(),
  },
}));
jest.mock("../repository/admin/actionPlanRepository", () => ({
  actionPlanRepository: {
    getTargetsByYear: jest.fn(),
    getOutboundsForYear: jest.fn(),
    getPlanningPapersForYear: jest.fn(),
    getProductionHoursByShiftYear: jest.fn(),
    getDebtSnapshotsByYear: jest.fn(),
  },
}));
jest.mock("../repository/notificationRepository", () => ({
  notificationRepository: { findAdminReceivers: jest.fn() },
}));
jest.mock("../repository/debt/debtRepository", () => ({
  debtRepository: {
    hasOverdueOutbound: jest.fn(),
    getCustomerOverdueSummary: jest.fn(async () => ({
      hasOverdueDebt: false,
      maxOverdueDays: 0,
      totalOverdueAmount: 0,
      overdueOutboundCount: 0,
    })),
    getCustomersOverdueSummary: jest.fn(async () => new Map()),
    getGroupTotalByOrderGroup: jest.fn(),
    getApprovedDepositByOrderGroup: jest.fn(),
    getCustomerCurrentDebt: jest.fn(),
    getCustomerPendingOutboundDebt: jest.fn(),
    findOutboundUnpaid: jest.fn(),
    getCustomersCurrentDebt: jest.fn(async () => new Map()),
    getCustomersPendingOutboundDebt: jest.fn(async () => new Map()),
    getOverdueCustomerIds: jest.fn(async () => new Set()),
    getGroupTotalsByOrderGroups: jest.fn(async () => new Map()),
    getApprovedDepositsByOrderGroups: jest.fn(async () => new Map()),
  },
}));
jest.mock("../repository/production/qcRepository", () => ({
  qcRepository: { getAllQcCriteria: jest.fn(), findByPk: jest.fn() },
}));
jest.mock("../repository/helper/crud.helper.repository", () => ({
  CrudHelper: {
    findOne: jest.fn(),
    findAll: jest.fn(),
    findByPk: jest.fn(),
    createData: jest.fn(),
    updateData: jest.fn(),
  },
}));

describe("adminService - Generic CRUD, Reject, Escalate, OTP & User Management", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("getItemById, updateItem & deleteItem kiểm tra 404 ITEM_NOT_FOUND", async () => {
    jest.mocked(CrudHelper.findByPk).mockResolvedValueOnce(null as any);
    await expect(adminService.getItemById({ model: {}, itemId: 1 })).rejects.toMatchObject({
      statusCode: 404,
      errorCode: "ITEM_NOT_FOUND",
    });

    jest.mocked(CrudHelper.updateData).mockResolvedValueOnce([0, []] as any);
    await expect(
      adminService.updateItem({
        model: { primaryKeyAttributes: ["id"] },
        itemId: 1,
        dataUpdated: {},
      }),
    ).rejects.toMatchObject({ statusCode: 404 });

    jest.mocked(CrudHelper.findByPk).mockResolvedValueOnce(null as any);
    await expect(adminService.deleteItem({ model: {}, itemId: 1 })).rejects.toMatchObject({
      statusCode: 404,
      errorCode: "ITEM_NOT_FOUND",
    });
  });

  it("updateStatusOrder chặn status sai, đơn không pending, và xử lý luồng reject + thông báo", async () => {
    await expect(
      adminService.updateStatusOrder({
        req: { user: { role: "admin" } } as any,
        orderId: "DH1",
        newStatus: "invalid" as any,
        rejectReason: "",
        senderId: 1,
      }),
    ).rejects.toMatchObject({ statusCode: 400, errorCode: "INVALID_STATUS" });

    jest.mocked(adminRepository.findByOrderId).mockResolvedValueOnce({ status: "accept" } as any);
    await expect(
      adminService.updateStatusOrder({
        req: { user: { role: "admin" } } as any,
        orderId: "DH1",
        newStatus: "reject",
        rejectReason: "Sai",
        senderId: 1,
      }),
    ).rejects.toMatchObject({ statusCode: 400, errorCode: "ORDER_NOT_PENDING" });

    const orderMock = {
      orderId: "DH1",
      userId: 8,
      orderSortValue: 1,
      status: "pending",
      User: { department: "Sale" },
      set: jest.fn(),
      save: jest.fn(),
    };
    jest.mocked(adminRepository.findByOrderId).mockResolvedValueOnce(orderMock as any);
    jest
      .mocked(User.findOne)
      .mockResolvedValueOnce({ userId: 1, fullName: "Admin", department: "Admin" } as any);
    jest.mocked(NotificationModel.create).mockResolvedValueOnce({ notificationId: 101 } as any);
    const emitMock = jest.fn();
    const res = await adminService.updateStatusOrder({
      req: { user: { role: "admin" }, io: { to: jest.fn(() => ({ emit: emitMock })) } } as any,
      orderId: "DH1",
      newStatus: "reject",
      rejectReason: "Sai quy cách",
      senderId: 1,
    });
    expect(res.message).toContain("successfully");
    expect(emitMock).toHaveBeenCalledWith("new-notification", expect.anything());
  });

  it("escalateOrderToAdmin kiểm tra 404, 400 ORDER_NOT_PENDING, 409 ORDER_ALREADY_ESCALATED và thông báo admin", async () => {
    jest.mocked(Order.findByPk).mockResolvedValueOnce(null);
    await expect(
      adminService.escalateOrderToAdmin({ req: { user: {} } as any, orderId: "DH1" }),
    ).rejects.toMatchObject({ statusCode: 404 });

    jest.mocked(Order.findByPk).mockResolvedValueOnce({ status: "accept" } as any);
    await expect(
      adminService.escalateOrderToAdmin({ req: { user: {} } as any, orderId: "DH1" }),
    ).rejects.toMatchObject({
      statusCode: 400,
      errorCode: "ORDER_NOT_PENDING",
    });

    jest
      .mocked(Order.findByPk)
      .mockResolvedValueOnce({ status: "pending", isEscalated: true } as any);
    await expect(
      adminService.escalateOrderToAdmin({ req: { user: {} } as any, orderId: "DH1" }),
    ).rejects.toMatchObject({
      statusCode: 409,
      errorCode: "ORDER_ALREADY_ESCALATED",
    });

    const updateOrderMock = jest.fn();
    jest
      .mocked(Order.findByPk)
      .mockResolvedValueOnce({
        orderId: "DH1",
        status: "pending",
        isEscalated: false,
        update: updateOrderMock,
      } as any);
    jest
      .mocked(notificationRepository.findAdminReceivers)
      .mockResolvedValueOnce([{ userId: 1, department: "Admin" }] as any);
    jest.mocked(NotificationModel.create).mockResolvedValueOnce({ notificationId: 102 } as any);
    const res = await adminService.escalateOrderToAdmin({
      req: {
        user: { userId: 2, fullName: "QLKD", department: "Sale" },
        io: { to: jest.fn(() => ({ emit: jest.fn() })) },
      } as any,
      orderId: "DH1",
    });
    expect(updateOrderMock).toHaveBeenCalled();
    expect(res.message).toContain("Admin");
  });

  it("requestApprovalOTP lưu snapshot vào Redis TTL 1800s và trả 404 nếu thiếu đơn", async () => {
    jest.mocked(Order.findByPk).mockResolvedValueOnce(null);
    await expect(
      adminService.requestApprovalOTP({ orderId: "DH99", requesterName: "QLKD" }),
    ).rejects.toMatchObject({ statusCode: 404 });

    jest.mocked(Order.findByPk).mockResolvedValueOnce({
      orderId: "DH1",
      customerId: "KH1",
      price: 1000,
      totalPrice: 10000,
      totalPriceVAT: 10000,
      Customer: { customerName: "KH A", payment: { hasCredit: false } },
    } as any);
    jest.mocked(debtRepository.getCustomerOverdueSummary).mockResolvedValue({
      hasOverdueDebt: false,
      maxOverdueDays: 0,
      totalOverdueAmount: 0,
      overdueOutboundCount: 0,
    });
    jest
      .mocked(debtRepository.getGroupTotalByOrderGroup)
      .mockResolvedValue({ totalPriceVAT: 10000, itemCount: 1 });
    jest.mocked(debtRepository.getApprovedDepositByOrderGroup).mockResolvedValue(0);

    await adminService.requestApprovalOTP({ orderId: "DH1", requesterName: "QLKD" });
    expect((redisCache as any).set).toHaveBeenCalledWith(
      "order_otp_code:DH1",
      expect.any(String),
      "EX",
      1800,
    );
  });

  it("updateUserRole, updatePermissions, updateUserDepartment, resetPassword, deleteUserById", async () => {
    await expect(adminService.updateUserRole(1, "superadmin" as any)).rejects.toMatchObject({
      statusCode: 400,
      errorCode: "INVALID_ROLE",
    });

    const userMock = {
      userId: 2,
      role: "user",
      permissions: [],
      save: jest.fn(),
      toJSON: () => ({ userId: 2, role: "admin", password: "x" }),
    };
    jest.mocked(adminRepository.getUserByPk).mockResolvedValueOnce(userMock as any);
    const roleRes = await adminService.updateUserRole(2, "admin");
    expect(userMock.permissions).toEqual(["all"]);
    expect(roleRes.data).not.toHaveProperty("password");

    await expect(adminService.updatePermissions(2, [])).rejects.toMatchObject({
      statusCode: 400,
      errorCode: "INVALID_PERMISSIONS_FORMAT",
    });
    await expect(adminService.updatePermissions(2, ["invalid_perm"])).rejects.toMatchObject({
      statusCode: 400,
      errorCode: "INVALID_PERMISSIONS",
    });
    await expect(
      adminService.updatePermissions(2, ["storekeeper", "invalid_perm"]),
    ).rejects.toMatchObject({
      statusCode: 400,
      errorCode: "INVALID_PERMISSIONS",
    });

    const permUserMock = {
      userId: 2,
      role: "user",
      department: "Delivery",
      permissions: ["read"],
      save: jest.fn(),
    };
    jest.mocked(adminRepository.getUserByPk).mockResolvedValueOnce(permUserMock as any);
    const permRes = await adminService.updatePermissions(2, ["storekeeper"]);
    expect(permUserMock.permissions).toEqual(["storekeeper"]);
    expect(permUserMock.save).toHaveBeenCalledTimes(1);
    expect(permRes.message).toBe("Permissions updated successfully");

    await expect(adminService.resetPassword([], "123")).rejects.toMatchObject({
      statusCode: 400,
      errorCode: "INVALID_INPUT",
    });
    jest.mocked(CrudHelper.updateData).mockResolvedValueOnce([0, []] as any);
    await expect(adminService.resetPassword([99], "123")).rejects.toMatchObject({
      statusCode: 404,
      errorCode: "USER_NOT_FOUND",
    });

    jest.mocked(adminRepository.getUserByPk).mockResolvedValueOnce(null);
    await expect(adminService.deleteUserById(99)).rejects.toMatchObject({
      statusCode: 404,
      errorCode: "USER_NOT_FOUND",
    });
  });
});

describe("adminPaperCodeService", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("updateSupplier cascade transferCode sang companyCode & paperCode; toggleActiveSupplier 404", async () => {
    jest.mocked(Suppliers.findByPk).mockResolvedValueOnce(null);
    await expect(
      adminPaperCodeService.toggleActiveSupplier({ supplierId: 99 }),
    ).rejects.toMatchObject({ statusCode: 404 });

    const spcUpdate = jest.fn();
    const classUpdate = jest.fn();
    jest
      .mocked(Suppliers.findByPk)
      .mockResolvedValueOnce({ supplierId: 1, transferCode: "OLD", update: jest.fn() } as any);
    jest
      .mocked(SupplierPaperCodes.findAll)
      .mockResolvedValueOnce([
        { supplierPaperId: 10, PaperType: { paperCode: "M" }, update: spcUpdate },
      ] as any);
    jest
      .mocked(PaperClassifications.findAll)
      .mockResolvedValueOnce([
        {
          classificationId: 100,
          supplierPaperId: 10,
          basisWeight: { basisWeight: 95 },
          update: classUpdate,
        },
      ] as any);

    await adminPaperCodeService.updateSupplier({ supplierId: 1, data: { transferCode: " new " } });
    expect(spcUpdate).toHaveBeenCalledWith({ companyCode: "MNEW" }, expect.any(Object));
    expect(classUpdate).toHaveBeenCalledWith({ paperCode: "MNEW095" }, expect.any(Object));
  });

  it("createPaperClassification & updateSupplierPaperCode kiểm tra 404 FK và padStart 3 số", async () => {
    jest.mocked(SupplierPaperCodes.findAll).mockResolvedValueOnce([]);
    jest
      .mocked(PaperBasisWeights.findAll)
      .mockResolvedValueOnce([{ basisWeightId: 1, basisWeight: 80 }] as any);
    await expect(
      adminPaperCodeService.createPaperClassification([
        { supplierPaperId: 99, basisWeightId: 1 } as any,
      ]),
    ).rejects.toMatchObject({
      statusCode: 404,
      errorCode: "SUPPLIER_PAPER_NOT_FOUND",
    });

    jest
      .mocked(SupplierPaperCodes.findAll)
      .mockResolvedValueOnce([
        { supplierPaperId: 5, companyCode: "MAB", PaperType: { paperCode: "M" } },
      ] as any);
    jest
      .mocked(PaperBasisWeights.findAll)
      .mockResolvedValueOnce([{ basisWeightId: 1, basisWeight: 80 }] as any);
    await adminPaperCodeService.createPaperClassification([
      { supplierPaperId: 5, basisWeightId: 1 } as any,
    ]);
    expect(PaperClassifications.bulkCreate).toHaveBeenCalledWith(
      [expect.objectContaining({ paperCode: "MAB080", weightCategory: "M080" })],
      expect.any(Object),
    );
  });
});

describe("adminCriteriaService, adminCriteriaCheckService & actionPlanService", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("adminCriteriaService & adminCriteriaCheckService chọn đúng model và ném 404 CRITERIA_NOT_FOUND", async () => {
    await expect(adminCriteriaService.updateCriteria(1, {} as any)).rejects.toMatchObject({
      statusCode: 404,
      errorCode: "CRITERIA_NOT_FOUND",
    });
    const created = await adminCriteriaService.createNewCriteria({
      processType: "paper",
      criteriaCode: "K1",
      criteriaName: "Kiểm tra 1",
      isRequired: true,
    } as any);
    expect(created.data.criteriaCode).toBe("K1");

    await adminCriteriaCheckService.getAllCriteriaCheck("true", "Máy 1800");
    await adminCriteriaCheckService.getAllCriteriaCheck("false");
    expect(MasterDictionary.findAll).toHaveBeenCalledTimes(2);
  });

  it("actionPlanService: getYearlyActionPlan (cache/DB), saveYearlyTargets & captureDebtSnapshot (cron ngày 1/15)", async () => {
    jest
      .mocked(safeRedis.get)
      .mockResolvedValueOnce(JSON.stringify({ year: 2025, fromCache: true }));
    const cached = await actionPlanService.getYearlyActionPlan({ year: 2025 });
    expect(cached.year).toBe(2025);

    jest.mocked(safeRedis.get).mockResolvedValueOnce(null);
    jest.mocked(actionPlanRepository.getTargetsByYear).mockResolvedValueOnce([]);
    jest.mocked(actionPlanRepository.getOutboundsForYear).mockResolvedValueOnce([]);
    jest.mocked(actionPlanRepository.getPlanningPapersForYear).mockResolvedValueOnce([]);
    jest.mocked(actionPlanRepository.getProductionHoursByShiftYear).mockResolvedValueOnce([]);
    jest.mocked(actionPlanRepository.getDebtSnapshotsByYear).mockResolvedValueOnce([]);
    await actionPlanService.getYearlyActionPlan({ year: 2024 });
    expect(safeRedis.set).toHaveBeenCalledWith(
      expect.any(String),
      expect.any(String),
      "EX",
      604800,
    );

    const skipRes = await actionPlanService.captureDebtSnapshot({
      snapshotDate: new Date("2026-05-10T05:00:00Z"),
      isCron: true,
    });
    expect(skipRes.message).toContain("không phải ngày chốt");
    expect(ActionPlanDebtSnapshot.upsert).not.toHaveBeenCalled();

    jest.mocked(debtRepository.findOutboundUnpaid).mockResolvedValueOnce([]);
    await actionPlanService.captureDebtSnapshot({
      snapshotDate: new Date("2026-05-15T05:00:00Z"),
      isCron: true,
    });
    expect(ActionPlanDebtSnapshot.upsert).toHaveBeenCalledWith(
      expect.objectContaining({ year: 2026, month: 5, closingDay: 15 }),
    );

    await actionPlanService.saveYearlyTargets({
      year: 2026,
      targetsList: [{ month: 1, targetRevenue: 100 }],
    });
    expect(ActionPlanTarget.bulkCreate).toHaveBeenCalled();
    expect(safeRedis.del).toHaveBeenCalled();
  });
});
