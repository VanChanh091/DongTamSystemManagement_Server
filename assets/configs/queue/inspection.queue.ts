import { Queue } from "bullmq";
import { bullmqQueueBreaker, bullmqQueueConfig } from "../connect/redis.connect";
import { dayjsUtc, VN_TZ } from "../dayjs/dayjs.config";

export const inspectionQueue = new Queue<{
  inspectionId: number;
}>("INSPECTION_TIMER_QUEUE", {
  connection: bullmqQueueConfig,
});

let isQueueErrorLogged = false;
inspectionQueue.on("error", (err: any) => {
  bullmqQueueBreaker.onFailure(err);
  if (!isQueueErrorLogged) {
    isQueueErrorLogged = true;
    const time = dayjsUtc.tz(new Date(), VN_TZ).format("YYYY-MM-DD HH:mm:ss");
    console.warn(`[${time}] ⚠️ [BullMQ Queue] Mất kết nối Redis: ${err?.code || err?.message}. Đang tự động thử lại...`);
    setTimeout(() => {
      isQueueErrorLogged = false;
    }, 5000);
  }
});

// Hàm tạo 2 mốc đếm giờ: 3 phút (nhắc nhở) và 5 phút (hết hạn)
export async function scheduleInspectionTimers(inspectionId: number) {
  const permit = bullmqQueueBreaker.beginRequest();
  if (!permit.allowed) {
    console.warn(
      `[BullMQ Queue] Bỏ qua scheduleInspectionTimers(${inspectionId}) vì BullMQQueue Circuit đang OPEN.`,
    );
    return;
  }

  const payload = { inspectionId };

  try {
    // Nhắc nhở sau 3 phút
    await inspectionQueue.add("REMIND_QC", payload, {
      delay: 3 * 60 * 1000,
      jobId: `remind_${inspectionId}`,
      removeOnComplete: true,
      removeOnFail: true,
    });
    bullmqQueueBreaker.onSuccess(permit.isProbe);
  } catch (err: any) {
    bullmqQueueBreaker.onFailure(err, permit.isProbe);
    console.warn(
      `[BullMQ Queue] Không thể thêm job remind_${inspectionId} do lỗi Redis:`,
      err?.code || err?.message || err,
    );
  }
}

// Hàm hủy bộ đếm giờ khi QC đã tới kiểm hoặc Sản xuất tự hủy
export async function cancelInspectionTimers(requestId: number) {
  const permit = bullmqQueueBreaker.beginRequest();
  if (!permit.allowed) return;

  try {
    const remindJob = await inspectionQueue.getJob(`remind_${requestId}`);
    if (remindJob) await remindJob.remove();
    bullmqQueueBreaker.onSuccess(permit.isProbe);
  } catch (err: any) {
    bullmqQueueBreaker.onFailure(err, permit.isProbe);
    console.warn(
      `[BullMQ Queue] Không thể hủy job remind_${requestId} do lỗi Redis:`,
      err?.code || err?.message || err,
    );
  }
}

export async function closeInspectionQueue(): Promise<void> {
  try {
    await inspectionQueue.close();
  } catch (err) {
    console.warn("⚠️ [BullMQ Queue] Lỗi khi đóng inspectionQueue:", err);
  }
}
