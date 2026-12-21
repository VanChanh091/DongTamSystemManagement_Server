import dotenv from "dotenv";
dotenv.config();

import cron from "node-cron";
import { Op } from "sequelize";
import { OrderImage } from "../../models/order/orderImage";
import cloudinary from "../../assets/configs/connect/cloudinary.connect";
import { deleteCloudinaryResourcesInBatches } from "../image/converToWebp";
import { debtManagementService } from "../../service/debt/debtManagementService";
import { actionPlanService } from "../../service/admin/actionPlanService";
import { QcShift } from "../../models/qualityControl/qcShift";

const TIMEZONE = "Asia/Ho_Chi_Minh";
const ORDERS_FOLDER_PREFIX = "orders/";
const isPrimaryCronInstance =
  process.env.NODE_APP_INSTANCE === undefined || process.env.NODE_APP_INSTANCE === "0";

export const cleanupOldOrderImages = async (): Promise<number> => {
  const thirtyDaysAgo = new Date();
  thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);

  const expiredPublicIds = new Set<string>();
  let nextCursor: string | undefined;

  // 1. Quét riêng folder orders/ trên Cloudinary (bao gồm cả ảnh mồ côi không có trong DB)
  do {
    const result = await cloudinary.api.resources({
      type: "upload",
      prefix: ORDERS_FOLDER_PREFIX,
      max_results: 500,
      ...(nextCursor ? { next_cursor: nextCursor } : {}),
    });

    const resources = Array.isArray(result?.resources) ? result.resources : [];
    for (const item of resources) {
      const publicId = typeof item?.public_id === "string" ? item.public_id : "";
      const createdAt = item?.created_at ? new Date(item.created_at) : null;

      if (
        publicId.startsWith(ORDERS_FOLDER_PREFIX) &&
        createdAt &&
        !Number.isNaN(createdAt.getTime()) &&
        createdAt <= thirtyDaysAgo
      ) {
        expiredPublicIds.add(publicId);
      }
    }

    nextCursor = result?.next_cursor;
  } while (nextCursor);

  // 2. Lấy thêm các bản ghi cũ trong bảng order_images (vẫn lọc đúng prefix orders/)
  const oldDbImages = await OrderImage.findAll({
    where: {
      createdAt: { [Op.lte]: thirtyDaysAgo },
      publicId: { [Op.like]: `${ORDERS_FOLDER_PREFIX}%` },
    },
    attributes: ["publicId"],
  });

  for (const img of oldDbImages) {
    if (img.publicId && img.publicId.startsWith(ORDERS_FOLDER_PREFIX)) {
      expiredPublicIds.add(img.publicId);
    }
  }

  const publicIds = [...expiredPublicIds];
  if (publicIds.length === 0) return 0;

  await deleteCloudinaryResourcesInBatches(publicIds);

  for (let i = 0; i < publicIds.length; i += 100) {
    const batch = publicIds.slice(i, i + 100);
    await OrderImage.destroy({ where: { publicId: { [Op.in]: batch } } });
  }

  return publicIds.length;
};

//* * * * *
// phút - giờ - ngày - tháng - thứ
//1. phút 0-59
//2. giờ 0-23
//3. ngày trong tháng 1-31
//4. tháng 1-12
//5. ngày trong tuần 0-6 (chủ nhật là 0 hoặc 7)

const scheduledCronTasks: Array<{ stop?: () => void } | undefined> = [];

if (isPrimaryCronInstance) {
  // Lịch chạy lúc 02:00 mỗi ngày: chỉ xóa ảnh cũ hơn 30 ngày trong folder orders/
  scheduledCronTasks.push(
    cron.schedule(
      "0 2 * * *",
      async () => {
        console.log("--- [CRONJOB] Kiểm tra ảnh cũ quá 30 ngày trong folder orders/ ---");

        try {
          const deletedCount = await cleanupOldOrderImages();
          console.log(`✅ [CRONJOB] Đã xóa ${deletedCount} ảnh cũ trong folder orders/`);
        } catch (error) {
          console.error("[CRON ERROR] Lỗi khi xóa ảnh cũ:", error);
        }
      },
      { timezone: TIMEZONE },
    ),
  );

  // Lịch chạy vào lúc 23:59 mỗi ngày để chốt công nợ tự động
  scheduledCronTasks.push(
    cron.schedule(
      "59 23 * * *",
      //   "*/10 * * * * *",
      async () => {
        const startTime = new Date().toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" });

        console.log(`\n======================================================`);
        console.log(`[CRONJOB] [${startTime}] --- BẮT ĐẦU CHỐT CÔNG NỢ TỰ ĐỘNG ---`);

        try {
          const result = await debtManagementService.processAutoDebtClosing();

          console.log(`[CRONJOB SUCCESS] ${result.message}`);
          console.log(`Thời gian xử lý: ${result.processedAt}`);

          // Chụp snapshot công nợ ngày 1 và 15 cho Kế hoạch hành động năm
          try {
            const snapResult = await actionPlanService.captureDebtSnapshot({
              snapshotDate: new Date(),
              isCron: true,
            });
            console.log(`[CRONJOB ACTION PLAN SNAPSHOT] ${snapResult.message}`);
          } catch (snapError) {
            console.error(`[CRONJOB ACTION PLAN SNAPSHOT ERROR]:`, snapError);
          }
        } catch (error) {
          console.error(`[CRONJOB ERROR] [${startTime}] Lỗi khi chạy chốt công nợ:`, error);
        }
      },
      { timezone: TIMEZONE },
    ),
  );

  // Lịch chạy để end ca làm việc cho QC, 1 tiếng check 1 lần
  scheduledCronTasks.push(
    cron.schedule(
      "0 * * * *",
      // "*/10 * * * * *", // Dùng cho dev test nhanh
      async () => {
        try {
          const twelveHoursAgo = new Date(Date.now() - 12 * 60 * 60 * 1000); // 12 giờ trước

          // console.log(`\n=========================CRONJOB=============================`);
          // console.log(`----- KIỂM TRA VÀ KẾT THÚC CA LÀM VIỆC QC -----`);

          const [affectedRows] = await QcShift.update(
            { isActive: false, endedAt: new Date() },
            { where: { isActive: true, startedAt: { [Op.lte]: twelveHoursAgo } } },
          );

          if (affectedRows > 0) {
            console.log(
              `✅ Đã tự động kết thúc ${affectedRows} ca làm việc QC đã hoạt động quá 12 giờ.`,
            );
          }
        } catch (error) {
          console.error("Lỗi khi kiểm tra ca làm việc:", error);
        }
      },
      { timezone: TIMEZONE },
    ),
  );
}

export const stopCronJobs = (): void => {
  for (const task of scheduledCronTasks) {
    task?.stop?.();
  }
};
