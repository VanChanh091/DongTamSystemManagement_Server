import { DataTypes } from "sequelize";
import models from "../models";
import { sequelize } from "../assets/configs/connect/database.connect";
import { runInTransaction } from "../utils/helper/transactionHelper";
import {
  normalizeMatchKey,
  SYSTEM_CONFIG_KEYS,
  SYSTEM_CONFIG_REGISTRY,
} from "../utils/config/systemConfigRegistry";
import { DICTIONARY_CATEGORIES } from "../utils/config/masterDictionaryRegistry";

const isVerifyOnly = process.argv.includes("--verify");

// Khai báo tạm 8 model đọc bảng cũ bằng Sequelize ORM (độc lập với models/index.ts để không tạo lại bảng cũ)
const LegacyDeliveryLeadTime = sequelize.define(
  "LegacyDeliveryLeadTime",
  {
    leadTimeId: { type: DataTypes.INTEGER, primaryKey: true },
    category: { type: DataTypes.STRING },
    layerCount: { type: DataTypes.INTEGER },
    minDays: { type: DataTypes.INTEGER },
    isActive: { type: DataTypes.BOOLEAN },
  },
  { tableName: "admin_delivery_lead_times", timestamps: true },
);

const LegacyFluteRatio = sequelize.define(
  "LegacyFluteRatio",
  {
    fluteRatioId: { type: DataTypes.INTEGER, primaryKey: true },
    fluteName: { type: DataTypes.STRING },
    ratio: { type: DataTypes.DOUBLE },
  },
  { tableName: "flute_ratio", timestamps: true },
);

const LegacyWaveCrest = sequelize.define(
  "LegacyWaveCrest",
  {
    waveCrestCoefficientId: { type: DataTypes.INTEGER, primaryKey: true },
    fluteE_1: { type: DataTypes.DOUBLE },
    fluteE_2: { type: DataTypes.DOUBLE },
    fluteB: { type: DataTypes.DOUBLE },
    fluteC: { type: DataTypes.DOUBLE },
    fluteA: { type: DataTypes.DOUBLE },
    machineName: { type: DataTypes.STRING },
  },
  { tableName: "wave_crest_coefficients", timestamps: true },
);

const LegacyWasteNormPaper = sequelize.define(
  "LegacyWasteNormPaper",
  {
    wasteNormId: { type: DataTypes.INTEGER, primaryKey: true },
    waveCrest: { type: DataTypes.DOUBLE },
    waveCrestSoft: { type: DataTypes.DOUBLE },
    lossInProcess: { type: DataTypes.DOUBLE },
    lossInSheetingAndSlitting: { type: DataTypes.DOUBLE },
    machineName: { type: DataTypes.STRING },
  },
  { tableName: "waste_norm_papers", timestamps: true },
);

const LegacyWasteNormBox = sequelize.define(
  "LegacyWasteNormBox",
  {
    wasteBoxId: { type: DataTypes.INTEGER, primaryKey: true },
    colorNumberOnProduct: { type: DataTypes.INTEGER },
    paperNumberOnProduct: { type: DataTypes.INTEGER },
    totalLossOnTotalQty: { type: DataTypes.DOUBLE },
    machineName: { type: DataTypes.STRING },
  },
  { tableName: "waste_norm_boxes", timestamps: true },
);

const LegacyCriteriaPaperCheck = sequelize.define(
  "LegacyCriteriaPaperCheck",
  {
    criteriaPaperId: { type: DataTypes.INTEGER, primaryKey: true },
    criteriaPaperCode: { type: DataTypes.STRING },
    criteriaPaperName: { type: DataTypes.STRING },
    isRequired: { type: DataTypes.BOOLEAN },
    variance: { type: DataTypes.DOUBLE },
  },
  { tableName: "criteria_paper_check", timestamps: true },
);

const LegacyCriteriaBoxCheck = sequelize.define(
  "LegacyCriteriaBoxCheck",
  {
    criteriaBoxId: { type: DataTypes.INTEGER, primaryKey: true },
    criteriaBoxCode: { type: DataTypes.STRING },
    criteriaBoxName: { type: DataTypes.STRING },
    variance: { type: DataTypes.DOUBLE },
    machine: { type: DataTypes.STRING },
  },
  { tableName: "criteria_box_check", timestamps: true },
);

const LegacyQcCriteria = sequelize.define(
  "LegacyQcCriteria",
  {
    qcCriteriaId: { type: DataTypes.INTEGER, primaryKey: true },
    processType: { type: DataTypes.STRING },
    criteriaCode: { type: DataTypes.STRING },
    criteriaName: { type: DataTypes.STRING },
    isRequired: { type: DataTypes.BOOLEAN },
  },
  { tableName: "qc_criteria", timestamps: true },
);

async function loadLegacyData() {
  const rawTables = await sequelize.getQueryInterface().showAllTables();
  const existingTables = new Set(
    rawTables.map((t: any) => String(typeof t === "string" ? t : t.tableName).toLowerCase()),
  );

  const readIfExists = async <T>(tableName: string, loader: () => Promise<T[]>): Promise<T[]> => {
    if (!existingTables.has(tableName.toLowerCase())) {
      console.warn(`⚠️ Bỏ qua "${tableName}" (bảng không tồn tại trên DB này).`);
      return [];
    }
    return await loader();
  };

  const [
    leadTimes,
    fluteRatios,
    waveCrests,
    wastePapers,
    wasteBoxes,
    paperChecks,
    boxChecks,
    qcCriterias,
  ] = await Promise.all([
    readIfExists("admin_delivery_lead_times", () =>
      LegacyDeliveryLeadTime.findAll({
        order: [
          ["category", "ASC"],
          ["layerCount", "ASC"],
          ["leadTimeId", "ASC"],
        ],
        raw: true,
      }),
    ),
    readIfExists("flute_ratio", () =>
      LegacyFluteRatio.findAll({ order: [["fluteRatioId", "ASC"]], raw: true }),
    ),
    readIfExists("wave_crest_coefficients", () =>
      LegacyWaveCrest.findAll({ order: [["waveCrestCoefficientId", "ASC"]], raw: true }),
    ),
    readIfExists("waste_norm_papers", () =>
      LegacyWasteNormPaper.findAll({ order: [["wasteNormId", "ASC"]], raw: true }),
    ),
    readIfExists("waste_norm_boxes", () =>
      LegacyWasteNormBox.findAll({ order: [["wasteBoxId", "ASC"]], raw: true }),
    ),
    readIfExists("criteria_paper_check", () =>
      LegacyCriteriaPaperCheck.findAll({ order: [["criteriaPaperId", "ASC"]], raw: true }),
    ),
    readIfExists("criteria_box_check", () =>
      LegacyCriteriaBoxCheck.findAll({ order: [["criteriaBoxId", "ASC"]], raw: true }),
    ),
    readIfExists("qc_criteria", () =>
      LegacyQcCriteria.findAll({ order: [["qcCriteriaId", "ASC"]], raw: true }),
    ),
  ]);

  const configKeyTableMap: Record<string, string> = {
    [SYSTEM_CONFIG_KEYS.ORDER_DELIVERY_LEAD_TIMES]: "admin_delivery_lead_times",
    [SYSTEM_CONFIG_KEYS.PAPER_FLUTE_RATIOS]: "flute_ratio",
    [SYSTEM_CONFIG_KEYS.PAPER_WAVE_CREST_COEFFICIENTS]: "wave_crest_coefficients",
    [SYSTEM_CONFIG_KEYS.PAPER_WASTE_NORMS]: "waste_norm_papers",
    [SYSTEM_CONFIG_KEYS.BOX_WASTE_NORMS]: "waste_norm_boxes",
  };

  const configRows = [
    {
      configKey: SYSTEM_CONFIG_KEYS.ORDER_DELIVERY_LEAD_TIMES,
      configValue: leadTimes.map((r: any) => ({
        leadTimeId: Number(r.leadTimeId),
        category: r.category,
        layerCount: r.layerCount ?? null,
        minDays: Number(r.minDays),
        isActive: Boolean(r.isActive),
      })),
    },
    {
      configKey: SYSTEM_CONFIG_KEYS.PAPER_FLUTE_RATIOS,
      configValue: fluteRatios.map((r: any) => ({
        fluteRatioId: Number(r.fluteRatioId),
        fluteName: String(r.fluteName ?? "").trim(),
        ratio: Number(r.ratio),
      })),
    },
    {
      configKey: SYSTEM_CONFIG_KEYS.PAPER_WAVE_CREST_COEFFICIENTS,
      configValue: waveCrests.map((r: any) => ({
        waveCrestCoefficientId: Number(r.waveCrestCoefficientId),
        machineName: String(r.machineName ?? "").trim(),
        fluteE_1: r.fluteE_1 != null ? Number(r.fluteE_1) : null,
        fluteE_2: r.fluteE_2 != null ? Number(r.fluteE_2) : null,
        fluteB: r.fluteB != null ? Number(r.fluteB) : null,
        fluteC: r.fluteC != null ? Number(r.fluteC) : null,
        fluteA: r.fluteA != null ? Number(r.fluteA) : null,
      })),
    },
    {
      configKey: SYSTEM_CONFIG_KEYS.PAPER_WASTE_NORMS,
      configValue: wastePapers.map((r: any) => ({
        wasteNormId: Number(r.wasteNormId),
        machineName: String(r.machineName ?? "").trim(),
        waveCrest: Number(r.waveCrest),
        waveCrestSoft: r.waveCrestSoft != null ? Number(r.waveCrestSoft) : null,
        lossInProcess: Number(r.lossInProcess),
        lossInSheetingAndSlitting: Number(r.lossInSheetingAndSlitting),
      })),
    },
    {
      configKey: SYSTEM_CONFIG_KEYS.BOX_WASTE_NORMS,
      configValue: wasteBoxes.map((r: any) => ({
        wasteBoxId: Number(r.wasteBoxId),
        machineName: String(r.machineName ?? "").trim(),
        colorNumberOnProduct:
          r.colorNumberOnProduct != null ? Number(r.colorNumberOnProduct) : null,
        paperNumberOnProduct:
          r.paperNumberOnProduct != null ? Number(r.paperNumberOnProduct) : null,
        totalLossOnTotalQty: Number(r.totalLossOnTotalQty),
      })),
    },
  ]
    .filter((row) => existingTables.has(configKeyTableMap[row.configKey].toLowerCase()))
    .map((row) => {
    const def = SYSTEM_CONFIG_REGISTRY[row.configKey];
    return {
      configKey: def.configKey,
      groupCode: def.groupCode,
      valueType: def.valueType,
      configValue: row.configValue,
      description: def.description,
      isActive: true,
    };
  });

  const dictionaryRows = [
    ...paperChecks.map((r: any, idx: number) => ({
      category: DICTIONARY_CATEGORIES.CRITERIA_PAPER_CHECK,
      itemCode: String(r.criteriaPaperCode ?? "").trim(),
      itemName: String(r.criteriaPaperName ?? "").trim(),
      scope: "",
      extraData: {
        isRequired: Boolean(r.isRequired),
        variance: r.variance != null ? Number(r.variance) : null,
      },
      sortOrder: idx,
      isActive: true,
    })),
    ...boxChecks.map((r: any, idx: number) => ({
      category: DICTIONARY_CATEGORIES.CRITERIA_BOX_CHECK,
      itemCode: String(r.criteriaBoxCode ?? "").trim(),
      itemName: String(r.criteriaBoxName ?? "").trim(),
      scope: String(r.machine ?? "").trim(),
      extraData: {
        variance: r.variance != null ? Number(r.variance) : null,
      },
      sortOrder: idx,
      isActive: true,
    })),
    ...qcCriterias.map((r: any, idx: number) => ({
      category:
        r.processType === "paper"
          ? DICTIONARY_CATEGORIES.QC_CRITERIA_PAPER
          : DICTIONARY_CATEGORIES.QC_CRITERIA_BOX,
      itemCode: String(r.criteriaCode ?? "").trim(),
      itemName: String(r.criteriaName ?? "").trim(),
      scope: "",
      extraData: { isRequired: Boolean(r.isRequired) },
      sortOrder: idx,
      isActive: true,
    })),
  ];

  return { configRows, dictionaryRows };
}

async function verifyMigration(
  expectedConfigs: Awaited<ReturnType<typeof loadLegacyData>>["configRows"],
  expectedDicts: Awaited<ReturnType<typeof loadLegacyData>>["dictionaryRows"],
) {
  const [storedConfigs, storedDicts] = await Promise.all([
    models.SystemConfig.findAll({ raw: true }),
    models.MasterDictionary.findAll({ raw: true }),
  ]);

  let hasDiff = false;
  const configMap = new Map(storedConfigs.map((c: any) => [c.configKey, c]));

  console.log("\n=== ĐỐI CHIẾU ADMIN_SYSTEM_CONFIGS (NHÓM A) ===");
  for (const exp of expectedConfigs) {
    const actual: any = configMap.get(exp.configKey);
    const expLen = Array.isArray(exp.configValue) ? exp.configValue.length : 0;
    const actVal = actual
      ? typeof actual.configValue === "string"
        ? JSON.parse(actual.configValue)
        : actual.configValue
      : null;
    const actLen = Array.isArray(actVal) ? actVal.length : 0;
    const matched = actual && JSON.stringify(exp.configValue) === JSON.stringify(actVal);
    console.log(
      `${matched ? "✅" : "❌"} ${exp.configKey}: legacy=${expLen} dòng | admin_system_configs=${actLen} dòng`,
    );
    if (!matched) hasDiff = true;
  }

  console.log("\n=== ĐỐI CHIẾU ADMIN_MASTER_DICTIONARIES (NHÓM B) ===");
  const dictMap = new Map(
    storedDicts.map((d: any) => [
      `${d.category}::${normalizeMatchKey(d.itemCode)}::${normalizeMatchKey(d.scope)}`,
      d,
    ]),
  );

  const categoryCounts = new Map<string, { legacy: number; matched: number }>();
  for (const exp of expectedDicts) {
    const stat = categoryCounts.get(exp.category) ?? { legacy: 0, matched: 0 };
    stat.legacy += 1;
    const key = `${exp.category}::${normalizeMatchKey(exp.itemCode)}::${normalizeMatchKey(exp.scope)}`;
    const actual: any = dictMap.get(key);
    if (actual && actual.itemName === exp.itemName) {
      stat.matched += 1;
    } else {
      hasDiff = true;
      console.log(`❌ Thiếu hoặc lệch: [${exp.category}] ${exp.itemCode} (scope="${exp.scope}")`);
    }
    categoryCounts.set(exp.category, stat);
  }

  for (const [cat, stat] of categoryCounts.entries()) {
    console.log(
      `${stat.legacy === stat.matched ? "✅" : "❌"} ${cat}: khớp ${stat.matched}/${stat.legacy} dòng`,
    );
  }

  if (hasDiff) {
    console.error("\n⚠️ Phát hiện sai lệch giữa bảng cũ và bảng mới!");
    process.exit(1);
  } else {
    console.log("\n🎉 ĐỐI CHIẾU KHỚP 100% — KHÔNG CÓ SAI LỆCH!");
  }
}

async function main() {
  await sequelize.authenticate();
  await models.SystemConfig.sync();
  await models.MasterDictionary.sync();

  const { configRows, dictionaryRows } = await loadLegacyData();

  if (!isVerifyOnly) {
    await runInTransaction(async (transaction) => {
      if (configRows.length > 0) {
        await models.SystemConfig.bulkCreate(configRows, {
          updateOnDuplicate: ["groupCode", "valueType", "configValue", "description", "updatedAt"],
          transaction,
        });
      }

      if (dictionaryRows.length > 0) {
        await models.MasterDictionary.bulkCreate(dictionaryRows, {
          updateOnDuplicate: ["itemName", "extraData", "sortOrder", "isActive", "updatedAt"],
          transaction,
        });
      }
    });

    console.log(
      `✅ Đã migrate ${configRows.length} admin_system_configs & ${dictionaryRows.length} admin_master_dictionaries.`,
    );
  }

  await verifyMigration(configRows, dictionaryRows);
  process.exit(0);
}

main().catch((err) => {
  console.error("❌ Migration/Verify failed:", err);
  process.exit(1);
});
