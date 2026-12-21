import { exportWarehouse } from "../utils/helper/export/exportPDF";
import { warehouseRepository } from "../repository/warehouse/warehouseRepository";
import { jest, describe, it, expect, beforeEach } from "@jest/globals";
import { PassThrough } from "stream";
import PDFDocument from "pdfkit";

jest.mock("../repository/warehouse/warehouseRepository", () => ({
  warehouseRepository: {
    findOneForExportPDF: jest.fn(),
  },
}));

function createMockRes() {
  const stream = new PassThrough();
  const chunks: Buffer[] = [];
  stream.on("data", (chunk) => chunks.push(Buffer.from(chunk)));
  const res: any = Object.assign(stream, {
    setHeader: jest.fn(),
  });
  return {
    res,
    getBuffer: () =>
      new Promise<Buffer>((resolve) => {
        stream.on("finish", () => resolve(Buffer.concat(chunks)));
      }),
  };
}

describe("exportWarehouse FSC section", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  const buildOutbound = (details: Array<{ orderId: string; isFSC: boolean }>) => ({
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

  it("xuất PDF có dòng chứng nhận FSC khi tất cả đơn có isFSC = true", async () => {
    const textSpy = jest.spyOn(PDFDocument.prototype, "text");
    jest.mocked(warehouseRepository.findOneForExportPDF).mockResolvedValueOnce(
      buildOutbound([{ orderId: "DH001", isFSC: true }]) as never,
    );

    const { res, getBuffer } = createMockRes();
    await exportWarehouse(res, 1, true);
    const pdfBuffer = await getBuffer();

    expect(pdfBuffer.subarray(0, 4).toString()).toBe("%PDF");
    expect(textSpy).toHaveBeenCalledWith("Chứng nhận FSC: Đơn hàng đạt chứng nhận FSC");
    textSpy.mockRestore();
  });

  it("xuất PDF liệt kê mã đơn FSC khi có đơn hỗn hợp FSC và không FSC", async () => {
    const textSpy = jest.spyOn(PDFDocument.prototype, "text");
    jest.mocked(warehouseRepository.findOneForExportPDF).mockResolvedValueOnce(
      buildOutbound([
        { orderId: "DH001", isFSC: true },
        { orderId: "DH002", isFSC: false },
      ]) as never,
    );

    const { res, getBuffer } = createMockRes();
    await exportWarehouse(res, 1, false);
    const pdfBuffer = await getBuffer();

    expect(pdfBuffer.subarray(0, 4).toString()).toBe("%PDF");
    expect(textSpy).toHaveBeenCalledWith(
      "Chứng nhận FSC: Có sản phẩm đạt chứng nhận FSC (Đơn: DH001)",
    );
    textSpy.mockRestore();
  });

  it("không hiển thị dòng chứng nhận FSC khi không có đơn FSC", async () => {
    const textSpy = jest.spyOn(PDFDocument.prototype, "text");
    jest.mocked(warehouseRepository.findOneForExportPDF).mockResolvedValueOnce(
      buildOutbound([{ orderId: "DH001", isFSC: false }]) as never,
    );

    const { res, getBuffer } = createMockRes();
    await exportWarehouse(res, 1, true);
    const pdfBuffer = await getBuffer();

    expect(pdfBuffer.subarray(0, 4).toString()).toBe("%PDF");
    const fscCalls = textSpy.mock.calls.filter(
      (call) => typeof call[0] === "string" && call[0].includes("Chứng nhận FSC"),
    );
    expect(fscCalls).toHaveLength(0);
    textSpy.mockRestore();
  });
});
