"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.subClient = exports.pubClient = exports.safeRedis = exports.isRedisCacheReady = exports.bullmqQueueBreaker = exports.redisCacheBreaker = exports.redisConfig = exports.bullmqWorkerConfig = exports.bullmqQueueConfig = exports.redisPubSubConfig = exports.redisCacheConfig = void 0;
exports.execRedisOtp = execRedisOtp;
exports.closeRedisConnections = closeRedisConnections;
const RedisImport = __importStar(require("ioredis"));
const Redis = RedisImport.default || RedisImport;
const dayjs_config_1 = require("../dayjs/dayjs.config");
const appError_1 = require("../../../utils/appError");
const circuitBreaker_1 = require("../../../utils/helper/resilience/circuitBreaker");
const dotenv_1 = __importDefault(require("dotenv"));
dotenv_1.default.config();
const baseHostPort = {
    host: process.env.REDIS_HOST,
    port: Number(process.env.REDIS_PORT) || 6379,
    db: Number(process.env.REDIS_DB) || 0,
};
// Exponential backoff + random jitter (0-300ms) để 4 PM2 workers không reconnect cùng 1 thời điểm
const defaultRetryStrategy = (times) => {
    const baseDelay = Math.min(200 * Math.pow(2, Math.min(times - 1, 6)), 10000);
    const jitter = Math.floor(Math.random() * 300);
    return baseDelay + jitter;
};
const commonSocketOptions = {
    keepAlive: 5000, // TCP keepalive probe mỗi 5 giây
    connectTimeout: 1000, // Fail nhanh khi LAN không phản hồi lúc connect
    noDelay: true, // Tắt Nagle algorithm để giảm độ trễ gói nhỏ qua LAN
    enableReadyCheck: true,
    retryStrategy: defaultRetryStrategy,
};
// Config cho API Cache & OTP: FAIL-FAST, tuyệt đối không treo HTTP request
exports.redisCacheConfig = {
    ...baseHostPort,
    ...commonSocketOptions,
    commandTimeout: 500, // Ngắt lệnh sau 500ms nếu socket bị treo/half-open
    maxRetriesPerRequest: 1,
    enableOfflineQueue: false, // Không xếp hàng lệnh khi Redis đang mất kết nối
};
// Config cho Socket.IO Redis Adapter (pub/sub): giữ enableOfflineQueue: true
// vì @socket.io/redis-adapter gọi pubClient.publish() không await/catch
exports.redisPubSubConfig = {
    ...baseHostPort,
    ...commonSocketOptions,
    connectTimeout: 3000,
    maxRetriesPerRequest: null,
    enableOfflineQueue: true,
};
// Config cho BullMQ Queue (producer từ HTTP API): fail-fast nếu Redis mất kết nối
exports.bullmqQueueConfig = {
    ...baseHostPort,
    ...commonSocketOptions,
    commandTimeout: 1500,
    maxRetriesPerRequest: 1,
    enableOfflineQueue: false,
};
// Config cho BullMQ Worker: chờ tự động kết nối lại
exports.bullmqWorkerConfig = {
    ...baseHostPort,
    ...commonSocketOptions,
    connectTimeout: 3000,
    maxRetriesPerRequest: null, // BẮT BUỘC đối với BullMQ Worker
    enableOfflineQueue: true,
};
// Giữ alias tương thích ngược cho BullMQ Worker
exports.redisConfig = exports.bullmqWorkerConfig;
const redisCache = new Redis(exports.redisCacheConfig);
const pubClient = new Redis(exports.redisPubSubConfig);
exports.pubClient = pubClient;
const subClient = pubClient.duplicate();
exports.subClient = subClient;
// Local In-process Circuit Breaker cho Redis Cache (mỗi PM2 worker tự quản lý trong RAM)
exports.redisCacheBreaker = new circuitBreaker_1.LocalCircuitBreaker({
    name: "RedisCache",
    failureThreshold: 3,
    cooldownMs: 8000,
    cooldownJitterMs: 2000,
    shouldCountFailure: (err) => {
        // Không tính lỗi do client tự hủy request
        return err?.name !== "ClientDisconnectedError" && err?.name !== "AbortError";
    },
});
// Local In-process Circuit Breaker riêng cho BullMQ Producer (meiliSyncQueue & inspectionQueue)
exports.bullmqQueueBreaker = new circuitBreaker_1.LocalCircuitBreaker({
    name: "BullMQQueue",
    failureThreshold: 3,
    cooldownMs: 8000,
    cooldownJitterMs: 2000,
    shouldCountFailure: (err) => {
        return err?.name !== "ClientDisconnectedError" && err?.name !== "AbortError";
    },
});
// Gộp log của cả 3 client vào 1 dòng duy nhất
const connectedClients = new Set();
let isRedisDown = false;
let lastSafeWarnAt = 0;
const lastErrorLogAt = {};
const getTimestamp = () => dayjs_config_1.dayjsUtc.tz(new Date(), dayjs_config_1.VN_TZ).format("YYYY-MM-DD HH:mm:ss");
function handleClientReady(name) {
    connectedClients.add(name);
    if (name === "Cache") {
        exports.redisCacheBreaker.reset();
    }
    // Khi cả 3 client đều đã sẵn sàng thì mới log 1 dòng duy nhất
    if (connectedClients.size === 3) {
        if (isRedisDown) {
            console.log(`✅ Redis đã kết nối lại thành công! (Cache, Pub, Sub)`);
            isRedisDown = false;
        }
        else {
            console.log(`✅ Redis connected! (Cache, Pub, Sub)`);
        }
    }
}
function handleClientError(name, err) {
    connectedClients.delete(name);
    if (name === "Cache") {
        exports.redisCacheBreaker.onFailure(err);
    }
    const now = Date.now();
    const canLog = !lastErrorLogAt[name] || now - lastErrorLogAt[name] >= 5000;
    if (!isRedisDown || canLog) {
        isRedisDown = true;
        lastErrorLogAt[name] = now;
        console.warn(`[${getTimestamp()}] ⚠️ Mất kết nối tới Redis (${name} - ${err?.address || process.env.REDIS_HOST}:${err?.port || 6379} - ${err?.code || err?.message}). Đang tự động kết nối lại ngầm...`);
    }
}
function handleClientClose(name) {
    connectedClients.delete(name);
}
redisCache.on("ready", () => handleClientReady("Cache"));
pubClient.on("ready", () => handleClientReady("Pub"));
subClient.on("ready", () => handleClientReady("Sub"));
redisCache.on("error", (err) => handleClientError("Cache", err));
pubClient.on("error", (err) => handleClientError("Pub", err));
subClient.on("error", (err) => handleClientError("Sub", err));
redisCache.on("close", () => handleClientClose("Cache"));
pubClient.on("close", () => handleClientClose("Pub"));
subClient.on("close", () => handleClientClose("Sub"));
const isRedisCacheReady = () => redisCache.status === "ready";
exports.isRedisCacheReady = isRedisCacheReady;
function logSafeRedisWarning(op, err) {
    const now = Date.now();
    if (now - lastSafeWarnAt >= 5000) {
        lastSafeWarnAt = now;
        console.warn(`[${getTimestamp()}] ⚠️ [SafeRedis] Bỏ qua lệnh ${op} do Redis chưa sẵn sàng (${err?.code || err?.message || redisCache.status}). App fallback về DB.`);
    }
}
/**
 * Wrapper an toàn cho tầng Cache:
 * - Nếu Redis chưa sẵn sàng hoặc Circuit Breaker OPEN -> trả về null/false/0 trong 0ms để service fallback DB.
 * - safeRedis.set thực hiện fire-and-forget để không làm chậm HTTP response khi LAN chập chờn.
 */
exports.safeRedis = {
    async get(key) {
        if (!(0, exports.isRedisCacheReady)())
            return null;
        const permit = exports.redisCacheBreaker.beginRequest();
        if (!permit.allowed)
            return null;
        try {
            const val = await redisCache.get(key);
            exports.redisCacheBreaker.onSuccess(permit.isProbe);
            return val;
        }
        catch (err) {
            exports.redisCacheBreaker.onFailure(err, permit.isProbe);
            logSafeRedisWarning(`GET ${key}`, err);
            return null;
        }
    },
    async set(key, value, ...args) {
        if (!(0, exports.isRedisCacheReady)())
            return false;
        const permit = exports.redisCacheBreaker.beginRequest();
        if (!permit.allowed)
            return false;
        redisCache
            .set(key, value, ...args)
            .then(() => {
            exports.redisCacheBreaker.onSuccess(permit.isProbe);
        })
            .catch((err) => {
            exports.redisCacheBreaker.onFailure(err, permit.isProbe);
            logSafeRedisWarning(`SET ${key}`, err);
        });
        return true;
    },
    async del(...keys) {
        if (!keys.length || !(0, exports.isRedisCacheReady)())
            return 0;
        const permit = exports.redisCacheBreaker.beginRequest();
        if (!permit.allowed)
            return 0;
        try {
            const deleted = await redisCache.del(...keys);
            exports.redisCacheBreaker.onSuccess(permit.isProbe);
            return deleted;
        }
        catch (err) {
            exports.redisCacheBreaker.onFailure(err, permit.isProbe);
            logSafeRedisWarning(`DEL ${keys[0]}`, err);
            return 0;
        }
    },
    async ttl(key) {
        if (!(0, exports.isRedisCacheReady)())
            return 0;
        const permit = exports.redisCacheBreaker.beginRequest();
        if (!permit.allowed)
            return 0;
        try {
            const remaining = await redisCache.ttl(key);
            exports.redisCacheBreaker.onSuccess(permit.isProbe);
            return remaining > 0 ? remaining : 0;
        }
        catch (err) {
            exports.redisCacheBreaker.onFailure(err, permit.isProbe);
            logSafeRedisWarning(`TTL ${key}`, err);
            return 0;
        }
    },
};
/**
 * Wrapper cho các thao tác OTP bắt buộc cần Redis:
 * - Fail-fast với HTTP 503 ServiceUnavailable thay vì treo hoặc văng lỗi thô ioredis (500).
 */
async function execRedisOtp(fn) {
    if (!(0, exports.isRedisCacheReady)()) {
        throw appError_1.AppError.ServiceUnavailable("Hệ thống xác thực OTP đang tạm gián đoạn do mất kết nối máy chủ bộ nhớ đệm, vui lòng thử lại sau ít giây.");
    }
    const permit = exports.redisCacheBreaker.beginRequest();
    if (!permit.allowed) {
        throw appError_1.AppError.ServiceUnavailable("Hệ thống xác thực OTP đang tạm gián đoạn do mất kết nối máy chủ bộ nhớ đệm, vui lòng thử lại sau ít giây.", "REDIS_UNAVAILABLE");
    }
    try {
        const result = await fn();
        exports.redisCacheBreaker.onSuccess(permit.isProbe);
        return result;
    }
    catch (err) {
        if (err instanceof appError_1.AppError) {
            exports.redisCacheBreaker.onSuccess(permit.isProbe);
            throw err;
        }
        exports.redisCacheBreaker.onFailure(err, permit.isProbe);
        throw appError_1.AppError.ServiceUnavailable("Hệ thống xác thực OTP đang tạm gián đoạn do mất kết nối máy chủ bộ nhớ đệm, vui lòng thử lại sau ít giây.", "REDIS_UNAVAILABLE", err);
    }
}
async function closeRedisConnections() {
    const closeClient = async (client) => {
        let timer;
        try {
            if (client.status === "end")
                return;
            await Promise.race([
                client.quit(),
                new Promise((resolve) => {
                    timer = setTimeout(() => {
                        client.disconnect();
                        resolve();
                    }, 1500);
                    timer.unref();
                }),
            ]);
        }
        catch {
            client.disconnect();
        }
        finally {
            if (timer)
                clearTimeout(timer);
        }
    };
    await Promise.allSettled([
        closeClient(redisCache),
        closeClient(pubClient),
        closeClient(subClient),
    ]);
}
exports.default = redisCache;
//# sourceMappingURL=redis.connect.js.map