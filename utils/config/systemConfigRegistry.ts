import { SystemConfigValueType } from "../../models/admin/systemConfig";
import { AppError } from "../appError";

export type DeliveryLeadTimeCategory = "PAPER" | "BOX" | "ROLL_PAPER";

export interface DeliveryLeadTimeRule {
  leadTimeId?: number;
  category: DeliveryLeadTimeCategory;
  layerCount: number | null;
  minDays: number;
  isActive: boolean;
}

export interface FluteRatioItem {
  fluteRatioId?: number;
  fluteName: string;
  ratio: number;
}

export interface WaveCrestItem {
  waveCrestCoefficientId?: number;
  machineName: string;
  fluteE_1: number | null;
  fluteE_2: number | null;
  fluteB: number | null;
  fluteC: number | null;
  fluteA: number | null;
}

export interface WasteNormPaperItem {
  wasteNormId?: number;
  machineName: string;
  waveCrest: number;
  waveCrestSoft: number | null;
  lossInProcess: number;
  lossInSheetingAndSlitting: number;
}

export interface WasteNormBoxItem {
  wasteBoxId?: number;
  machineName: string;
  colorNumberOnProduct: number | null;
  paperNumberOnProduct: number | null;
  totalLossOnTotalQty: number;
}

export interface SystemConfigDefinition<T = unknown> {
  configKey: string;
  groupCode: "ORDER" | "PAPER" | "BOX" | "DEBT" | "SYSTEM";
  label: string;
  description: string;
  valueType: SystemConfigValueType;
  defaultValue: T;
  normalizeAndValidate: (raw: unknown) => T;
}

export const normalizeMatchKey = (value: unknown): string => String(value ?? "").trim().toLowerCase();

const toOptionalId = (v: unknown): number | undefined => {
  if (v === null || v === undefined || v === "") return undefined;
  const n = Number(v);
  return Number.isInteger(n) && n > 0 ? n : undefined;
};

const toNullableNumber = (v: unknown): number | null => {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

const toRequiredNumber = (v: unknown, fieldLabel: string): number => {
  const n = Number(v);
  if (!Number.isFinite(n)) {
    throw AppError.BadRequest(`${fieldLabel} phải là số hợp lệ`, "INVALID_CONFIG_VALUE");
  }
  return n;
};

export const SYSTEM_CONFIG_KEYS = {
  ORDER_DELIVERY_LEAD_TIMES: "order.delivery_lead_times",
  PAPER_FLUTE_RATIOS: "paper.flute_ratios",
  PAPER_WAVE_CREST_COEFFICIENTS: "paper.wave_crest_coefficients",
  PAPER_WASTE_NORMS: "paper.waste_norms",
  BOX_WASTE_NORMS: "box.waste_norms",
} as const;

export type SystemConfigKey = (typeof SYSTEM_CONFIG_KEYS)[keyof typeof SYSTEM_CONFIG_KEYS];

export const SYSTEM_CONFIG_REGISTRY: Record<SystemConfigKey, SystemConfigDefinition<any>> = {
  [SYSTEM_CONFIG_KEYS.ORDER_DELIVERY_LEAD_TIMES]: {
    configKey: SYSTEM_CONFIG_KEYS.ORDER_DELIVERY_LEAD_TIMES,
    groupCode: "ORDER",
    label: "Định Mức Thời Gian Giao Hàng",
    description: "Số ngày làm việc tối thiểu (trừ Chủ Nhật) theo loại sản phẩm và số lớp giấy.",
    valueType: "TABLE",
    defaultValue: [] as DeliveryLeadTimeRule[],
    normalizeAndValidate: (raw: unknown): DeliveryLeadTimeRule[] => {
      if (!Array.isArray(raw)) {
        throw AppError.BadRequest("Dữ liệu định mức phải là danh sách", "INVALID_CONFIG_VALUE");
      }
      const seen = new Set<string>();
      return raw.map((row: any) => {
        const category = String(row?.category ?? "") as DeliveryLeadTimeCategory;
        if (!["PAPER", "BOX", "ROLL_PAPER"].includes(category)) {
          throw AppError.BadRequest(
            "Loại định mức phải là PAPER, BOX hoặc ROLL_PAPER",
            "INVALID_CATEGORY",
          );
        }
        const minDays = Number(row?.minDays);
        if (!Number.isInteger(minDays) || minDays < 0) {
          throw AppError.BadRequest("Số ngày tối thiểu phải là số nguyên >= 0", "INVALID_MIN_DAYS");
        }
        let layerCount: number | null = null;
        if (category === "PAPER") {
          const parsed = Number(row?.layerCount);
          if (!Number.isInteger(parsed) || parsed <= 0) {
            throw AppError.BadRequest(
              "Số lớp giấy phải là số nguyên lớn hơn 0",
              "INVALID_LAYER_COUNT",
            );
          }
          layerCount = parsed;
        } else if (category === "ROLL_PAPER") {
          layerCount = 2;
        }
        const uniqueKey = category === "PAPER" ? `PAPER:${layerCount}` : category;
        if (seen.has(uniqueKey)) {
          throw AppError.Conflict(`Trùng cấu hình định mức (${uniqueKey})`, "LEAD_TIME_DUPLICATE");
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

  [SYSTEM_CONFIG_KEYS.PAPER_FLUTE_RATIOS]: {
    configKey: SYSTEM_CONFIG_KEYS.PAPER_FLUTE_RATIOS,
    groupCode: "PAPER",
    label: "Độ Cao Sóng (Flute Ratio)",
    description: "Hệ số độ cao sóng dùng để tính thể tích và quy đổi đơn hàng.",
    valueType: "TABLE",
    defaultValue: [] as FluteRatioItem[],
    normalizeAndValidate: (raw: unknown): FluteRatioItem[] => {
      if (!Array.isArray(raw)) {
        throw AppError.BadRequest("Danh sách độ cao sóng phải là mảng", "INVALID_CONFIG_VALUE");
      }
      const seen = new Set<string>();
      return raw.map((row: any) => {
        const fluteName = String(row?.fluteName ?? "").trim();
        if (!fluteName) {
          throw AppError.BadRequest("Tên sóng không được để trống", "INVALID_CONFIG_VALUE");
        }
        const key = normalizeMatchKey(fluteName);
        if (seen.has(key)) {
          throw AppError.Conflict(`Trùng tên sóng: ${fluteName}`, "DUPLICATE_CONFIG_ROW");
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

  [SYSTEM_CONFIG_KEYS.PAPER_WAVE_CREST_COEFFICIENTS]: {
    configKey: SYSTEM_CONFIG_KEYS.PAPER_WAVE_CREST_COEFFICIENTS,
    groupCode: "PAPER",
    label: "Hệ Số Đầu Sóng Theo Máy",
    description: "Hệ số đầu sóng E1, E2, B, C, A cho từng máy sóng.",
    valueType: "TABLE",
    defaultValue: [] as WaveCrestItem[],
    normalizeAndValidate: (raw: unknown): WaveCrestItem[] => {
      if (!Array.isArray(raw)) {
        throw AppError.BadRequest("Danh sách hệ số đầu sóng phải là mảng", "INVALID_CONFIG_VALUE");
      }
      const seen = new Set<string>();
      return raw.map((row: any) => {
        const machineName = String(row?.machineName ?? "").trim();
        if (!machineName) {
          throw AppError.BadRequest("Tên máy sóng không được để trống", "INVALID_CONFIG_VALUE");
        }
        const key = normalizeMatchKey(machineName);
        if (seen.has(key)) {
          throw AppError.Conflict(`Trùng máy sóng: ${machineName}`, "DUPLICATE_CONFIG_ROW");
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

  [SYSTEM_CONFIG_KEYS.PAPER_WASTE_NORMS]: {
    configKey: SYSTEM_CONFIG_KEYS.PAPER_WASTE_NORMS,
    groupCode: "PAPER",
    label: "Định Mức Phế Liệu Giấy Tấm",
    description: "Định mức giấy đầu sóng, đầu mềm, hao phí chạy máy và xả tờ theo máy sóng.",
    valueType: "TABLE",
    defaultValue: [] as WasteNormPaperItem[],
    normalizeAndValidate: (raw: unknown): WasteNormPaperItem[] => {
      if (!Array.isArray(raw)) {
        throw AppError.BadRequest(
          "Danh sách định mức phế liệu giấy phải là mảng",
          "INVALID_CONFIG_VALUE",
        );
      }
      const seen = new Set<string>();
      return raw.map((row: any) => {
        const machineName = String(row?.machineName ?? "").trim();
        if (!machineName) {
          throw AppError.BadRequest("Tên máy sóng không được để trống", "INVALID_CONFIG_VALUE");
        }
        const key = normalizeMatchKey(machineName);
        if (seen.has(key)) {
          throw AppError.Conflict(`Trùng máy sóng: ${machineName}`, "DUPLICATE_CONFIG_ROW");
        }
        seen.add(key);
        const wasteNormId = toOptionalId(row?.wasteNormId);
        return {
          ...(wasteNormId ? { wasteNormId } : {}),
          machineName,
          waveCrest: toRequiredNumber(row?.waveCrest, "Giấy đầu sóng"),
          waveCrestSoft: toNullableNumber(row?.waveCrestSoft),
          lossInProcess: toRequiredNumber(row?.lossInProcess, "Hao phí chạy máy"),
          lossInSheetingAndSlitting: toRequiredNumber(
            row?.lossInSheetingAndSlitting,
            "Hao phí xả tờ - chia khổ",
          ),
        };
      });
    },
  },

  [SYSTEM_CONFIG_KEYS.BOX_WASTE_NORMS]: {
    configKey: SYSTEM_CONFIG_KEYS.BOX_WASTE_NORMS,
    groupCode: "BOX",
    label: "Định Mức Phế Liệu Thùng",
    description: "Định mức hao phí màu in, giấy thử và tỷ lệ hao hụt theo từng máy làm thùng.",
    valueType: "TABLE",
    defaultValue: [] as WasteNormBoxItem[],
    normalizeAndValidate: (raw: unknown): WasteNormBoxItem[] => {
      if (!Array.isArray(raw)) {
        throw AppError.BadRequest(
          "Danh sách định mức phế liệu thùng phải là mảng",
          "INVALID_CONFIG_VALUE",
        );
      }
      const seen = new Set<string>();
      return raw.map((row: any) => {
        const machineName = String(row?.machineName ?? "").trim();
        if (!machineName) {
          throw AppError.BadRequest("Tên máy thùng không được để trống", "INVALID_CONFIG_VALUE");
        }
        const key = normalizeMatchKey(machineName);
        if (seen.has(key)) {
          throw AppError.Conflict(`Trùng máy thùng: ${machineName}`, "DUPLICATE_CONFIG_ROW");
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
