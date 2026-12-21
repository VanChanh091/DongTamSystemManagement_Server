"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.inspectionQueue = void 0;
exports.scheduleInspectionTimers = scheduleInspectionTimers;
exports.cancelInspectionTimers = cancelInspectionTimers;
exports.closeInspectionQueue = closeInspectionQueue;
const bullmq_1 = require("bullmq");
const redis_connect_1 = require("../connect/redis.connect");
const dayjs_config_1 = require("../dayjs/dayjs.config");
exports.inspectionQueue = new bullmq_1.Queue("INSPECTION_TIMER_QUEUE", {
    connection: redis_connect_1.bullmqQueueConfig,
});
let isQueueErrorLogged = false;
exports.inspectionQueue.on("error", (err) => {
    redis_connect_1.bullmqQueueBreaker.onFailure(err);
    if (!isQueueErrorLogged) {
        isQueueErrorLogged = true;
        const time = dayjs_config_1.dayjsUtc.tz(new Date(), dayjs_config_1.VN_TZ).format("YYYY-MM-DD HH:mm:ss");
        console.warn(`[${time}] ⚠️ [BullMQ Queue] Mất kết nối Redis: ${err?.code || err?.message}. Đang tự động thử lại...`);
        setTimeout(() => {
            isQueueErrorLogged = false;
        }, 5000);
    }
});
// Hàm tạo 2 mốc đếm giờ: 3 phút (nhắc nhở) và 5 phút (hết hạn)
async function scheduleInspectionTimers(inspectionId) {
    const permit = redis_connect_1.bullmqQueueBreaker.beginRequest();
    if (!permit.allowed) {
        console.warn(`[BullMQ Queue] Bỏ qua scheduleInspectionTimers(${inspectionId}) vì BullMQQueue Circuit đang OPEN.`);
        return;
    }
    const payload = { inspectionId };
    try {
        // Nhắc nhở sau 3 phút
        await exports.inspectionQueue.add("REMIND_QC", payload, {
            delay: 3 * 60 * 1000,
            jobId: `remind_${inspectionId}`,
            removeOnComplete: true,
            removeOnFail: true,
        });
        redis_connect_1.bullmqQueueBreaker.onSuccess(permit.isProbe);
    }
    catch (err) {
        redis_connect_1.bullmqQueueBreaker.onFailure(err, permit.isProbe);
        console.warn(`[BullMQ Queue] Không thể thêm job remind_${inspectionId} do lỗi Redis:`, err?.code || err?.message || err);
    }
}
// Hàm hủy bộ đếm giờ khi QC đã tới kiểm hoặc Sản xuất tự hủy
async function cancelInspectionTimers(requestId) {
    const permit = redis_connect_1.bullmqQueueBreaker.beginRequest();
    if (!permit.allowed)
        return;
    try {
        const remindJob = await exports.inspectionQueue.getJob(`remind_${requestId}`);
        if (remindJob)
            await remindJob.remove();
        redis_connect_1.bullmqQueueBreaker.onSuccess(permit.isProbe);
    }
    catch (err) {
        redis_connect_1.bullmqQueueBreaker.onFailure(err, permit.isProbe);
        console.warn(`[BullMQ Queue] Không thể hủy job remind_${requestId} do lỗi Redis:`, err?.code || err?.message || err);
    }
}
async function closeInspectionQueue() {
    try {
        await exports.inspectionQueue.close();
    }
    catch (err) {
        console.warn("⚠️ [BullMQ Queue] Lỗi khi đóng inspectionQueue:", err);
    }
}
//# sourceMappingURL=inspection.queue.js.map