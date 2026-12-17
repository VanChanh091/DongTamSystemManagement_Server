import bcrypt from "bcrypt";
import jwt from "jsonwebtoken";
import redisCache, { safeRedis } from "../assets/configs/connect/redis.connect";
import { authRepository } from "../repository/authRepository";
import { userRepository } from "../repository/userRepository";
import sendEmail from "../utils/sendMail";
import { convertToWebp, uploadImageToCloudinary } from "../utils/image/converToWebp";
import { User } from "../models/user/user";
import { authService } from "../service/authService";
import { userService } from "../service/userService";
import generateToken from "../middlewares/jwtHelper";
import authenticate from "../middlewares/authMiddleware";
import {
  authorizeRole,
  authorizeAccess,
  authorizeAnyPermission,
  blockReadOnlyRole,
} from "../middlewares/permissionMiddleware";
import { getEffectiveScope } from "../utils/helper/authScopeHelper";
import { jest, describe, it, expect, beforeEach, afterEach } from "@jest/globals";

jest.mock("bcrypt", () => ({
  __esModule: true,
  default: { genSalt: jest.fn(), hash: jest.fn(), compare: jest.fn() },
}));
jest.mock("jsonwebtoken", () => ({
  __esModule: true,
  default: { sign: jest.fn(), verify: jest.fn() },
}));
jest.mock("../assets/configs/connect/redis.connect", () => {
  const client = { get: jest.fn(), setex: jest.fn(), del: jest.fn() };
  const safeDel = jest.fn();
  const safeGet = jest.fn();
  return {
    __esModule: true,
    default: client,
    execRedisOtp: jest.fn(async (fn: () => Promise<any>) => fn()),
    safeRedis: { get: safeGet, del: safeDel },
  };
});
jest.mock("../repository/authRepository", () => ({
  authRepository: { findUserByEmail: jest.fn(), createUser: jest.fn(), updatePassword: jest.fn() },
}));
jest.mock("../repository/userRepository", () => ({
  userRepository: { findUserById: jest.fn() },
}));
jest.mock("../utils/sendMail", () => ({ __esModule: true, default: jest.fn() }));
jest.mock("../utils/image/converToWebp", () => ({
  convertToWebp: jest.fn(),
  uploadImageToCloudinary: jest.fn(),
}));
jest.mock("../models/user/user", () => ({ User: { findByPk: jest.fn() } }));

const mockRes = () => {
  const res: any = {};
  res.status = jest.fn().mockReturnValue(res);
  res.json = jest.fn().mockReturnValue(res);
  return res;
};

describe("authService", () => {
  const mockedRepo = jest.mocked(authRepository);
  const mockedBcrypt = jest.mocked(bcrypt);
  const mockedRedis = redisCache as unknown as {
    get: jest.Mock<(...args: any[]) => Promise<any>>;
    setex: jest.Mock<(...args: any[]) => Promise<any>>;
    del: jest.Mock<(...args: any[]) => Promise<any>>;
  };

  beforeEach(() => {
    jest.clearAllMocks();
    (mockedBcrypt.genSalt as jest.Mock<any>).mockResolvedValue("salt");
    (mockedBcrypt.hash as jest.Mock<any>).mockResolvedValue("hashed_pw");
    (mockedBcrypt.compare as jest.Mock<any>).mockResolvedValue(true);
    mockedRedis.setex.mockResolvedValue("OK");
    mockedRedis.del.mockResolvedValue(1);
  });

  describe("getOtpCode", () => {
    it("tạo OTP 4 chữ số, lưu Redis TTL 600s và bỏ qua lỗi gửi mail", async () => {
      jest.spyOn(Math, "random").mockReturnValueOnce(0.5);
      (sendEmail as jest.Mock<any>).mockRejectedValueOnce(new Error("SMTP timeout"));

      const res = await authService.getOtpCode("test@dongtam.vn");
      expect(mockedRedis.setex).toHaveBeenCalledWith(
        "user:test@dongtam.vn",
        600,
        JSON.stringify({ email: "test@dongtam.vn", otp: 5500 }),
      );
      expect(res.message).toContain("5500");
      jest.restoreAllMocks();
    });

    it("ném ServerError 500 khi Redis lỗi", async () => {
      mockedRedis.setex.mockRejectedValueOnce(new Error("Redis down"));
      await expect(authService.getOtpCode("a@b.com")).rejects.toMatchObject({ statusCode: 500 });
    });
  });

  describe("register", () => {
    const validPayload = {
      fullName: "Nguyễn Văn A",
      email: "a@dongtam.vn",
      password: "Password123",
      confirmPW: "Password123",
      otpInput: 1234,
    };

    it("đăng ký thành công, băm mật khẩu và xóa OTP Redis", async () => {
      mockedRepo.findUserByEmail.mockResolvedValue(null as any);
      mockedRedis.get.mockResolvedValue(JSON.stringify({ email: "a@dongtam.vn", otp: 1234 }));
      mockedRepo.createUser.mockResolvedValue({ userId: 1 } as any);

      const res = await authService.register(validPayload);
      expect(mockedRepo.createUser).toHaveBeenCalledWith({
        fullName: "Nguyễn Văn A",
        email: "a@dongtam.vn",
        password: "hashed_pw",
      });
      expect(safeRedis.del).toHaveBeenCalledWith("user:a@dongtam.vn");
      expect(res).toEqual({ message: "Đăng ký thành công!" });
    });

    it("chặn trùng email (409), lệch mật khẩu (400), OTP hết hạn/sai (401)", async () => {
      mockedRepo.findUserByEmail.mockResolvedValueOnce({ userId: 1 } as any);
      await expect(authService.register(validPayload)).rejects.toMatchObject({
        statusCode: 409,
        errorCode: "EMAIL_ALREADY_EXISTS",
      });

      mockedRepo.findUserByEmail.mockResolvedValue(null as any);
      await expect(
        authService.register({ ...validPayload, confirmPW: "Khac" }),
      ).rejects.toMatchObject({
        statusCode: 400,
        errorCode: "PASSWORD_MISMATCH",
      });

      mockedRedis.get.mockResolvedValueOnce(null);
      await expect(authService.register(validPayload)).rejects.toMatchObject({
        statusCode: 401,
        errorCode: "INVALID_OTP",
      });

      mockedRedis.get.mockResolvedValueOnce(JSON.stringify({ email: "a@dongtam.vn", otp: 9999 }));
      await expect(authService.register(validPayload)).rejects.toMatchObject({
        statusCode: 401,
        errorCode: "INVALID_OTP",
      });
    });
  });

  describe("login, verifyOTPChangePassword & changePassword", () => {
    it("login thành công, chặn 404 EMAIL_NOT_FOUND và 401 INVALID_PASSWORD", async () => {
      (jwt.sign as jest.Mock<any>).mockReturnValue("jwt_token");
      mockedRepo.findUserByEmail.mockResolvedValueOnce(null as any);
      await expect(authService.login("u@dongtam.vn", "123")).rejects.toMatchObject({
        statusCode: 404,
        errorCode: "EMAIL_NOT_FOUND",
      });

      mockedRepo.findUserByEmail.mockResolvedValueOnce({ password: "hash" } as any);
      (mockedBcrypt.compare as jest.Mock<any>).mockResolvedValueOnce(false);
      await expect(authService.login("u@dongtam.vn", "wrong")).rejects.toMatchObject({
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
      } as any);
      const ok = await authService.login("u@dongtam.vn", "123");
      expect(ok.token).toBe("jwt_token");
    });

    it("verifyOTPChangePassword & changePassword kiểm tra biên OTP 1000, Redis session và khớp mật khẩu", async () => {
      mockedRepo.findUserByEmail.mockResolvedValueOnce(null as any);
      await expect(authService.verifyOTPChangePassword("x@y.com", 1000)).rejects.toMatchObject({
        statusCode: 404,
      });

      mockedRepo.findUserByEmail.mockResolvedValue({ userId: 1 } as any);
      mockedRedis.get.mockResolvedValueOnce(JSON.stringify({ otp: 1000 }));
      expect(await authService.verifyOTPChangePassword("x@y.com", 1000)).toEqual({
        message: "Xác thực thành công!",
      });

      mockedRedis.get.mockResolvedValueOnce(null);
      await expect(authService.changePassword("x@y.com", "a", "a")).rejects.toMatchObject({
        statusCode: 401,
        errorCode: "INVALID_EMAIL",
      });

      mockedRedis.get.mockResolvedValueOnce(JSON.stringify({ otp: 1234 }));
      await expect(authService.changePassword("x@y.com", "a", "b")).rejects.toMatchObject({
        statusCode: 400,
        errorCode: "PASSWORD_MISMATCH",
      });

      mockedRedis.get.mockResolvedValueOnce(JSON.stringify({ otp: 1234 }));
      await authService.changePassword("x@y.com", "newPw", "newPw");
      expect(mockedRepo.updatePassword).toHaveBeenCalledWith("x@y.com", "hashed_pw");
      expect(safeRedis.del).toHaveBeenCalledWith("user:x@y.com");
    });
  });
});

describe("userService.updateProfile", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (bcrypt.hash as jest.Mock<any>).mockResolvedValue("hashed_new");
  });

  it("cập nhật hồ sơ + upload avatar webp + xóa password khỏi response + xóa cache", async () => {
    const updateMock = jest.fn(async () => undefined);
    (userRepository.findUserById as jest.Mock<any>)
      .mockResolvedValueOnce({ userId: 5, fullName: "Nguyễn Văn Á", update: updateMock })
      .mockResolvedValueOnce({
        toJSON: () => ({
          userId: 5,
          fullName: "Nguyễn Văn Á",
          password: "secret",
          avatar: "https://cdn/a.webp",
        }),
      });
    (convertToWebp as jest.Mock<any>).mockResolvedValue(Buffer.from("webp"));
    (uploadImageToCloudinary as jest.Mock<any>).mockResolvedValue({
      secure_url: "https://cdn/a.webp",
    });

    const res = await userService.updateProfile({
      req: { file: { buffer: Buffer.from("raw") } } as any,
      userId: 5,
      newPassword: "123",
      userUpdated: { fullName: "Nguyễn Văn Á" },
    });

    expect(uploadImageToCloudinary).toHaveBeenCalledWith({
      buffer: expect.any(Buffer),
      folder: "users",
      publicId: "Nguyen_Van_A-userId:5",
    });
    expect(safeRedis.del).toHaveBeenCalledWith("users:all");
    expect(res.data).not.toHaveProperty("password");
  });

  it("ném 404 USER_NOT_FOUND và 500 khi JSON sai", async () => {
    (userRepository.findUserById as jest.Mock<any>).mockResolvedValueOnce(null);
    await expect(
      userService.updateProfile({ req: {} as any, userId: 99, newPassword: "", userUpdated: "{}" }),
    ).rejects.toMatchObject({ statusCode: 404, errorCode: "USER_NOT_FOUND" });

    await expect(
      userService.updateProfile({
        req: {} as any,
        userId: 1,
        newPassword: "",
        userUpdated: "{bad",
      }),
    ).rejects.toMatchObject({ statusCode: 500 });
  });
});

describe("jwtHelper, authMiddleware, permissionMiddleware & authScopeHelper", () => {
  const origEnv = { ...process.env };
  beforeEach(() => {
    jest.clearAllMocks();
    process.env = { ...origEnv, NODE_ENV: "development", SECRET_KEY_DEV: "dev_secret" };
  });
  afterEach(() => {
    process.env = { ...origEnv };
  });

  it("generateToken & authenticate xử lý đầy đủ trường hợp token", async () => {
    (jwt.sign as jest.Mock<any>).mockReturnValue("signed_jwt");
    expect(generateToken({ userId: 1, role: "admin", department: "Admin" })).toBe("signed_jwt");

    const next = jest.fn();
    const res1 = mockRes();
    await authenticate({ headers: {} } as any, res1, next);
    expect(res1.status).toHaveBeenCalledWith(401);

    (jwt.verify as jest.Mock<any>).mockImplementationOnce(() => {
      throw Object.assign(new Error("exp"), { name: "TokenExpiredError" });
    });
    const resExp = mockRes();
    await authenticate({ headers: { authorization: "Bearer x" } } as any, resExp, next);
    expect(resExp.json).toHaveBeenCalledWith({ message: "Token expired" });

    (jwt.verify as jest.Mock<any>).mockReturnValueOnce({ userId: 7 });
    (User.findByPk as jest.Mock<any>).mockResolvedValueOnce({
      userId: 7,
      role: "user",
      permissions: ["sale"],
      email: "s@dt.vn",
      fullName: "Sale",
      department: "Sale",
    });
    const reqOk: any = { headers: { authorization: "Bearer valid" } };
    await authenticate(reqOk, mockRes(), next);
    expect(next).toHaveBeenCalledTimes(1);
    expect(reqOk.user.userId).toBe(7);
  });

  it("authorizeRole, authorizeAccess, authorizeAnyPermission & getEffectiveScope", () => {
    const next = jest.fn();
    const res403 = mockRes();
    authorizeRole(["admin"])({ user: { role: "user" } } as any, res403, next);
    expect(res403.status).toHaveBeenCalledWith(403);

    const resDept = mockRes();
    authorizeAccess({ departments: ["Sale"], requireDept: true })(
      { user: { role: "user", department: "QC", permissions: ["sale"] } } as any,
      resDept,
      next,
    );
    expect(resDept.json).toHaveBeenCalledWith(
      expect.objectContaining({ errorCode: "DEPARTMENT_RESTRICTED" }),
    );

    authorizeAccess({ departments: ["sale"] })(
      { user: { role: "manager", department: "SALE", permissions: [] } } as any,
      mockRes(),
      next,
    );
    expect(next).toHaveBeenCalledTimes(1);

    const resAny = mockRes();
    authorizeAnyPermission(["QC"])(
      { user: { role: "user", permissions: ["sale"] } } as any,
      resAny,
      next,
    );
    expect(resAny.status).toHaveBeenCalledWith(403);

    expect(
      getEffectiveScope({ user: { userId: 1, role: "admin" }, targetDepartment: "Sale" }).scope,
    ).toBe("ALL");
    expect(
      getEffectiveScope({
        user: { userId: 3, role: "user", department: "Accountant", permissions: ["view_sale"] },
        targetDepartment: "Sale",
        crossPermissions: ["view_sale"],
      }),
    ).toEqual({ scope: "CROSS_VIEW", isReadOnly: true });
  });

  it("blockReadOnlyRole & authorizeAccess cho role auditor (chỉ xem)", () => {
    const next = jest.fn();

    // GET bình thường -> được phép
    blockReadOnlyRole(
      { user: { role: "auditor" }, method: "GET", originalUrl: "/api/order/accept" } as any,
      mockRes(),
      next,
    );
    expect(next).toHaveBeenCalledTimes(1);

    // POST / export -> bị chặn 403 READ_ONLY_ROLE
    const resPost = mockRes();
    blockReadOnlyRole(
      { user: { role: "auditor" }, method: "POST", originalUrl: "/api/report/export-paper" } as any,
      resPost,
      next,
    );
    expect(resPost.status).toHaveBeenCalledWith(403);
    expect(resPost.json).toHaveBeenCalledWith(
      expect.objectContaining({ errorCode: "READ_ONLY_ROLE" }),
    );

    // GET side-effect (meilisearch / test-push / test-crash) -> bị chặn 403
    const resMeili = mockRes();
    blockReadOnlyRole(
      {
        user: { role: "auditor" },
        method: "GET",
        originalUrl: "/api/meilisearch/orders?isDeleteAll=true",
      } as any,
      resMeili,
      next,
    );
    expect(resMeili.status).toHaveBeenCalledWith(403);

    // authorizeAccess cho phép auditor trên GET kể cả route admin
    authorizeAccess({})(
      { user: { role: "auditor", department: "none", permissions: [] }, method: "GET" } as any,
      mockRes(),
      next,
    );
    expect(next).toHaveBeenCalledTimes(2);

    // authorizeAccess chặn auditor trên PUT/DELETE
    const resPut = mockRes();
    authorizeAccess({})(
      { user: { role: "auditor", department: "none", permissions: [] }, method: "PUT" } as any,
      resPut,
      next,
    );
    expect(resPut.status).toHaveBeenCalledWith(403);
  });
});
