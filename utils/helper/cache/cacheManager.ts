import dotenv from "dotenv";
dotenv.config();

import { CacheKey } from "./cacheKey";
import { checkLastChange } from "./checkLastChangeHelper";
import redisCache, {
  isRedisCacheReady,
  redisCacheBreaker,
  safeRedis,
} from "../../../assets/configs/connect/redis.connect";

const devEnvironment = process.env.NODE_ENV !== "production";

//map cache để xóa cache theo module
const CACHE_CONFIG = {
  customer: ["customers:"],
  product: ["products:"],
  employee: ["employees:"],

  //order
  orderPendingReject: (role: string) => [`orders:${role}:ownOnly:`],
  orderAcceptted: (role: string) => ({ prefixes: [`orders:${role}:accept:`] }),
  paperCodes: ["orders:paperCodes"],

  //planning
  orderAccept: ["orders:status:accept"],
  planningPaper: ["planningPaper:machine:", "planningPaper:search:"],
  planningBox: ["planningBox:machine:", "planningBox:search:"],
  planningStop: ["planningPaper:stop:"],
  paperRequirement: ["paperRequirement:machine:"],

  //manufacture
  manufacturePaper: ["manufacturePaper:machine:"],
  manufactureBox: ["manufactureBox:machine:"],

  // report
  reportPaper: ["reportPaper:"],
  reportBox: ["reportBox:"],
  reportScrap: ["reportScrap:"],

  //synthetic
  syntheticPlanning: ["syntheticPlanning:"],
  syntheticOrder: ["syntheticOrder:"],

  //waiting check
  checkPaper: ["waitingCheck:Paper:all"],
  checkBox: ["waitingCheck:Box:all"],

  //warehouse
  inbound: ["inboundHistory:"],
  outbound: ["outboundHistory:"],

  //inventory
  inventory_gt: ["inventory:gt:"],
  inventory_lt: ["inventory:lt:"],
  inventory_wip: ["inventory:wip:"],

  //delivery
  estimate: ["estimate:"],
  schedule: ["schedule:"],

  //qcInspection
  inspectionPaper: ["inspection:paper:"],
  inspectionBox: ["inspection:box:"],

  //debt
  debtDeduction: ["debt:deduction:"],
};

export const CacheManager = {
  //Xóa cache theo prefix (non-blocking bằng SCAN + UNLINK, bỏ qua nếu Redis đang down hoặc Circuit OPEN)
  async clearByPrefix(prefix: string) {
    if (!isRedisCacheReady()) return;
    const permit = redisCacheBreaker.beginRequest();
    if (!permit.allowed) return;

    try {
      let totalCleared = 0;
      await new Promise<void>((resolve, reject) => {
        const stream = redisCache.scanStream({ match: `${prefix}*`, count: 200 });
        const pending: Promise<any>[] = [];

        stream.on("data", (keys: string[]) => {
          if (keys.length > 0) {
            totalCleared += keys.length;
            pending.push(redisCache.unlink(...keys).catch(() => {}));
          }
        });
        stream.on("end", async () => {
          await Promise.all(pending);
          resolve();
        });
        stream.on("error", reject);
      });
      redisCacheBreaker.onSuccess(permit.isProbe);

      if (totalCleared > 0 && devEnvironment) {
        console.log(`🧹 Cleared ${totalCleared} keys for prefix: ${prefix}`);
      }
    } catch (err: any) {
      redisCacheBreaker.onFailure(err, permit.isProbe);
      console.warn(
        `⚠️ [CacheManager] Bỏ qua clearByPrefix(${prefix}) do lỗi Redis:`,
        err?.code || err?.message || err,
      );
    }
  },

  /**
   * @param module Tên module cần xóa (key trong CACHE_CONFIG)
   * @param args Tham số phụ (ví dụ: role)
   */
  async clear(module: keyof typeof CACHE_CONFIG, ...args: any[]) {
    const config = CACHE_CONFIG[module];
    if (!config) return;

    let prefixes: string[] = [];
    let extraKeys: string[] = [];

    // Xử lý nếu config là function (dành cho module có tham số như role)
    const resolveConfig = typeof config === "function" ? (config as any)(...args) : config;

    if (Array.isArray(resolveConfig)) {
      prefixes = resolveConfig;
    } else {
      prefixes = resolveConfig.prefixes || [];
      extraKeys = resolveConfig.extraKeys || [];
    }

    // Thực hiện xóa theo prefix
    await Promise.all(prefixes.map((p) => this.clearByPrefix(p)));

    // Thực hiện xóa các key cụ thể (nếu có)
    if (extraKeys.length > 0) {
      await safeRedis.del(...extraKeys);
    }
  },

  /** Check lastChange cho 1 module */
  async check(models: any, module: string, options: { setCache?: boolean } = {}) {
    const { setCache = true } = options;

    const map: Record<string, string> = {
      customer: CacheKey.customer.lastUpdated,
      product: CacheKey.product.lastUpdated,
      employee: CacheKey.employee.lastUpdated,

      //order
      orderPending: CacheKey.order.lastUpdatedPending,
      orderAccept: CacheKey.order.lastUpdatedAccept,
      paperCodes: CacheKey.order.lastUpdatedPaperCodes,

      //planning
      planningOrder: CacheKey.planning.order.lastUpdated,
      planningPaper: CacheKey.planning.paper.lastUpdated,
      planningOrderPaper: CacheKey.planning.paper.lastUpdated, //using for cache planning order
      planningStop: CacheKey.planning.stop.lastUpdated,
      planningBox: CacheKey.planning.box.lastUpdated,
      paperRequirement: CacheKey.planning.paperRequirement.lastUpdated,

      //manufacture
      manufacturePaper: CacheKey.manufacture.paper.lastUpdated,
      manufactureBox: CacheKey.manufacture.box.lastUpdated,

      //report
      reportPaper: CacheKey.report.paper.lastUpdated,
      reportBox: CacheKey.report.box.lastUpdated,
      reportScrap: CacheKey.report.scrap.lastUpdated,

      //synthetic
      syntheticPlanning: CacheKey.synthetic.planning.lastUpdated,
      syntheticOrder: CacheKey.synthetic.order.lastUpdated,

      //waiting check
      checkPaper: CacheKey.waitingCheck.paper.lastUpdated,
      checkBox: CacheKey.waitingCheck.box.lastUpdated,

      //warehouse
      inbound: CacheKey.warehouse.inbound.lastUpdated,
      outbound: CacheKey.warehouse.outbound.lastUpdated,

      //inventory
      inventory_gt: CacheKey.warehouse.inventory_gt.lastUpdated,
      inventory_lt: CacheKey.warehouse.inventory_lt.lastUpdated,
      inventory_wip: CacheKey.warehouse.inventory_wip.lastUpdated,

      //delivery
      estimate: CacheKey.delivery.estimate.lastUpdated,
      schedule: CacheKey.delivery.schedule.lastUpdated,

      //qcInspection
      inspectionPaper: CacheKey.qcInspection.paper.lastUpdated,
      inspectionBox: CacheKey.qcInspection.box.lastUpdated,

      //debt
      debtDeduction: CacheKey.debt.debtDeduction.lastUpdated,
    };

    const key = map[module];
    if (!key) throw new Error(`Invalid module for checkLastChange: ${module}`);

    const result = await checkLastChange(models, key, { setCache });
    // console.log(`🕒 Cache check [${module}]:`, result);

    return result;
  },
};
