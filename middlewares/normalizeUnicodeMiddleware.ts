import { NextFunction, Request, Response } from "express";
import { normalizeUnicodeDeep } from "../utils/helper/unicodeHelper";

/**
 * Middleware chuẩn hóa toàn bộ string trong req.body và req.query về chuẩn Unicode NFC.
 */
export const normalizeUnicodeMiddleware = (req: Request, _res: Response, next: NextFunction) => {
  if (req.body && typeof req.body === "object") {
    req.body = normalizeUnicodeDeep(req.body);
  }

  if (req.query && typeof req.query === "object") {
    const queryObj = req.query as Record<string, unknown>;
    for (const key of Object.keys(queryObj)) {
      queryObj[key] = normalizeUnicodeDeep(queryObj[key]);
    }
  }

  next();
};
