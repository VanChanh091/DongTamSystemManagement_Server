"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.mapInspectionPaperRow = exports.inspectionPaperColumns = void 0;
const dayjs_config_1 = require("../../../assets/configs/dayjs/dayjs.config");
const orderHelpers_1 = require("../../helper/modelHelper/order/orderHelpers");
const PAPER_CHECKLIST_COLUMNS = [
    { header: "Dộp", key: "blishter", dataKey: "BLISHTER" },
    { header: "Sai Khổ", key: "wrongWidth", dataKey: "WRONG_WIDTH" },
    { header: "Sai Chiều Dài", key: "wrongLength", dataKey: "WRONG_LENGTH" },
    { header: "Sai QC Cấn Lằn", key: "wrongScoringSpec", dataKey: "WRONG_SCORING_SPEC" },
    { header: "Cấn Lằn Không Đạt", key: "poorScoring", dataKey: "POOR_SCORING" },
    { header: "Mặt/lưng giấy không sạch", key: "dirtyLiner", dataKey: "DIRTY_LINER" },
    { header: "Mặt/lưng giấy không căng", key: "losseLiner", dataKey: "LOSSE_LINER" },
    { header: "Hở Tai", key: "earDefect", dataKey: "EAR_DEFECT" },
    { header: "Xéo Sóng", key: "skewedFlute", dataKey: "SKEWED_FLUTE" },
    { header: "Cong Mo", key: "warppage", dataKey: "WARPPAGE" },
    { header: "Sai Kết Cấu", key: "wrongStructure", dataKey: "WRONG_STRUCTURE" },
    { header: "Độ Cao Sóng", key: "waveHeight", dataKey: "WAVEHEIGHT" },
    { header: "Dao Tề Không Sạch", key: "poorTrim", dataKey: "POOR_TRIM" },
    { header: "Sàng", key: "misalignment", dataKey: "MISALIGNMENT" },
    { header: "Nhiễu Keo", key: "glueDripping", dataKey: "GLUE_DRIPPING" },
    { header: "Rác Ba Dớ", key: "trimScrap", dataKey: "TRIM_SCRAP" },
    { header: "Cột Không Đạt", key: "poorBundling", dataKey: "POOR_BUNDLING" },
    { header: "Tổng Sai Khổ", key: "totalWidthErr", dataKey: "TOTAL_WIDTH_ERR" },
    { header: "TTSP", key: "wrongProductInfo", dataKey: "WRONG_PRODUCT_INFO" },
];
exports.inspectionPaperColumns = [
    { header: "STT", key: "index" },
    { header: "Ngày Kiểm Tra", key: "timeInspection" },
    { header: "Người Kiểm", key: "checkedBy" },
    { header: "Kết Quả", key: "result" },
    { header: "Loại Máy", key: "machine" },
    // Thông số kiểm tra
    { header: "Độ Ẩm (°C)", key: "moisture" },
    { header: "Áp Suất Hơi (kpa)", key: "steamPressure" },
    { header: "Nhiệt Độ Đầu Sóng (°C)", key: "preheaterTemp" },
    { header: "FCT Nén Ngang (kpa)", key: "fctValue" },
    { header: "PAT Bám Keo (N/m)", key: "patValue" },
    // Checklist lỗi
    ...PAPER_CHECKLIST_COLUMNS.map(({ header, key }) => ({ header, key })),
    // Thông tin đơn hàng
    { header: "Mã Đơn Hàng", key: "orderId" },
    { header: "Tên Khách Hàng", key: "customerName" },
    { header: "Tên Sản Phẩm", key: "productName" },
    { header: "Kết Cấu Đặt Hàng", key: "structure" },
    { header: "Sóng", key: "flute" },
    { header: "Cấn Lằn", key: "canLan" },
    { header: "Khổ (cm)", key: "sizePaper", style: { numFmt: "#,##0" } },
    { header: "Dài (cm)", key: "lengthPaper", style: { numFmt: "#,##0" } },
    { header: "Kế Hoạch Chạy", key: "runningPlan", style: { numFmt: "#,##0" } },
    { header: "Đơn FSC", key: "isFSC" },
    { header: "Ghi Chú", key: "note" },
    { header: "Ảnh Lỗi", key: "imgError" },
];
const parseChecklist = (rawChecklist) => {
    if (!rawChecklist)
        return {};
    if (typeof rawChecklist === "string") {
        try {
            return JSON.parse(rawChecklist) || {};
        }
        catch {
            return {};
        }
    }
    return typeof rawChecklist === "object" ? rawChecklist : {};
};
const mapInspectionPaperRow = (item, index) => {
    const planningCell = item.PlanningPaper || {};
    const orderCell = planningCell.Order || {};
    const checkList = parseChecklist(item.checkList);
    const checklistValues = {};
    for (const col of PAPER_CHECKLIST_COLUMNS) {
        checklistValues[col.key] = checkList[col.dataKey] === false ? "Lỗi" : "";
    }
    return {
        index: index + 1,
        timeInspection: item.timeInspection
            ? dayjs_config_1.dayjsUtc.tz(item.timeInspection, dayjs_config_1.VN_TZ).format("DD/MM/YYYY HH:mm:ss")
            : "",
        checkedBy: item.checkedBy || "",
        result: item.result ? "Đạt" : "Không đạt",
        machine: planningCell.chooseMachine || "",
        moisture: item.moisture ?? "",
        steamPressure: item.steamPressure ?? "",
        preheaterTemp: item.preheaterTemp ?? "",
        fctValue: item.fctValue ?? "",
        patValue: Number(item.patValue) === 1 ? "Đạt" : "Không đạt",
        ...checklistValues,
        orderId: planningCell.orderId || "",
        customerName: orderCell.Customer?.customerName || "",
        productName: orderCell.Product?.productName || "",
        structure: (0, orderHelpers_1.formatterStructureOrder)(planningCell),
        flute: orderCell.flute || "",
        canLan: orderCell.canLan || "",
        sizePaper: Number(planningCell.sizePaperPLaning ?? 0),
        lengthPaper: Number(planningCell.lengthPaperPlanning ?? 0),
        runningPlan: Number(planningCell.runningPlan ?? 0),
        isFSC: orderCell.isFSC ? "Có" : "",
        note: item.note || "",
        imgError: item.imgError || "",
    };
};
exports.mapInspectionPaperRow = mapInspectionPaperRow;
//# sourceMappingURL=inspectionPaperRowAndColumn.js.map