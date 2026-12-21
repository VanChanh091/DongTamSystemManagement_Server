"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.matchesVietnameseKeyword = exports.normalizeVietnamese = exports.normalizeUnicodeDeep = exports.toNFC = void 0;
const SKIP_NORMALIZE_KEYS = new Set([
    "password",
    "oldPassword",
    "newPassword",
    "confirmPassword",
    "token",
    "accessToken",
    "refreshToken",
]);
/**
 * Chuẩn hóa chuỗi tiếng Việt (NFC, NFD macOS, Unicode tổ hợp Unikey) về chuẩn Unicode NFC (dựng sẵn).
 */
const toNFC = (value) => {
    if (!value)
        return "";
    return value.normalize("NFC");
};
exports.toNFC = toNFC;
/**
 * Đệ quy chuẩn hóa mọi chuỗi trong object/array về chuẩn Unicode NFC.
 * Bỏ qua các object đặc biệt (Date, Buffer, RegExp) và các trường nhạy cảm (password, token...).
 */
const normalizeUnicodeDeep = (input) => {
    if (typeof input === "string") {
        return input.normalize("NFC");
    }
    if (Array.isArray(input)) {
        return input.map((item) => (0, exports.normalizeUnicodeDeep)(item));
    }
    if (input !== null &&
        typeof input === "object" &&
        !(input instanceof Date) &&
        !(input instanceof RegExp) &&
        !Buffer.isBuffer(input)) {
        const result = {};
        for (const [key, value] of Object.entries(input)) {
            result[key] = SKIP_NORMALIZE_KEYS.has(key) ? value : (0, exports.normalizeUnicodeDeep)(value);
        }
        return result;
    }
    return input;
};
exports.normalizeUnicodeDeep = normalizeUnicodeDeep;
/**
 * Chuẩn hóa chuỗi tiếng Việt để tìm kiếm/so khớp không phân biệt dấu, hoa/thường và kiểu gõ Unicode.
 */
const normalizeVietnamese = (value) => {
    if (!value)
        return "";
    return value
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/đ/g, "d")
        .replace(/Đ/g, "D")
        .toLowerCase()
        .replace(/\s+/g, " ")
        .trim();
};
exports.normalizeVietnamese = normalizeVietnamese;
/**
 * So khớp text với từ khóa tiếng Việt không phụ thuộc NFC/NFD/tổ hợp hay dấu thanh.
 * - "allTokens" (mặc định): mọi từ trong keyword đều có trong text (không phụ thuộc thứ tự).
 * - "phrase": chuỗi đã chuẩn hóa của text chứa nguyên cụm keyword.
 */
const matchesVietnameseKeyword = (text, keyword, mode = "allTokens") => {
    const normalizedKeyword = (0, exports.normalizeVietnamese)(keyword);
    if (!normalizedKeyword)
        return true;
    const normalizedText = (0, exports.normalizeVietnamese)(text);
    if (!normalizedText)
        return false;
    if (mode === "phrase") {
        return normalizedText.includes(normalizedKeyword);
    }
    const tokens = normalizedKeyword.split(" ").filter(Boolean);
    return tokens.every((token) => normalizedText.includes(token));
};
exports.matchesVietnameseKeyword = matchesVietnameseKeyword;
//# sourceMappingURL=unicodeHelper.js.map