import dotenv from "dotenv";
import { AppError } from "../../utils/appError";
import { InventoryWipSheets } from "../../models/warehouse/inventory/inventory_wip_sheets";
import { inventoryRepository } from "../../repository/warehouse/inventoryRepository";
import { safeRedis } from "../../assets/configs/connect/redis.connect";
import { CacheKey } from "../../utils/helper/cache/cacheKey";
import { CacheManager } from "../../utils/helper/cache/cacheManager";
import { safeMeiliSearch } from "../../utils/helper/meiliSearchHelper";
import { Op } from "sequelize";
import { dayjsUtc, VN_TZ } from "../../assets/configs/dayjs/dayjs.config";
import { Response } from "express";
import { InboundHistory } from "../../models/warehouse/inboundHistory";
import { exportExcelStreamResponse } from "../../utils/helper/export/excelExporter";
import {
  invWipSheetsColumns,
  mappingInvWipSheetsRow,
} from "../../utils/mapping/warehouse/invWipSheetsRowAndColumn";
dotenv.config();

const devEnvironment = process.env.NODE_ENV !== "production";
const { inventory_wip } = CacheKey.warehouse;

const parseInVnTz = (value: string | Date) => {
  if (typeof value === "string" && !/(Z|[+-]\d{2}:?\d{2})$/i.test(value.trim())) {
    return dayjsUtc.tz(value, VN_TZ);
  }
  return dayjsUtc(value).tz(VN_TZ);
};

export const invWipSheetService = {
  getAllInventoryWipSheets: async ({ page, pageSize }: { page: number; pageSize: number }) => {
    const cacheKey = inventory_wip.page(page);

    try {
      const { isChanged } = await CacheManager.check(InventoryWipSheets, "inventory_wip");

      if (isChanged) {
        await CacheManager.clear("inventory_wip");
      } else {
        const cachedData = await safeRedis.get(cacheKey);
        if (cachedData) {
          if (devEnvironment) console.log("✅ Data Inventory Wip from Redis");
          const parsed = JSON.parse(cachedData);
          return { ...parsed, message: `Get all inventory wip sheets from cache` };
        }
      }

      const options = inventoryRepository.buildWipSheetOptions({
        page,
        pageSize,
        whereCondition: { qtyRemaining: { [Op.gt]: 0 } },
      });
      const { rows, count } = await InventoryWipSheets.findAndCountAll(options);

      const totals: any = await inventoryRepository.invWipSheetTotals();

      const responseData = {
        message: "Get all inventory wip sheets successfully",
        data: rows,
        totalInbounds: count,
        totalPages: Math.ceil(count / pageSize),
        currentPage: page,
        totalValueInventory: totals?.totalValueInventory || 0,
      };

      await safeRedis.set(cacheKey, JSON.stringify(responseData), "EX", 3600);

      return responseData;
    } catch (error) {
      console.error("get all inventory wip sheets failed:", error);
      if (error instanceof AppError) throw error;
      throw AppError.ServerError(error);
    }
  },

  getInvWipSheetByFields: async ({
    page,
    pageSize,
    field,
    keyword,
  }: {
    page: number;
    pageSize: number;
    field: string;
    keyword: string;
  }) => {
    try {
      const validFields = ["orderId", "customerName"];
      if (!validFields.includes(field)) {
        throw AppError.BadRequest(`Field '${field}' is not supported for search`, "INVALID_FIELD");
      }

      const searchResult = await safeMeiliSearch("invWipSheets", keyword, {
        attributesToSearchOn: [field],
        attributesToRetrieve: ["wipSheetId"],
        filter: "qtyRemaining > 0",
        sort: ["createdAt:desc"],
        page: Number(page) || 1,
        hitsPerPage: Number(pageSize) || 25, //pageSize
      });

      const wipSheetIds = searchResult.hits.map((hit: any) => hit.wipSheetId);
      if (wipSheetIds.length === 0) {
        return {
          message: "No inventory wip sheets found",
          data: [],
          totalWipSheet: 0,
          totalPages: 0,
          currentPage: page,
        };
      }

      //query db
      const options = inventoryRepository.buildWipSheetOptions({
        whereCondition: { wipSheetId: { [Op.in]: wipSheetIds } },
      });
      const { rows } = await InventoryWipSheets.findAndCountAll(options);

      const totals: any = await inventoryRepository.invWipSheetTotals({
        wipSheetId: { [Op.in]: rows.map((item) => item.wipSheetId) },
      });

      // Sắp xếp lại thứ tự của SQL theo đúng thứ tự của Meilisearch
      const finalData = wipSheetIds
        .map((id) => rows.find((inventory) => inventory.wipSheetId === id))
        .filter(Boolean);

      return {
        message: "Get inventory wip sheets from Meilisearch & DB successfully",
        data: finalData,
        totalWipSheet: searchResult.totalHits,
        totalPages: searchResult.totalPages,
        currentPage: searchResult.page,
        totalValueInventory: totals?.totalValueInventory || 0,
      };
    } catch (error) {
      console.error("Failed to get inventory wip sheets:", error);
      if (error instanceof AppError) throw error;
      throw AppError.ServerError(error);
    }
  },

  exportInventoryWipSheets: async ({
    res,
    userName,
    targetDate,
    isLegacyToDate = false,
  }: {
    res: Response;
    userName: string;
    targetDate?: string | Date;
    isLegacyToDate?: boolean;
  }) => {
    try {
      const hasTargetDate = targetDate !== undefined && targetDate !== null && targetDate !== "";
      if (hasTargetDate && !dayjsUtc(targetDate).isValid()) {
        throw AppError.BadRequest("Ngày xuất dữ liệu không hợp lệ", "INVALID_TARGET_DATE");
      }

      let parsedDate;
      try {
        parsedDate = hasTargetDate ? parseInVnTz(targetDate) : dayjsUtc().tz(VN_TZ);
      } catch {
        throw AppError.BadRequest("Ngày xuất dữ liệu không hợp lệ", "INVALID_TARGET_DATE");
      }
      if (!parsedDate.isValid()) {
        throw AppError.BadRequest("Ngày xuất dữ liệu không hợp lệ", "INVALID_TARGET_DATE");
      }

      // Bản app cũ chỉ chọn ngày (toDate, không có giờ) -> fallback về 07:00 sáng theo VN_TZ
      const cutoffMoment = isLegacyToDate
        ? parsedDate.hour(7).minute(0).second(0).millisecond(0)
        : parsedDate.millisecond(0);

      const cutoffTimestamp = cutoffMoment.toDate();
      const cutoffMs = cutoffMoment.valueOf();
      const targetDateStr = cutoffMoment.format("YYYY-MM-DD");

      const whereCondition: any = {
        createdAt: { [Op.lte]: cutoffTimestamp },
        [Op.or]: [
          { status: "in_wip" },
          {
            status: "completed",
            inboundedAt: { [Op.gt]: cutoffTimestamp },
          },
        ],
      };

      const baseQuery: any = inventoryRepository.buildWipSheetOptions({
        isExport: true,
        whereCondition,
      });
      baseQuery.order = [
        ["createdAt", "DESC"],
        ["wipSheetId", "DESC"],
      ];

      const wipSheets = await InventoryWipSheets.findAll(baseQuery);

      const planningIds = Array.from(
        new Set(wipSheets.map((item: any) => item.planningId).filter((id) => id != null)),
      );

      const inboundByPlanning = new Map<
        number,
        Array<{ dateStr: string; createdAtMs: number | null; qtyInbound: number }>
      >();

      if (planningIds.length > 0) {
        const inboundRecords = (await InboundHistory.findAll({
          attributes: ["planningId", "dateInbound", "createdAt", "qtyInbound"],
          where: {
            planningId: { [Op.in]: planningIds },
          },
          raw: true,
        })) as unknown as Array<{
          planningId: number;
          dateInbound: Date | string;
          createdAt?: Date | string | null;
          qtyInbound: string | number;
        }>;

        for (const row of inboundRecords) {
          if (row.planningId == null || !row.dateInbound) continue;
          const dateStr = parseInVnTz(row.dateInbound).format("YYYY-MM-DD");
          const createdAtMs = row.createdAt ? parseInVnTz(row.createdAt).valueOf() : null;
          const qtyInbound = Number(row.qtyInbound || 0);
          const list = inboundByPlanning.get(row.planningId) ?? [];
          list.push({ dateStr, createdAtMs, qtyInbound });
          inboundByPlanning.set(row.planningId, list);
        }
      }

      const exportData = wipSheets
        .map((rawItem: any) => {
          const item = typeof rawItem?.get === "function" ? rawItem.get({ plain: true }) : rawItem;
          const createdDateStr = parseInVnTz(item.createdAt).format("YYYY-MM-DD");
          const itemCreatedAtMs = parseInVnTz(item.createdAt).valueOf();
          const inboundedDateStr = item.inboundedAt
            ? parseInVnTz(item.inboundedAt).format("YYYY-MM-DD")
            : null;
          const itemInboundedAtMs = item.inboundedAt
            ? parseInVnTz(item.inboundedAt).valueOf()
            : null;

          const planningInbounds = inboundByPlanning.get(item.planningId) ?? [];

          let inboundedBeforeTarget = 0;
          let inboundedAfterTarget = 0;

          for (const entry of planningInbounds) {
            if (entry.dateStr < createdDateStr) continue;
            if (
              entry.dateStr === createdDateStr &&
              entry.createdAtMs !== null &&
              entry.createdAtMs < itemCreatedAtMs
            ) {
              continue;
            }

            const isBeforeOrAtCutoff =
              entry.dateStr < targetDateStr ||
              (entry.dateStr === targetDateStr &&
                (entry.createdAtMs === null || entry.createdAtMs <= cutoffMs));

            if (isBeforeOrAtCutoff) {
              inboundedBeforeTarget += entry.qtyInbound;
            } else {
              const isWithinBatchEnd =
                !inboundedDateStr ||
                entry.dateStr < inboundedDateStr ||
                (entry.dateStr === inboundedDateStr &&
                  (entry.createdAtMs === null ||
                    itemInboundedAtMs === null ||
                    entry.createdAtMs <= itemInboundedAtMs));
              if (isWithinBatchEnd) {
                inboundedAfterTarget += entry.qtyInbound;
              }
            }
          }

          const qtyRemainingAtTarget =
            item.status === "completed"
              ? Math.max(0, Number(item.qtyProduced || 0) - inboundedBeforeTarget)
              : Number(item.qtyRemaining || 0) + inboundedAfterTarget;

          if (qtyRemainingAtTarget <= 0) return null;

          const unitPrice = Number(item.unitPrice || 0);

          return {
            ...item,
            qtyRemaining: qtyRemainingAtTarget,
            totalPrice: qtyRemainingAtTarget * unitPrice,
            inboundedAt: undefined,
            status: "in_wip",
          };
        })
        .filter(Boolean);

      await exportExcelStreamResponse(res, {
        data: exportData,
        model: InventoryWipSheets,
        sheetName: "Tồn Kho BTP",
        fileName: `inventory_wip_sheets_${targetDateStr}`,
        columns: invWipSheetsColumns,
        rows: mappingInvWipSheetsRow,
        userName,
        includeDate: false,
      });
    } catch (error) {
      console.error("export inventory wip sheets failed:", error);
      if (error instanceof AppError) throw error;
      throw AppError.ServerError(error);
    }
  },
};
