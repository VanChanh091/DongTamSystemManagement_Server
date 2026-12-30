export interface PlanAdherenceResult {
  totalPlannedMinutes: number;
  totalEarnedMinutes: number;
  totalActualMinutes: number;
  fulfillmentRate: number;
  timeAdherenceRate: number;
}

export interface ProductionReportItem {
  dimensionKey: string; // Tên Máy hoặc Tên Thợ
  totalPaperTon: number; // Số tấn giấy SD
  totalLength: number; // Số mét chạy được
  totalScrapKg: number; // Số kg phế theo ca
  palletScrapKg?: number; // Số kg phế liệu pallet phân bổ (chỉ Bảng Máy)
  scrapRate: number; // -- Phế liệu (Bảng Máy: tính chung cả phế theo ca + phế pallet)
  averageSpeed: number; // -- Tốc độ máy TB (m/phút)
  totalRevenue: number; // -- Tổng doanh số (VNĐ)
  fulfillmentRate?: number; // -- % Đạt KH Khối lượng (chỉ Bảng Máy)
  timeAdherenceRate?: number; // -- % Đạt KH Thời gian/tốc độ (Bảng Máy & Thợ)
  totalQcErrors: number; // Số lỗi QC
  qcErrorPerTon: number; // -- % Lỗi / Tấn giấy
}

export interface ProductionCombinedReportResult {
  machines: ProductionReportItem[];
  workers: ProductionReportItem[];
}

export interface ProductionEntitySeries {
  dimensionKey: string;
  months: ProductionReportItem[];
}

export interface ProductionEntityComparisonResult {
  year: number;
  target: "machine" | "worker";
  entities: ProductionEntitySeries[];
}

export interface ReportAccumulator {
  dimensionKey: string;
  totalPaperKg: number;
  totalLength: number;
  totalPrice: number;
  totalDurations: number;
  totalEarnedMinutes: number;
  speedCount: number;
  sumSpeed: number;
  totalQcErrors: number;
}
