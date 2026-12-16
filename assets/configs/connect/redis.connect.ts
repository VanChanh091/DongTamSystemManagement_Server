import * as RedisImport from "ioredis";
import type { Redis as RedisClient, RedisOptions } from "ioredis";
const Redis = (RedisImport as any).default || RedisImport;
import { dayjsUtc, VN_TZ } from "../dayjs/dayjs.config";
import { AppError } from "../../../utils/appError";

import dotenv from "dotenv";
dotenv.config();

const baseHostPort = {
  host: process.env.REDIS_HOST as string,
  port: Number(process.env.REDIS_PORT) || 6379,
  db: Number(process.env.REDIS_DB) || 0,
};

const defaultRetryStrategy = (times: number) => Math.min(times * 500, 10000);

// Config cho API Cache & OTP: FAIL-FAST, tuyệt đối không treo HTTP request
export const redisCacheConfig: RedisOptions = {
  ...baseHostPort,
  keepAlive: 5000, // Gửi TCP keepalive probe mỗi 5 giây
  connectTimeout: 5000, // Chờ kết nối tối đa 5s
  commandTimeout: 2000, // Ngắt lệnh sau 2s nếu socket bị treo/half-open
  maxRetriesPerRequest: 1,
  enableOfflineQueue: false, // Không xếp hàng lệnh khi Redis đang mất kết nối
  enableReadyCheck: true,
  retryStrategy: defaultRetryStrategy,
};

// Config cho Socket.IO Redis Adapter (pub/sub): giữ enableOfflineQueue: true
// vì @socket.io/redis-adapter gọi pubClient.publish() không await/catch
export const redisPubSubConfig: RedisOptions = {
  ...baseHostPort,
  keepAlive: 5000,
  connectTimeout: 10000,
  maxRetriesPerRequest: null,
  enableOfflineQueue: true,
  enableReadyCheck: true,
  retryStrategy: defaultRetryStrategy,
};

// Config cho BullMQ Queue (producer từ HTTP API): fail-fast nếu Redis mất kết nối
export const bullmqQueueConfig: RedisOptions = {
  ...baseHostPort,
  keepAlive: 5000,
  connectTimeout: 5000,
  commandTimeout: 2000,
  maxRetriesPerRequest: 1,
  enableOfflineQueue: false,
  enableReadyCheck: true,
  retryStrategy: defaultRetryStrategy,
};

// Config cho BullMQ Worker: chờ tự động kết nối lại
export const bullmqWorkerConfig: RedisOptions = {
  ...baseHostPort,
  keepAlive: 5000,
  connectTimeout: 10000,
  maxRetriesPerRequest: null, // BẮT BUỘC đối với BullMQ Worker
  enableOfflineQueue: true,
  enableReadyCheck: true,
  retryStrategy: defaultRetryStrategy,
};

// Giữ alias tương thích ngược cho BullMQ Worker
export const redisConfig = bullmqWorkerConfig;

const redisCache: RedisClient = new Redis(redisCacheConfig);

const pubClient: RedisClient = new Redis(redisPubSubConfig);
const subClient: RedisClient = pubClient.duplicate();

// Gộp log của cả 3 client vào 1 dòng duy nhất
const connectedClients = new Set<string>();
let isRedisDown = false;
let lastSafeWarnAt = 0;

const getTimestamp = () => dayjsUtc.tz(new Date(), VN_TZ).format("YYYY-MM-DD HH:mm:ss");

function handleClientReady(name: string) {
  connectedClients.add(name);
  // Khi cả 3 client đều đã sẵn sàng thì mới log 1 dòng duy nhất
  if (connectedClients.size === 3) {
    if (isRedisDown) {
      console.log(`✅ Redis đã kết nối lại thành công! (Cache, Pub, Sub) [${getTimestamp()}]`);
      isRedisDown = false;
    } else {
      console.log(`✅ Redis connected! (Cache, Pub, Sub) [${getTimestamp()}]`);
    }
  }
}

function handleClientError(name: string, err: any) {
  connectedClients.delete(name);
  if (!isRedisDown) {
    isRedisDown = true;
    console.warn(
      `[${getTimestamp()}] ⚠️ Mất kết nối tới Redis (${err?.address || process.env.REDIS_HOST}:${err?.port || 6379} - ${err?.code || err?.message}). Đang tự động kết nối lại ngầm...`,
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
  if (now - lastSafeWarnAt > 15000) {
    lastSafeWarnAt = now;
    console.warn(
      `[${getTimestamp()}] ⚠️ [SafeRedis] Bỏ qua lệnh ${op} do Redis chưa sẵn sàng (${err?.code || err?.message || redisCache.status}). App fallback về DB.`,
    );
  }
}

/**
 * Wrapper an toàn cho tầng Cache:
 * - Nếu Redis chưa sẵn sàng hoặc lỗi/timeout -> trả về null/false/0 để service tự fallback sang DB.
 */
export const safeRedis = {
  async get(key: string): Promise<string | null> {
    if (!isRedisCacheReady()) return null;
    try {
      return await redisCache.get(key);
    } catch (err) {
      logSafeRedisWarning(`GET ${key}`, err);
      return null;
    }
  },

  async set(key: string, value: string | number, ...args: any[]): Promise<boolean> {
    if (!isRedisCacheReady()) return false;
    try {
      await redisCache.set(key, value, ...args);
      return true;
    } catch (err) {
      logSafeRedisWarning(`SET ${key}`, err);
      return false;
    }
  },

  async del(...keys: string[]): Promise<number> {
    if (!keys.length || !isRedisCacheReady()) return 0;
    try {
      return await redisCache.del(...keys);
    } catch (err) {
      logSafeRedisWarning(`DEL ${keys[0]}`, err);
      return 0;
    }
  },

  async ttl(key: string): Promise<number> {
    if (!isRedisCacheReady()) return 0;
    try {
      const remaining = await redisCache.ttl(key);
      return remaining > 0 ? remaining : 0;
    } catch (err) {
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
  try {
    return await fn();
  } catch (err: any) {
    if (err instanceof AppError) throw err;
    throw AppError.ServiceUnavailable(
      "Hệ thống xác thực OTP đang tạm gián đoạn do mất kết nối máy chủ bộ nhớ đệm, vui lòng thử lại sau ít giây.",
      "REDIS_UNAVAILABLE",
      err,
    );
  }
}

export { pubClient, subClient };
export default redisCache;
