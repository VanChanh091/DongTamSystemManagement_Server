"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const exportPDF_1 = require("../utils/helper/export/exportPDF");
const warehouseRepository_1 = require("../repository/warehouse/warehouseRepository");
const globals_1 = require("@jest/globals");
const stream_1 = require("stream");
const pdfkit_1 = __importDefault(require("pdfkit"));
globals_1.jest.mock("../repository/warehouse/warehouseRepository", () => ({
    warehouseRepository: {
        findOneForExportPDF: globals_1.jest.fn(),
    },
}));
function createMockRes() {
    const stream = new stream_1.PassThrough();
    const chunks = [];
    stream.on("data", (chunk) => chunks.push(Buffer.from(chunk)));
    const res = Object.assign(stream, {
        setHeader: globals_1.jest.fn(),
    });
    return {
        res,
        getBuffer: () => new Promise((resolve) => {
            stream.on("finish", () => resolve(Buffer.concat(chunks)));
        }),
    };
}
(0, globals_1.describe)("exportWarehouse FSC section", () => {
    (0, globals_1.beforeEach)(() => {
        globals_1.jest.clearAllMocks();
    });
    const buildOutbound = (details) => ({
        outboundId: 1,
        outboundSlipCode: "PXK-001",
        dateOutbound: "2026-12-11T00:00:00.000Z",
        totalPriceOrder: 100000,
        totalPriceVAT: 8000,
        totalPricePayment: 108000,
        detail: details.map((d) => ({
            outboundQty: 10,
            price: 10000,
            totalPriceOutbound: 100000,
            isPromotion: false,
            Order: {
                orderId: d.orderId,
                orderIdCustomer: "",
                lengthPaperCustomer: 100,
                paperSizeCustomer: 50,
                lengthPaperManufacture: 100,
                paperSizeManufacture: 50,
                QC_box: "",
                dvt: "Tấm",
                vat: 8,
                isFSC: d.isFSC,
                Product: { productName: "Thùng carton" },
                Customer: {
                    customerName: "Nguyễn Văn A",
                    phone: "0900000000",
                    mst: "0123456789",
                    companyName: "Công ty ABC",
                    companyAddress: "Tây Ninh",
                },
            },
        })),
    });
    (0, globals_1.it)("xuất PDF có dòng chứng nhận FSC khi tất cả đơn có isFSC = true", async () => {
        const textSpy = globals_1.jest.spyOn(pdfkit_1.default.prototype, "text");
        globals_1.jest.mocked(warehouseRepository_1.warehouseRepository.findOneForExportPDF).mockResolvedValueOnce(buildOutbound([{ orderId: "DH001", isFSC: true }]));
        const { res, getBuffer } = createMockRes();
        await (0, exportPDF_1.exportWarehouse)(res, 1, true);
        const pdfBuffer = await getBuffer();
        (0, globals_1.expect)(pdfBuffer.subarray(0, 4).toString()).toBe("%PDF");
        (0, globals_1.expect)(textSpy).toHaveBeenCalledWith("Chứng nhận FSC: Đơn hàng đạt chứng nhận FSC");
        textSpy.mockRestore();
    });
    (0, globals_1.it)("xuất PDF liệt kê mã đơn FSC khi có đơn hỗn hợp FSC và không FSC", async () => {
        const textSpy = globals_1.jest.spyOn(pdfkit_1.default.prototype, "text");
        globals_1.jest.mocked(warehouseRepository_1.warehouseRepository.findOneForExportPDF).mockResolvedValueOnce(buildOutbound([
            { orderId: "DH001", isFSC: true },
            { orderId: "DH002", isFSC: false },
        ]));
        const { res, getBuffer } = createMockRes();
        await (0, exportPDF_1.exportWarehouse)(res, 1, false);
        const pdfBuffer = await getBuffer();
        (0, globals_1.expect)(pdfBuffer.subarray(0, 4).toString()).toBe("%PDF");
        (0, globals_1.expect)(textSpy).toHaveBeenCalledWith("Chứng nhận FSC: Có sản phẩm đạt chứng nhận FSC (Đơn: DH001)");
        textSpy.mockRestore();
    });
    (0, globals_1.it)("không hiển thị dòng chứng nhận FSC khi không có đơn FSC", async () => {
        const textSpy = globals_1.jest.spyOn(pdfkit_1.default.prototype, "text");
        globals_1.jest.mocked(warehouseRepository_1.warehouseRepository.findOneForExportPDF).mockResolvedValueOnce(buildOutbound([{ orderId: "DH001", isFSC: false }]));
        const { res, getBuffer } = createMockRes();
        await (0, exportPDF_1.exportWarehouse)(res, 1, true);
        const pdfBuffer = await getBuffer();
        (0, globals_1.expect)(pdfBuffer.subarray(0, 4).toString()).toBe("%PDF");
        const fscCalls = textSpy.mock.calls.filter((call) => typeof call[0] === "string" && call[0].includes("Chứng nhận FSC"));
        (0, globals_1.expect)(fscCalls).toHaveLength(0);
        textSpy.mockRestore();
    });
});
//# sourceMappingURL=exportPdfFsc.test.js.map