"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.scrapPalletService = exports.invalidateProductionReportCache = void 0;
const appError_1 = require("../../utils/appError");
const transactionHelper_1 = require("../../utils/helper/transactionHelper");
const cacheManager_1 = require("../../utils/helper/cache/cacheManager");
const scrapPalletRepository_1 = require("../../repository/production/scrapPalletRepository");
const productionPaperUsageHelper_1 = require("../../utils/helper/modelHelper/synthetic/productionPaperUsageHelper");
const DATE_ONLY_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const VALID_STATUSES = ["pending", "allocated", "rejected"];
// Chuẩn hóa và kiểm tra định dạng ngày sản xuất YYYY-MM-DD (tránh lệch múi giờ từ chuỗi tự do)
const validateDayCompleted = (dayCompleted) => {
    const normalized = typeof dayCompleted === "string" ? dayCompleted.trim() : "";
    if (!DATE_ONLY_REGEX.test(normalized)) {
        throw appError_1.AppError.BadRequest("Ngày sản xuất không hợp lệ (định dạng yêu cầu YYYY-MM-DD)", "INVALID_DAY_COMPLETED");
    }
    const [y, m, d] = normalized.split("-").map(Number);
    const parsed = new Date(Date.UTC(y, m - 1, d));
    if (parsed.getUTCFullYear() !== y ||
        parsed.getUTCMonth() !== m - 1 ||
        parsed.getUTCDate() !== d) {
        throw appError_1.AppError.BadRequest("Ngày sản xuất không tồn tại", "INVALID_DAY_COMPLETED");
    }
    return normalized;
};
const validateQtyPalletScrap = (qty) => {
    const num = Number(qty);
    if (!Number.isFinite(num) || num <= 0) {
        throw appError_1.AppError.BadRequest("Khối lượng phế liệu pallet phải lớn hơn 0", "INVALID_QTY_PALLET_SCRAP");
    }
    return Math.round(num * 100) / 100;
};
const validatePalletScrapId = (palletScrapId) => {
    const id = Number(palletScrapId);
    if (!Number.isInteger(id) || id <= 0) {
        throw appError_1.AppError.BadRequest("Mã phiếu phế liệu pallet không hợp lệ", "INVALID_PALLET_SCRAP_ID");
    }
    return id;
};
/**
 * Xóa toàn bộ cache Redis liên quan tới Báo cáo Sản xuất của ngày dayCompleted:
 * 1. report:v2:production:        → báo cáo theo khoảng ngày (1 ngày có thể nằm trong nhiều khoảng đã cache)
 * 2. report:v3:prod_compare:{y}:machine: → báo cáo so sánh đa năm (chỉ ảnh hưởng chế độ Theo Máy)
 * 3. report:pe:{y}:machine        → báo cáo so sánh theo máy/thợ (chỉ ảnh hưởng chế độ Theo Máy)
 */
const invalidateProductionReportCache = async (dayCompleted) => {
    const year = Number(String(dayCompleted).slice(0, 4));
    const tasks = [cacheManager_1.CacheManager.clearByPrefix("report:v2:production:")];
    if (Number.isInteger(year) && year > 2000 && year < 2100) {
        tasks.push(cacheManager_1.CacheManager.clearByPrefix(`report:v3:prod_compare:${year}:machine:`), cacheManager_1.CacheManager.clearByPrefix(`report:pe:${year}:machine`));
    }
    await Promise.all(tasks);
};
exports.invalidateProductionReportCache = invalidateProductionReportCache;
exports.scrapPalletService = {
    list: async ({ startDate, endDate, status, page = 1, pageSize = 35, }) => {
        try {
            const normalizedStart = typeof startDate === "string" && startDate.trim() !== ""
                ? validateDayCompleted(startDate)
                : undefined;
            const normalizedEnd = typeof endDate === "string" && endDate.trim() !== ""
                ? validateDayCompleted(endDate)
                : undefined;
            let normalizedStatus;
            if (status && status.trim() !== "" && status !== "all") {
                // Hỗ trợ lọc nhiều trạng thái phân tách dấu phẩy (VD: "pending,rejected" cho màn Sản xuất)
                const parts = status
                    .split(",")
                    .map((s) => s.trim())
                    .filter(Boolean);
                const invalidStatus = parts.find((p) => !VALID_STATUSES.includes(p));
                if (invalidStatus) {
                    throw appError_1.AppError.BadRequest(`Trạng thái không hợp lệ: '${invalidStatus}'`, "INVALID_PALLET_SCRAP_STATUS");
                }
                normalizedStatus =
                    parts.length === 1 ? parts[0] : parts;
            }
            const safePage = Math.max(1, Number(page) || 1);
            const safePageSize = Math.min(200, Math.max(1, Number(pageSize) || 35));
            const { rows, count } = await scrapPalletRepository_1.scrapPalletRepository.findAndCountReports({
                startDate: normalizedStart,
                endDate: normalizedEnd,
                status: normalizedStatus,
                page: safePage,
                pageSize: safePageSize,
            });
            return {
                message: "Lấy danh sách phiếu phế liệu pallet thành công",
                data: rows,
                totalPalletScraps: count,
                totalPages: Math.ceil(count / safePageSize),
                currentPage: safePage,
            };
        }
        catch (error) {
            if (error instanceof appError_1.AppError)
                throw error;
            console.error("❌ list scrap pallet reports failed:", error);
            throw appError_1.AppError.ServerError(error);
        }
    },
    create: async ({ dayCompleted, qtyPalletScrap, note, actorName, }) => {
        try {
            const validDate = validateDayCompleted(dayCompleted);
            const validQty = validateQtyPalletScrap(qtyPalletScrap);
            const cleanNote = typeof note === "string" && note.trim() ? note.trim() : null;
            const created = await (0, transactionHelper_1.runInTransaction)(async (transaction) => {
                return await scrapPalletRepository_1.scrapPalletRepository.createReport({
                    dayCompleted: validDate,
                    qtyPalletScrap: validQty,
                    status: "pending",
                    reportedBy: actorName,
                    reportedAt: new Date(),
                    note: cleanNote,
                }, transaction);
            });
            return {
                message: "Tạo phiếu phế liệu pallet thành công",
                data: created,
            };
        }
        catch (error) {
            if (error instanceof appError_1.AppError)
                throw error;
            console.error("❌ create scrap pallet report failed:", error);
            throw appError_1.AppError.ServerError(error);
        }
    },
    update: async ({ palletScrapId, dayCompleted, qtyPalletScrap, note, }) => {
        try {
            const validId = validatePalletScrapId(palletScrapId);
            const validDate = validateDayCompleted(dayCompleted);
            const validQty = validateQtyPalletScrap(qtyPalletScrap);
            const cleanNote = typeof note === "string" && note.trim() ? note.trim() : null;
            const updated = await (0, transactionHelper_1.runInTransaction)(async (transaction) => {
                // Khóa dòng phiếu để tránh xung đột nếu QC đang xác nhận cùng lúc
                const report = await scrapPalletRepository_1.scrapPalletRepository.findById(validId, {
                    transaction,
                    lock: transaction.LOCK.UPDATE,
                });
                if (!report) {
                    throw appError_1.AppError.NotFound("Không tìm thấy phiếu phế liệu pallet", "PALLET_SCRAP_NOT_FOUND");
                }
                if (report.status !== "pending" && report.status !== "rejected") {
                    throw appError_1.AppError.BadRequest("Chỉ có thể chỉnh sửa phiếu đang chờ kiểm tra hoặc bị từ chối", "INVALID_PALLET_SCRAP_STATUS");
                }
                // Nếu phiếu bị từ chối và người lập sửa lại -> đưa về pending và xóa lý do từ chối cũ
                return await scrapPalletRepository_1.scrapPalletRepository.updateReport(report, {
                    dayCompleted: validDate,
                    qtyPalletScrap: validQty,
                    note: cleanNote,
                    status: "pending",
                    rejectReason: null,
                }, transaction);
            });
            return {
                message: "Cập nhật phiếu phế liệu pallet thành công",
                data: updated,
            };
        }
        catch (error) {
            if (error instanceof appError_1.AppError)
                throw error;
            console.error("❌ update scrap pallet report failed:", error);
            throw appError_1.AppError.ServerError(error);
        }
    },
    delete: async ({ palletScrapId }) => {
        try {
            const validId = validatePalletScrapId(palletScrapId);
            await (0, transactionHelper_1.runInTransaction)(async (transaction) => {
                const report = await scrapPalletRepository_1.scrapPalletRepository.findById(validId, {
                    transaction,
                    lock: transaction.LOCK.UPDATE,
                });
                if (!report) {
                    throw appError_1.AppError.NotFound("Không tìm thấy phiếu phế liệu pallet", "PALLET_SCRAP_NOT_FOUND");
                }
                // Nghiệp vụ chốt: chỉ cho xóa khi phiếu chưa được QC xác nhận / phân bổ
                if (report.status !== "pending" && report.status !== "rejected") {
                    throw appError_1.AppError.BadRequest("Chỉ có thể xóa phiếu đang chờ kiểm tra hoặc bị từ chối", "INVALID_PALLET_SCRAP_STATUS");
                }
                await scrapPalletRepository_1.scrapPalletRepository.deleteReport(report, transaction);
            });
            return { message: "Xóa phiếu phế liệu pallet thành công" };
        }
        catch (error) {
            if (error instanceof appError_1.AppError)
                throw error;
            console.error("❌ delete scrap pallet report failed:", error);
            throw appError_1.AppError.ServerError(error);
        }
    },
    reject: async ({ palletScrapId, rejectReason, }) => {
        try {
            const validId = validatePalletScrapId(palletScrapId);
            const cleanReason = typeof rejectReason === "string" ? rejectReason.trim() : "";
            if (!cleanReason) {
                throw appError_1.AppError.BadRequest("Vui lòng nhập lý do từ chối", "MISSING_REJECT_REASON");
            }
            const rejected = await (0, transactionHelper_1.runInTransaction)(async (transaction) => {
                const report = await scrapPalletRepository_1.scrapPalletRepository.findById(validId, {
                    transaction,
                    lock: transaction.LOCK.UPDATE,
                });
                if (!report) {
                    throw appError_1.AppError.NotFound("Không tìm thấy phiếu phế liệu pallet", "PALLET_SCRAP_NOT_FOUND");
                }
                if (report.status !== "pending") {
                    throw appError_1.AppError.BadRequest("Chỉ có thể từ chối phiếu đang chờ kiểm tra", "INVALID_PALLET_SCRAP_STATUS");
                }
                return await scrapPalletRepository_1.scrapPalletRepository.updateReport(report, {
                    status: "rejected",
                    rejectReason: cleanReason,
                }, transaction);
            });
            return {
                message: "Từ chối phiếu phế liệu pallet thành công",
                data: rejected,
            };
        }
        catch (error) {
            if (error instanceof appError_1.AppError)
                throw error;
            console.error("❌ reject scrap pallet report failed:", error);
            throw appError_1.AppError.ServerError(error);
        }
    },
    /**
     * Tính thử bảng phân bổ theo sản lượng giấy sử dụng trong ngày (không lưu DB)
     * để FE hiển thị Dialog xem trước trước khi QC xác nhận phân bổ chính thức.
     */
    previewAllocate: async ({ palletScrapId }) => {
        try {
            const validId = validatePalletScrapId(palletScrapId);
            const report = await scrapPalletRepository_1.scrapPalletRepository.findById(validId);
            if (!report) {
                throw appError_1.AppError.NotFound("Không tìm thấy phiếu phế liệu pallet", "PALLET_SCRAP_NOT_FOUND");
            }
            if (report.status === "rejected") {
                throw appError_1.AppError.BadRequest("Không thể xem trước phân bổ cho phiếu đã bị từ chối", "INVALID_PALLET_SCRAP_STATUS");
            }
            const { machines, totalPaperUsedKg } = await (0, productionPaperUsageHelper_1.getMachinePaperUsageByDay)(report.dayCompleted);
            if (machines.length === 0 || totalPaperUsedKg <= 0) {
                throw appError_1.AppError.BadRequest("Chưa có dữ liệu sản lượng giấy sử dụng trong ngày để phân bổ phế liệu pallet", "NO_PRODUCTION_PAPER_USAGE");
            }
            const qtyPalletScrap = Number(report.qtyPalletScrap || 0);
            const calculation = (0, productionPaperUsageHelper_1.calculatePalletScrapAllocation)({
                qtyPalletScrap,
                machineUsages: machines,
            });
            return {
                message: "Tính toán xem trước phân bổ phế liệu pallet thành công",
                data: {
                    palletScrapId: report.palletScrapId,
                    dayCompleted: report.dayCompleted,
                    qtyPalletScrap,
                    status: report.status,
                    ...calculation,
                },
            };
        }
        catch (error) {
            if (error instanceof appError_1.AppError)
                throw error;
            console.error("❌ preview allocate scrap pallet failed:", error);
            throw appError_1.AppError.ServerError(error);
        }
    },
    /**
     * Phân bổ chính thức (hoặc phân bổ lại - re-allocate) phế liệu pallet về từng máy.
     * Toàn bộ bước khóa dòng phiếu gốc, xóa dòng phân bổ cũ và ghi dòng mới nằm trong 1 Transaction.
     */
    allocate: async ({ palletScrapId, actorName }) => {
        try {
            const validId = validatePalletScrapId(palletScrapId);
            const result = await (0, transactionHelper_1.runInTransaction)(async (transaction) => {
                // Khóa dòng phiếu gốc để ngăn 2 người bấm phân bổ cùng lúc tạo dữ liệu trùng
                const report = await scrapPalletRepository_1.scrapPalletRepository.findById(validId, {
                    transaction,
                    lock: transaction.LOCK.UPDATE,
                });
                if (!report) {
                    throw appError_1.AppError.NotFound("Không tìm thấy phiếu phế liệu pallet", "PALLET_SCRAP_NOT_FOUND");
                }
                if (report.status !== "pending" && report.status !== "allocated") {
                    throw appError_1.AppError.BadRequest("Chỉ có thể phân bổ phiếu đang chờ kiểm tra hoặc phân bổ lại phiếu đã phân bổ", "INVALID_PALLET_SCRAP_STATUS");
                }
                const { machines, totalPaperUsedKg } = await (0, productionPaperUsageHelper_1.getMachinePaperUsageByDay)(report.dayCompleted);
                if (machines.length === 0 || totalPaperUsedKg <= 0) {
                    throw appError_1.AppError.BadRequest("Chưa có dữ liệu sản lượng giấy sử dụng trong ngày để phân bổ phế liệu pallet", "NO_PRODUCTION_PAPER_USAGE");
                }
                const qtyPalletScrap = Number(report.qtyPalletScrap || 0);
                const calculation = (0, productionPaperUsageHelper_1.calculatePalletScrapAllocation)({
                    qtyPalletScrap,
                    machineUsages: machines,
                });
                const allocationRows = calculation.allocations.map((item) => ({
                    palletScrapId: report.palletScrapId,
                    dayCompleted: report.dayCompleted,
                    machine: item.machine,
                    paperUsedKg: item.paperUsedKg,
                    allocationRatio: item.allocationRatio,
                    allocatedScrapKg: item.allocatedScrapKg,
                }));
                // Xóa phân bổ cũ (nếu re-allocate) và bulkCreate mới trong cùng transaction
                const savedAllocations = await scrapPalletRepository_1.scrapPalletRepository.replaceAllocations(report.palletScrapId, allocationRows, transaction);
                const updatedReport = await scrapPalletRepository_1.scrapPalletRepository.updateReport(report, {
                    status: "allocated",
                    allocatedBy: actorName,
                    allocatedAt: new Date(),
                }, transaction);
                return {
                    report: updatedReport,
                    allocations: savedAllocations,
                    summary: {
                        totalPaperUsedKg: calculation.totalPaperUsedKg,
                        totalAllocationRatio: calculation.totalAllocationRatio,
                        totalAllocatedScrapKg: calculation.totalAllocatedScrapKg,
                    },
                };
            });
            // Chỉ xóa cache Redis SAU KHI transaction commit thành công
            await (0, exports.invalidateProductionReportCache)(result.report.dayCompleted);
            return {
                message: "Phân bổ phế liệu pallet thành công",
                data: result,
            };
        }
        catch (error) {
            if (error instanceof appError_1.AppError)
                throw error;
            console.error("❌ allocate scrap pallet failed:", error);
            throw appError_1.AppError.ServerError(error);
        }
    },
};
//# sourceMappingURL=scrapPalletService.js.map