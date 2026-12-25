import { meiliClient } from "../assets/configs/connect/meilisearch.connect";
import { safeRedis } from "../assets/configs/connect/redis.connect";
import { CacheManager } from "../utils/helper/cache/cacheManager";
import { ReportPlanningPaper } from "../models/report/reportPlanningPaper";
import { ReportPlanningBox } from "../models/report/reportPlanningBox";
import { DailyReportPerformance } from "../models/report/dailyReportPerformance";
import { exportExcelStreamResponse } from "../utils/helper/export/excelExporter";
import { reportPlanningService } from "../service/report/reportPlanningService";
import {
  getPerformanceSearchSummary,
  getPerformanceSummaryByRows,
} from "../utils/helper/modelHelper/reportHelper";
import { jest, describe, it, expect, beforeEach } from "@jest/globals";

jest.mock("../assets/configs/connect/database.connect", () => ({
  sequelize: { literal: jest.fn(), transaction: jest.fn() },
}));
jest.mock("../assets/configs/connect/redis.connect", () => ({
  __esModule: true,
  default: {},
  safeRedis: { get: jest.fn(), set: jest.fn(), del: jest.fn() },
}));
jest.mock("../assets/configs/connect/meilisearch.connect", () => ({
  meiliClient: { index: jest.fn() },
}));
jest.mock("../utils/helper/cache/cacheManager", () => ({
  CacheManager: { check: jest.fn(), clear: jest.fn() },
}));
jest.mock("../utils/helper/export/excelExporter", () => ({
  exportExcelStreamResponse: jest.fn(),
}));
jest.mock("../models/report/reportPlanningPaper", () => ({
  ReportPlanningPaper: { findAndCountAll: jest.fn(), findAll: jest.fn() },
}));
jest.mock("../models/report/reportPlanningBox", () => ({
  ReportPlanningBox: { findAndCountAll: jest.fn(), findAll: jest.fn() },
}));
jest.mock("../models/report/dailyReportPerformance", () => ({
  DailyReportPerformance: { findAll: jest.fn() },
}));
jest.mock("../models/planning/planningPaper", () => ({
  PlanningPaper: {},
}));
jest.mock("../repository/production/reportRepository", () => ({
  reportRepository: {
    buildReportPaperOptions: jest.fn(() => ({})),
    buildReportBoxOptions: jest.fn(() => ({})),
  },
}));

describe("reportPlanningService & reportHelper", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.mocked(CacheManager.check).mockResolvedValue({ isChanged: false } as any);
    jest.mocked(safeRedis.get).mockResolvedValue(null);
  });

  describe("getReportPaper & getReportBox", () => {
    it("trả về từ Redis cache khi chưa có thay đổi", async () => {
      jest
        .mocked(safeRedis.get)
        .mockResolvedValueOnce(JSON.stringify({ data: [{ reportPaperId: 1 }], totalPapers: 1 }));
      const res = await reportPlanningService.getReportPaper("Máy 1800", 1, 20);
      expect(res.message).toContain("cache");
      expect(ReportPlanningPaper.findAndCountAll).not.toHaveBeenCalled();
    });

    it("getReportPaper khi DB rỗng trả summaryByDate rỗng và KHÔNG lưu cache", async () => {
      jest
        .mocked(ReportPlanningPaper.findAndCountAll)
        .mockResolvedValueOnce({ rows: [], count: 0 } as any);
      const res = await reportPlanningService.getReportPaper("Máy 1800", 1, 20);
      expect(res).toMatchObject({
        message: "No data",
        data: [],
        totalPapers: 0,
        summaryByDate: {},
      });
      expect(safeRedis.set).not.toHaveBeenCalled();
    });

    it("getReportPaper tính summaryByDate và lưu cache TTL 3600s khi có dữ liệu", async () => {
      jest.mocked(ReportPlanningPaper.findAndCountAll).mockResolvedValueOnce({
        rows: [{ reportPaperId: 1, dayReport: "2026-12-10" }],
        count: 1,
      } as any);
      jest
        .mocked(DailyReportPerformance.findAll)
        .mockResolvedValueOnce([
          { dayReport: "2026-12-10", flute: "3E", totalLength: 99.98, totalDurations: 1 },
        ] as any);

      const res = await reportPlanningService.getReportPaper("Máy 1800", 1, 20);
      expect(res.summaryByDate["2026-12-10"].machineSpeed).toBe(100);
      expect(safeRedis.set).toHaveBeenCalledWith(
        expect.any(String),
        expect.any(String),
        "EX",
        3600,
      );
    });

    it("getReportBox xóa cache khi isChanged=true và ném 500 khi DB lỗi", async () => {
      jest.mocked(CacheManager.check).mockResolvedValueOnce({ isChanged: true } as any);
      jest
        .mocked(ReportPlanningBox.findAndCountAll)
        .mockResolvedValueOnce({ rows: [], count: 0 } as any);
      const res = await reportPlanningService.getReportBox("Máy In", 1, 10);
      expect(CacheManager.clear).toHaveBeenCalledWith("reportBox");
      expect(res.totalPages).toBe(0);

      jest.mocked(CacheManager.check).mockRejectedValueOnce(new Error("Redis crash"));
      await expect(reportPlanningService.getReportBox("Máy In", 1, 10)).rejects.toMatchObject({
        statusCode: 500,
      });
    });
  });

  describe("getReportPaperByField & getReportBoxByField", () => {
    it("chặn field không hợp lệ 400 INVALID_FIELD cho cả paper và box", async () => {
      await expect(
        reportPlanningService.getReportPaperByField({
          field: "bad",
          keyword: "a",
          machine: "M1",
          page: 1,
          pageSize: 10,
        }),
      ).rejects.toMatchObject({ statusCode: 400, errorCode: "INVALID_FIELD" });

      await expect(
        reportPlanningService.getReportBoxByField({
          field: "bad",
          keyword: "a",
          machine: "M1",
          page: 1,
          pageSize: 10,
        }),
      ).rejects.toMatchObject({ statusCode: 400, errorCode: "INVALID_FIELD" });
    });

    it("lọc dayReported theo timestamp VN_TZ và giữ đúng thứ tự hits từ Meilisearch", async () => {
      const searchMock = jest.fn<any>().mockResolvedValue({
        hits: [{ reportPaperId: 2 }, { reportPaperId: 1 }],
        totalHits: 2,
        totalPages: 1,
        page: 1,
      });
      jest.mocked(meiliClient.index).mockReturnValue({ search: searchMock } as any);
      jest.mocked(ReportPlanningPaper.findAll).mockResolvedValueOnce([
        {
          reportPaperId: 1,
          dayReport: "2026-12-10",
          totalLength: 100,
          durations: 2,
          PlanningPaper: { Order: { flute: "3E" } },
        },
        {
          reportPaperId: 2,
          dayReport: "2026-12-10",
          totalLength: 200,
          durations: 2,
          PlanningPaper: { Order: { flute: "5EB" } },
        },
      ] as any);

      const res = await reportPlanningService.getReportPaperByField({
        field: "dayReported",
        keyword: "ignored",
        machine: "Máy 1800",
        page: 1,
        pageSize: 20,
        startDate: "2026-12-01",
        endDate: "2026-12-10",
      });

      expect(searchMock).toHaveBeenCalledWith(
        "",
        expect.objectContaining({ filter: expect.stringContaining("dayReported >=") }),
        expect.objectContaining({ signal: expect.anything() }),
      );
      expect(res.data.map((r: any) => r.reportPaperId)).toEqual([2, 1]);
      expect((res as any).summaryByDate["2026-12-10"].machineSpeed).toBe(75);
    });
  });

  describe("exportReportPaper, exportReportBox & reportHelper", () => {
    it("exportReportPaper & exportReportBox truyền đúng tên file và xử lý lỗi 500", async () => {
      await reportPlanningService.exportReportPaper({
        res: {} as any,
        fromDate: "2026-12-01",
        toDate: "2026-12-10",
        userName: "Admin",
        machine: "Máy 1800",
      });
      expect(exportExcelStreamResponse).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({ fileName: "report_paper_may-1800" }),
      );

      jest.mocked(exportExcelStreamResponse).mockRejectedValueOnce(new Error("Stream broken"));
      await expect(
        reportPlanningService.exportReportBox({} as any, "2026-12-01", "2026-12-10", "Admin", "  "),
      ).rejects.toMatchObject({ statusCode: 500 });
    });

    it("reportHelper xử lý rỗng và bẫy chia 0 duration = 0", async () => {
      expect(await getPerformanceSummaryByRows([], "Máy 1800")).toEqual({});
      const perf = getPerformanceSearchSummary([
        {
          dayReport: "2026-12-10",
          totalLength: 100,
          durations: 0,
          PlanningPaper: { Order: { flute: "3E" } },
        },
      ]);
      expect(perf["2026-12-10"].machineSpeed).toBe(0);
      expect(perf["2026-12-10"].flute[3]).toBe(0);
    });
  });
});
