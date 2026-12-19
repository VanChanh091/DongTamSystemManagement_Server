"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.LocalCircuitBreaker = void 0;
class LocalCircuitBreaker {
    constructor(options) {
        this.state = "CLOSED";
        this.failureCount = 0;
        this.nextAttemptAt = 0;
        this.halfOpenInFlight = false;
        this.name = options.name;
        this.failureThreshold = options.failureThreshold ?? 3;
        this.cooldownMs = options.cooldownMs ?? 8000;
        this.cooldownJitterMs = options.cooldownJitterMs ?? 2000;
        this.shouldCountFailure = options.shouldCountFailure ?? (() => true);
    }
    getState() {
        if (this.state === "OPEN" && Date.now() >= this.nextAttemptAt) {
            return "HALF_OPEN";
        }
        return this.state;
    }
    /**
     * Xin quyền thực thi 1 request:
     * - CLOSED: luôn cho phép.
     * - OPEN: từ chối ngay (0ms) cho tới khi hết cooldown (+ jitter).
     * - HALF_OPEN: chỉ cho phép đúng 1 probe request tại một thời điểm.
     */
    beginRequest() {
        if (this.state === "CLOSED") {
            return { allowed: true, isProbe: false };
        }
        if (this.state === "OPEN") {
            if (Date.now() < this.nextAttemptAt) {
                return { allowed: false, isProbe: false };
            }
            this.state = "HALF_OPEN";
            this.halfOpenInFlight = true;
            return { allowed: true, isProbe: true };
        }
        // HALF_OPEN: đã có 1 probe đang chạy -> chặn các request đến cùng lúc
        if (this.halfOpenInFlight) {
            return { allowed: false, isProbe: false };
        }
        this.halfOpenInFlight = true;
        return { allowed: true, isProbe: true };
    }
    onSuccess(isProbe = false) {
        const wasNotClosed = this.state !== "CLOSED";
        this.failureCount = 0;
        this.nextAttemptAt = 0;
        this.halfOpenInFlight = false;
        this.state = "CLOSED";
        if (wasNotClosed || isProbe) {
            console.log(`✅ [CircuitBreaker:${this.name}] Phục hồi -> chuyển về CLOSED.`);
        }
    }
    onFailure(err, isProbe = false) {
        if (isProbe) {
            this.halfOpenInFlight = false;
        }
        if (!this.shouldCountFailure(err)) {
            return;
        }
        this.failureCount += 1;
        if (isProbe || this.state === "HALF_OPEN" || this.failureCount >= this.failureThreshold) {
            this.tripOpen(err);
        }
    }
    tripOpen(err) {
        const jitter = Math.floor(Math.random() * (this.cooldownJitterMs + 1));
        const waitMs = this.cooldownMs + jitter;
        const prevState = this.state;
        this.state = "OPEN";
        this.halfOpenInFlight = false;
        this.nextAttemptAt = Date.now() + waitMs;
        if (prevState !== "OPEN") {
            const reason = err?.code || err?.message || "unknown";
            console.warn(`⚡ [CircuitBreaker:${this.name}] Chuyển sang OPEN trong ${waitMs}ms (lỗi: ${reason}).`);
        }
    }
    reset() {
        this.state = "CLOSED";
        this.failureCount = 0;
        this.nextAttemptAt = 0;
        this.halfOpenInFlight = false;
    }
}
exports.LocalCircuitBreaker = LocalCircuitBreaker;
//# sourceMappingURL=circuitBreaker.js.map