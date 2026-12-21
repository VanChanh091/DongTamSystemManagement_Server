import * as RedisImport from "ioredis";
import type { Redis as RedisClient, RedisOptions } from "ioredis";
const Redis = (RedisImport as any).default || RedisImport;
import { dayjsUtc, VN_TZ } from "../dayjs/dayjs.config";
import { AppError } from "../../../utils/appError";
import { LocalCircuitBreaker } from "../../../utils/helper/resilience/circuitBreaker";

import dotenv from "dotenv";
dotenv.config();

const baseHostPort = {
  host: process.env.REDIS_HOST as string,
  port: Number(process.env.REDIS_PORT) || 6379,
  db: Number(process.env.REDIS_DB) || 0,
};

// Exponential backoff + random jitter (0-300ms) để 4 PM2 workers không reconnect cùng 1 thời điểm
const defaultRetryStrategy = (times: number) => {
  const baseDelay = Math.min(200 * Math.pow(2, Math.min(times - 1, 6)), 10000);
  const jitter = Math.floor(Math.random() * 300);
  return baseDelay + jitter;
};

const commonSocketOptions: Partial<RedisOptions> = {
  keepAlive: 5000, // TCP keepalive probe mỗi 5 giây
  connectTimeout: 1000, // Fail nhanh khi LAN không phản hồi lúc connect
  noDelay: true, // Tắt Nagle algorithm để giảm độ trễ gói nhỏ qua LAN
  enableReadyCheck: true,
  retryStrategy: defaultRetryStrategy,
};

// Config cho API Cache & OTP: FAIL-FAST, tuyệt đối không treo HTTP request
export const redisCacheConfig: RedisOptions = {
  ...baseHostPort,
  ...commonSocketOptions,
  commandTimeout: 500, // Ngắt lệnh sau 500ms nếu socket bị treo/half-open
  maxRetriesPerRequest: 1,
  enableOfflineQueue: false, // Không xếp hàng lệnh khi Redis đang mất kết nối
};

// Config cho Socket.IO Redis Adapter (pub/sub): giữ enableOfflineQueue: true
// vì @socket.io/redis-adapter gọi pubClient.publish() không await/catch
export const redisPubSubConfig: RedisOptions = {
  ...baseHostPort,
  ...commonSocketOptions,
  connectTimeout: 3000,
  maxRetriesPerRequest: null,
  enableOfflineQueue: true,
};

// Config cho BullMQ Queue (producer từ HTTP API): fail-fast nếu Redis mất kết nối
export const bullmqQueueConfig: RedisOptions = {
  ...baseHostPort,
  ...commonSocketOptions,
  commandTimeout: 1500,
  maxRetriesPerRequest: 1,
  enableOfflineQueue: false,
};

// Config cho BullMQ Worker: chờ tự động kết nối lại
export const bullmqWorkerConfig: RedisOptions = {
  ...baseHostPort,
  ...commonSocketOptions,
  connectTimeout: 3000,
  maxRetriesPerRequest: null, // BẮT BUỘC đối với BullMQ Worker
  enableOfflineQueue: true,
};

// Giữ alias tương thích ngược cho BullMQ Worker
export const redisConfig = bullmqWorkerConfig;

const redisCache: RedisClient = new Redis(redisCacheConfig);

const pubClient: RedisClient = new Redis(redisPubSubConfig);
const subClient: RedisClient = pubClient.duplicate();

// Local In-process Circuit Breaker cho Redis Cache (mỗi PM2 worker tự quản lý trong RAM)
export const redisCacheBreaker = new LocalCircuitBreaker({
  name: "RedisCache",
  failureThreshold: 3,
  cooldownMs: 8000,
  cooldownJitterMs: 2000,
  shouldCountFailure: (err: any) => {
    // Không tính lỗi do client tự hủy request
    return err?.name !== "ClientDisconnectedError" && err?.name !== "AbortError";
  },
});

// Local In-process Circuit Breaker riêng cho BullMQ Producer (meiliSyncQueue & inspectionQueue)
export const bullmqQueueBreaker = new LocalCircuitBreaker({
  name: "BullMQQueue",
  failureThreshold: 3,
  cooldownMs: 8000,
  cooldownJitterMs: 2000,
  shouldCountFailure: (err: any) => {
    return err?.name !== "ClientDisconnectedError" && err?.name !== "AbortError";
  },
});

// Gộp log của cả 3 client vào 1 dòng duy nhất
const connectedClients = new Set<string>();
let isRedisDown = false;
let lastSafeWarnAt = 0;
const lastErrorLogAt: Record<string, number> = {};

const getTimestamp = () => dayjsUtc.tz(new Date(), VN_TZ).format("YYYY-MM-DD HH:mm:ss");

function handleClientReady(name: string) {
  connectedClients.add(name);
  if (name === "Cache") {
    redisCacheBreaker.reset();
  }
  // Khi cả 3 client đều đã sẵn sàng thì mới log 1 dòng duy nhất
  if (connectedClients.size === 3) {
    if (isRedisDown) {
      console.log(`✅ Redis đã kết nối lại thành công! (Cache, Pub, Sub)`);
      isRedisDown = false;
    } else {
      console.log(`✅ Redis connected! (Cache, Pub, Sub)`);
    }
  }
}

function handleClientError(name: string, err: any) {
  connectedClients.delete(name);
  if (name === "Cache") {
    redisCacheBreaker.onFailure(err);
  }
  const now = Date.now();
  const canLog = !lastErrorLogAt[name] || now - lastErrorLogAt[name] >= 5000;
  if (!isRedisDown || canLog) {
    isRedisDown = true;
    lastErrorLogAt[name] = now;
    console.warn(
      `[${getTimestamp()}] ⚠️ Mất kết nối tới Redis (${name} - ${err?.address || process.env.REDIS_HOST}:${err?.port || 6379} - ${err?.code || err?.message}). Đang tự động kết nối lại ngầm...`,
    );
  }
}

function handleClientClose(name: string) {
  connectedClients.delete(name);
}

redisCache.on("ready", () => handleClientReady("Cache"));
pubClient.on("ready", () => handleClientReady("Pub"));
subClient.on("ready", () => handleClientReady("Sub"));

redisCache.on("error", (err: any) => handleClientError("Cache", err));
pubClient.on("error", (err: any) => handleClientError("Pub", err));
subClient.on("error", (err: any) => handleClientError("Sub", err));

redisCache.on("close", () => handleClientClose("Cache"));
pubClient.on("close", () => handleClientClose("Pub"));
subClient.on("close", () => handleClientClose("Sub"));

export const isRedisCacheReady = () => redisCache.status === "ready";

function logSafeRedisWarning(op: string, err: any) {
  const now = Date.now();
  if (now - lastSafeWarnAt >= 5000) {
    lastSafeWarnAt = now;
    console.warn(
      `[${getTimestamp()}] ⚠️ [SafeRedis] Bỏ qua lệnh ${op} do Redis chưa sẵn sàng (${err?.code || err?.message || redisCache.status}). App fallback về DB.`,
    );
  }
}

/**
 * Wrapper an toàn cho tầng Cache:
 * - Nếu Redis chưa sẵn sàng hoặc Circuit Breaker OPEN -> trả về null/false/0 trong 0ms để service fallback DB.
 * - safeRedis.set thực hiện fire-and-forget để không làm chậm HTTP response khi LAN chập chờn.
 */
export const safeRedis = {
  async get(key: string): Promise<string | null> {
    if (!isRedisCacheReady()) return null;
    const permit = redisCacheBreaker.beginRequest();
    if (!permit.allowed) return null;
    try {
      const val = await redisCache.get(key);
      redisCacheBreaker.onSuccess(permit.isProbe);
      return val;
    } catch (err) {
      redisCacheBreaker.onFailure(err, permit.isProbe);
      logSafeRedisWarning(`GET ${key}`, err);
      return null;
    }
  },

  async set(key: string, value: string | number, ...args: any[]): Promise<boolean> {
    if (!isRedisCacheReady()) return false;
    const permit = redisCacheBreaker.beginRequest();
    if (!permit.allowed) return false;

    redisCache
      .set(key, value, ...args)
      .then(() => {
        redisCacheBreaker.onSuccess(permit.isProbe);
      })
      .catch((err: unknown) => {
        redisCacheBreaker.onFailure(err, permit.isProbe);
        logSafeRedisWarning(`SET ${key}`, err);
      });
    return true;
  },

  async del(...keys: string[]): Promise<number> {
    if (!keys.length || !isRedisCacheReady()) return 0;
    const permit = redisCacheBreaker.beginRequest();
    if (!permit.allowed) return 0;
    try {
      const deleted = await redisCache.del(...keys);
      redisCacheBreaker.onSuccess(permit.isProbe);
      return deleted;
    } catch (err) {
      redisCacheBreaker.onFailure(err, permit.isProbe);
      logSafeRedisWarning(`DEL ${keys[0]}`, err);
      return 0;
    }
  },

  async ttl(key: string): Promise<number> {
    if (!isRedisCacheReady()) return 0;
    const permit = redisCacheBreaker.beginRequest();
    if (!permit.allowed) return 0;
    try {
      const remaining = await redisCache.ttl(key);
      redisCacheBreaker.onSuccess(permit.isProbe);
      return remaining > 0 ? remaining : 0;
    } catch (err) {
      redisCacheBreaker.onFailure(err, permit.isProbe);
      logSafeRedisWarning(`TTL ${key}`, err);
      return 0;
    }
  },
};

/**
 * Wrapper cho các thao tác OTP bắt buộc cần Redis:
 * - Fail-fast với HTTP 503 ServiceUnavailable thay vì treo hoặc văng lỗi thô ioredis (500).
 */
export async function execRedisOtp<T>(fn: () => Promise<T>): Promise<T> {
  if (!isRedisCacheReady()) {
    throw AppError.ServiceUnavailable(
      "Hệ thống xác thực OTP đang tạm gián đoạn do mất kết nối máy chủ bộ nhớ đệm, vui lòng thử lại sau ít giây.",
    );
  }
  const permit = redisCacheBreaker.beginRequest();
  if (!permit.allowed) {
    throw AppError.ServiceUnavailable(
      "Hệ thống xác thực OTP đang tạm gián đoạn do mất kết nối máy chủ bộ nhớ đệm, vui lòng thử lại sau ít giây.",
      "REDIS_UNAVAILABLE",
    );
  }
  try {
    const result = await fn();
    redisCacheBreaker.onSuccess(permit.isProbe);
    return result;
  } catch (err: any) {
    if (err instanceof AppError) {
      redisCacheBreaker.onSuccess(permit.isProbe);
      throw err;
    }
    redisCacheBreaker.onFailure(err, permit.isProbe);
    throw AppError.ServiceUnavailable(
      "Hệ thống xác thực OTP đang tạm gián đoạn do mất kết nối máy chủ bộ nhớ đệm, vui lòng thử lại sau ít giây.",
      "REDIS_UNAVAILABLE",
      err,
    );
  }
}

export async function closeRedisConnections(): Promise<void> {
  const closeClient = async (client: RedisClient) => {
    let timer: NodeJS.Timeout | undefined;
    try {
      if (client.status === "end") return;
      await Promise.race([
        client.quit(),
        new Promise<void>((resolve) => {
          timer = setTimeout(() => {
            client.disconnect();
            resolve();
          }, 1500);
          timer.unref();
        }),
      ]);
    } catch {
      client.disconnect();
    } finally {
      if (timer) clearTimeout(timer);
    }
  };

  await Promise.allSettled([
    closeClient(redisCache),
    closeClient(pubClient),
    closeClient(subClient),
  ]);
}

export { pubClient, subClient };
export default redisCache;
