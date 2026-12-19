"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.processOutboxBatch = processOutboxBatch;
exports.startOutboxRelay = startOutboxRelay;
exports.stopOutboxRelay = stopOutboxRelay;
const sequelize_1 = require("sequelize");
const outboxEvent_1 = require("../../models/system/outboxEvent");
const transactionHelper_1 = require("./transactionHelper");
const redis_connect_1 = require("../../assets/configs/connect/redis.connect");
const meiliSync_queue_1 = require("../../assets/configs/queue/meiliSync.queue");
const isPrimaryRelayInstance = process.env.NODE_APP_INSTANCE === undefined || process.env.NODE_APP_INSTANCE === "0";
const POLL_INTERVAL_MS = 3000;
const CLEANUP_INTERVAL_MS = 6 * 60 * 60 * 1000; // 6 giờ dọn 1 lần
const BATCH_SIZE = 20;
const LEASE_MS = 30_000; // Thuê bản ghi tối đa 30s
const MAX_RETRIES = 10;
let pollTimer = null;
let cleanupTimer = null;
let isRunningCycle = false;
/**
 * Đẩy 1 vòng Outbox:
 * - Pha 1: Claim batch trong transaction cực ngắn (LOCK.UPDATE + skipLocked)
 * - Pha 2: Dispatch sang BullMQ ngoài transaction
 */
async function processOutboxBatch() {
    // Nếu Redis đang mất kết nối hoặc Circuit OPEN -> bỏ qua, đợi chu kỳ sau
    if (!(0, redis_connect_1.isRedisCacheReady)() || redis_connect_1.redisCacheBreaker.getState() === "OPEN") {
        return 0;
    }
    const now = new Date();
    const leaseUntil = new Date(now.getTime() + LEASE_MS);
    // Pha 1: Claim batch trong transaction ngắn
    const claimedEvents = await (0, transactionHelper_1.runInTransaction)(async (transaction) => {
        const rows = await outboxEvent_1.OutboxEvent.findAll({
            where: {
                [sequelize_1.Op.or]: [
                    {
                        status: "PENDING",
                        nextRetryAt: { [sequelize_1.Op.lte]: now },
                    },
                    {
                        // Thu hồi bản ghi bị kẹt PROCESSING nếu server bị restart giữa chừng
                        status: "PROCESSING",
                        lockedUntil: { [sequelize_1.Op.lte]: now },
                    },
                ],
            },
            order: [["eventId", "ASC"]],
            limit: BATCH_SIZE,
            lock: transaction.LOCK.UPDATE,
            skipLocked: true,
            transaction,
        });
        if (rows.length === 0)
            return [];
        const eventIds = rows.map((r) => r.eventId);
        await outboxEvent_1.OutboxEvent.update({ status: "PROCESSING", lockedUntil: leaseUntil }, { where: { eventId: { [sequelize_1.Op.in]: eventIds } }, transaction });
        return rows;
    });
    if (claimedEvents.length === 0)
        return 0;
    let dispatchedCount = 0;
    // Pha 2: Dispatch BullMQ NGOÀI transaction MySQL
    for (let i = 0; i < claimedEvents.length; i++) {
        const event = claimedEvents[i];
        // Nếu Redis/Circuit Breaker mở giữa chừng -> dừng vòng lặp, trả các bản ghi còn lại về PENDING
        if (!(0, redis_connect_1.isRedisCacheReady)() || redis_connect_1.redisCacheBreaker.getState() === "OPEN") {
            const remainingIds = claimedEvents.slice(i).map((e) => e.eventId);
            await outboxEvent_1.OutboxEvent.update({ status: "PENDING", lockedUntil: null }, { where: { eventId: { [sequelize_1.Op.in]: remainingIds } } });
            break;
        }
        try {
            const jobId = `outbox-${event.eventId}`;
            let ok = false;
            if (event.eventType === "MEILI_SYNC") {
                ok = await (0, meiliSync_queue_1.addMeiliSyncJob)(event.payload, jobId);
            }
            if (ok) {
                await outboxEvent_1.OutboxEvent.update({ status: "DISPATCHED", lockedUntil: null, lastError: null }, { where: { eventId: event.eventId } });
                dispatchedCount += 1;
            }
            else {
                // Redis vừa rớt ngay lúc gọi addMeiliSyncJob -> trả phần còn lại về PENDING
                const remainingIds = claimedEvents.slice(i).map((e) => e.eventId);
                await outboxEvent_1.OutboxEvent.update({ status: "PENDING", lockedUntil: null }, { where: { eventId: { [sequelize_1.Op.in]: remainingIds } } });
                break;
            }
        }
        catch (err) {
            const nextRetryCount = (event.retryCount || 0) + 1;
            const isExhausted = nextRetryCount >= MAX_RETRIES;
            const backoffMs = Math.min(2000 * Math.pow(2, Math.min(nextRetryCount - 1, 5)), 60_000);
            await outboxEvent_1.OutboxEvent.update({
                status: isExhausted ? "FAILED" : "PENDING",
                retryCount: nextRetryCount,
                nextRetryAt: new Date(Date.now() + backoffMs),
                lockedUntil: null,
                lastError: err?.message || String(err),
            }, { where: { eventId: event.eventId } });
        }
    }
    return dispatchedCount;
}
async function cleanupOldDispatchedEvents() {
    try {
        const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
        await outboxEvent_1.OutboxEvent.destroy({
            where: {
                status: "DISPATCHED",
                updatedAt: { [sequelize_1.Op.lte]: sevenDaysAgo },
            },
        });
    }
    catch (err) {
        console.warn("⚠️ [OutboxRelay] Lỗi dọn dẹp outbox_events cũ:", err?.message || err);
    }
}
function startOutboxRelay() {
    if (!isPrimaryRelayInstance || pollTimer)
        return;
    pollTimer = setInterval(async () => {
        if (isRunningCycle)
            return;
        isRunningCycle = true;
        try {
            await processOutboxBatch();
        }
        catch (err) {
            console.warn("⚠️ [OutboxRelay] Lỗi khi xử lý batch:", err?.message || err);
        }
        finally {
            isRunningCycle = false;
        }
    }, POLL_INTERVAL_MS);
    pollTimer.unref();
    cleanupTimer = setInterval(() => {
        void cleanupOldDispatchedEvents();
    }, CLEANUP_INTERVAL_MS);
    cleanupTimer.unref();
}
function stopOutboxRelay() {
    if (pollTimer) {
        clearInterval(pollTimer);
        pollTimer = null;
    }
    if (cleanupTimer) {
        clearInterval(cleanupTimer);
        cleanupTimer = null;
    }
}
//# sourceMappingURL=outboxRelay.js.map