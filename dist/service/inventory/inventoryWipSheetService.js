"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.invWipSheetService = void 0;
const dotenv_1 = __importDefault(require("dotenv"));
const appError_1 = require("../../utils/appError");
const inventory_wip_sheets_1 = require("../../models/warehouse/inventory/inventory_wip_sheets");
const inventoryRepository_1 = require("../../repository/warehouse/inventoryRepository");
const redis_connect_1 = require("../../assets/configs/connect/redis.connect");
const cacheKey_1 = require("../../utils/helper/cache/cacheKey");
const cacheManager_1 = require("../../utils/helper/cache/cacheManager");
const meiliSearchHelper_1 = require("../../utils/helper/meiliSearchHelper");
const sequelize_1 = require("sequelize");
const dayjs_config_1 = require("../../assets/configs/dayjs/dayjs.config");
const inboundHistory_1 = require("../../models/warehouse/inboundHistory");
const excelExporter_1 = require("../../utils/helper/export/excelExporter");
const invWipSheetsRowAndColumn_1 = require("../../utils/mapping/warehouse/invWipSheetsRowAndColumn");
dotenv_1.default.config();
const devEnvironment = process.env.NODE_ENV !== "production";
const { inventory_wip } = cacheKey_1.CacheKey.warehouse;
const parseInVnTz = (value) => {
    if (typeof value === "string" && !/(Z|[+-]\d{2}:?\d{2})$/i.test(value.trim())) {
        return dayjs_config_1.dayjsUtc.tz(value, dayjs_config_1.VN_TZ);
    }
    return (0, dayjs_config_1.dayjsUtc)(value).tz(dayjs_config_1.VN_TZ);
};
exports.invWipSheetService = {
    getAllInventoryWipSheets: async ({ page, pageSize }) => {
        const cacheKey = inventory_wip.page(page);
        try {
            const { isChanged } = await cacheManager_1.CacheManager.check(inventory_wip_sheets_1.InventoryWipSheets, "inventory_wip");
            if (isChanged) {
                await cacheManager_1.CacheManager.clear("inventory_wip");
            }
            else {
                const cachedData = await redis_connect_1.safeRedis.get(cacheKey);
                if (cachedData) {
                    if (devEnvironment)
                        console.log("✅ Data Inventory Wip from Redis");
                    const parsed = JSON.parse(cachedData);
                    return { ...parsed, message: `Get all inventory wip sheets from cache` };
                }
            }
            const options = inventoryRepository_1.inventoryRepository.buildWipSheetOptions({
                page,
                pageSize,
                whereCondition: { qtyRemaining: { [sequelize_1.Op.gt]: 0 } },
            });
            const { rows, count } = await inventory_wip_sheets_1.InventoryWipSheets.findAndCountAll(options);
            const totals = await inventoryRepository_1.inventoryRepository.invWipSheetTotals();
            const responseData = {
                message: "Get all inventory wip sheets successfully",
                data: rows,
                totalInbounds: count,
                totalPages: Math.ceil(count / pageSize),
                currentPage: page,
                totalValueInventory: totals?.totalValueInventory || 0,
            };
            await redis_connect_1.safeRedis.set(cacheKey, JSON.stringify(responseData), "EX", 3600);
            return responseData;
        }
        catch (error) {
            console.error("get all inventory wip sheets failed:", error);
            if (error instanceof appError_1.AppError)
                throw error;
            throw appError_1.AppError.ServerError(error);
        }
    },
    getInvWipSheetByFields: async ({ page, pageSize, field, keyword, }) => {
        try {
            const validFields = ["orderId", "customerName"];
            if (!validFields.includes(field)) {
                throw appError_1.AppError.BadRequest(`Field '${field}' is not supported for search`, "INVALID_FIELD");
            }
            const searchResult = await (0, meiliSearchHelper_1.safeMeiliSearch)("invWipSheets", keyword, {
                attributesToSearchOn: [field],
                attributesToRetrieve: ["wipSheetId"],
                filter: "qtyRemaining > 0",
                sort: ["createdAt:desc"],
                page: Number(page) || 1,
                hitsPerPage: Number(pageSize) || 25, //pageSize
            });
            const wipSheetIds = searchResult.hits.map((hit) => hit.wipSheetId);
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
            const options = inventoryRepository_1.inventoryRepository.buildWipSheetOptions({
                whereCondition: { wipSheetId: { [sequelize_1.Op.in]: wipSheetIds } },
            });
            const { rows } = await inventory_wip_sheets_1.InventoryWipSheets.findAndCountAll(options);
            const totals = await inventoryRepository_1.inventoryRepository.invWipSheetTotals({
                wipSheetId: { [sequelize_1.Op.in]: rows.map((item) => item.wipSheetId) },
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
        }
        catch (error) {
            console.error("Failed to get inventory wip sheets:", error);
            if (error instanceof appError_1.AppError)
                throw error;
            throw appError_1.AppError.ServerError(error);
        }
    },
    exportInventoryWipSheets: async ({ res, userName, targetDate, isLegacyToDate = false, }) => {
        try {
            const hasTargetDate = targetDate !== undefined && targetDate !== null && targetDate !== "";
            if (hasTargetDate && !(0, dayjs_config_1.dayjsUtc)(targetDate).isValid()) {
                throw appError_1.AppError.BadRequest("Ngày xuất dữ liệu không hợp lệ", "INVALID_TARGET_DATE");
            }
            let parsedDate;
            try {
                parsedDate = hasTargetDate ? parseInVnTz(targetDate) : (0, dayjs_config_1.dayjsUtc)().tz(dayjs_config_1.VN_TZ);
            }
            catch {
                throw appError_1.AppError.BadRequest("Ngày xuất dữ liệu không hợp lệ", "INVALID_TARGET_DATE");
            }
            if (!parsedDate.isValid()) {
                throw appError_1.AppError.BadRequest("Ngày xuất dữ liệu không hợp lệ", "INVALID_TARGET_DATE");
            }
            // Bản app cũ chỉ chọn ngày (toDate, không có giờ) -> fallback về 07:00 sáng theo VN_TZ
            const cutoffMoment = isLegacyToDate
                ? parsedDate.hour(7).minute(0).second(0).millisecond(0)
                : parsedDate.millisecond(0);
            const cutoffTimestamp = cutoffMoment.toDate();
            const cutoffMs = cutoffMoment.valueOf();
            const targetDateStr = cutoffMoment.format("YYYY-MM-DD");
            const whereCondition = {
                createdAt: { [sequelize_1.Op.lte]: cutoffTimestamp },
                [sequelize_1.Op.or]: [
                    { status: "in_wip" },
                    {
                        status: "completed",
                        inboundedAt: { [sequelize_1.Op.gt]: cutoffTimestamp },
                    },
                ],
            };
            const baseQuery = inventoryRepository_1.inventoryRepository.buildWipSheetOptions({
                isExport: true,
                whereCondition,
            });
            baseQuery.order = [
                ["createdAt", "DESC"],
                ["wipSheetId", "DESC"],
            ];
            const wipSheets = await inventory_wip_sheets_1.InventoryWipSheets.findAll(baseQuery);
            const planningIds = Array.from(new Set(wipSheets.map((item) => item.planningId).filter((id) => id != null)));
            const inboundByPlanning = new Map();
            if (planningIds.length > 0) {
                const inboundRecords = (await inboundHistory_1.InboundHistory.findAll({
                    attributes: ["planningId", "dateInbound", "createdAt", "qtyInbound"],
                    where: {
                        planningId: { [sequelize_1.Op.in]: planningIds },
                    },
                    raw: true,
                }));
                for (const row of inboundRecords) {
                    if (row.planningId == null || !row.dateInbound)
                        continue;
                    const dateStr = parseInVnTz(row.dateInbound).format("YYYY-MM-DD");
                    const createdAtMs = row.createdAt ? parseInVnTz(row.createdAt).valueOf() : null;
                    const qtyInbound = Number(row.qtyInbound || 0);
                    const list = inboundByPlanning.get(row.planningId) ?? [];
                    list.push({ dateStr, createdAtMs, qtyInbound });
                    inboundByPlanning.set(row.planningId, list);
                }
            }
            const exportData = wipSheets
                .map((rawItem) => {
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
                    if (entry.dateStr < createdDateStr)
                        continue;
                    if (entry.dateStr === createdDateStr &&
                        entry.createdAtMs !== null &&
                        entry.createdAtMs < itemCreatedAtMs) {
                        continue;
                    }
                    const isBeforeOrAtCutoff = entry.dateStr < targetDateStr ||
                        (entry.dateStr === targetDateStr &&
                            (entry.createdAtMs === null || entry.createdAtMs <= cutoffMs));
                    if (isBeforeOrAtCutoff) {
                        inboundedBeforeTarget += entry.qtyInbound;
                    }
                    else {
                        const isWithinBatchEnd = !inboundedDateStr ||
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
                const qtyRemainingAtTarget = item.status === "completed"
                    ? Math.max(0, Number(item.qtyProduced || 0) - inboundedBeforeTarget)
                    : Number(item.qtyRemaining || 0) + inboundedAfterTarget;
                if (qtyRemainingAtTarget <= 0)
                    return null;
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
            await (0, excelExporter_1.exportExcelStreamResponse)(res, {
                data: exportData,
                model: inventory_wip_sheets_1.InventoryWipSheets,
                sheetName: "Tồn Kho BTP",
                fileName: `inventory_wip_sheets_${targetDateStr}`,
                columns: invWipSheetsRowAndColumn_1.invWipSheetsColumns,
                rows: invWipSheetsRowAndColumn_1.mappingInvWipSheetsRow,
                userName,
                includeDate: false,
            });
        }
        catch (error) {
            console.error("export inventory wip sheets failed:", error);
            if (error instanceof appError_1.AppError)
                throw error;
            throw appError_1.AppError.ServerError(error);
        }
    },
};
//# sourceMappingURL=inventoryWipSheetService.js.map