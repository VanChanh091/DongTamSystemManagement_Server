export type processTypeQC = "paper" | "box";

export interface QcCriteriaInput {
  processType: processTypeQC;
  criteriaCode: string;
  criteriaName: string;
  isRequired: boolean;
}

export const DICTIONARY_CATEGORIES = {
  CRITERIA_PAPER_CHECK: "CRITERIA_PAPER_CHECK",
  CRITERIA_BOX_CHECK: "CRITERIA_BOX_CHECK",
  QC_CRITERIA_PAPER: "QC_CRITERIA_PAPER",
  QC_CRITERIA_BOX: "QC_CRITERIA_BOX",
  COMPANY_POSITION: "COMPANY_POSITION",
} as const;

export type DictionaryCategory =
  (typeof DICTIONARY_CATEGORIES)[keyof typeof DICTIONARY_CATEGORIES];

export const MASTER_DICTIONARY_REGISTRY: Record<
  DictionaryCategory,
  { category: DictionaryCategory; hasScope: boolean; scopeLabel?: string }
> = {
  [DICTIONARY_CATEGORIES.CRITERIA_PAPER_CHECK]: {
    category: DICTIONARY_CATEGORIES.CRITERIA_PAPER_CHECK,
    hasScope: false,
  },
  [DICTIONARY_CATEGORIES.CRITERIA_BOX_CHECK]: {
    category: DICTIONARY_CATEGORIES.CRITERIA_BOX_CHECK,
    hasScope: true,
    scopeLabel: "Máy / Công đoạn",
  },
  [DICTIONARY_CATEGORIES.QC_CRITERIA_PAPER]: {
    category: DICTIONARY_CATEGORIES.QC_CRITERIA_PAPER,
    hasScope: false,
  },
  [DICTIONARY_CATEGORIES.QC_CRITERIA_BOX]: {
    category: DICTIONARY_CATEGORIES.QC_CRITERIA_BOX,
    hasScope: false,
  },
  [DICTIONARY_CATEGORIES.COMPANY_POSITION]: {
    category: DICTIONARY_CATEGORIES.COMPANY_POSITION,
    hasScope: true,
    scopeLabel: "Phòng ban",
  },
};
