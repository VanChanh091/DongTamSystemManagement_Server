"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.stopCronJobs = exports.cleanupOldOrderImages = void 0;
const dotenv_1 = __importDefault(require("dotenv"));
dotenv_1.default.config();
const node_cron_1 = __importDefault(require("node-cron"));
const sequelize_1 = require("sequelize");
const orderImage_1 = require("../../models/order/orderImage");
const cloudinary_connect_1 = __importDefault(require("../../assets/configs/connect/cloudinary.connect"));
const converToWebp_1 = require("../image/converToWebp");
const debtManagementService_1 = require("../../service/debt/debtManagementService");
const actionPlanService_1 = require("../../service/admin/actionPlanService");
const qcShift_1 = require("../../models/qualityControl/qcShift");
const TIMEZONE = "Asia/Ho_Chi_Minh";
const ORDERS_FOLDER_PREFIX = "orders/";
const isPrimaryCronInstance = process.env.NODE_APP_INSTANCE === undefined || process.env.NODE_APP_INSTANCE === "0";
const cleanupOldOrderImages = async () => {
    const thirtyDaysAgo = new Date();
    thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);
    const expiredPublicIds = new Set();
    let nextCursor;
    // 1. Quét riêng folder orders/ trên Cloudinary (bao gồm cả ảnh mồ côi không có trong DB)
    do {
        const result = await cloudinary_connect_1.default.api.resources({
            type: "upload",
            prefix: ORDERS_FOLDER_PREFIX,
            max_results: 500,
            ...(nextCursor ? { next_cursor: nextCursor } : {}),
        });
        const resources = Array.isArray(result?.resources) ? result.resources : [];
        for (const item of resources) {
            const publicId = typeof item?.public_id === "string" ? item.public_id : "";
            const createdAt = item?.created_at ? new Date(item.created_at) : null;
            if (publicId.startsWith(ORDERS_FOLDER_PREFIX) &&
                createdAt &&
                !Number.isNaN(createdAt.getTime()) &&
                createdAt <= thirtyDaysAgo) {
                expiredPublicIds.add(publicId);
            }
        }
        nextCursor = result?.next_cursor;
    } while (nextCursor);
    // 2. Lấy thêm các bản ghi cũ trong bảng order_images (vẫn lọc đúng prefix orders/)
    const oldDbImages = await orderImage_1.OrderImage.findAll({
        where: {
            createdAt: { [sequelize_1.Op.lte]: thirtyDaysAgo },
            publicId: { [sequelize_1.Op.like]: `${ORDERS_FOLDER_PREFIX}%` },
        },
        attributes: ["publicId"],
    });
    for (const img of oldDbImages) {
        if (img.publicId && img.publicId.startsWith(ORDERS_FOLDER_PREFIX)) {
            expiredPublicIds.add(img.publicId);
        }
    }
    const publicIds = [...expiredPublicIds];
    if (publicIds.length === 0)
        return 0;
    await (0, converToWebp_1.deleteCloudinaryResourcesInBatches)(publicIds);
    for (let i = 0; i < publicIds.length; i += 100) {
        const batch = publicIds.slice(i, i + 100);
        await orderImage_1.OrderImage.destroy({ where: { publicId: { [sequelize_1.Op.in]: batch } } });
    }
    return publicIds.length;
};
exports.cleanupOldOrderImages = cleanupOldOrderImages;
//* * * * *
// phút - giờ - ngày - tháng - thứ
//1. phút 0-59
//2. giờ 0-23
//3. ngày trong tháng 1-31
//4. tháng 1-12
//5. ngày trong tuần 0-6 (chủ nhật là 0 hoặc 7)
const scheduledCronTasks = [];
if (isPrimaryCronInstance) {
    // Lịch chạy lúc 02:00 mỗi ngày: chỉ xóa ảnh cũ hơn 30 ngày trong folder orders/
    scheduledCronTasks.push(node_cron_1.default.schedule("0 2 * * *", async () => {
        console.log("--- [CRONJOB] Kiểm tra ảnh cũ quá 30 ngày trong folder orders/ ---");
        try {
            const deletedCount = await (0, exports.cleanupOldOrderImages)();
            console.log(`✅ [CRONJOB] Đã xóa ${deletedCount} ảnh cũ trong folder orders/`);
        }
        catch (error) {
            console.error("[CRON ERROR] Lỗi khi xóa ảnh cũ:", error);
        }
    }, { timezone: TIMEZONE }));
    // Lịch chạy vào lúc 23:59 mỗi ngày để chốt công nợ tự động
    scheduledCronTasks.push(node_cron_1.default.schedule("59 23 * * *", 
    //   "*/10 * * * * *",
    async () => {
        const startTime = new Date().toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" });
        console.log(`\n======================================================`);
        console.log(`[CRONJOB] [${startTime}] --- BẮT ĐẦU CHỐT CÔNG NỢ TỰ ĐỘNG ---`);
        try {
            const result = await debtManagementService_1.debtManagementService.processAutoDebtClosing();
            console.log(`[CRONJOB SUCCESS] ${result.message}`);
            console.log(`Thời gian xử lý: ${result.processedAt}`);
            // Chụp snapshot công nợ ngày 1 và 15 cho Kế hoạch hành động năm
            try {
                const snapResult = await actionPlanService_1.actionPlanService.captureDebtSnapshot({
                    snapshotDate: new Date(),
                    isCron: true,
                });
                console.log(`[CRONJOB ACTION PLAN SNAPSHOT] ${snapResult.message}`);
            }
            catch (snapError) {
                console.error(`[CRONJOB ACTION PLAN SNAPSHOT ERROR]:`, snapError);
            }
        }
        catch (error) {
            console.error(`[CRONJOB ERROR] [${startTime}] Lỗi khi chạy chốt công nợ:`, error);
        }
    }, { timezone: TIMEZONE }));
    // Lịch chạy để end ca làm việc cho QC, 1 tiếng check 1 lần
    scheduledCronTasks.push(node_cron_1.default.schedule("0 * * * *", 
    // "*/10 * * * * *", // Dùng cho dev test nhanh
    async () => {
        try {
            const twelveHoursAgo = new Date(Date.now() - 12 * 60 * 60 * 1000); // 12 giờ trước
            // console.log(`\n=========================CRONJOB=============================`);
            // console.log(`----- KIỂM TRA VÀ KẾT THÚC CA LÀM VIỆC QC -----`);
            const [affectedRows] = await qcShift_1.QcShift.update({ isActive: false, endedAt: new Date() }, { where: { isActive: true, startedAt: { [sequelize_1.Op.lte]: twelveHoursAgo } } });
            if (affectedRows > 0) {
                console.log(`✅ Đã tự động kết thúc ${affectedRows} ca làm việc QC đã hoạt động quá 12 giờ.`);
            }
        }
        catch (error) {
            console.error("Lỗi khi kiểm tra ca làm việc:", error);
        }
    }, { timezone: TIMEZONE }));
}
const stopCronJobs = () => {
    for (const task of scheduledCronTasks) {
        task?.stop?.();
    }
};
exports.stopCronJobs = stopCronJobs;
//# sourceMappingURL=cronjob.js.map