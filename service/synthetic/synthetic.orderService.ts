import { Op, Sequelize } from "sequelize";
import { Response } from "express";
import { meiliService } from "../system/meiliService";
import { AppError } from "../../utils/appError";
import { Order } from "../../models/order/order";
import { MEILI_INDEX } from "../../assets/labelFields";
import { Product } from "../../models/product/product";
import { CacheKey } from "../../utils/helper/cache/cacheKey";
import { dayjsUtc, VN_TZ } from "../../assets/configs/dayjs/dayjs.config";
import { orderRepository } from "../../repository/orderRepository";
import { safeRedis } from "../../assets/configs/connect/redis.connect";
import { PlanningPaper } from "../../models/planning/planningPaper";
import { CacheManager } from "../../utils/helper/cache/cacheManager";
import { Inventory } from "../../models/warehouse/inventory/inventory";
import { InventoryTransfers } from "../../models/warehouse/inventory/inventoryTransfers";
import { inventoryLogService } from "../inventory/inventoryLogService";
import { runInTransaction } from "../../utils/helper/transactionHelper";
import { syntheticRepository } from "../../repository/synthetic/syntheticRepository";
import { exportExcelStreamResponse } from "../../utils/helper/export/excelExporter";
import { safeMeiliSearch } from "../../utils/helper/meiliSearchHelper";
import { mappingOrderRow, orderColumns } from "../../utils/mapping/orderRowAndColumn";

const devEnvironment = process.env.NODE_ENV !== "production";
const { order } = CacheKey.synthetic;

const resolveEffectiveUserId = (
  user: { userId: number; role: string; department?: string },
  saleUserId?: number,
): number | undefined => {
  const dept = user.department?.toLowerCase();

  // 1. Sale thường: luôn chỉ xem đơn của bản thân
  if (user.role === "user" && dept === "sale") {
    return user.userId;
  }

  // 2. Admin / Auditor / Sale Manager: được xem tất cả hoặc lọc theo saleUserId
  const canFilterBySale =
    user.role === "admin" ||
    user.role === "auditor" ||
    (user.role === "manager" && dept === "sale");

  if (canFilterBySale) {
    return saleUserId;
  }

  // 3. Kế toán, Nghiệp vụ và các phòng ban khác: luôn xem tất cả, không lọc theo user sale
  return undefined;
};

export const syntheticOrderService = {
  getAllOrderByStatus: async ({
    page,
    pageSize,
    status,
    allOrders,
    user,
    saleUserId,
  }: {
    page: number;
    pageSize: number;
    status: string | string[];
    allOrders?: string;
    user: { userId: number; role: string; department?: string };
    saleUserId?: number;
  }) => {
    try {
      const effectiveUserId = resolveEffectiveUserId(user, saleUserId);
      const userCondition = effectiveUserId ? { userId: effectiveUserId } : {};

      const volatileStatuses = ["accept", "planning"];
      const isVolatile = Array.isArray(status)
        ? status.some((s) => volatileStatuses.includes(s))
        : volatileStatuses.includes(status);

      if (isVolatile) {
        const { rows, count } = await syntheticRepository.getAllOrderByStatus({
          page,
          pageSize,
          status,
          allOrders,
          condition: userCondition,
        });

        return {
          message: `Get all orders from volatile status successfully`,
          data: rows,
          totalOrders: count,
          totalPages: Math.ceil(count / pageSize),
          currentPage: page,
        };
      }

      const statusString = Array.isArray(status) ? status.join(",") : status;
      const key = allOrders === "all" ? "all" : statusString;

      const cacheKey = order.all(key, page, effectiveUserId);

      const { isChanged } = await CacheManager.check(
        [{ model: Order, as: "Order" }, { model: Inventory }],
        "syntheticOrder",
      );

      if (isChanged) {
        await CacheManager.clear("syntheticOrder");
      } else {
        const cachedData = await safeRedis.get(cacheKey);
        if (cachedData) {
          if (devEnvironment) console.log("✅ Data PlanningPaper from Redis");
          return {
            ...JSON.parse(cachedData),
            message: `get all orders from cache with status: ${key} successfully`,
          };
        }
      }

      const { rows, count } = await syntheticRepository.getAllOrderByStatus({
        page,
        pageSize,
        status,
        allOrders,
        condition: userCondition,
      });

      const responseData = {
        message: `Get all orders with status: ${statusString} successfully`,
        data: rows,
        totalOrders: count,
        totalPages: Math.ceil(count / pageSize),
        currentPage: page,
      };

      await safeRedis.set(cacheKey, JSON.stringify(responseData), "EX", 1800);

      return responseData;
    } catch (error) {
      console.error("Error get all orders:", error);
      throw AppError.ServerError(error);
    }
  },

  getPlanningBoxDetail: async (orderId: string) => {
    try {
      const data = await syntheticRepository.getPlanningBoxDetail(orderId);
      if (!data) {
        return { message: "No planning box found for this order", data: null };
      }

      return { message: "Get box detail successfully", data };
    } catch (error) {
      console.error("Error get box detail:", error);
      if (error instanceof AppError) throw error;
      throw AppError.ServerError(error);
    }
  },

  getSyntheticOrderByField: async ({
    field,
    keyword,
    page,
    pageSize,
    status,
    allOrders,
    startDate,
    endDate,
    user,
    saleUserId,
  }: {
    field: string;
    keyword: string;
    page: number;
    pageSize: number;
    status: string | string[];
    allOrders?: string;
    startDate?: string;
    endDate?: string;
    user: { userId: number; role: string; department?: string };
    saleUserId?: number;
  }) => {
    try {
      const validFields = ["orderId", "customerName", "dayReceiveOrder", "fullName"];
      if (!validFields.includes(field)) {
        throw AppError.BadRequest(`Field '${field}' is not supported for search`, "INVALID_FIELD");
      }

      const effectiveUserId = resolveEffectiveUserId(user, saleUserId);

      let statusFilter: string[];
      if (allOrders === "all") {
        statusFilter = ["accept", "planning", "completed"];
      } else {
        statusFilter = Array.isArray(status) ? status : [status];
      }

      // Phân quyền và Trạng thái
      const statusFormatted = statusFilter.map((s) => `"${s}"`).join(", ");
      let filters = [`status IN [${statusFormatted}]`];

      if (effectiveUserId) {
        filters.push(`userId = ${effectiveUserId}`);
      }

      // Lọc theo ngày nếu có
      let searchKeyword = keyword;

      if (field === "dayReceiveOrder") {
        searchKeyword = "";

        if (startDate && endDate) {
          const startTimestamp = dayjsUtc.tz(startDate, VN_TZ).startOf("day").unix();
          filters.push(`dayReceiveOrder >= ${startTimestamp}`);

          const endTimestamp = dayjsUtc.tz(endDate, VN_TZ).endOf("day").unix();
          filters.push(`dayReceiveOrder <= ${endTimestamp}`);
        }

        console.log(`start: ${startDate} - end: ${endDate}`);
        console.log(`filter: ${filters.join(" AND ")}`);
      }

      const searchResult = await safeMeiliSearch("orders", searchKeyword, {
        filter: filters.join(" AND "),
        attributesToRetrieve: ["orderId"],
        attributesToSearchOn: searchKeyword ? [field] : [],
        sort: ["orderSortValue:desc"],
        page: Number(page) || 1,
        hitsPerPage: Number(pageSize) || 25,
      });

      const orderIds = searchResult.hits.map((hit: any) => hit.orderId);
      if (orderIds.length === 0) {
        return {
          message: "No orders found",
          data: [],
          totalOrders: 0,
          totalPages: 0,
          currentPage: page,
        };
      }

      //query db
      const { rows } = await syntheticRepository.getAllOrderByStatus({
        status,
        allOrders,
        condition: {
          orderId: { [Op.in]: orderIds },
          ...(effectiveUserId ? { userId: effectiveUserId } : {}),
        },
      });

      // Sắp xếp lại thứ tự của SQL theo đúng thứ tự của Meilisearch
      const finalData = orderIds.map((id) => rows.find((o) => o.orderId === id)).filter(Boolean);

      return {
        message: "Get orders from Meilisearch & DB successfully",
        data: finalData,
        totalOrders: searchResult.totalHits,
        totalPages: searchResult.totalPages,
        currentPage: searchResult.page,
      };
    } catch (error) {
      console.error("Error get box detail:", error);
      if (error instanceof AppError) throw error;
      throw AppError.ServerError(error);
    }
  },

  completeOrder: async (orderIds: string[]) => {
    try {
      return await runInTransaction(async (transaction) => {
        const orders = await Order.findAll({
          where: { orderId: { [Op.in]: orderIds } },
          attributes: ["orderId", "orderSortValue", "status", "quantityManufacture"],
          include: [{ model: Product, attributes: ["typeProduct"] }],
          transaction,
        });
        if (orders.length === 0) {
          throw AppError.NotFound("No orders found to complete", "ORDERS_NOT_FOUND");
        }

        const distinctOrderIds = orders.map((o) => o.orderId);

        // phân loại đơn hàng
        const regularOrders = orders.filter((o: any) => o.Product?.typeProduct !== "Phí Khác");
        const regularOrderIds = regularOrders.map((o) => o.orderId);

        const acceptOrderIds = regularOrders
          .filter((o) => o.status === "accept" && Number(o.quantityManufacture) !== 0)
          .map((o) => o.orderId);

        const transferredMap = new Map<string, number>();
        if (acceptOrderIds.length > 0) {
          const transferTotals: any[] = await InventoryTransfers.findAll({
            where: { targetId: { [Op.in]: acceptOrderIds } },
            attributes: [
              "targetId",
              [Sequelize.fn("SUM", Sequelize.col("qtyTransfers")), "totalTransferred"],
            ],
            group: ["targetId"],
            raw: true,
            transaction,
          });
          for (const row of transferTotals) {
            transferredMap.set(row.targetId, Number(row.totalTransferred || 0));
          }
        }

        const invalidOrder = regularOrders.find(
          (o) =>
            o.status === "accept" &&
            Number(o.quantityManufacture) !== 0 &&
            (transferredMap.get(o.orderId) || 0) < Number(o.quantityManufacture),
        );
        if (invalidOrder) {
          throw AppError.BadRequest(
            `Đơn hàng ${invalidOrder.orderId} chưa được xếp kế hoạch`,
            "INVALID_ORDER_STATUS",
          );
        }

        let papers: any[] = [];
        let distinctPaperIds: string[] = [];

        //chỉ xử lí những đơn hàng khác phí khác
        if (regularOrders.length > 0) {
          papers = await PlanningPaper.findAll({
            where: { orderId: { [Op.in]: regularOrderIds } },
            attributes: [
              "planningId",
              "orderId",
              "runningPlan",
              "qtyProduced",
              "status",
              "statusRequest",
              "deliveryPlanned",
            ],
            include: [{ model: Order, attributes: ["quantityManufacture"] }],
            transaction,
          });

          if (papers.length > 0) {
            const hasInvalidQty = papers.some((p) => {
              if (
                Number(p.runningPlan ?? 0) === 0 ||
                Number(p.Order?.quantityManufacture ?? 0) === 0
              ) {
                return false;
              }
              return p.qtyProduced === null || p.qtyProduced === 0;
            });

            if (hasInvalidQty) {
              throw AppError.BadRequest(
                "Không thể hoàn thành đơn hàng khi có số lượng chưa sản xuất",
                "ZERO_QTY_PRODUCED",
              );
            }
          }

          distinctPaperIds = papers.map((p) => p.planningId);

          const inventories = await Inventory.findAll({
            where: { orderId: { [Op.in]: regularOrderIds } },
            transaction,
          });

          // lọc và map dữ liệu tồn kho âm để cập nhật
          const inventoryUpdates = inventories
            .filter((inv) => inv.qtyInventory < 0)
            .map((inv) => ({
              orderId: inv.orderId,
              inventoryId: inv.inventoryId,
              qtyVariance: (inv.qtyVariance || 0) + inv.qtyInventory,
              qtyInventory: 0,
            }));

          if (inventoryUpdates.length > 0) {
            await Inventory.bulkCreate(inventoryUpdates, {
              updateOnDuplicate: ["qtyInventory", "qtyVariance"],
              transaction,
            });

            //inventory logs
            const logItems = inventories
              .filter((inv) => inv.qtyInventory < 0)
              .map((inv) => ({
                inventoryId: inv.inventoryId,
                changeQty: -inv.qtyInventory,
              }));

            await inventoryLogService.followInventoryChange({
              type: "ADJUSTMENT_OUTBOUND",
              items: logItems,
              transaction,
            });
          }
        }

        await Order.update(
          { status: "completed" },
          { where: { orderId: { [Op.in]: distinctOrderIds } }, transaction },
        );

        if (distinctPaperIds.length > 0) {
          await PlanningPaper.update(
            {
              status: "complete",
              statusRequest: "finalize",
              deliveryPlanned: "delivered",
            },
            { where: { planningId: { [Op.in]: distinctPaperIds } }, transaction },
          );
        }

        //---------------------MEILISEARCH--------------------------
        if (distinctOrderIds.length > 0) {
          const ordersToMeili = orders.map((o) => ({
            orderId: o.orderId,
            status: "completed",
            orderSortValue: o.orderSortValue,
          }));

          await meiliService.syncOrUpdateMeiliData({
            indexKey: MEILI_INDEX.ORDERS,
            data: ordersToMeili,
            transaction,
            isUpdate: true,
          });

          if (distinctPaperIds.length > 0) {
            const paperToMeili = papers.map((p) => ({
              planningId: p.planningId,
              status: "complete",
              statusRequest: "finalize",
              deliveryPlanned: "delivered",
            }));

            await meiliService.syncOrUpdateMeiliData({
              indexKey: MEILI_INDEX.PLANNING_PAPERS,
              data: paperToMeili,
              transaction,
              isUpdate: true,
            });
          }
        }

        return { message: "Orders completed successfully" };
      });
    } catch (error) {
      console.error("Error complete orders:", error);
      if (error instanceof AppError) throw error;
      throw AppError.ServerError(error);
    }
  },

  exportExcelOrder: async (res: Response, { fromDate, toDate }: any, userName: string) => {
    // const startTime = performance.now();

    try {
      let whereCondition: any = {
        status: { [Op.in]: ["accept", "planning", "completed"] },
      };

      if (fromDate && toDate) {
        const startTimestamp = dayjsUtc.tz(fromDate, VN_TZ).startOf("day").toDate();
        const endTimestamp = dayjsUtc.tz(toDate, VN_TZ).endOf("day").toDate();

        // console.log(`start: ${fromDate} - end: ${toDate}`);
        // console.log(`startTimestamp: ${startTimestamp} - endTimestamp: ${endTimestamp}`);

        whereCondition.dayApproved = { [Op.between]: [startTimestamp, endTimestamp] };
      }

      const baseQuery: any = orderRepository.buildOrdersOptions({ whereCondition, isExport: true });

      await exportExcelStreamResponse(res, {
        baseQuery: baseQuery,
        model: Order,
        sheetName: "Danh sách đơn hàng",
        fileName: "orders",
        columns: orderColumns,
        rows: mappingOrderRow,
        userName: userName,
      });

      // const endTime = performance.now();
      // console.log(`Execution time: ${(endTime - startTime).toFixed(2)} ms`);
    } catch (error) {
      console.error("❌ Export Excel error:", error);
      throw AppError.ServerError(error);
    }
  },
};
