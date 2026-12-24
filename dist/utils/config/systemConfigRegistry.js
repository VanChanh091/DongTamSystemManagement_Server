"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.SYSTEM_CONFIG_REGISTRY = exports.SYSTEM_CONFIG_KEYS = exports.normalizeMatchKey = void 0;
const appError_1 = require("../appError");
const normalizeMatchKey = (value) => String(value ?? "").trim().toLowerCase();
exports.normalizeMatchKey = normalizeMatchKey;
const toOptionalId = (v) => {
    if (v === null || v === undefined || v === "")
        return undefined;
    const n = Number(v);
    return Number.isInteger(n) && n > 0 ? n : undefined;
};
const toNullableNumber = (v) => {
    if (v === null || v === undefined || v === "")
        return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
};
const toRequiredNumber = (v, fieldLabel) => {
    const n = Number(v);
    if (!Number.isFinite(n)) {
        throw appError_1.AppError.BadRequest(`${fieldLabel} phải là số hợp lệ`, "INVALID_CONFIG_VALUE");
    }
    return n;
};
exports.SYSTEM_CONFIG_KEYS = {
    ORDER_DELIVERY_LEAD_TIMES: "order.delivery_lead_times",
    PAPER_FLUTE_RATIOS: "paper.flute_ratios",
    PAPER_WAVE_CREST_COEFFICIENTS: "paper.wave_crest_coefficients",
    PAPER_WASTE_NORMS: "paper.waste_norms",
    BOX_WASTE_NORMS: "box.waste_norms",
};
exports.SYSTEM_CONFIG_REGISTRY = {
    [exports.SYSTEM_CONFIG_KEYS.ORDER_DELIVERY_LEAD_TIMES]: {
        configKey: exports.SYSTEM_CONFIG_KEYS.ORDER_DELIVERY_LEAD_TIMES,
        groupCode: "ORDER",
        label: "Định Mức Thời Gian Giao Hàng",
        description: "Số ngày làm việc tối thiểu (trừ Chủ Nhật) theo loại sản phẩm và số lớp giấy.",
        valueType: "TABLE",
        defaultValue: [],
        normalizeAndValidate: (raw) => {
            if (!Array.isArray(raw)) {
                throw appError_1.AppError.BadRequest("Dữ liệu định mức phải là danh sách", "INVALID_CONFIG_VALUE");
            }
            const seen = new Set();
            return raw.map((row) => {
                const category = String(row?.category ?? "");
                if (!["PAPER", "BOX", "ROLL_PAPER"].includes(category)) {
                    throw appError_1.AppError.BadRequest("Loại định mức phải là PAPER, BOX hoặc ROLL_PAPER", "INVALID_CATEGORY");
                }
                const minDays = Number(row?.minDays);
                if (!Number.isInteger(minDays) || minDays < 0) {
                    throw appError_1.AppError.BadRequest("Số ngày tối thiểu phải là số nguyên >= 0", "INVALID_MIN_DAYS");
                }
                let layerCount = null;
                if (category === "PAPER") {
                    const parsed = Number(row?.layerCount);
                    if (!Number.isInteger(parsed) || parsed <= 0) {
                        throw appError_1.AppError.BadRequest("Số lớp giấy phải là số nguyên lớn hơn 0", "INVALID_LAYER_COUNT");
                    }
                    layerCount = parsed;
                }
                else if (category === "ROLL_PAPER") {
                    layerCount = 2;
                }
                const uniqueKey = category === "PAPER" ? `PAPER:${layerCount}` : category;
                if (seen.has(uniqueKey)) {
                    throw appError_1.AppError.Conflict(`Trùng cấu hình định mức (${uniqueKey})`, "LEAD_TIME_DUPLICATE");
                }
                seen.add(uniqueKey);
                const leadTimeId = toOptionalId(row?.leadTimeId);
                return {
                    ...(leadTimeId ? { leadTimeId } : {}),
                    category,
                    layerCount,
                    minDays,
                    isActive: row?.isActive !== false,
                };
            });
        },
    },
    [exports.SYSTEM_CONFIG_KEYS.PAPER_FLUTE_RATIOS]: {
        configKey: exports.SYSTEM_CONFIG_KEYS.PAPER_FLUTE_RATIOS,
        groupCode: "PAPER",
        label: "Độ Cao Sóng (Flute Ratio)",
        description: "Hệ số độ cao sóng dùng để tính thể tích và quy đổi đơn hàng.",
        valueType: "TABLE",
        defaultValue: [],
        normalizeAndValidate: (raw) => {
            if (!Array.isArray(raw)) {
                throw appError_1.AppError.BadRequest("Danh sách độ cao sóng phải là mảng", "INVALID_CONFIG_VALUE");
            }
            const seen = new Set();
            return raw.map((row) => {
                const fluteName = String(row?.fluteName ?? "").trim();
                if (!fluteName) {
                    throw appError_1.AppError.BadRequest("Tên sóng không được để trống", "INVALID_CONFIG_VALUE");
                }
                const key = (0, exports.normalizeMatchKey)(fluteName);
                if (seen.has(key)) {
                    throw appError_1.AppError.Conflict(`Trùng tên sóng: ${fluteName}`, "DUPLICATE_CONFIG_ROW");
                }
                seen.add(key);
                const fluteRatioId = toOptionalId(row?.fluteRatioId);
                return {
                    ...(fluteRatioId ? { fluteRatioId } : {}),
                    fluteName,
                    ratio: toRequiredNumber(row?.ratio, "Hệ số"),
                };
            });
        },
    },
    [exports.SYSTEM_CONFIG_KEYS.PAPER_WAVE_CREST_COEFFICIENTS]: {
        configKey: exports.SYSTEM_CONFIG_KEYS.PAPER_WAVE_CREST_COEFFICIENTS,
        groupCode: "PAPER",
        label: "Hệ Số Đầu Sóng Theo Máy",
        description: "Hệ số đầu sóng E1, E2, B, C, A cho từng máy sóng.",
        valueType: "TABLE",
        defaultValue: [],
        normalizeAndValidate: (raw) => {
            if (!Array.isArray(raw)) {
                throw appError_1.AppError.BadRequest("Danh sách hệ số đầu sóng phải là mảng", "INVALID_CONFIG_VALUE");
            }
            const seen = new Set();
            return raw.map((row) => {
                const machineName = String(row?.machineName ?? "").trim();
                if (!machineName) {
                    throw appError_1.AppError.BadRequest("Tên máy sóng không được để trống", "INVALID_CONFIG_VALUE");
                }
                const key = (0, exports.normalizeMatchKey)(machineName);
                if (seen.has(key)) {
                    throw appError_1.AppError.Conflict(`Trùng máy sóng: ${machineName}`, "DUPLICATE_CONFIG_ROW");
                }
                seen.add(key);
                const waveCrestCoefficientId = toOptionalId(row?.waveCrestCoefficientId);
                return {
                    ...(waveCrestCoefficientId ? { waveCrestCoefficientId } : {}),
                    machineName,
                    fluteE_1: toNullableNumber(row?.fluteE_1),
                    fluteE_2: toNullableNumber(row?.fluteE_2),
                    fluteB: toNullableNumber(row?.fluteB),
                    fluteC: toNullableNumber(row?.fluteC),
                    fluteA: toNullableNumber(row?.fluteA),
                };
            });
        },
    },
    [exports.SYSTEM_CONFIG_KEYS.PAPER_WASTE_NORMS]: {
        configKey: exports.SYSTEM_CONFIG_KEYS.PAPER_WASTE_NORMS,
        groupCode: "PAPER",
        label: "Định Mức Phế Liệu Giấy Tấm",
        description: "Định mức giấy đầu sóng, đầu mềm, hao phí chạy máy và xả tờ theo máy sóng.",
        valueType: "TABLE",
        defaultValue: [],
        normalizeAndValidate: (raw) => {
            if (!Array.isArray(raw)) {
                throw appError_1.AppError.BadRequest("Danh sách định mức phế liệu giấy phải là mảng", "INVALID_CONFIG_VALUE");
            }
            const seen = new Set();
            return raw.map((row) => {
                const machineName = String(row?.machineName ?? "").trim();
                if (!machineName) {
                    throw appError_1.AppError.BadRequest("Tên máy sóng không được để trống", "INVALID_CONFIG_VALUE");
                }
                const key = (0, exports.normalizeMatchKey)(machineName);
                if (seen.has(key)) {
                    throw appError_1.AppError.Conflict(`Trùng máy sóng: ${machineName}`, "DUPLICATE_CONFIG_ROW");
                }
                seen.add(key);
                const wasteNormId = toOptionalId(row?.wasteNormId);
                return {
                    ...(wasteNormId ? { wasteNormId } : {}),
                    machineName,
                    waveCrest: toRequiredNumber(row?.waveCrest, "Giấy đầu sóng"),
                    waveCrestSoft: toNullableNumber(row?.waveCrestSoft),
                    lossInProcess: toRequiredNumber(row?.lossInProcess, "Hao phí chạy máy"),
                    lossInSheetingAndSlitting: toRequiredNumber(row?.lossInSheetingAndSlitting, "Hao phí xả tờ - chia khổ"),
                };
            });
        },
    },
    [exports.SYSTEM_CONFIG_KEYS.BOX_WASTE_NORMS]: {
        configKey: exports.SYSTEM_CONFIG_KEYS.BOX_WASTE_NORMS,
        groupCode: "BOX",
        label: "Định Mức Phế Liệu Thùng",
        description: "Định mức hao phí màu in, giấy thử và tỷ lệ hao hụt theo từng máy làm thùng.",
        valueType: "TABLE",
        defaultValue: [],
        normalizeAndValidate: (raw) => {
            if (!Array.isArray(raw)) {
                throw appError_1.AppError.BadRequest("Danh sách định mức phế liệu thùng phải là mảng", "INVALID_CONFIG_VALUE");
            }
            const seen = new Set();
            return raw.map((row) => {
                const machineName = String(row?.machineName ?? "").trim();
                if (!machineName) {
                    throw appError_1.AppError.BadRequest("Tên máy thùng không được để trống", "INVALID_CONFIG_VALUE");
                }
                const key = (0, exports.normalizeMatchKey)(machineName);
                if (seen.has(key)) {
                    throw appError_1.AppError.Conflict(`Trùng máy thùng: ${machineName}`, "DUPLICATE_CONFIG_ROW");
                }
                seen.add(key);
                const wasteBoxId = toOptionalId(row?.wasteBoxId);
                return {
                    ...(wasteBoxId ? { wasteBoxId } : {}),
                    machineName,
                    colorNumberOnProduct: toNullableNumber(row?.colorNumberOnProduct),
                    paperNumberOnProduct: toNullableNumber(row?.paperNumberOnProduct),
                    totalLossOnTotalQty: toRequiredNumber(row?.totalLossOnTotalQty, "Hao hụt (%)"),
                };
            });
        },
    },
};
//# sourceMappingURL=systemConfigRegistry.js.map