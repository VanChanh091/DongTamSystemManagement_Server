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
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const bcrypt_1 = __importDefault(require("bcrypt"));
const jsonwebtoken_1 = __importDefault(require("jsonwebtoken"));
const redis_connect_1 = __importStar(require("../assets/configs/connect/redis.connect"));
const authRepository_1 = require("../repository/authRepository");
const userRepository_1 = require("../repository/userRepository");
const sendMail_1 = __importDefault(require("../utils/sendMail"));
const converToWebp_1 = require("../utils/image/converToWebp");
const user_1 = require("../models/user/user");
const authService_1 = require("../service/authService");
const userService_1 = require("../service/userService");
const jwtHelper_1 = __importDefault(require("../middlewares/jwtHelper"));
const authMiddleware_1 = __importDefault(require("../middlewares/authMiddleware"));
const permissionMiddleware_1 = require("../middlewares/permissionMiddleware");
const authScopeHelper_1 = require("../utils/helper/authScopeHelper");
const globals_1 = require("@jest/globals");
globals_1.jest.mock("bcrypt", () => ({
    __esModule: true,
    default: { genSalt: globals_1.jest.fn(), hash: globals_1.jest.fn(), compare: globals_1.jest.fn() },
}));
globals_1.jest.mock("jsonwebtoken", () => ({
    __esModule: true,
    default: { sign: globals_1.jest.fn(), verify: globals_1.jest.fn() },
}));
globals_1.jest.mock("../assets/configs/connect/redis.connect", () => {
    const client = { get: globals_1.jest.fn(), setex: globals_1.jest.fn(), del: globals_1.jest.fn() };
    const safeDel = globals_1.jest.fn();
    const safeGet = globals_1.jest.fn();
    return {
        __esModule: true,
        default: client,
        execRedisOtp: globals_1.jest.fn(async (fn) => fn()),
        safeRedis: { get: safeGet, del: safeDel },
    };
});
globals_1.jest.mock("../repository/authRepository", () => ({
    authRepository: { findUserByEmail: globals_1.jest.fn(), createUser: globals_1.jest.fn(), updatePassword: globals_1.jest.fn() },
}));
globals_1.jest.mock("../repository/userRepository", () => ({
    userRepository: { findUserById: globals_1.jest.fn() },
}));
globals_1.jest.mock("../utils/sendMail", () => ({ __esModule: true, default: globals_1.jest.fn() }));
globals_1.jest.mock("../utils/image/converToWebp", () => ({
    convertToWebp: globals_1.jest.fn(),
    uploadImageToCloudinary: globals_1.jest.fn(),
}));
globals_1.jest.mock("../models/user/user", () => ({ User: { findByPk: globals_1.jest.fn() } }));
const mockRes = () => {
    const res = {};
    res.status = globals_1.jest.fn().mockReturnValue(res);
    res.json = globals_1.jest.fn().mockReturnValue(res);
    return res;
};
(0, globals_1.describe)("authService", () => {
    const mockedRepo = globals_1.jest.mocked(authRepository_1.authRepository);
    const mockedBcrypt = globals_1.jest.mocked(bcrypt_1.default);
    const mockedRedis = redis_connect_1.default;
    (0, globals_1.beforeEach)(() => {
        globals_1.jest.clearAllMocks();
        mockedBcrypt.genSalt.mockResolvedValue("salt");
        mockedBcrypt.hash.mockResolvedValue("hashed_pw");
        mockedBcrypt.compare.mockResolvedValue(true);
        mockedRedis.setex.mockResolvedValue("OK");
        mockedRedis.del.mockResolvedValue(1);
    });
    (0, globals_1.describe)("getOtpCode", () => {
        (0, globals_1.it)("tạo OTP 4 chữ số, lưu Redis TTL 600s và bỏ qua lỗi gửi mail", async () => {
            globals_1.jest.spyOn(Math, "random").mockReturnValueOnce(0.5);
            sendMail_1.default.mockRejectedValueOnce(new Error("SMTP timeout"));
            const res = await authService_1.authService.getOtpCode("test@dongtam.vn");
            (0, globals_1.expect)(mockedRedis.setex).toHaveBeenCalledWith("user:test@dongtam.vn", 600, JSON.stringify({ email: "test@dongtam.vn", otp: 5500 }));
            (0, globals_1.expect)(res.message).toContain("5500");
            globals_1.jest.restoreAllMocks();
        });
        (0, globals_1.it)("ném ServerError 500 khi Redis lỗi", async () => {
            mockedRedis.setex.mockRejectedValueOnce(new Error("Redis down"));
            await (0, globals_1.expect)(authService_1.authService.getOtpCode("a@b.com")).rejects.toMatchObject({ statusCode: 500 });
        });
    });
    (0, globals_1.describe)("register", () => {
        const validPayload = {
            fullName: "Nguyễn Văn A",
            email: "a@dongtam.vn",
            password: "Password123",
            confirmPW: "Password123",
            otpInput: 1234,
        };
        (0, globals_1.it)("đăng ký thành công, băm mật khẩu và xóa OTP Redis", async () => {
            mockedRepo.findUserByEmail.mockResolvedValue(null);
            mockedRedis.get.mockResolvedValue(JSON.stringify({ email: "a@dongtam.vn", otp: 1234 }));
            mockedRepo.createUser.mockResolvedValue({ userId: 1 });
            const res = await authService_1.authService.register(validPayload);
            (0, globals_1.expect)(mockedRepo.createUser).toHaveBeenCalledWith({
                fullName: "Nguyễn Văn A",
                email: "a@dongtam.vn",
                password: "hashed_pw",
            });
            (0, globals_1.expect)(redis_connect_1.safeRedis.del).toHaveBeenCalledWith("user:a@dongtam.vn");
            (0, globals_1.expect)(res).toEqual({ message: "Đăng ký thành công!" });
        });
        (0, globals_1.it)("chặn trùng email (409), lệch mật khẩu (400), OTP hết hạn/sai (401)", async () => {
            mockedRepo.findUserByEmail.mockResolvedValueOnce({ userId: 1 });
            await (0, globals_1.expect)(authService_1.authService.register(validPayload)).rejects.toMatchObject({
                statusCode: 409,
                errorCode: "EMAIL_ALREADY_EXISTS",
            });
            mockedRepo.findUserByEmail.mockResolvedValue(null);
            await (0, globals_1.expect)(authService_1.authService.register({ ...validPayload, confirmPW: "Khac" })).rejects.toMatchObject({
                statusCode: 400,
                errorCode: "PASSWORD_MISMATCH",
            });
            mockedRedis.get.mockResolvedValueOnce(null);
            await (0, globals_1.expect)(authService_1.authService.register(validPayload)).rejects.toMatchObject({
                statusCode: 401,
                errorCode: "INVALID_OTP",
            });
            mockedRedis.get.mockResolvedValueOnce(JSON.stringify({ email: "a@dongtam.vn", otp: 9999 }));
            await (0, globals_1.expect)(authService_1.authService.register(validPayload)).rejects.toMatchObject({
                statusCode: 401,
                errorCode: "INVALID_OTP",
            });
        });
    });
    (0, globals_1.describe)("login, verifyOTPChangePassword & changePassword", () => {
        (0, globals_1.it)("login thành công, chặn 404 EMAIL_NOT_FOUND và 401 INVALID_PASSWORD", async () => {
            jsonwebtoken_1.default.sign.mockReturnValue("jwt_token");
            mockedRepo.findUserByEmail.mockResolvedValueOnce(null);
            await (0, globals_1.expect)(authService_1.authService.login("u@dongtam.vn", "123")).rejects.toMatchObject({
                statusCode: 404,
                errorCode: "EMAIL_NOT_FOUND",
            });
            mockedRepo.findUserByEmail.mockResolvedValueOnce({ password: "hash" });
            mockedBcrypt.compare.mockResolvedValueOnce(false);
            await (0, globals_1.expect)(authService_1.authService.login("u@dongtam.vn", "wrong")).rejects.toMatchObject({
                statusCode: 401,
                errorCode: "INVALID_PASSWORD",
            });
            mockedRepo.findUserByEmail.mockResolvedValueOnce({
                userId: 10,
                email: "u@dongtam.vn",
                password: "hash",
                role: "manager",
                department: "Sale",
                permissions: ["sale"],
            });
            const ok = await authService_1.authService.login("u@dongtam.vn", "123");
            (0, globals_1.expect)(ok.token).toBe("jwt_token");
        });
        (0, globals_1.it)("verifyOTPChangePassword & changePassword kiểm tra biên OTP 1000, Redis session và khớp mật khẩu", async () => {
            mockedRepo.findUserByEmail.mockResolvedValueOnce(null);
            await (0, globals_1.expect)(authService_1.authService.verifyOTPChangePassword("x@y.com", 1000)).rejects.toMatchObject({
                statusCode: 404,
            });
            mockedRepo.findUserByEmail.mockResolvedValue({ userId: 1 });
            mockedRedis.get.mockResolvedValueOnce(JSON.stringify({ otp: 1000 }));
            (0, globals_1.expect)(await authService_1.authService.verifyOTPChangePassword("x@y.com", 1000)).toEqual({
                message: "Xác thực thành công!",
            });
            mockedRedis.get.mockResolvedValueOnce(null);
            await (0, globals_1.expect)(authService_1.authService.changePassword("x@y.com", "a", "a")).rejects.toMatchObject({
                statusCode: 401,
                errorCode: "INVALID_EMAIL",
            });
            mockedRedis.get.mockResolvedValueOnce(JSON.stringify({ otp: 1234 }));
            await (0, globals_1.expect)(authService_1.authService.changePassword("x@y.com", "a", "b")).rejects.toMatchObject({
                statusCode: 400,
                errorCode: "PASSWORD_MISMATCH",
            });
            mockedRedis.get.mockResolvedValueOnce(JSON.stringify({ otp: 1234 }));
            await authService_1.authService.changePassword("x@y.com", "newPw", "newPw");
            (0, globals_1.expect)(mockedRepo.updatePassword).toHaveBeenCalledWith("x@y.com", "hashed_pw");
            (0, globals_1.expect)(redis_connect_1.safeRedis.del).toHaveBeenCalledWith("user:x@y.com");
        });
    });
});
(0, globals_1.describe)("userService.updateProfile", () => {
    (0, globals_1.beforeEach)(() => {
        globals_1.jest.clearAllMocks();
        bcrypt_1.default.hash.mockResolvedValue("hashed_new");
    });
    (0, globals_1.it)("cập nhật hồ sơ + upload avatar webp + xóa password khỏi response + xóa cache", async () => {
        const updateMock = globals_1.jest.fn(async () => undefined);
        userRepository_1.userRepository.findUserById
            .mockResolvedValueOnce({ userId: 5, fullName: "Nguyễn Văn Á", update: updateMock })
            .mockResolvedValueOnce({
            toJSON: () => ({
                userId: 5,
                fullName: "Nguyễn Văn Á",
                password: "secret",
                avatar: "https://cdn/a.webp",
            }),
        });
        converToWebp_1.convertToWebp.mockResolvedValue(Buffer.from("webp"));
        converToWebp_1.uploadImageToCloudinary.mockResolvedValue({
            secure_url: "https://cdn/a.webp",
        });
        const res = await userService_1.userService.updateProfile({
            req: { file: { buffer: Buffer.from("raw") } },
            userId: 5,
            newPassword: "123",
            userUpdated: { fullName: "Nguyễn Văn Á" },
        });
        (0, globals_1.expect)(converToWebp_1.uploadImageToCloudinary).toHaveBeenCalledWith({
            buffer: globals_1.expect.any(Buffer),
            folder: "users",
            publicId: "Nguyen_Van_A-userId:5",
        });
        (0, globals_1.expect)(redis_connect_1.safeRedis.del).toHaveBeenCalledWith("users:all");
        (0, globals_1.expect)(res.data).not.toHaveProperty("password");
    });
    (0, globals_1.it)("ném 404 USER_NOT_FOUND và 500 khi JSON sai", async () => {
        userRepository_1.userRepository.findUserById.mockResolvedValueOnce(null);
        await (0, globals_1.expect)(userService_1.userService.updateProfile({ req: {}, userId: 99, newPassword: "", userUpdated: "{}" })).rejects.toMatchObject({ statusCode: 404, errorCode: "USER_NOT_FOUND" });
        await (0, globals_1.expect)(userService_1.userService.updateProfile({
            req: {},
            userId: 1,
            newPassword: "",
            userUpdated: "{bad",
        })).rejects.toMatchObject({ statusCode: 500 });
    });
});
(0, globals_1.describe)("jwtHelper, authMiddleware, permissionMiddleware & authScopeHelper", () => {
    const origEnv = { ...process.env };
    (0, globals_1.beforeEach)(() => {
        globals_1.jest.clearAllMocks();
        process.env = { ...origEnv, NODE_ENV: "development", SECRET_KEY_DEV: "dev_secret" };
    });
    (0, globals_1.afterEach)(() => {
        process.env = { ...origEnv };
    });
    (0, globals_1.it)("generateToken & authenticate xử lý đầy đủ trường hợp token", async () => {
        jsonwebtoken_1.default.sign.mockReturnValue("signed_jwt");
        (0, globals_1.expect)((0, jwtHelper_1.default)({ userId: 1, role: "admin", department: "Admin" })).toBe("signed_jwt");
        const next = globals_1.jest.fn();
        const res1 = mockRes();
        await (0, authMiddleware_1.default)({ headers: {} }, res1, next);
        (0, globals_1.expect)(res1.status).toHaveBeenCalledWith(401);
        jsonwebtoken_1.default.verify.mockImplementationOnce(() => {
            throw Object.assign(new Error("exp"), { name: "TokenExpiredError" });
        });
        const resExp = mockRes();
        await (0, authMiddleware_1.default)({ headers: { authorization: "Bearer x" } }, resExp, next);
        (0, globals_1.expect)(resExp.json).toHaveBeenCalledWith({ message: "Token expired" });
        jsonwebtoken_1.default.verify.mockReturnValueOnce({ userId: 7 });
        user_1.User.findByPk.mockResolvedValueOnce({
            userId: 7,
            role: "user",
            permissions: ["sale"],
            email: "s@dt.vn",
            fullName: "Sale",
            department: "Sale",
        });
        const reqOk = { headers: { authorization: "Bearer valid" } };
        await (0, authMiddleware_1.default)(reqOk, mockRes(), next);
        (0, globals_1.expect)(next).toHaveBeenCalledTimes(1);
        (0, globals_1.expect)(reqOk.user.userId).toBe(7);
    });
    (0, globals_1.it)("authorizeRole, authorizeAccess, authorizeAnyPermission & getEffectiveScope", () => {
        const next = globals_1.jest.fn();
        const res403 = mockRes();
        (0, permissionMiddleware_1.authorizeRole)(["admin"])({ user: { role: "user" } }, res403, next);
        (0, globals_1.expect)(res403.status).toHaveBeenCalledWith(403);
        const resDept = mockRes();
        (0, permissionMiddleware_1.authorizeAccess)({ departments: ["Sale"], requireDept: true })({ user: { role: "user", department: "QC", permissions: ["sale"] } }, resDept, next);
        (0, globals_1.expect)(resDept.json).toHaveBeenCalledWith(globals_1.expect.objectContaining({ errorCode: "DEPARTMENT_RESTRICTED" }));
        (0, permissionMiddleware_1.authorizeAccess)({ departments: ["sale"] })({ user: { role: "manager", department: "SALE", permissions: [] } }, mockRes(), next);
        (0, globals_1.expect)(next).toHaveBeenCalledTimes(1);
        const resAny = mockRes();
        (0, permissionMiddleware_1.authorizeAnyPermission)(["QC"])({ user: { role: "user", permissions: ["sale"] } }, resAny, next);
        (0, globals_1.expect)(resAny.status).toHaveBeenCalledWith(403);
        (0, globals_1.expect)((0, authScopeHelper_1.getEffectiveScope)({ user: { userId: 1, role: "admin" }, targetDepartment: "Sale" }).scope).toBe("ALL");
        (0, globals_1.expect)((0, authScopeHelper_1.getEffectiveScope)({
            user: { userId: 3, role: "user", department: "Accountant", permissions: ["view_sale"] },
            targetDepartment: "Sale",
            crossPermissions: ["view_sale"],
        })).toEqual({ scope: "CROSS_VIEW", isReadOnly: true });
    });
    (0, globals_1.it)("blockReadOnlyRole & authorizeAccess cho role auditor (chỉ xem)", () => {
        const next = globals_1.jest.fn();
        // GET bình thường -> được phép
        (0, permissionMiddleware_1.blockReadOnlyRole)({ user: { role: "auditor" }, method: "GET", originalUrl: "/api/order/accept" }, mockRes(), next);
        (0, globals_1.expect)(next).toHaveBeenCalledTimes(1);
        // POST / export -> bị chặn 403 READ_ONLY_ROLE
        const resPost = mockRes();
        (0, permissionMiddleware_1.blockReadOnlyRole)({ user: { role: "auditor" }, method: "POST", originalUrl: "/api/report/export-paper" }, resPost, next);
        (0, globals_1.expect)(resPost.status).toHaveBeenCalledWith(403);
        (0, globals_1.expect)(resPost.json).toHaveBeenCalledWith(globals_1.expect.objectContaining({ errorCode: "READ_ONLY_ROLE" }));
        // GET side-effect (meilisearch / test-push / test-crash) -> bị chặn 403
        const resMeili = mockRes();
        (0, permissionMiddleware_1.blockReadOnlyRole)({
            user: { role: "auditor" },
            method: "GET",
            originalUrl: "/api/meilisearch/orders?isDeleteAll=true",
        }, resMeili, next);
        (0, globals_1.expect)(resMeili.status).toHaveBeenCalledWith(403);
        // authorizeAccess cho phép auditor trên GET kể cả route admin
        (0, permissionMiddleware_1.authorizeAccess)({})({ user: { role: "auditor", department: "none", permissions: [] }, method: "GET" }, mockRes(), next);
        (0, globals_1.expect)(next).toHaveBeenCalledTimes(2);
        // authorizeAccess chặn auditor trên PUT/DELETE
        const resPut = mockRes();
        (0, permissionMiddleware_1.authorizeAccess)({})({ user: { role: "auditor", department: "none", permissions: [] }, method: "PUT" }, resPut, next);
        (0, globals_1.expect)(resPut.status).toHaveBeenCalledWith(403);
    });
});
//# sourceMappingURL=authAndMiddleware.test.js.map