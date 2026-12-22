import { Response } from "express";
import { AppError } from "../../utils/appError";
import { dayjsUtc, VN_TZ } from "../../assets/configs/dayjs/dayjs.config";
import { paymentAllocationRepository } from "../../repository/debt/paymentAllocationRepository";
import { exportExcelStreamResponse } from "../../utils/helper/export/excelExporter";
import { PaymentAllocation } from "../../models/warehouse/payment/paymentAllocation";
import {
  mapReportPaymentAllocationRow,
  reportPaymentAllocationColumns,
} from "../../utils/mapping/report/reportPaymentAllocationRowAndColumn";

export const paymentAllocationService = {
  getPaymentAlocationHistory: async ({ outboundId }: { outboundId: number }) => {
    try {
      if (!outboundId) {
        throw AppError.BadRequest("Thiếu mã phiếu xuất kho", "MISSING_OUTBOUND_ID");
      }

      const result = await paymentAllocationRepository.getOutboundAllocationHistory(outboundId);
      if (!result) {
        throw AppError.NotFound("Không tìm thấy thông tin phiếu xuất kho", "OUTBOUND_NOT_FOUND");
      }

      const formattedData = result.map((item) => ({
        ...item,
        createdAt: item.createdAt
          ? dayjsUtc(item.createdAt).tz(VN_TZ).format("YYYY-MM-DDTHH:mm:ss")
          : null,
      }));

      return { message: "Lấy lịch sử cấn trừ của phiếu thành công", data: formattedData };
    } catch (error) {
      console.error("get outbound allocation history failed", error);
      if (error instanceof AppError) throw error;
      throw AppError.ServerError(error);
    }
  },

  exportExcelPaymentAllocations: async ({
    res,
    fromDate,
    toDate,
    username,
  }: {
    res: Response;
    fromDate: string | Date;
    toDate: string | Date;
    username: string;
  }) => {
    const baseQuery = paymentAllocationRepository.buildAllocationQuery({
      isExport: true,
      fromDate,
      toDate,
    });

    await exportExcelStreamResponse(res, {
      baseQuery,
      model: PaymentAllocation,
      sheetName: "Lịch sử cấn trừ công nợ",
      fileName: "history_payment_allocation",
      columns: reportPaymentAllocationColumns,
      rows: mapReportPaymentAllocationRow,
      userName: username,
    });
  },
};
