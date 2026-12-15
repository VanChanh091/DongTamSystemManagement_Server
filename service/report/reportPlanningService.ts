import dotenv from "dotenv";
dotenv.config();

import { Op } from "sequelize";
import { Response } from "express";
import { AppError } from "../../utils/appError";
import { CacheKey } from "../../utils/helper/cache/cacheKey";
import { normalizeVN } from "../../utils/helper/normalizeVN";
import { dayjsUtc, VN_TZ } from "../../assets/configs/dayjs/dayjs.config";
import { safeRedis } from "../../assets/configs/connect/redis.connect";
import { CacheManager } from "../../utils/helper/cache/cacheManager";
import { ReportPlanningBox } from "../../models/report/reportPlanningBox";
import { exportExcelStreamResponse } from "../../utils/helper/export/excelExporter";
import {
  mapReportPaperRow,
  reportPaperColumns,
} from "../../utils/mapping/report/reportPaperRowAndColumn";
import { ReportPlanningPaper } from "../../models/report/reportPlanningPaper";
import { meiliClient } from "../../assets/configs/connect/meilisearch.connect";
import {
  mapReportBoxRow,
  reportBoxColumns,
} from "../../utils/mapping/report/reportBoxRowAndColumn";
import {
  getPerformanceSearchSummary,
  getPerformanceSummaryByRows,
} from "../../utils/helper/modelHelper/reportHelper";
import { reportRepository } from "../../repository/production/reportRepository";

const devEnvironment = process.env.NODE_ENV !== "production";
const { paper, box } = CacheKey.report;

export const reportPlanningService = {
  //====================================PAPER========================================
  getReportPaper: async (machine: string, page: number, pageSize: number) => {
    try {
      const cacheKey = paper.all(machine, page);
      const { isChanged } = await CacheManager.check(ReportPlanningPaper, "reportPaper");

      if (isChanged) {
        await CacheManager.clear("reportPaper");
      } else {
        const cachedData = await safeRedis.get(cacheKey);
        if (cachedData) {
          if (devEnvironment) console.log("✅ Data Report Planning Paper from Redis");
          const parsed = JSON.parse(cachedData);
          return { ...parsed, message: "Get all report planning paper from cache" };
        }
      }

      const queryOptions = reportRepository.buildReportPaperOptions({ machine, page, pageSize });
      const { rows, count } = await ReportPlanningPaper.findAndCountAll(queryOptions);
      const totalPages = Math.ceil(count / pageSize);

      if (rows.length === 0) {
        return {
          message: "No data",
          data: [],
          totalPapers: count,
          totalPages,
          currentPage: page,
          summaryByDate: {},
        };
      }

      const summaryByDate = await getPerformanceSummaryByRows(rows, machine);

      const responseData = {
        message: "get all report planning paper successfully",
        data: rows,
        totalPapers: count,
        totalPages,
        currentPage: page,
        summaryByDate,
      };

      await safeRedis.set(cacheKey, JSON.stringify(responseData), "EX", 3600);

      return responseData;
    } catch (error) {
      console.error("get all reportPaper failed:", error);
      if (error instanceof AppError) throw error;
      throw AppError.ServerError(error);
    }
  },

  getReportPaperByField: async ({
    field,
    keyword,
    machine,
    page,
    pageSize,
    startDate,
    endDate,
  }: {
    field: string;
    keyword: string;
    machine: string;
    page: number;
    pageSize: number;
    startDate?: string;
    endDate?: string;
  }) => {
    try {
      const validFields = ["orderId", "customerName", "dayReported", "shiftManagement"];
      if (!validFields.includes(field)) {
        throw AppError.BadRequest(`Field '${field}' is not supported for search`, "INVALID_FIELD");
      }

      const index = meiliClient.index("reportPapers");

      // Lọc theo ngày nếu có
      let searchKeyword = keyword;
      let filters = [`chooseMachine = "${machine}"`];

      if (field === "dayReported") {
        searchKeyword = "";

        if (startDate && endDate) {
          const startTimestamp = dayjsUtc.tz(startDate, VN_TZ).startOf("day").unix();
          filters.push(`dayReported >= ${startTimestamp}`);

          const endTimestamp = dayjsUtc.tz(endDate, VN_TZ).endOf("day").unix();
          filters.push(`dayReported <= ${endTimestamp}`);
        }
      }

      const searchOptions: any = {
        filter: filters.join(" AND "),
        attributesToSearchOn: searchKeyword ? [field] : [],
        attributesToRetrieve: ["reportPaperId"],
        sort: ["dayReported:desc"],
        page: Number(page) || 1,
        hitsPerPage: Number(pageSize) || 25,
      };

      const searchResult = await index.search(searchKeyword, searchOptions);

      const paperIds = searchResult.hits.map((hit: any) => hit.reportPaperId);
      if (paperIds.length === 0) {
        return {
          message: "No report papers found",
          data: [],
          totalPapers: 0,
          totalPages: 1,
          currentPage: page,
        };
      }

      // Truy vấn DB để lấy data dựa trên orderIds
      const queryOptions = reportRepository.buildReportPaperOptions({
        machine,
        whereCondition: {
          reportPaperId: { [Op.in]: paperIds },
        },
      });
      const result = await ReportPlanningPaper.findAll(queryOptions);

      // Sắp xếp lại thứ tự của SQL theo đúng thứ tự của Meilisearch
      const finalData = paperIds
        .map((id) => result.find((r) => r.reportPaperId === id))
        .filter(Boolean);

      const summaryByDate = getPerformanceSearchSummary(finalData);

      return {
        message: "Get orders from Meilisearch & DB successfully",
        data: finalData,
        totalPapers: searchResult.totalHits,
        totalPages: searchResult.totalPages,
        currentPage: page,
        summaryByDate,
      };
    } catch (error) {
      console.error(`Failed to get report paper by ${field}:`, error);
      if (error instanceof AppError) throw error;
      throw AppError.ServerError(error);
    }
  },

  //====================================BOX========================================
  getReportBox: async (machine: string, page: number, pageSize: number) => {
    try {
      const cacheKey = box.all(machine, page);
      const { isChanged } = await CacheManager.check(ReportPlanningBox, "reportBox");

      if (isChanged) {
        await CacheManager.clear("reportBox");
      } else {
        const cachedData = await safeRedis.get(cacheKey);
        if (cachedData) {
          if (devEnvironment) console.log("✅ Data Report Planning Box from Redis");
          const parsed = JSON.parse(cachedData);
          return { ...parsed, message: "Get all report planning box from cache" };
        }
      }

      const queryOptions = reportRepository.buildReportBoxOptions({
        machine,
        page,
        pageSize,
        whereCondition: { machine },
      });
      const { rows, count } = await ReportPlanningBox.findAndCountAll(queryOptions);
      const totalPages = Math.ceil(count / pageSize);

      const responseData = {
        message: "get all report planning box successfully",
        data: rows,
        totalBoxes: count,
        totalPages,
        currentPage: page,
      };

      await safeRedis.set(cacheKey, JSON.stringify(responseData), "EX", 3600);

      return responseData;
    } catch (error) {
      console.error("get all reportBox failed:", error);
      if (error instanceof AppError) throw error;
      throw AppError.ServerError(error);
    }
  },

  getReportBoxByField: async ({
    field,
    keyword,
    machine,
    page,
    pageSize,
    startDate,
    endDate,
  }: {
    field: string;
    keyword: string;
    machine: string;
    page: number;
    pageSize: number;
    startDate?: string;
    endDate?: string;
  }) => {
    try {
      const validFields = ["orderId", "customerName", "dayReported", "QC_box", "shiftManagement"];
      if (!validFields.includes(field)) {
        throw AppError.BadRequest(`Field '${field}' is not supported for search`, "INVALID_FIELD");
      }

      const index = meiliClient.index("reportBoxes");

      // Lọc theo ngày nếu có
      let searchKeyword = keyword;
      let filters = [`machine = "${machine}"`];

      if (field === "dayReported") {
        searchKeyword = "";

        if (startDate && endDate) {
          const startTimestamp = dayjsUtc.tz(startDate, VN_TZ).startOf("day").unix();
          filters.push(`dayReported >= ${startTimestamp}`);

          const endTimestamp = dayjsUtc.tz(endDate, VN_TZ).endOf("day").unix();
          filters.push(`dayReported <= ${endTimestamp}`);
        }
      }

      const searchOptions: any = {
        filter: filters.join(" AND "),
        attributesToSearchOn: searchKeyword ? [field] : [],
        attributesToRetrieve: ["reportBoxId"],
        sort: ["dayReported:desc"],
        page: Number(page) || 1,
        hitsPerPage: Number(pageSize) || 25,
      };

      const searchResult = await index.search(searchKeyword, searchOptions);

      const boxIds = searchResult.hits.map((hit: any) => hit.reportBoxId);
      if (boxIds.length === 0) {
        return {
          message: "No report boxes found",
          data: [],
          totalBoxes: 0,
          totalPages: 1,
          currentPage: page,
        };
      }

      // Truy vấn DB để lấy data dựa trên orderIds
      const queryOptions = reportRepository.buildReportBoxOptions({
        machine,
        whereCondition: { machine, reportBoxId: { [Op.in]: boxIds } },
      });
      const result = await ReportPlanningBox.findAll(queryOptions);

      // Sắp xếp lại thứ tự của SQL theo đúng thứ tự của Meilisearch
      const finalData = boxIds
        .map((id) => result.find((r) => r.reportBoxId === id))
        .filter(Boolean);

      return {
        message: "Get orders from Meilisearch & DB successfully",
        data: finalData,
        totalBoxes: searchResult.totalHits,
        totalPages: searchResult.totalPages,
        currentPage: page,
      };
    } catch (error) {
      console.error(`Failed to get report paper by ${field}:`, error);
      if (error instanceof AppError) throw error;
      throw AppError.ServerError(error);
    }
  },

  //====================================EXPORT EXCEL========================================
  exportReportPaper: async ({
    res,
    fromDate,
    toDate,
    userName,
    machine,
  }: {
    res: Response;
    fromDate: string | Date;
    toDate: string | Date;
    userName: string;
    machine?: string;
  }) => {
    try {
      let whereCondition: any = {};

      if (fromDate && toDate) {
        const startTimestamp = dayjsUtc.tz(fromDate, VN_TZ).toDate();
        const endTimestamp = dayjsUtc.tz(toDate, VN_TZ).toDate();

        // console.log(`start: ${fromDate} - end: ${toDate}`);
        // console.log(`startTimestamp: ${startTimestamp} - endTimestamp: ${endTimestamp}`);

        whereCondition.dayReport = { [Op.between]: [startTimestamp, endTimestamp] };
      }

      const baseQuery: any = reportRepository.buildReportPaperOptions({
        machine,
        whereCondition,
        isExport: true,
      });

      const safeMachineName =
        machine && machine.trim() !== ""
          ? normalizeVN(machine.replace(/\s+/g, "-"))
          : "all_machines";

      await exportExcelStreamResponse(res, {
        baseQuery: baseQuery,
        model: ReportPlanningPaper,
        sheetName: "Báo cáo sản xuất giấy tấm",
        fileName: `report_paper_${safeMachineName}`,
        columns: reportPaperColumns,
        rows: mapReportPaperRow,
        userName: userName,
      });
    } catch (error) {
      console.error("Export Excel error:", error);
      if (error instanceof AppError) throw error;
      throw AppError.ServerError(error);
    }
  },

  exportReportBox: async (
    res: Response,
    fromDate: string | Date,
    toDate: string | Date,
    userName: string,
    machine?: string,
  ) => {
    try {
      const normalizedMachine = typeof machine === "string" ? machine.trim() : undefined;
      let whereCondition: any = {};

      if (normalizedMachine) {
        whereCondition.machine = normalizedMachine;
      }

      if (fromDate && toDate) {
        const startTimestamp = dayjsUtc.tz(fromDate, VN_TZ).toDate();
        const endTimestamp = dayjsUtc.tz(toDate, VN_TZ).toDate();

        // console.log(`start: ${fromDate} - end: ${toDate}`);
        // console.log(`startTimestamp: ${startTimestamp} - endTimestamp: ${endTimestamp}`);

        whereCondition.dayReport = { [Op.between]: [startTimestamp, endTimestamp] };
      }

      const baseQuery: any = reportRepository.buildReportBoxOptions({
        machine: normalizedMachine,
        whereCondition,
      });

      const safeMachineName = normalizedMachine
        ? normalizeVN(normalizedMachine.replace(/\s+/g, "-"))
        : "all_machines";

      await exportExcelStreamResponse(res, {
        baseQuery: baseQuery,
        model: ReportPlanningBox,
        sheetName: "Báo cáo sản xuất thùng",
        fileName: `report_box_${safeMachineName}`,
        columns: reportBoxColumns,
        rows: mapReportBoxRow,
        userName: userName,
      });
    } catch (error) {
      console.error("Export Excel error:", error);
      if (error instanceof AppError) throw error;
      throw AppError.ServerError(error);
    }
  },
};
