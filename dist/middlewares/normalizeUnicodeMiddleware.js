"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.normalizeUnicodeMiddleware = void 0;
const unicodeHelper_1 = require("../utils/helper/unicodeHelper");
/**
 * Middleware chuẩn hóa toàn bộ string trong req.body và req.query về chuẩn Unicode NFC.
 */
const normalizeUnicodeMiddleware = (req, _res, next) => {
    if (req.body && typeof req.body === "object") {
        req.body = (0, unicodeHelper_1.normalizeUnicodeDeep)(req.body);
    }
    if (req.query && typeof req.query === "object") {
        const queryObj = req.query;
        for (const key of Object.keys(queryObj)) {
            queryObj[key] = (0, unicodeHelper_1.normalizeUnicodeDeep)(queryObj[key]);
        }
    }
    next();
};
exports.normalizeUnicodeMiddleware = normalizeUnicodeMiddleware;
//# sourceMappingURL=normalizeUnicodeMiddleware.js.map