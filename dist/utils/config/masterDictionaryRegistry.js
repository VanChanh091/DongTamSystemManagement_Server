"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.MASTER_DICTIONARY_REGISTRY = exports.DICTIONARY_CATEGORIES = void 0;
exports.DICTIONARY_CATEGORIES = {
    CRITERIA_PAPER_CHECK: "CRITERIA_PAPER_CHECK",
    CRITERIA_BOX_CHECK: "CRITERIA_BOX_CHECK",
    QC_CRITERIA_PAPER: "QC_CRITERIA_PAPER",
    QC_CRITERIA_BOX: "QC_CRITERIA_BOX",
    COMPANY_POSITION: "COMPANY_POSITION",
};
exports.MASTER_DICTIONARY_REGISTRY = {
    [exports.DICTIONARY_CATEGORIES.CRITERIA_PAPER_CHECK]: {
        category: exports.DICTIONARY_CATEGORIES.CRITERIA_PAPER_CHECK,
        hasScope: false,
    },
    [exports.DICTIONARY_CATEGORIES.CRITERIA_BOX_CHECK]: {
        category: exports.DICTIONARY_CATEGORIES.CRITERIA_BOX_CHECK,
        hasScope: true,
        scopeLabel: "Máy / Công đoạn",
    },
    [exports.DICTIONARY_CATEGORIES.QC_CRITERIA_PAPER]: {
        category: exports.DICTIONARY_CATEGORIES.QC_CRITERIA_PAPER,
        hasScope: false,
    },
    [exports.DICTIONARY_CATEGORIES.QC_CRITERIA_BOX]: {
        category: exports.DICTIONARY_CATEGORIES.QC_CRITERIA_BOX,
        hasScope: false,
    },
    [exports.DICTIONARY_CATEGORIES.COMPANY_POSITION]: {
        category: exports.DICTIONARY_CATEGORIES.COMPANY_POSITION,
        hasScope: true,
        scopeLabel: "Phòng ban",
    },
};
//# sourceMappingURL=masterDictionaryRegistry.js.map