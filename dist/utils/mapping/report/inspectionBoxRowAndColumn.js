"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.mapInspectionBoxRow = exports.getInspectionBoxColumns = void 0;
const dayjs_config_1 = require("../../../assets/configs/dayjs/dayjs.config");
const orderHelpers_1 = require("../../helper/modelHelper/order/orderHelpers");
const BOX_CHECKLIST_COLUMNS = [
    { header: "Quy Cách Thùng", key: "boxDimension", dataKey: "BOX_DIMENSIONS" },
    { header: "Số Màu", key: "colorCount", dataKey: "COLOR_COUNT", visibleFields: ["Máy In"] },
    {
        header: "Màu Sắc Theo Mẫu",
        key: "colorMatch",
        dataKey: "COLOR_MATCH",
        visibleFields: ["Máy In"],
    },
    {
        header: "Chồng Màu",
        key: "colorRegistration",
        dataKey: "COLOR_REGISTRATION",
        visibleFields: ["Máy In"],
    },
    {
        header: "Độ Xẹp Sóng",
        key: "fluteCrushing",
        dataKey: "FLUTE_CRUSHING",
        visibleFields: ["Máy In", "Máy Bế", "Máy Dán", "Máy Cắt Khe"],
    },
    {
        header: "Độ Bám Keo",
        key: "glueAdhesion",
        dataKey: "GLUE_ADHESION",
        visibleFields: ["Máy Dán"],
    },
    {
        header: "Độ Nhớt Keo Dán",
        key: "glueViscosity",
        dataKey: "GLUE_VISCOSITY",
        visibleFields: ["Máy Dán"],
    },
    {
        header: "Vị Trí Hình Ảnh",
        key: "imagePosition",
        dataKey: "IMAGE_POSITION",
        visibleFields: ["Máy In", "Máy Bế", "Máy Cắt Khe"],
    },
    { header: "Độ Hở Nắp", key: "jointGap", dataKey: "JOINT_GAP" },
    {
        header: "Độ Lệch Nắp",
        key: "jointMisalignment",
        dataKey: "JOINT_MISALIGNMENT",
        visibleFields: ["Máy Dán"],
    },
    {
        header: "Bề Mặt Giấy",
        key: "paperSurface",
        dataKey: "PAPER_SURFACE",
        visibleFields: ["Máy In", "Máy Bế", "Máy Dán", "Máy Cắt Khe"],
    },
    {
        header: "Nội Dung In Theo Mẫu",
        key: "printContent",
        dataKey: "PRINT_CONTENT",
        visibleFields: ["Máy In"],
    },
    {
        header: "Độ Sắc Nét",
        key: "printSharpness",
        dataKey: "PRINT_SHARPNESS",
        visibleFields: ["Máy In"],
    },
    {
        header: "Đường Lằn Cấn",
        key: "scoringLine",
        dataKey: "SCORING_LINE",
        visibleFields: ["Máy In", "Máy Bế", "Máy Cắt Khe"],
    },
    {
        header: "Số Lượng Ghim",
        key: "stitchCount",
        dataKey: "STITCH_COUNT",
        visibleFields: ["Máy Đóng Ghim"],
    },
    {
        header: "Độ Bám Ghim",
        key: "stitchHolding",
        dataKey: "STITCH_HOLDING",
        visibleFields: ["Máy Đóng Ghim"],
    },
    {
        header: "Khoảng Cách Ghim",
        key: "stitchPitch",
        dataKey: "STITCH_PITCH",
        visibleFields: ["Máy Đóng Ghim"],
    },
    {
        header: "Vị Trí Ghim",
        key: "stitchPosition",
        dataKey: "STITCH_POSITION",
        visibleFields: ["Máy Đóng Ghim"],
    },
    {
        header: "Độ Chồng Mí Lưỡi Gà",
        key: "tabOverlap",
        dataKey: "TAB_OVERLAP",
        visibleFields: ["Máy Đóng Ghim", "Máy Dán"],
    },
    {
        header: "Đường Dao Tề, Ba Dớ",
        key: "trimLineBurr",
        dataKey: "TRIM_LINE_BURR",
        visibleFields: ["Máy In", "Máy Bế", "Máy Cắt Khe"],
    },
    {
        header: "Sai Khổ",
        key: "wrongWidth",
        dataKey: "WRONG_WIDTH",
        visibleFields: ["Máy Xả", "Máy Cấn Lằn"],
    },
    {
        header: "Sai Chiều Dài",
        key: "wrongLength",
        dataKey: "WRONG_LENGTH",
        visibleFields: ["Máy Xả", "Máy Cấn Lằn"],
    },
    {
        header: "Sai QC Cấn Lằn",
        key: "wrongScoringSpec",
        dataKey: "WRONG_SCORING_SPEC",
        visibleFields: ["Máy Xả", "Máy Cấn Lằn"],
    },
    {
        header: "Cấn Lằn Không Đạt",
        key: "poorScoring",
        dataKey: "POOR_SCORING",
        visibleFields: ["Máy Xả", "Máy Cấn Lằn"],
    },
    {
        header: "Mặt/lưng giấy không sạch",
        key: "dirtyLiner",
        dataKey: "DIRTY_LINER",
        visibleFields: ["Máy Xả", "Máy Cấn Lằn"],
    },
    {
        header: "Xéo Sóng",
        key: "skewedFlute",
        dataKey: "SKEWED_FLUTE",
        visibleFields: ["Máy Xả", "Máy Cấn Lằn"],
    },
    {
        header: "Sai Kết Cấu",
        key: "wrongStructure",
        dataKey: "WRONG_STRUCTURE",
        visibleFields: ["Máy Xả", "Máy Cấn Lằn"],
    },
    {
        header: "Độ Cao Sóng",
        key: "waveHeight",
        dataKey: "WAVEHEIGHT",
        visibleFields: ["Máy Xả", "Máy Cấn Lằn"],
    },
    {
        header: "Dao Tề Không Sạch",
        key: "poorTrim",
        dataKey: "POOR_TRIM",
        visibleFields: ["Máy Xả", "Máy Cấn Lằn"],
    },
    {
        header: "Rác Ba Dớ",
        key: "trimScrap",
        dataKey: "TRIM_SCRAP",
        visibleFields: ["Máy Xả", "Máy Cấn Lằn"],
    },
    {
        header: "Cột Không Đạt",
        key: "poorBundling",
        dataKey: "POOR_BUNDLING",
        visibleFields: ["Máy Xả", "Máy Cấn Lằn"],
    },
    {
        header: "Tổng Sai Khổ",
        key: "totalWidthErr",
        dataKey: "TOTAL_WIDTH_ERR",
        visibleFields: ["Máy Xả", "Máy Cấn Lằn"],
    },
    {
        header: "Thông Tin Sản Phẩm",
        key: "wrongProductInfo",
        dataKey: "WRONG_PRODUCT_INFO",
        visibleFields: ["Máy Xả", "Máy Cấn Lằn"],
    },
];
const getVisibleChecklistColumns = (machine) => {
    if (!machine || machine.trim() === "")
        return BOX_CHECKLIST_COLUMNS;
    return BOX_CHECKLIST_COLUMNS.filter((col) => !col.visibleFields || col.visibleFields.includes(machine));
};
const getInspectionBoxColumns = (machine) => [
    { header: "STT", key: "index" },
    { header: "Ngày Kiểm Tra", key: "timeInspection" },
    { header: "Người Kiểm", key: "checkedBy" },
    { header: "Kết Quả", key: "result" },
    { header: "Loại Máy", key: "machine" },
    ...getVisibleChecklistColumns(machine).map(({ header, key }) => ({ header, key })),
    { header: "Mã Đơn Hàng", key: "orderId" },
    { header: "Tên Khách Hàng", key: "customerName" },
    { header: "Tên Sản Phẩm", key: "productName" },
    { header: "Kết Cấu Đặt Hàng", key: "structure" },
    { header: "Quy Cách", key: "qcBox" },
    { header: "Cấn Lằn", key: "canLan" },
    { header: "Khổ (cm)", key: "sizePaper", style: { numFmt: "#,##0" } },
    { header: "Dài (cm)", key: "lengthPaper", style: { numFmt: "#,##0" } },
    { header: "Kế Hoạch Chạy", key: "runningPlan", style: { numFmt: "#,##0" } },
    { header: "Đơn FSC", key: "isFSC" },
    { header: "Ghi Chú", key: "note" },
    { header: "Ảnh Lỗi", key: "imgError" },
];
exports.getInspectionBoxColumns = getInspectionBoxColumns;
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
const mapInspectionBoxRow = (item, index) => {
    const boxTime = item.PlanningBoxTime || {};
    const planningBox = boxTime.PlanningBox || {};
    const orderCell = planningBox.Order || {};
    const checkList = parseChecklist(item.checkList);
    const checklistValues = {};
    for (const col of BOX_CHECKLIST_COLUMNS) {
        checklistValues[col.key] = checkList[col.dataKey] === false ? "Lỗi" : "";
    }
    return {
        index: index + 1,
        timeInspection: item.timeInspection
            ? dayjs_config_1.dayjsUtc.tz(item.timeInspection, dayjs_config_1.VN_TZ).format("DD/MM/YYYY HH:mm:ss")
            : "",
        checkedBy: item.checkedBy || "",
        result: item.result ? "Đạt" : "Không đạt",
        machine: boxTime.machine || "",
        ...checklistValues,
        orderId: planningBox.orderId || "",
        customerName: orderCell.Customer?.customerName || "",
        productName: orderCell.Product?.productName || "",
        structure: (0, orderHelpers_1.formatterStructureOrder)(planningBox),
        qcBox: orderCell.QC_box || "",
        canLan: orderCell.canLan || "",
        sizePaper: Number(planningBox.size ?? 0),
        lengthPaper: Number(planningBox.length ?? 0),
        runningPlan: Number(boxTime.runningPlan ?? 0),
        isFSC: orderCell.isFSC ? "Có" : "",
        note: item.note || "",
        imgError: item.imgError || "",
    };
};
exports.mapInspectionBoxRow = mapInspectionBoxRow;
//# sourceMappingURL=inspectionBoxRowAndColumn.js.map