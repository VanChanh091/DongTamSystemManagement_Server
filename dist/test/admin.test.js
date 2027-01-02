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
const redis_connect_1 = __importStar(require("../assets/configs/connect/redis.connect"));
const order_1 = require("../models/order/order");
const user_1 = require("../models/user/user");
const notification_1 = require("../models/notification/notification");
const suppliers_1 = require("../models/admin/paperClassifications/suppliers");
const supplierPaperCodes_1 = require("../models/admin/paperClassifications/supplierPaperCodes");
const paperClassifications_1 = require("../models/admin/paperClassifications/paperClassifications");
const paperBasisWeights_1 = require("../models/admin/paperClassifications/paperBasisWeights");
const actionPlanTarget_1 = require("../models/admin/actionPlan/actionPlanTarget");
const actionPlanDebtSnapshot_1 = require("../models/admin/actionPlan/actionPlanDebtSnapshot");
const masterDictionary_1 = require("../models/admin/masterDictionary");
const adminRepository_1 = require("../repository/admin/adminRepository");
const actionPlanRepository_1 = require("../repository/admin/actionPlanRepository");
const notificationRepository_1 = require("../repository/notificationRepository");
const debtRepository_1 = require("../repository/debt/debtRepository");
const crud_helper_repository_1 = require("../repository/helper/crud.helper.repository");
const adminService_1 = require("../service/admin/adminService");
const adminPaperCodeService_1 = require("../service/admin/adminPaperCodeService");
const adminCriteriaService_1 = require("../service/admin/adminCriteriaService");
const adminCriteriaCheckService_1 = require("../service/admin/adminCriteriaCheckService");
const actionPlanService_1 = require("../service/admin/actionPlanService");
globals_1.jest.mock("bcrypt", () => ({
    __esModule: true,
    default: { hash: globals_1.jest.fn(async () => "hashed_pw") },
}));
globals_1.jest.mock("../assets/configs/connect/redis.connect", () => {
    const client = { get: globals_1.jest.fn(), set: globals_1.jest.fn(), del: globals_1.jest.fn() };
    return {
        __esModule: true,
        default: client,
        isRedisCacheReady: globals_1.jest.fn(() => false),
        execRedisOtp: globals_1.jest.fn(async (fn) => fn()),
        safeRedis: { get: globals_1.jest.fn(), set: globals_1.jest.fn(), del: globals_1.jest.fn() },
    };
});
globals_1.jest.mock("../utils/helper/transactionHelper", () => ({
    runInTransaction: globals_1.jest.fn(async (cb) => cb({ LOCK: { UPDATE: "UPDATE" } })),
}));
globals_1.jest.mock("../service/system/meiliService", () => ({
    meiliService: { syncOrUpdateMeiliData: globals_1.jest.fn(), deleteMeiliData: globals_1.jest.fn() },
}));
globals_1.jest.mock("../service/inventory/inventoryService", () => ({
    inventoryService: { createNewInventory: globals_1.jest.fn() },
}));
globals_1.jest.mock("../utils/telegram/telegramSendAlert", () => ({ sendTelegramAlertOtp: globals_1.jest.fn() }));
globals_1.jest.mock("../models/user/user", () => ({ User: { findOne: globals_1.jest.fn(), findAll: globals_1.jest.fn() } }));
globals_1.jest.mock("../models/customer/customer", () => ({ Customer: { findByPk: globals_1.jest.fn() } }));
globals_1.jest.mock("../models/customer/customerPayment", () => ({ CustomerPayment: {} }));
globals_1.jest.mock("../models/order/order", () => ({ Order: { findByPk: globals_1.jest.fn() } }));
globals_1.jest.mock("../models/order/orderApproved", () => ({ OrderApproved: { create: globals_1.jest.fn() } }));
globals_1.jest.mock("../models/warehouse/inventory/inventory", () => ({ Inventory: { create: globals_1.jest.fn() } }));
globals_1.jest.mock("../models/notification/notification", () => ({
    NotificationModel: { create: globals_1.jest.fn() },
}));
globals_1.jest.mock("../models/notification/userNotifications", () => ({
    UserNotifications: { create: globals_1.jest.fn(), bulkCreate: globals_1.jest.fn() },
}));
globals_1.jest.mock("../models/admin/paperClassifications/suppliers", () => ({
    Suppliers: { findByPk: globals_1.jest.fn(), findAll: globals_1.jest.fn() },
}));
globals_1.jest.mock("../models/admin/paperClassifications/supplierPaperCodes", () => ({
    SupplierPaperCodes: { findAll: globals_1.jest.fn(), bulkCreate: globals_1.jest.fn(), update: globals_1.jest.fn() },
}));
globals_1.jest.mock("../models/admin/paperClassifications/paperClassifications", () => ({
    PaperClassifications: { findAll: globals_1.jest.fn(), bulkCreate: globals_1.jest.fn(), update: globals_1.jest.fn() },
}));
globals_1.jest.mock("../models/admin/paperClassifications/paperTypes", () => ({
    PaperTypes: { findAll: globals_1.jest.fn() },
}));
globals_1.jest.mock("../models/admin/paperClassifications/paperBasisWeights", () => ({
    PaperBasisWeights: { findAll: globals_1.jest.fn() },
}));
globals_1.jest.mock("../models/admin/masterDictionary", () => ({
    MasterDictionary: {
        findAll: globals_1.jest.fn(() => Promise.resolve([])),
        findOne: globals_1.jest.fn(() => Promise.resolve(null)),
        findByPk: globals_1.jest.fn(() => Promise.resolve(null)),
        create: globals_1.jest.fn((data) => Promise.resolve({ dictionaryId: 1, ...data })),
        destroy: globals_1.jest.fn(() => Promise.resolve(1)),
    },
}));
globals_1.jest.mock("../models/admin/actionPlan/actionPlanTarget", () => ({
    ActionPlanTarget: { bulkCreate: globals_1.jest.fn() },
}));
globals_1.jest.mock("../models/admin/actionPlan/actionPlanDebtSnapshot", () => ({
    ActionPlanDebtSnapshot: { upsert: globals_1.jest.fn() },
}));
globals_1.jest.mock("../repository/admin/adminRepository", () => ({
    adminRepository: {
        findOrderPending: globals_1.jest.fn(),
        findByOrderId: globals_1.jest.fn(),
        getAllUser: globals_1.jest.fn(),
        getUserByPk: globals_1.jest.fn(),
        getAllSupplierPaperCode: globals_1.jest.fn(),
        getPaperClassification: globals_1.jest.fn(),
    },
}));
globals_1.jest.mock("../repository/admin/actionPlanRepository", () => ({
    actionPlanRepository: {
        getTargetsByYear: globals_1.jest.fn(),
        getOutboundsForYear: globals_1.jest.fn(),
        getPlanningPapersForYear: globals_1.jest.fn(),
        getProductionHoursByShiftYear: globals_1.jest.fn(),
        getDebtSnapshotsByYear: globals_1.jest.fn(),
    },
}));
globals_1.jest.mock("../repository/notificationRepository", () => ({
    notificationRepository: { findAdminReceivers: globals_1.jest.fn() },
}));
globals_1.jest.mock("../repository/debt/debtRepository", () => ({
    debtRepository: {
        hasOverdueOutbound: globals_1.jest.fn(),
        getCustomerOverdueSummary: globals_1.jest.fn(async () => ({
            hasOverdueDebt: false,
            maxOverdueDays: 0,
            totalOverdueAmount: 0,
            overdueOutboundCount: 0,
        })),
        getCustomersOverdueSummary: globals_1.jest.fn(async () => new Map()),
        getGroupTotalByOrderGroup: globals_1.jest.fn(),
        getApprovedDepositByOrderGroup: globals_1.jest.fn(),
        getCustomerCurrentDebt: globals_1.jest.fn(),
        getCustomerPendingOutboundDebt: globals_1.jest.fn(),
        findOutboundUnpaid: globals_1.jest.fn(),
        getCustomersCurrentDebt: globals_1.jest.fn(async () => new Map()),
        getCustomersPendingOutboundDebt: globals_1.jest.fn(async () => new Map()),
        getOverdueCustomerIds: globals_1.jest.fn(async () => new Set()),
        getGroupTotalsByOrderGroups: globals_1.jest.fn(async () => new Map()),
        getApprovedDepositsByOrderGroups: globals_1.jest.fn(async () => new Map()),
    },
}));
globals_1.jest.mock("../repository/production/qcRepository", () => ({
    qcRepository: { getAllQcCriteria: globals_1.jest.fn(), findByPk: globals_1.jest.fn() },
}));
globals_1.jest.mock("../repository/helper/crud.helper.repository", () => ({
    CrudHelper: {
        findOne: globals_1.jest.fn(),
        findAll: globals_1.jest.fn(),
        findByPk: globals_1.jest.fn(),
        createData: globals_1.jest.fn(),
        updateData: globals_1.jest.fn(),
    },
}));
(0, globals_1.describe)("adminService - Generic CRUD, Reject, Escalate, OTP & User Management", () => {
    (0, globals_1.beforeEach)(() => {
        globals_1.jest.clearAllMocks();
    });
    (0, globals_1.it)("getItemById, updateItem & deleteItem kiểm tra 404 ITEM_NOT_FOUND", async () => {
        globals_1.jest.mocked(crud_helper_repository_1.CrudHelper.findByPk).mockResolvedValueOnce(null);
        await (0, globals_1.expect)(adminService_1.adminService.getItemById({ model: {}, itemId: 1 })).rejects.toMatchObject({
            statusCode: 404,
            errorCode: "ITEM_NOT_FOUND",
        });
        globals_1.jest.mocked(crud_helper_repository_1.CrudHelper.updateData).mockResolvedValueOnce([0, []]);
        await (0, globals_1.expect)(adminService_1.adminService.updateItem({
            model: { primaryKeyAttributes: ["id"] },
            itemId: 1,
            dataUpdated: {},
        })).rejects.toMatchObject({ statusCode: 404 });
        globals_1.jest.mocked(crud_helper_repository_1.CrudHelper.findByPk).mockResolvedValueOnce(null);
        await (0, globals_1.expect)(adminService_1.adminService.deleteItem({ model: {}, itemId: 1 })).rejects.toMatchObject({
            statusCode: 404,
            errorCode: "ITEM_NOT_FOUND",
        });
    });
    (0, globals_1.it)("updateStatusOrder chặn status sai, đơn không pending, và xử lý luồng reject + thông báo", async () => {
        await (0, globals_1.expect)(adminService_1.adminService.updateStatusOrder({
            req: { user: { role: "admin" } },
            orderId: "DH1",
            newStatus: "invalid",
            rejectReason: "",
            senderId: 1,
        })).rejects.toMatchObject({ statusCode: 400, errorCode: "INVALID_STATUS" });
        globals_1.jest.mocked(adminRepository_1.adminRepository.findByOrderId).mockResolvedValueOnce({ status: "accept" });
        await (0, globals_1.expect)(adminService_1.adminService.updateStatusOrder({
            req: { user: { role: "admin" } },
            orderId: "DH1",
            newStatus: "reject",
            rejectReason: "Sai",
            senderId: 1,
        })).rejects.toMatchObject({ statusCode: 400, errorCode: "ORDER_NOT_PENDING" });
        const orderMock = {
            orderId: "DH1",
            userId: 8,
            orderSortValue: 1,
            status: "pending",
            User: { department: "Sale" },
            set: globals_1.jest.fn(),
            save: globals_1.jest.fn(),
        };
        globals_1.jest.mocked(adminRepository_1.adminRepository.findByOrderId).mockResolvedValueOnce(orderMock);
        globals_1.jest
            .mocked(user_1.User.findOne)
            .mockResolvedValueOnce({ userId: 1, fullName: "Admin", department: "Admin" });
        globals_1.jest.mocked(notification_1.NotificationModel.create).mockResolvedValueOnce({ notificationId: 101 });
        const emitMock = globals_1.jest.fn();
        const res = await adminService_1.adminService.updateStatusOrder({
            req: { user: { role: "admin" }, io: { to: globals_1.jest.fn(() => ({ emit: emitMock })) } },
            orderId: "DH1",
            newStatus: "reject",
            rejectReason: "Sai quy cách",
            senderId: 1,
        });
        (0, globals_1.expect)(res.message).toContain("successfully");
        (0, globals_1.expect)(emitMock).toHaveBeenCalledWith("new-notification", globals_1.expect.anything());
    });
    (0, globals_1.it)("escalateOrderToAdmin kiểm tra 404, 400 ORDER_NOT_PENDING, 409 ORDER_ALREADY_ESCALATED và thông báo admin", async () => {
        globals_1.jest.mocked(order_1.Order.findByPk).mockResolvedValueOnce(null);
        await (0, globals_1.expect)(adminService_1.adminService.escalateOrderToAdmin({ req: { user: {} }, orderId: "DH1" })).rejects.toMatchObject({ statusCode: 404 });
        globals_1.jest.mocked(order_1.Order.findByPk).mockResolvedValueOnce({ status: "accept" });
        await (0, globals_1.expect)(adminService_1.adminService.escalateOrderToAdmin({ req: { user: {} }, orderId: "DH1" })).rejects.toMatchObject({
            statusCode: 400,
            errorCode: "ORDER_NOT_PENDING",
        });
        globals_1.jest
            .mocked(order_1.Order.findByPk)
            .mockResolvedValueOnce({ status: "pending", isEscalated: true });
        await (0, globals_1.expect)(adminService_1.adminService.escalateOrderToAdmin({ req: { user: {} }, orderId: "DH1" })).rejects.toMatchObject({
            statusCode: 409,
            errorCode: "ORDER_ALREADY_ESCALATED",
        });
        const updateOrderMock = globals_1.jest.fn();
        globals_1.jest
            .mocked(order_1.Order.findByPk)
            .mockResolvedValueOnce({
            orderId: "DH1",
            status: "pending",
            isEscalated: false,
            update: updateOrderMock,
        });
        globals_1.jest
            .mocked(notificationRepository_1.notificationRepository.findAdminReceivers)
            .mockResolvedValueOnce([{ userId: 1, department: "Admin" }]);
        globals_1.jest.mocked(notification_1.NotificationModel.create).mockResolvedValueOnce({ notificationId: 102 });
        const res = await adminService_1.adminService.escalateOrderToAdmin({
            req: {
                user: { userId: 2, fullName: "QLKD", department: "Sale" },
                io: { to: globals_1.jest.fn(() => ({ emit: globals_1.jest.fn() })) },
            },
            orderId: "DH1",
        });
        (0, globals_1.expect)(updateOrderMock).toHaveBeenCalled();
        (0, globals_1.expect)(res.message).toContain("Admin");
    });
    (0, globals_1.it)("requestApprovalOTP lưu snapshot vào Redis TTL 1800s và trả 404 nếu thiếu đơn", async () => {
        globals_1.jest.mocked(order_1.Order.findByPk).mockResolvedValueOnce(null);
        await (0, globals_1.expect)(adminService_1.adminService.requestApprovalOTP({ orderId: "DH99", requesterName: "QLKD" })).rejects.toMatchObject({ statusCode: 404 });
        globals_1.jest.mocked(order_1.Order.findByPk).mockResolvedValueOnce({
            orderId: "DH1",
            customerId: "KH1",
            price: 1000,
            totalPrice: 10000,
            totalPriceVAT: 10000,
            Customer: { customerName: "KH A", payment: { hasCredit: false } },
        });
        globals_1.jest.mocked(debtRepository_1.debtRepository.getCustomerOverdueSummary).mockResolvedValue({
            hasOverdueDebt: false,
            maxOverdueDays: 0,
            totalOverdueAmount: 0,
            overdueOutboundCount: 0,
        });
        globals_1.jest
            .mocked(debtRepository_1.debtRepository.getGroupTotalByOrderGroup)
            .mockResolvedValue({ totalPriceVAT: 10000, itemCount: 1 });
        globals_1.jest.mocked(debtRepository_1.debtRepository.getApprovedDepositByOrderGroup).mockResolvedValue(0);
        await adminService_1.adminService.requestApprovalOTP({ orderId: "DH1", requesterName: "QLKD" });
        (0, globals_1.expect)(redis_connect_1.default.set).toHaveBeenCalledWith("order_otp_code:DH1", globals_1.expect.any(String), "EX", 1800);
    });
    (0, globals_1.it)("updateUserRole, updatePermissions, updateUserDepartment, resetPassword, deleteUserById", async () => {
        await (0, globals_1.expect)(adminService_1.adminService.updateUserRole(1, "superadmin")).rejects.toMatchObject({
            statusCode: 400,
            errorCode: "INVALID_ROLE",
        });
        const userMock = {
            userId: 2,
            role: "user",
            permissions: [],
            save: globals_1.jest.fn(),
            toJSON: () => ({ userId: 2, role: "admin", password: "x" }),
        };
        globals_1.jest.mocked(adminRepository_1.adminRepository.getUserByPk).mockResolvedValueOnce(userMock);
        const roleRes = await adminService_1.adminService.updateUserRole(2, "admin");
        (0, globals_1.expect)(userMock.permissions).toEqual(["all"]);
        (0, globals_1.expect)(roleRes.data).not.toHaveProperty("password");
        await (0, globals_1.expect)(adminService_1.adminService.updatePermissions(2, [])).rejects.toMatchObject({
            statusCode: 400,
            errorCode: "INVALID_PERMISSIONS_FORMAT",
        });
        await (0, globals_1.expect)(adminService_1.adminService.updatePermissions(2, ["invalid_perm"])).rejects.toMatchObject({
            statusCode: 400,
            errorCode: "INVALID_PERMISSIONS",
        });
        await (0, globals_1.expect)(adminService_1.adminService.updatePermissions(2, ["storekeeper", "invalid_perm"])).rejects.toMatchObject({
            statusCode: 400,
            errorCode: "INVALID_PERMISSIONS",
        });
        const permUserMock = {
            userId: 2,
            role: "user",
            department: "Delivery",
            permissions: ["read"],
            save: globals_1.jest.fn(),
        };
        globals_1.jest.mocked(adminRepository_1.adminRepository.getUserByPk).mockResolvedValueOnce(permUserMock);
        const permRes = await adminService_1.adminService.updatePermissions(2, ["storekeeper"]);
        (0, globals_1.expect)(permUserMock.permissions).toEqual(["storekeeper"]);
        (0, globals_1.expect)(permUserMock.save).toHaveBeenCalledTimes(1);
        (0, globals_1.expect)(permRes.message).toBe("Permissions updated successfully");
        await (0, globals_1.expect)(adminService_1.adminService.resetPassword([], "123")).rejects.toMatchObject({
            statusCode: 400,
            errorCode: "INVALID_INPUT",
        });
        globals_1.jest.mocked(crud_helper_repository_1.CrudHelper.updateData).mockResolvedValueOnce([0, []]);
        await (0, globals_1.expect)(adminService_1.adminService.resetPassword([99], "123")).rejects.toMatchObject({
            statusCode: 404,
            errorCode: "USER_NOT_FOUND",
        });
        globals_1.jest.mocked(adminRepository_1.adminRepository.getUserByPk).mockResolvedValueOnce(null);
        await (0, globals_1.expect)(adminService_1.adminService.deleteUserById(99)).rejects.toMatchObject({
            statusCode: 404,
            errorCode: "USER_NOT_FOUND",
        });
    });
});
(0, globals_1.describe)("adminPaperCodeService", () => {
    (0, globals_1.beforeEach)(() => {
        globals_1.jest.clearAllMocks();
    });
    (0, globals_1.it)("updateSupplier cascade transferCode sang companyCode & paperCode; toggleActiveSupplier 404", async () => {
        globals_1.jest.mocked(suppliers_1.Suppliers.findByPk).mockResolvedValueOnce(null);
        await (0, globals_1.expect)(adminPaperCodeService_1.adminPaperCodeService.toggleActiveSupplier({ supplierId: 99 })).rejects.toMatchObject({ statusCode: 404 });
        const spcUpdate = globals_1.jest.fn();
        const classUpdate = globals_1.jest.fn();
        globals_1.jest
            .mocked(suppliers_1.Suppliers.findByPk)
            .mockResolvedValueOnce({ supplierId: 1, transferCode: "OLD", update: globals_1.jest.fn() });
        globals_1.jest
            .mocked(supplierPaperCodes_1.SupplierPaperCodes.findAll)
            .mockResolvedValueOnce([
            { supplierPaperId: 10, PaperType: { paperCode: "M" }, update: spcUpdate },
        ]);
        globals_1.jest
            .mocked(paperClassifications_1.PaperClassifications.findAll)
            .mockResolvedValueOnce([
            {
                classificationId: 100,
                supplierPaperId: 10,
                basisWeight: { basisWeight: 95 },
                update: classUpdate,
            },
        ]);
        await adminPaperCodeService_1.adminPaperCodeService.updateSupplier({ supplierId: 1, data: { transferCode: " new " } });
        (0, globals_1.expect)(spcUpdate).toHaveBeenCalledWith({ companyCode: "MNEW" }, globals_1.expect.any(Object));
        (0, globals_1.expect)(classUpdate).toHaveBeenCalledWith({ paperCode: "MNEW095" }, globals_1.expect.any(Object));
    });
    (0, globals_1.it)("createPaperClassification & updateSupplierPaperCode kiểm tra 404 FK và padStart 3 số", async () => {
        globals_1.jest.mocked(supplierPaperCodes_1.SupplierPaperCodes.findAll).mockResolvedValueOnce([]);
        globals_1.jest
            .mocked(paperBasisWeights_1.PaperBasisWeights.findAll)
            .mockResolvedValueOnce([{ basisWeightId: 1, basisWeight: 80 }]);
        await (0, globals_1.expect)(adminPaperCodeService_1.adminPaperCodeService.createPaperClassification([
            { supplierPaperId: 99, basisWeightId: 1 },
        ])).rejects.toMatchObject({
            statusCode: 404,
            errorCode: "SUPPLIER_PAPER_NOT_FOUND",
        });
        globals_1.jest
            .mocked(supplierPaperCodes_1.SupplierPaperCodes.findAll)
            .mockResolvedValueOnce([
            { supplierPaperId: 5, companyCode: "MAB", PaperType: { paperCode: "M" } },
        ]);
        globals_1.jest
            .mocked(paperBasisWeights_1.PaperBasisWeights.findAll)
            .mockResolvedValueOnce([{ basisWeightId: 1, basisWeight: 80 }]);
        await adminPaperCodeService_1.adminPaperCodeService.createPaperClassification([
            { supplierPaperId: 5, basisWeightId: 1 },
        ]);
        (0, globals_1.expect)(paperClassifications_1.PaperClassifications.bulkCreate).toHaveBeenCalledWith([globals_1.expect.objectContaining({ paperCode: "MAB080", weightCategory: "M080" })], globals_1.expect.any(Object));
    });
});
(0, globals_1.describe)("adminCriteriaService, adminCriteriaCheckService & actionPlanService", () => {
    (0, globals_1.beforeEach)(() => {
        globals_1.jest.clearAllMocks();
    });
    (0, globals_1.it)("adminCriteriaService & adminCriteriaCheckService chọn đúng model và ném 404 CRITERIA_NOT_FOUND", async () => {
        await (0, globals_1.expect)(adminCriteriaService_1.adminCriteriaService.updateCriteria(1, {})).rejects.toMatchObject({
            statusCode: 404,
            errorCode: "CRITERIA_NOT_FOUND",
        });
        const created = await adminCriteriaService_1.adminCriteriaService.createNewCriteria({
            processType: "paper",
            criteriaCode: "K1",
            criteriaName: "Kiểm tra 1",
            isRequired: true,
        });
        (0, globals_1.expect)(created.data.criteriaCode).toBe("K1");
        await adminCriteriaCheckService_1.adminCriteriaCheckService.getAllCriteriaCheck("true", "Máy 1800");
        await adminCriteriaCheckService_1.adminCriteriaCheckService.getAllCriteriaCheck("false");
        (0, globals_1.expect)(masterDictionary_1.MasterDictionary.findAll).toHaveBeenCalledTimes(2);
    });
    (0, globals_1.it)("actionPlanService: getYearlyActionPlan (cache/DB), saveYearlyTargets & captureDebtSnapshot (cron ngày 1/15)", async () => {
        globals_1.jest
            .mocked(redis_connect_1.safeRedis.get)
            .mockResolvedValueOnce(JSON.stringify({ year: 2025, fromCache: true }));
        const cached = await actionPlanService_1.actionPlanService.getYearlyActionPlan({ year: 2025 });
        (0, globals_1.expect)(cached.year).toBe(2025);
        globals_1.jest.mocked(redis_connect_1.safeRedis.get).mockResolvedValueOnce(null);
        globals_1.jest.mocked(actionPlanRepository_1.actionPlanRepository.getTargetsByYear).mockResolvedValueOnce([]);
        globals_1.jest.mocked(actionPlanRepository_1.actionPlanRepository.getOutboundsForYear).mockResolvedValueOnce([]);
        globals_1.jest.mocked(actionPlanRepository_1.actionPlanRepository.getPlanningPapersForYear).mockResolvedValueOnce([]);
        globals_1.jest.mocked(actionPlanRepository_1.actionPlanRepository.getProductionHoursByShiftYear).mockResolvedValueOnce([]);
        globals_1.jest.mocked(actionPlanRepository_1.actionPlanRepository.getDebtSnapshotsByYear).mockResolvedValueOnce([]);
        await actionPlanService_1.actionPlanService.getYearlyActionPlan({ year: 2024 });
        (0, globals_1.expect)(redis_connect_1.safeRedis.set).toHaveBeenCalledWith(globals_1.expect.any(String), globals_1.expect.any(String), "EX", 604800);
        const skipRes = await actionPlanService_1.actionPlanService.captureDebtSnapshot({
            snapshotDate: new Date("2026-05-10T05:00:00Z"),
            isCron: true,
        });
        (0, globals_1.expect)(skipRes.message).toContain("không phải ngày chốt");
        (0, globals_1.expect)(actionPlanDebtSnapshot_1.ActionPlanDebtSnapshot.upsert).not.toHaveBeenCalled();
        globals_1.jest.mocked(debtRepository_1.debtRepository.findOutboundUnpaid).mockResolvedValueOnce([]);
        await actionPlanService_1.actionPlanService.captureDebtSnapshot({
            snapshotDate: new Date("2026-05-15T05:00:00Z"),
            isCron: true,
        });
        (0, globals_1.expect)(actionPlanDebtSnapshot_1.ActionPlanDebtSnapshot.upsert).toHaveBeenCalledWith(globals_1.expect.objectContaining({ year: 2026, month: 5, closingDay: 15 }));
        await actionPlanService_1.actionPlanService.saveYearlyTargets({
            year: 2026,
            targetsList: [{ month: 1, targetRevenue: 100 }],
        });
        (0, globals_1.expect)(actionPlanTarget_1.ActionPlanTarget.bulkCreate).toHaveBeenCalled();
        (0, globals_1.expect)(redis_connect_1.safeRedis.del).toHaveBeenCalled();
    });
});
//# sourceMappingURL=admin.test.js.map