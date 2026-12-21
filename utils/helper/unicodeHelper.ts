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
export const toNFC = (value?: string | null): string => {
  if (!value) return "";
  return value.normalize("NFC");
};

/**
 * Đệ quy chuẩn hóa mọi chuỗi trong object/array về chuẩn Unicode NFC.
 * Bỏ qua các object đặc biệt (Date, Buffer, RegExp) và các trường nhạy cảm (password, token...).
 */
export const normalizeUnicodeDeep = <T>(input: T): T => {
  if (typeof input === "string") {
    return input.normalize("NFC") as unknown as T;
  }

  if (Array.isArray(input)) {
    return input.map((item) => normalizeUnicodeDeep(item)) as unknown as T;
  }

  if (
    input !== null &&
    typeof input === "object" &&
    !(input instanceof Date) &&
    !(input instanceof RegExp) &&
    !Buffer.isBuffer(input)
  ) {
    const result: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(input as Record<string, unknown>)) {
      result[key] = SKIP_NORMALIZE_KEYS.has(key) ? value : normalizeUnicodeDeep(value);
    }
    return result as T;
  }

  return input;
};

/**
 * Chuẩn hóa chuỗi tiếng Việt để tìm kiếm/so khớp không phân biệt dấu, hoa/thường và kiểu gõ Unicode.
 */
export const normalizeVietnamese = (value?: string | null): string => {
  if (!value) return "";
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
};

/**
 * So khớp text với từ khóa tiếng Việt không phụ thuộc NFC/NFD/tổ hợp hay dấu thanh.
 * - "allTokens" (mặc định): mọi từ trong keyword đều có trong text (không phụ thuộc thứ tự).
 * - "phrase": chuỗi đã chuẩn hóa của text chứa nguyên cụm keyword.
 */
export const matchesVietnameseKeyword = (
  text?: string | null,
  keyword?: string | null,
  mode: "allTokens" | "phrase" = "allTokens",
): boolean => {
  const normalizedKeyword = normalizeVietnamese(keyword);
  if (!normalizedKeyword) return true;

  const normalizedText = normalizeVietnamese(text);
  if (!normalizedText) return false;

  if (mode === "phrase") {
    return normalizedText.includes(normalizedKeyword);
  }

  const tokens = normalizedKeyword.split(" ").filter(Boolean);
  return tokens.every((token) => normalizedText.includes(token));
};
