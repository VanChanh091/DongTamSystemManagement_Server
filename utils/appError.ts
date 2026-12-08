export class AppError extends Error {
  public readonly statusCode: number;
  public readonly status: "fail" | "error";
  public readonly isOperational: boolean;
  public readonly errorCode?: string;
  public readonly cause?: unknown;

  constructor(
    message: string,
    statusCode: number,
    errorCode?: string,
    isOperational = true,
    cause?: unknown,
  ) {
    super(message);

    this.statusCode = statusCode;
    this.status = statusCode >= 500 ? "error" : "fail";
    this.isOperational = isOperational;
    this.errorCode = errorCode;
    this.cause = cause;

    Object.setPrototypeOf(this, new.target.prototype);

    Error.captureStackTrace(this, this.constructor);
  }

  // 🚫 400 – Bad Request
  // Client gửi request sai format, thiếu params, validation fail.

  // 🚫 401 – Unauthorized
  // Client chưa đăng nhập.

  // 🚫 403 – Forbidden
  // Client đăng nhập nhưng không có quyền.

  // 🚫 404 – Not Found
  // Không tìm thấy tài nguyên (order, user, product, machine…)

  // 🚫 409 – Conflict
  // Dữ liệu bị trùng / mâu thuẫn.

  static BadRequest(message = "Bad request", errorCode?: string) {
    return new AppError(message, 400, errorCode);
  }

  static Unauthorized(message = "Unauthorized", errorCode?: string) {
    return new AppError(message, 401, errorCode);
  }

  static Forbidden(message = "Forbidden", errorCode?: string) {
    return new AppError(message, 403, errorCode);
  }

  static NotFound(message = "Not found", errorCode?: string) {
    return new AppError(message, 404, errorCode);
  }

  static Conflict(message = "Conflict", errorCode?: string) {
    return new AppError(message, 409, errorCode);
  }

  static ServerError(
    messageOrError: string | unknown = "Server error",
    errorCode?: string,
    cause?: unknown,
  ) {
    if (messageOrError instanceof Error) {
      return new AppError(
        messageOrError.message || "Server error",
        500,
        errorCode ?? (messageOrError as any).code,
        false,
        messageOrError,
      );
    }

    if (typeof messageOrError === "string") {
      return new AppError(messageOrError, 500, errorCode, false, cause);
    }

    const fallbackMsg =
      typeof (messageOrError as any)?.message === "string"
        ? (messageOrError as any).message
        : "Server error";
    return new AppError(fallbackMsg, 500, errorCode, false, messageOrError);
  }

  static ServiceUnavailable(
    message = "Service temporarily unavailable",
    errorCode = "REDIS_UNAVAILABLE",
    cause?: unknown,
  ) {
    return new AppError(message, 503, errorCode, true, cause);
  }
}
