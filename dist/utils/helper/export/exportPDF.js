"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.exportWarehouse = exportWarehouse;
exports.formatDimension = formatDimension;
exports.exportCustomerInfoPDF = exportCustomerInfoPDF;
const fs_1 = __importDefault(require("fs"));
const path_1 = __importDefault(require("path"));
const pdfkit_1 = __importDefault(require("pdfkit"));
const appError_1 = require("../../appError");
const warehouseRepository_1 = require("../../../repository/warehouse/warehouseRepository");
const customerRepository_1 = require("../../../repository/customerRepository");
const dayjs_config_1 = require("../../../assets/configs/dayjs/dayjs.config");
let LOGO_BUFFER;
let FONT_REGULAR_BUFFER;
let FONT_BOLD_BUFFER;
let FONT_ITALIC_BUFFER;
let FONT_BOLD_ITALIC_BUFFER;
const PDF_FONT_SIZE = {
    title: 13.5, // Tiêu đề Phiếu thông tin KH
    header1: 13, // Tiêu đề Phiếu xuất kho
    header2: 10, // Header bảng PXK / Chữ ký
    tableBody: 9.5, // Bảng thông tin KH
    normal: 9, // Nội dung thường / Dòng cam kết
    meta: 8.5, // Mã số, ngày hiệu lực, lần ban hành
    caption: 7.5, // ISO 9001:2015
};
const page = { size: "A4", layout: "portrait", margin: 20 };
try {
    // 1. Load Logo
    LOGO_BUFFER = fs_1.default.readFileSync(path_1.default.join(process.cwd(), "assets/images/logoDT.jpg"));
    // 2. Load toàn bộ Fonts vào RAM
    FONT_REGULAR_BUFFER = fs_1.default.readFileSync(path_1.default.join(process.cwd(), "assets/fonts/NotoSerif-Regular.ttf"));
    FONT_BOLD_BUFFER = fs_1.default.readFileSync(path_1.default.join(process.cwd(), "assets/fonts/NotoSerif-Bold.ttf"));
    FONT_ITALIC_BUFFER = fs_1.default.readFileSync(path_1.default.join(process.cwd(), "assets/fonts/NotoSerif-Italic.ttf"));
    FONT_BOLD_ITALIC_BUFFER = fs_1.default.readFileSync(path_1.default.join(process.cwd(), "assets/fonts/NotoSerif-BoldItalic.ttf"));
    // console.log("✅ Tất cả Assets (Logo & Fonts) đã được nạp vào RAM.");
}
catch (error) {
    console.error("❌ Không tìm thấy file logo tại đường dẫn:", error);
}
async function exportWarehouse(res, outboundId, hasMoney) {
    const outbound = await warehouseRepository_1.warehouseRepository.findOneForExportPDF(outboundId);
    if (!outbound)
        throw appError_1.AppError.NotFound("Outbound not found", "OUTBOUND_NOT_FOUND");
    // console.log(`dateOutbound: ${outbound.dateOutbound}`);
    return buildWarehouseSalePDF({
        res,
        outbound,
        hasMoney,
    });
}
function buildWarehouseSalePDF({ res, outbound, hasMoney, }) {
    const now = new Date();
    const dateStr = now.toISOString().split("T")[0];
    const fileName = `phieu_xuat_kho_${dateStr}_${outbound.outboundId}.pdf`;
    // HEADER
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `attachment; filename="${fileName}"`);
    const doc = new pdfkit_1.default(page);
    // Đăng ký các font từ Buffer với tên định danh
    doc.registerFont("MainRegular", FONT_REGULAR_BUFFER);
    doc.registerFont("MainBold", FONT_BOLD_BUFFER);
    doc.registerFont("MainItalic", FONT_ITALIC_BUFFER);
    doc.registerFont("MainBoldItalic", FONT_BOLD_ITALIC_BUFFER);
    //thiết lập font mặc định
    doc.font("MainRegular");
    doc.pipe(res);
    /* ===== HEADER ===== */
    const marginX = 20;
    const currentY = doc.y;
    const pageWidth = doc.page.width;
    const availableWidth = pageWidth - marginX * 2;
    const logoY = currentY - 10; // Điều chỉnh để căn giữa logo với dòng text bên cạnh
    doc.image(LOGO_BUFFER, marginX, logoY, { width: 60 });
    doc
        .font("MainRegular")
        .fontSize(PDF_FONT_SIZE.normal)
        .text("CHI NHÁNH CÔNG TY CỔ PHẦN BAO BÌ GIẤY ĐỒNG TÂM\n" +
        "Ấp Rừng Sến, Xã Đức Lập, Tỉnh Tây Ninh, Việt Nam", {
        width: availableWidth,
        align: "right",
        lineGap: 4,
    });
    doc.moveDown(0.6);
    // console.log(`dateFormat: ${formatDate(outbound.dateOutbound)}`);
    doc
        .font("MainBold")
        .fontSize(PDF_FONT_SIZE.header1)
        .text("PHIẾU XUẤT KHO BÁN HÀNG", { align: "center" });
    doc
        .font("MainBoldItalic")
        .fontSize(PDF_FONT_SIZE.normal)
        .text(`Ngày ${formatDate(outbound.dateOutbound)}`, { align: "center" });
    doc
        .font("MainBold")
        .fontSize(PDF_FONT_SIZE.normal)
        .text(`Số: ${outbound.outboundSlipCode}`, { align: "center" });
    doc.moveDown(0.6);
    /* ===== CUSTOMER INFO ===== */
    const firstDetail = outbound.detail?.[0];
    if (!firstDetail) {
        throw appError_1.AppError.BadRequest("Outbound has no detail", "OUTBOUND_NO_DETAIL");
    }
    const items = Array.isArray(outbound.detail)
        ? outbound.detail
        : outbound.detail
            ? [outbound.detail]
            : [];
    const fscItems = items.filter((item) => Boolean(item.Order?.isFSC));
    const hasFSC = fscItems.length > 0;
    const isAllFSC = hasFSC && fscItems.length === items.length;
    const fscOrderIds = [
        ...new Set(fscItems.map((item) => item.Order?.orderId).filter(Boolean)),
    ];
    const order = firstDetail.Order;
    const customer = order.Customer;
    const infoY = doc.y + 10;
    doc.font("MainRegular").fontSize(PDF_FONT_SIZE.normal).lineGap(5);
    doc.text(`Người mua: ${customer.customerName}`, marginX, infoY, { width: 250 });
    doc.text(`Điện thoại: ${customer.phone} - MST: ${customer.mst || ".............."}`, marginX, infoY, {
        width: availableWidth,
        align: "right",
    });
    doc.x = marginX;
    doc.y = infoY + 18;
    doc.text(`Tên khách hàng: ${customer.companyName}`);
    doc.text(`Địa chỉ: ${customer.companyAddress}`);
    doc.text(`Diễn giải: Bán hàng ${customer.companyName}`);
    if (hasFSC) {
        const fscLabel = isAllFSC
            ? "Đơn hàng đạt chứng nhận FSC"
            : fscOrderIds.length > 0
                ? `Có sản phẩm đạt chứng nhận FSC (Đơn: ${fscOrderIds.join(", ")})`
                : "Có sản phẩm đạt chứng nhận FSC";
        doc.font("MainBold").text(`Chứng nhận FSC: ${fscLabel}`);
        doc.font("MainRegular");
    }
    doc.moveDown(0.5);
    /* ===== TABLE ===== */
    drawItemTable(doc, outbound, hasMoney);
    // ===== SỐ TIỀN BẰNG CHỮ =====
    const amountInWords = hasMoney ? numberToVietnamese(outbound.totalPricePayment ?? 0) : "";
    const leftX = 40;
    const rightX = doc.page.width - 45;
    doc.font("MainRegular").fontSize(PDF_FONT_SIZE.normal);
    if (hasMoney) {
        doc.text("Số tiền viết bằng chữ:", leftX, doc.y).fontSize(PDF_FONT_SIZE.normal);
    }
    else {
        doc.moveDown(0.5);
    }
    doc
        .font("MainBoldItalic")
        .fontSize(PDF_FONT_SIZE.normal)
        .text(amountInWords, leftX + 120, doc.y - 21, {
        width: rightX - leftX - 140,
    });
    /* ===== SIGN ===== */
    drawSignArea(doc);
    doc.end();
}
function drawTableRow({ doc, y, row, colX, colW, tableLeft, tableRight, isHeader = false, bold = false, colIds, }) {
    doc
        .font(bold ? "MainBold" : "MainRegular")
        .fontSize(bold ? PDF_FONT_SIZE.header2 : PDF_FONT_SIZE.normal);
    const CELL_PADDING_X = 4; // Khoảng cách đệm trái phải
    const CELL_PADDING_Y = 10; // Khoảng cách đệm trên dưới
    let maxHeight = 0;
    const heights = [];
    // 1. Đo chiều cao thực tế của từng ô dựa trên chiều rộng cột
    row.forEach((text, i) => {
        const textWidth = colW[i] - CELL_PADDING_X * 2;
        const h = doc.heightOfString(String(text ?? ""), {
            width: textWidth,
            lineGap: 2,
        });
        heights[i] = h;
        maxHeight = Math.max(maxHeight, h);
    });
    // 2. Tính chiều cao dòng (Đảm bảo tối thiểu 26 và có đủ padding)
    const rowH = Math.max(26, maxHeight + CELL_PADDING_Y);
    // 3. Vẽ text
    row.forEach((text, i) => {
        let align = "left";
        if (isHeader) {
            align = "center";
        }
        else {
            const colId = colIds?.[i];
            if (colId === "stt") {
                align = "center"; // Cột STT luôn căn giữa
            }
            else {
                const isNumeric = (val) => {
                    if (typeof val === "number")
                        return true;
                    if (typeof val !== "string")
                        return false;
                    const cleanStr = val.replace(/[.,\s]/g, "");
                    return cleanStr !== "" && !isNaN(Number(cleanStr));
                };
                align = isNumeric(text) ? "right" : "left";
            }
        }
        // TẤT CẢ CÁC CỘT ĐỀU CĂN GIỮA THEO CHIỀU DỌC (Vertical Center)
        const textHeight = heights[i];
        const textY = y + (rowH - textHeight) / 2;
        const textX = colX[i] + CELL_PADDING_X;
        const textWidth = colW[i] - CELL_PADDING_X * 2;
        doc.text(String(text ?? ""), textX, textY, {
            width: textWidth,
            align,
            lineGap: 2,
        });
    });
    // 4. Vẽ đường kẻ ngang đáy dòng
    doc
        .moveTo(tableLeft, y + rowH)
        .lineTo(tableRight, y + rowH)
        .lineWidth(0.5)
        .stroke();
    return rowH;
}
function drawSummaryRow({ doc, y, label, value, tableLeft, amountColX, tableRight, alignLeft = false, }) {
    const rowH = 24;
    const paddingX = 6;
    doc.font("MainRegular").fontSize(PDF_FONT_SIZE.normal);
    // label
    doc.text(label, tableLeft + paddingX, y + 6, {
        width: amountColX - tableLeft - paddingX * 2,
        align: alignLeft ? "left" : "right",
    });
    // value
    doc.text(value, amountColX + paddingX, y + 6, {
        width: tableRight - amountColX - paddingX * 2,
        align: "right",
    });
    // line ngang
    doc
        .moveTo(tableLeft, y + rowH)
        .lineTo(tableRight, y + rowH)
        .stroke();
    return rowH;
}
function drawItemTable(doc, outbound, hasMoney) {
    const items = Array.isArray(outbound.detail)
        ? outbound.detail
        : outbound.detail
            ? [outbound.detail]
            : [];
    const hasPoData = items.some((item) => item.Order?.orderIdCustomer && item.Order.orderIdCustomer.trim() !== "");
    // --- GIỮ NGUYÊN LOGIC COLUMN CONFIG CỦA ÔNG ---
    let columnConfigs = [
        { id: "stt", label: "STT", ratio: 6 },
        { id: "po", label: "Số PO", ratio: 13 },
        { id: "name", label: "Tên Sản Phẩm", ratio: 24 },
        { id: "qc", label: "Quy Cách TT", ratio: 13 },
        { id: "dvt", label: "ĐVT", ratio: 10 },
        { id: "qty", label: "Số Lượng", ratio: 9 },
        { id: "price", label: "Đơn Giá", ratio: 9 },
        { id: "total", label: "Thành Tiền", ratio: 16 },
    ];
    if (!hasPoData) {
        const poRatio = columnConfigs.find((c) => c.id === "po")?.ratio || 0;
        columnConfigs = columnConfigs.filter((col) => col.id !== "po");
        const fluidCols = columnConfigs.filter((col) => col.id !== "stt");
        const totalFluidRatio = fluidCols.reduce((sum, col) => sum + col.ratio, 0);
        columnConfigs = columnConfigs.map((col) => {
            if (col.id === "stt")
                return col;
            return { ...col, ratio: col.ratio + (col.ratio / totalFluidRatio) * poRatio };
        });
    }
    const marginX = 20;
    const startX = marginX;
    const availableWidth = doc.page.width - marginX * 2;
    const tableName = columnConfigs.map((c) => c.label);
    const colW = columnConfigs.map((c) => (c.ratio * availableWidth) / 100);
    const colX = colW.reduce((acc, w, i) => {
        acc.push(i === 0 ? startX : acc[i - 1] + colW[i - 1]);
        return acc;
    }, []);
    const tableLeft = startX;
    const tableRight = colX[colX.length - 1] + colW[colW.length - 1];
    const fmt = (v) => Number(v || 0).toLocaleString("vi-VN");
    const pageBottom = doc.page.height - 40; // Ngưỡng để ngắt trang
    let currentY = doc.y;
    // --- HÀM VẼ HEADER (ĐỂ GỌI LẠI KHI QUA TRANG) ---
    const drawHeader = (y) => {
        // Kẻ đường ngang trên cùng của header
        doc.moveTo(tableLeft, y).lineTo(tableRight, y).lineWidth(0.8).stroke();
        const h = drawTableRow({
            doc,
            y,
            row: tableName,
            colX,
            colW,
            tableLeft,
            tableRight,
            isHeader: true,
            bold: true,
            colIds: columnConfigs.map((c) => c.id),
        });
        // Kẻ các đường dọc cho header
        [tableLeft, ...colX.slice(1), tableRight].forEach((x) => {
            doc
                .moveTo(x, y)
                .lineTo(x, y + h)
                .lineWidth(0.5)
                .stroke();
        });
        return h;
    };
    // Vẽ Header lần đầu
    currentY += drawHeader(currentY);
    // --- VẼ BODY ---
    doc.font("MainRegular").fontSize(PDF_FONT_SIZE.normal);
    items.forEach((item, index) => {
        const order = item.Order;
        const lengthCustomer = formatDimension(order.lengthPaperCustomer ?? 0);
        const sizeCustomer = formatDimension(order.paperSizeCustomer ?? 0);
        const lengthManufacture = formatDimension(order.lengthPaperManufacture ?? 0);
        const sizeManufacture = formatDimension(order.paperSizeManufacture ?? 0);
        const qcBox = order.QC_box ? `(${order.QC_box})` : "";
        const fullRowData = {
            stt: String(index + 1),
            po: order.orderIdCustomer || "",
            name: `${order.Product?.productName ?? ""}:${lengthCustomer}x${sizeCustomer} ${qcBox} ${item.isPromotion ? "(KM)" : ""}`,
            qc: `${lengthManufacture}x${sizeManufacture}`,
            dvt: order.dvt === "M2" || order.dvt === "Tấm Bao Khổ" ? "Tấm" : order.dvt,
            qty: fmt(item.outboundQty),
            price: hasMoney ? fmt(item.price) : "",
            total: hasMoney ? fmt(item.totalPriceOutbound) : "",
        };
        const activeRow = columnConfigs.map((col) => fullRowData[col.id]);
        // Tính toán chiều cao dòng trước khi vẽ để xem có tràn trang không
        let maxHeight = 0;
        activeRow.forEach((text, i) => {
            const h = doc.heightOfString(String(text ?? ""), { width: colW[i] - 8, lineGap: 2 });
            maxHeight = Math.max(maxHeight, h);
        });
        const rowH = Math.max(26, maxHeight + 10);
        // NẾU TRÀN TRANG: Thêm trang mới, reset Y, vẽ lại Header
        if (currentY + rowH > pageBottom) {
            doc.addPage(page);
            currentY = 20;
            doc.font("MainRegular").fontSize(PDF_FONT_SIZE.normal);
            doc.moveTo(tableLeft, currentY).lineTo(tableRight, currentY).lineWidth(0.5).stroke();
        }
        // Vẽ nội dung dòng
        drawTableRow({
            doc,
            y: currentY,
            row: activeRow,
            colX,
            colW,
            tableLeft,
            tableRight,
            colIds: columnConfigs.map((c) => c.id),
        });
        // Vẽ các đường kẻ dọc cho dòng này
        [tableLeft, ...colX.slice(1), tableRight].forEach((x) => {
            doc
                .moveTo(x, currentY)
                .lineTo(x, currentY + rowH)
                .lineWidth(0.5)
                .stroke();
        });
        currentY += rowH;
    });
    // --- VẼ SUMMARY (CỘT TỔNG TIỀN) ---
    const summaryHeight = 72; // Khoảng 3 dòng summary x 24
    if (currentY + summaryHeight > pageBottom) {
        doc.addPage(page);
        currentY = 20;
        doc.font("MainRegular").fontSize(PDF_FONT_SIZE.normal);
        doc.moveTo(tableLeft, currentY).lineTo(tableRight, currentY).lineWidth(0.5).stroke();
    }
    const amountColX = colX[colW.length - 1];
    // Cộng tiền hàng
    currentY += drawSummaryRow({
        doc,
        y: currentY,
        label: "Cộng tiền hàng:",
        value: hasMoney ? fmt(outbound.totalPriceOrder ?? 0) : "",
        tableLeft,
        amountColX,
        tableRight,
        alignLeft: true,
    });
    // Thuế suất & Tiền thuế
    const rowH_VAT = 24;
    const paddingX = 6;
    const leftBlockWidth = amountColX - tableLeft;
    const col1 = leftBlockWidth * 0.4;
    const col2 = leftBlockWidth * 0.1;
    const col3 = leftBlockWidth * 0.3;
    doc.font("MainRegular").fontSize(PDF_FONT_SIZE.normal);
    doc.text("Thuế suất GTGT:", tableLeft + paddingX, currentY + 6, {
        width: col1 - paddingX,
        align: "left",
    });
    doc.text(`${outbound.detail?.[0]?.Order?.vat ?? 0}%`, tableLeft + col1, currentY + 6, {
        width: col2 - paddingX,
        align: "right",
    });
    doc.text("Tiền thuế GTGT:", tableLeft + col1 + col2 + paddingX, currentY + 6, {
        width: col3 - paddingX * 2,
        align: "left",
    });
    doc.text(hasMoney ? fmt(outbound.totalPriceVAT ?? 0) : "", amountColX + paddingX, currentY + 6, {
        width: tableRight - amountColX - paddingX * 2,
        align: "right",
    });
    doc
        .moveTo(tableLeft, currentY + rowH_VAT)
        .lineTo(tableRight, currentY + rowH_VAT)
        .stroke();
    // Kẻ dọc cho hàng VAT
    doc
        .moveTo(tableLeft, currentY)
        .lineTo(tableLeft, currentY + rowH_VAT)
        .stroke();
    doc
        .moveTo(amountColX, currentY)
        .lineTo(amountColX, currentY + rowH_VAT)
        .stroke();
    doc
        .moveTo(tableRight, currentY)
        .lineTo(tableRight, currentY + rowH_VAT)
        .stroke();
    currentY += rowH_VAT;
    // Tổng tiền thanh toán
    currentY += drawSummaryRow({
        doc,
        y: currentY,
        label: "Tổng tiền thanh toán:",
        value: hasMoney ? fmt(outbound.totalPricePayment ?? 0) : "",
        tableLeft,
        amountColX,
        tableRight,
        alignLeft: true,
    });
    // Kẻ đường dọc cuối cùng cho phần Summary
    doc
        .moveTo(tableLeft, currentY - 72)
        .lineTo(tableLeft, currentY)
        .stroke();
    doc
        .moveTo(tableRight, currentY - 72)
        .lineTo(tableRight, currentY)
        .stroke();
    doc
        .moveTo(amountColX, currentY - 72)
        .lineTo(amountColX, currentY)
        .stroke();
    doc.y = currentY + 10;
}
function numberToVietnamese(num) {
    if (num === 0)
        return "Không đồng";
    const units = ["không", "một", "hai", "ba", "bốn", "năm", "sáu", "bảy", "tám", "chín"];
    const scales = ["", "nghìn", "triệu", "tỷ"];
    function readTriple(n, isFirstGroup) {
        let res = "";
        const hundred = Math.floor(n / 100);
        const ten = Math.floor((n % 100) / 10);
        const unit = n % 10;
        // 1. Đọc hàng trăm
        if (hundred > 0 || !isFirstGroup) {
            res += units[hundred] + " trăm ";
        }
        // 2. Đọc hàng chục
        if (ten > 1) {
            res += units[ten] + " mươi ";
        }
        else if (ten === 1) {
            res += "mười ";
        }
        else if (hundred > 0 && unit > 0) {
            res += "lẻ ";
        }
        else if (!isFirstGroup && unit > 0) {
            res += "lẻ ";
        }
        // 3. Đọc hàng đơn vị
        if (unit > 0) {
            if (unit === 1 && ten > 1)
                res += "mốt";
            else if (unit === 5 && ten > 0)
                res += "lăm";
            else
                res += units[unit];
        }
        return res.trim();
    }
    let str = "";
    let tempNum = Math.floor(num);
    let groupIdx = 0;
    // Cắt số thành từng nhóm 3 chữ số từ phải sang trái
    const groups = [];
    while (tempNum > 0) {
        groups.push(tempNum % 1000);
        tempNum = Math.floor(tempNum / 1000);
    }
    for (let i = groups.length - 1; i >= 0; i--) {
        const part = groups[i];
        if (part > 0) {
            // isFirstGroup = true nếu đây là nhóm đầu tiên bên trái có giá trị
            const isFirst = i === groups.length - 1;
            const partStr = readTriple(part, isFirst);
            str += partStr + " " + scales[i] + " ";
        }
    }
    const finalStr = str.trim();
    return finalStr.charAt(0).toUpperCase() + finalStr.slice(1) + " đồng chẵn";
}
function drawSignArea(doc) {
    const SIGN_BLOCK_HEIGHT = 100; // Ước tính tổng chiều cao của cả cụm chữ ký
    const bottomMargin = 20;
    const pageHeight = doc.page.height;
    if (doc.y + SIGN_BLOCK_HEIGHT > pageHeight - bottomMargin) {
        doc.addPage(page);
    }
    const startY = doc.y + 10;
    const pageWidth = doc.page.width;
    const margin = 20;
    const usableWidth = pageWidth - margin * 2;
    const colWidth = usableWidth / 5; //chia 5 cot
    const colX = [
        margin,
        margin + colWidth,
        margin + colWidth * 2,
        margin + colWidth * 3,
        margin + colWidth * 4,
    ];
    // ===== NGÀY THÁNG =====
    doc
        .font("MainItalic")
        .fontSize(PDF_FONT_SIZE.normal)
        .text("Ngày .... tháng .... năm ......", colX[4], startY, {
        width: colWidth,
        align: "center",
    });
    const titleY = startY + 25;
    const signNoteY = titleY + 18;
    const format = {
        width: colWidth,
        align: "center",
    };
    // ===== TIÊU ĐỀ =====
    doc.font("MainBold").fontSize(PDF_FONT_SIZE.header2);
    doc.text("Người lập phiếu", colX[0], titleY, format);
    doc.text("Người nhận hàng", colX[1], titleY, format);
    doc.text("Thủ kho", colX[2], titleY, format);
    doc.text("Kế toán trưởng", colX[3], titleY, format);
    doc.text("Tài xế", colX[4], titleY, format);
    // ===== GHI CHÚ KÝ =====
    doc.font("MainItalic").fontSize(PDF_FONT_SIZE.normal);
    doc.text("(Ký, họ tên)", colX[0], signNoteY, format);
    doc.text("(Ký, họ tên)", colX[1], signNoteY, format);
    doc.text("(Ký, họ tên)", colX[2], signNoteY, format);
    doc.text("(Ký, họ tên)", colX[3], signNoteY, format);
    doc.text("(Ký, họ tên, biển số)", colX[4], signNoteY, format);
}
//======================HELPER===========================
function formatDate(date) {
    return dayjs_config_1.dayjsUtc.tz(date, dayjs_config_1.VN_TZ).format("D [tháng] M [năm] YYYY");
}
function formatDimension(value) {
    if (value == null)
        return "0000";
    const num = Math.round(value * 10); // 62.5 -> 625
    return String(num).padStart(4, "0");
}
// ====================== CUSTOMER INFO PDF (BM.08.06) ===========================
const PAYMENT_TYPE_LABEL = {
    daily: "Theo ngày",
    weekly: "Theo tuần",
    monthly: "Theo tháng",
    custom_days: "Tùy chỉnh",
};
async function exportCustomerInfoPDF(res, customerId) {
    const customer = await customerRepository_1.customerRepository.findCustomerByPk({
        customerId,
        options: { includePayment: true },
    });
    if (!customer) {
        throw appError_1.AppError.NotFound("Customer not found", "CUSTOMER_NOT_FOUND");
    }
    return buildCustomerInfoPDF({ res, customer });
}
function buildCustomerInfoPDF({ res, customer }) {
    const safeId = String(customer.customerId || "KH").replace(/[^a-zA-Z0-9_-]/g, "");
    const fileName = `phieu_thong_tin_khach_hang_${safeId}.pdf`;
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `attachment; filename="${fileName}"`);
    const customerPage = { size: "A4", layout: "portrait", margin: 30 };
    const doc = new pdfkit_1.default(customerPage);
    doc.registerFont("MainRegular", FONT_REGULAR_BUFFER);
    doc.registerFont("MainBold", FONT_BOLD_BUFFER);
    doc.registerFont("MainItalic", FONT_ITALIC_BUFFER);
    doc.registerFont("MainBoldItalic", FONT_BOLD_ITALIC_BUFFER);
    doc.font("MainRegular");
    doc.pipe(res);
    const marginX = 30;
    const pageWidth = doc.page.width;
    const availableWidth = pageWidth - marginX * 2;
    let currentY = 30;
    /* ===== HEADER BOX ===== */
    const headerH = 66;
    const logoColW = availableWidth * 0.17;
    const titleColW = availableWidth * 0.56;
    const metaColW = availableWidth - logoColW - titleColW;
    const metaLabelW = metaColW * 0.52;
    const metaValW = metaColW - metaLabelW;
    const col1X = marginX;
    const col2X = col1X + logoColW;
    const col3X = col2X + titleColW;
    const metaValX = col3X + metaLabelW;
    // Khung ngoài header
    doc.rect(marginX, currentY, availableWidth, headerH).lineWidth(0.8).stroke();
    // Đường dọc chia 3 cột
    doc
        .moveTo(col2X, currentY)
        .lineTo(col2X, currentY + headerH)
        .lineWidth(0.8)
        .stroke();
    doc
        .moveTo(col3X, currentY)
        .lineTo(col3X, currentY + headerH)
        .lineWidth(0.8)
        .stroke();
    doc
        .moveTo(metaValX, currentY)
        .lineTo(metaValX, currentY + headerH)
        .lineWidth(0.8)
        .stroke();
    // Logo + ISO 9001:2015
    if (LOGO_BUFFER) {
        const imgW = 70;
        const logoAreaH = headerH - 10; // Chừa phần dưới cho dòng ISO 9001:2015
        const imgX = col1X + (logoColW - imgW) / 2;
        const imgY = currentY + (logoAreaH - imgW) / 2;
        doc.save();
        doc.rect(col1X + 1, currentY + 1, logoColW - 2, headerH - 2).clip();
        doc.image(LOGO_BUFFER, imgX, imgY, { width: imgW });
        doc.restore();
    }
    doc
        .font("MainRegular")
        .fontSize(PDF_FONT_SIZE.caption)
        .text("ISO 9001:2015", col1X, currentY + headerH - 13, {
        width: logoColW,
        align: "center",
    });
    // Tiêu đề chính
    doc
        .font("MainBold")
        .fontSize(PDF_FONT_SIZE.title)
        .text("PHIẾU THÔNG TIN KHÁCH HÀNG\nLẦN ĐẦU", col2X + 6, currentY + 15, {
        width: titleColW - 12,
        align: "center",
        lineGap: 3,
    });
    // 3 dòng thông tin biểu mẫu bên phải
    const metaRows = [
        ["Mã số", "BM.08.06"],
        ["Ngày hiệu lực", "11/05/2025"],
        ["Lần ban hành", "02"],
    ];
    const metaRowH = headerH / 3;
    metaRows.forEach(([label, val], idx) => {
        const rowY = currentY + idx * metaRowH;
        if (idx > 0) {
            doc
                .moveTo(col3X, rowY)
                .lineTo(marginX + availableWidth, rowY)
                .lineWidth(0.8)
                .stroke();
        }
        doc
            .font("MainRegular")
            .fontSize(PDF_FONT_SIZE.meta)
            .text(label, col3X + 4, rowY + 6, { width: metaLabelW - 8, align: "center" });
        doc
            .font("MainRegular")
            .fontSize(PDF_FONT_SIZE.meta)
            .text(val, metaValX + 4, rowY + 6, { width: metaValW - 8, align: "center" });
    });
    currentY += headerH + 22;
    /* ===== CÁC TRƯỜNG KHAI BÁO ===== */
    const paymentTypeRaw = customer.payment?.paymentType;
    const paymentTypeLabel = paymentTypeRaw
        ? (PAYMENT_TYPE_LABEL[paymentTypeRaw] ?? paymentTypeRaw)
        : "";
    const invoiceRateText = customer.invoiceRate !== null && customer.invoiceRate !== undefined
        ? `${customer.invoiceRate}%`
        : "";
    const rows = [
        {
            stt: "1",
            label: "Tên Khách Hàng",
            value: customer.customerName || "",
            status: "Bắt buộc",
        },
        {
            stt: "2",
            label: "Tên Công Ty/Cơ Sở",
            value: customer.companyName || "",
            status: "Bắt buộc",
        },
        {
            stt: "3",
            label: "Địa chỉ đăng ký GPKD/Địa chỉ nhà",
            value: customer.companyAddress || "",
            status: "Bắt buộc",
        },
        {
            stt: "4",
            label: "Mã số thuế",
            value: customer.mst || "",
            status: "Bắt buộc",
        },
        {
            stt: "5",
            label: "Người đại diện pháp luật",
            value: customer.legalRepresentative || "",
            status: "Bắt buộc",
        },
        {
            stt: "6",
            label: "Địa chỉ xưởng ( giao hàng )",
            value: customer.shippingAddress || "",
            status: "Bắt buộc",
        },
        {
            stt: "7",
            label: "Người liên hệ",
            value: customer.contactPerson || customer.customerName || "",
            status: "Bắt buộc",
        },
        {
            stt: "8",
            label: "Số điện thoại liên hệ",
            value: customer.phone || "",
            status: "Bắt buộc",
        },
        {
            stt: "9",
            label: "Email",
            value: customer.email || "",
            status: "Bắt buộc",
        },
        {
            stt: "10",
            label: "Hình thức thanh toán",
            value: paymentTypeLabel,
            status: "Bắt buộc",
        },
        {
            stt: "11",
            label: "Tỷ lệ xuất HD",
            value: invoiceRateText,
            status: "Bắt buộc",
        },
        {
            stt: "12",
            label: "Đăng ký mã khách hàng",
            value: customer.customerId || "",
            status: "Bắt buộc",
        },
        {
            stt: "13",
            label: "Nguồn khách hàng",
            value: customer.customerSource || "",
            status: "Bắt buộc",
        },
    ];
    const colW = [
        availableWidth * 0.075, // STT
        availableWidth * 0.275, // TRƯỜNG CẦN KHAI BÁO
        availableWidth * 0.51, // NỘI DUNG KHAI BÁO
        availableWidth * 0.14, // TÌNH TRẠNG
    ];
    const colX = [
        marginX,
        marginX + colW[0],
        marginX + colW[0] + colW[1],
        marginX + colW[0] + colW[1] + colW[2],
    ];
    const tableLeft = marginX;
    const tableRight = marginX + availableWidth;
    const tableStartY = currentY;
    // Header bảng
    const tblHeaderH = 30;
    doc.moveTo(tableLeft, currentY).lineTo(tableRight, currentY).lineWidth(1.2).stroke();
    const headers = ["STT", "TRƯỜNG CẦN KHAI BÁO", "NỘI DUNG KHAI BÁO", "TÌNH TRẠNG"];
    doc.font("MainBold").fontSize(PDF_FONT_SIZE.normal);
    headers.forEach((hText, i) => {
        const h = doc.heightOfString(hText, { width: colW[i] - 8 });
        doc.text(hText, colX[i] + 4, currentY + (tblHeaderH - h) / 2, {
            width: colW[i] - 8,
            align: "center",
        });
    });
    currentY += tblHeaderH;
    doc.moveTo(tableLeft, currentY).lineTo(tableRight, currentY).lineWidth(1.2).stroke();
    // Body bảng
    const PAD_X = 6;
    const PAD_Y = 10;
    const MIN_ROW_H = 27;
    rows.forEach((r) => {
        doc.font("MainBoldItalic").fontSize(PDF_FONT_SIZE.tableBody);
        const labelH = doc.heightOfString(r.label, { width: colW[1] - PAD_X * 2, lineGap: 2 });
        doc.font("MainRegular").fontSize(PDF_FONT_SIZE.tableBody);
        const valueH = doc.heightOfString(r.value, { width: colW[2] - PAD_X * 2, lineGap: 2 });
        const statusH = doc.heightOfString(r.status, { width: colW[3] - PAD_X * 2, lineGap: 2 });
        doc.font("MainBold").fontSize(PDF_FONT_SIZE.tableBody);
        const sttH = doc.heightOfString(r.stt, { width: colW[0] - PAD_X * 2 });
        const rowH = Math.max(MIN_ROW_H, Math.max(labelH, valueH, statusH, sttH) + PAD_Y);
        // STT
        doc
            .font("MainBold")
            .fontSize(PDF_FONT_SIZE.tableBody)
            .text(r.stt, colX[0] + PAD_X, currentY + (rowH - sttH) / 2, {
            width: colW[0] - PAD_X * 2,
            align: "center",
        });
        // Trường cần khai báo
        doc
            .font("MainBoldItalic")
            .fontSize(PDF_FONT_SIZE.tableBody)
            .text(r.label, colX[1] + PAD_X, currentY + (rowH - labelH) / 2, {
            width: colW[1] - PAD_X * 2,
            align: "left",
            lineGap: 2,
        });
        // Nội dung khai báo
        doc
            .font("MainRegular")
            .fontSize(PDF_FONT_SIZE.tableBody)
            .text(r.value, colX[2] + PAD_X, currentY + (rowH - valueH) / 2, {
            width: colW[2] - PAD_X * 2,
            align: "left",
            lineGap: 2,
        });
        // Tình trạng
        doc
            .font("MainRegular")
            .fontSize(PDF_FONT_SIZE.tableBody)
            .text(r.status, colX[3] + PAD_X, currentY + (rowH - statusH) / 2, {
            width: colW[3] - PAD_X * 2,
            align: "center",
        });
        currentY += rowH;
        doc.moveTo(tableLeft, currentY).lineTo(tableRight, currentY).lineWidth(0.7).stroke();
    });
    // Viền đáy đậm & các đường kẻ dọc của bảng
    doc.moveTo(tableLeft, currentY).lineTo(tableRight, currentY).lineWidth(1.2).stroke();
    [tableLeft, colX[1], colX[2], colX[3], tableRight].forEach((x, idx) => {
        const isOuter = idx === 0 || idx === 4;
        doc
            .moveTo(x, tableStartY)
            .lineTo(x, currentY)
            .lineWidth(isOuter ? 1.2 : 0.7)
            .stroke();
    });
    /* ===== DÒNG CAM KẾT ===== */
    currentY += 14;
    doc
        .font("MainBold")
        .fontSize(PDF_FONT_SIZE.normal)
        .text("Người khai báo cam kết các nội dung khai báo trên là đúng. Và chịu trách nhiệm với nội dung trên phiếu này.", marginX, currentY, { width: availableWidth, align: "center" });
    /* ===== KHU VỰC CHỮ KÝ ===== */
    currentY += 46;
    const signColW = availableWidth / 3;
    doc.font("MainBold").fontSize(PDF_FONT_SIZE.header2);
    doc.text("Giám đốc", marginX, currentY, { width: signColW, align: "center" });
    doc.text("Trưởng BP", marginX + signColW, currentY, { width: signColW, align: "center" });
    doc.text("Người khai báo", marginX + signColW * 2, currentY, {
        width: signColW,
        align: "center",
    });
    doc.end();
}
//# sourceMappingURL=exportPDF.js.map