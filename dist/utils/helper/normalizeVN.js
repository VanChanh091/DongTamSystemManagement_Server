"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.normalizeVN = void 0;
exports.formatHHmm = formatHHmm;
const unicodeHelper_1 = require("./unicodeHelper");
const normalizeVN = (str = "") => {
    return (0, unicodeHelper_1.normalizeVietnamese)(str);
};
exports.normalizeVN = normalizeVN;
function formatHHmm(date) {
    const h = String(date.getHours()).padStart(2, "0");
    const m = String(date.getMinutes()).padStart(2, "0");
    return `${h}:${m}`;
}
//# sourceMappingURL=normalizeVN.js.map