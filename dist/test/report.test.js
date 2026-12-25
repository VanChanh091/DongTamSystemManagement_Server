"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const meilisearch_connect_1 = require("../assets/configs/connect/meilisearch.connect");
const redis_connect_1 = require("../assets/configs/connect/redis.connect");
const cacheManager_1 = require("../utils/helper/cache/cacheManager");
const reportPlanningPaper_1 = require("../models/report/reportPlanningPaper");
const reportPlanningBox_1 = require("../models/report/reportPlanningBox");
const dailyReportPerformance_1 = require("../models/report/dailyReportPerformance");
const excelExporter_1 = require("../utils/helper/export/excelExporter");
const reportPlanningService_1 = require("../service/report/reportPlanningService");
const reportHelper_1 = require("../utils/helper/modelHelper/reportHelper");
const globals_1 = require("@jest/globals");
globals_1.jest.mock("../assets/configs/connect/database.connect", () => ({
    sequelize: { literal: globals_1.jest.fn(), transaction: globals_1.jest.fn() },
}));
globals_1.jest.mock("../assets/configs/connect/redis.connect", () => ({
    __esModule: true,
    default: {},
    safeRedis: { get: globals_1.jest.fn(), set: globals_1.jest.fn(), del: globals_1.jest.fn() },
}));
globals_1.jest.mock("../assets/configs/connect/meilisearch.connect", () => ({
    meiliClient: { index: globals_1.jest.fn() },
}));
globals_1.jest.mock("../utils/helper/cache/cacheManager", () => ({
    CacheManager: { check: globals_1.jest.fn(), clear: globals_1.jest.fn() },
}));
globals_1.jest.mock("../utils/helper/export/excelExporter", () => ({
    exportExcelStreamResponse: globals_1.jest.fn(),
}));
globals_1.jest.mock("../models/report/reportPlanningPaper", () => ({
    ReportPlanningPaper: { findAndCountAll: globals_1.jest.fn(), findAll: globals_1.jest.fn() },
}));
globals_1.jest.mock("../models/report/reportPlanningBox", () => ({
    ReportPlanningBox: { findAndCountAll: globals_1.jest.fn(), findAll: globals_1.jest.fn() },
}));
globals_1.jest.mock("../models/report/dailyReportPerformance", () => ({
    DailyReportPerformance: { findAll: globals_1.jest.fn() },
}));
globals_1.jest.mock("../models/planning/planningPaper", () => ({
    PlanningPaper: {},
}));
globals_1.jest.mock("../repository/production/reportRepository", () => ({
    reportRepository: {
        buildReportPaperOptions: globals_1.jest.fn(() => ({})),
        buildReportBoxOptions: globals_1.jest.fn(() => ({})),
    },
}));
(0, globals_1.describe)("reportPlanningService & reportHelper", () => {
    (0, globals_1.beforeEach)(() => {
        globals_1.jest.clearAllMocks();
        globals_1.jest.mocked(cacheManager_1.CacheManager.check).mockResolvedValue({ isChanged: false });
        globals_1.jest.mocked(redis_connect_1.safeRedis.get).mockResolvedValue(null);
    });
    (0, globals_1.describe)("getReportPaper & getReportBox", () => {
        (0, globals_1.it)("trả về từ Redis cache khi chưa có thay đổi", async () => {
            globals_1.jest
                .mocked(redis_connect_1.safeRedis.get)
                .mockResolvedValueOnce(JSON.stringify({ data: [{ reportPaperId: 1 }], totalPapers: 1 }));
            const res = await reportPlanningService_1.reportPlanningService.getReportPaper("Máy 1800", 1, 20);
            (0, globals_1.expect)(res.message).toContain("cache");
            (0, globals_1.expect)(reportPlanningPaper_1.ReportPlanningPaper.findAndCountAll).not.toHaveBeenCalled();
        });
        (0, globals_1.it)("getReportPaper khi DB rỗng trả summaryByDate rỗng và KHÔNG lưu cache", async () => {
            globals_1.jest
                .mocked(reportPlanningPaper_1.ReportPlanningPaper.findAndCountAll)
                .mockResolvedValueOnce({ rows: [], count: 0 });
            const res = await reportPlanningService_1.reportPlanningService.getReportPaper("Máy 1800", 1, 20);
            (0, globals_1.expect)(res).toMatchObject({
                message: "No data",
                data: [],
                totalPapers: 0,
                summaryByDate: {},
            });
            (0, globals_1.expect)(redis_connect_1.safeRedis.set).not.toHaveBeenCalled();
        });
        (0, globals_1.it)("getReportPaper tính summaryByDate và lưu cache TTL 3600s khi có dữ liệu", async () => {
            globals_1.jest.mocked(reportPlanningPaper_1.ReportPlanningPaper.findAndCountAll).mockResolvedValueOnce({
                rows: [{ reportPaperId: 1, dayReport: "2026-12-10" }],
                count: 1,
            });
            globals_1.jest
                .mocked(dailyReportPerformance_1.DailyReportPerformance.findAll)
                .mockResolvedValueOnce([
                { dayReport: "2026-12-10", flute: "3E", totalLength: 99.98, totalDurations: 1 },
            ]);
            const res = await reportPlanningService_1.reportPlanningService.getReportPaper("Máy 1800", 1, 20);
            (0, globals_1.expect)(res.summaryByDate["2026-12-10"].machineSpeed).toBe(100);
            (0, globals_1.expect)(redis_connect_1.safeRedis.set).toHaveBeenCalledWith(globals_1.expect.any(String), globals_1.expect.any(String), "EX", 3600);
        });
        (0, globals_1.it)("getReportBox xóa cache khi isChanged=true và ném 500 khi DB lỗi", async () => {
            globals_1.jest.mocked(cacheManager_1.CacheManager.check).mockResolvedValueOnce({ isChanged: true });
            globals_1.jest
                .mocked(reportPlanningBox_1.ReportPlanningBox.findAndCountAll)
                .mockResolvedValueOnce({ rows: [], count: 0 });
            const res = await reportPlanningService_1.reportPlanningService.getReportBox("Máy In", 1, 10);
            (0, globals_1.expect)(cacheManager_1.CacheManager.clear).toHaveBeenCalledWith("reportBox");
            (0, globals_1.expect)(res.totalPages).toBe(0);
            globals_1.jest.mocked(cacheManager_1.CacheManager.check).mockRejectedValueOnce(new Error("Redis crash"));
            await (0, globals_1.expect)(reportPlanningService_1.reportPlanningService.getReportBox("Máy In", 1, 10)).rejects.toMatchObject({
                statusCode: 500,
            });
        });
    });
    (0, globals_1.describe)("getReportPaperByField & getReportBoxByField", () => {
        (0, globals_1.it)("chặn field không hợp lệ 400 INVALID_FIELD cho cả paper và box", async () => {
            await (0, globals_1.expect)(reportPlanningService_1.reportPlanningService.getReportPaperByField({
                field: "bad",
                keyword: "a",
                machine: "M1",
                page: 1,
                pageSize: 10,
            })).rejects.toMatchObject({ statusCode: 400, errorCode: "INVALID_FIELD" });
            await (0, globals_1.expect)(reportPlanningService_1.reportPlanningService.getReportBoxByField({
                field: "bad",
                keyword: "a",
                machine: "M1",
                page: 1,
                pageSize: 10,
            })).rejects.toMatchObject({ statusCode: 400, errorCode: "INVALID_FIELD" });
        });
        (0, globals_1.it)("lọc dayReported theo timestamp VN_TZ và giữ đúng thứ tự hits từ Meilisearch", async () => {
            const searchMock = globals_1.jest.fn().mockResolvedValue({
                hits: [{ reportPaperId: 2 }, { reportPaperId: 1 }],
                totalHits: 2,
                totalPages: 1,
                page: 1,
            });
            globals_1.jest.mocked(meilisearch_connect_1.meiliClient.index).mockReturnValue({ search: searchMock });
            globals_1.jest.mocked(reportPlanningPaper_1.ReportPlanningPaper.findAll).mockResolvedValueOnce([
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
            ]);
            const res = await reportPlanningService_1.reportPlanningService.getReportPaperByField({
                field: "dayReported",
                keyword: "ignored",
                machine: "Máy 1800",
                page: 1,
                pageSize: 20,
                startDate: "2026-12-01",
                endDate: "2026-12-10",
            });
            (0, globals_1.expect)(searchMock).toHaveBeenCalledWith("", globals_1.expect.objectContaining({ filter: globals_1.expect.stringContaining("dayReported >=") }), globals_1.expect.objectContaining({ signal: globals_1.expect.anything() }));
            (0, globals_1.expect)(res.data.map((r) => r.reportPaperId)).toEqual([2, 1]);
            (0, globals_1.expect)(res.summaryByDate["2026-12-10"].machineSpeed).toBe(75);
        });
    });
    (0, globals_1.describe)("exportReportPaper, exportReportBox & reportHelper", () => {
        (0, globals_1.it)("exportReportPaper & exportReportBox truyền đúng tên file và xử lý lỗi 500", async () => {
            await reportPlanningService_1.reportPlanningService.exportReportPaper({
                res: {},
                fromDate: "2026-12-01",
                toDate: "2026-12-10",
                userName: "Admin",
                machine: "Máy 1800",
            });
            (0, globals_1.expect)(excelExporter_1.exportExcelStreamResponse).toHaveBeenCalledWith(globals_1.expect.anything(), globals_1.expect.objectContaining({ fileName: "report_paper_may-1800" }));
            globals_1.jest.mocked(excelExporter_1.exportExcelStreamResponse).mockRejectedValueOnce(new Error("Stream broken"));
            await (0, globals_1.expect)(reportPlanningService_1.reportPlanningService.exportReportBox({}, "2026-12-01", "2026-12-10", "Admin", "  ")).rejects.toMatchObject({ statusCode: 500 });
        });
        (0, globals_1.it)("reportHelper xử lý rỗng và bẫy chia 0 duration = 0", async () => {
            (0, globals_1.expect)(await (0, reportHelper_1.getPerformanceSummaryByRows)([], "Máy 1800")).toEqual({});
            const perf = (0, reportHelper_1.getPerformanceSearchSummary)([
                {
                    dayReport: "2026-12-10",
                    totalLength: 100,
                    durations: 0,
                    PlanningPaper: { Order: { flute: "3E" } },
                },
            ]);
            (0, globals_1.expect)(perf["2026-12-10"].machineSpeed).toBe(0);
            (0, globals_1.expect)(perf["2026-12-10"].flute[3]).toBe(0);
        });
    });
});
//# sourceMappingURL=report.test.js.map