import dotenv from "dotenv";
dotenv.config();

import { Op } from "sequelize";
import { Request, Response } from "express";
import { User } from "../../models/user/user";
import { meiliService } from "../system/meiliService";
import { AppError } from "../../utils/appError";
import { Order } from "../../models/order/order";
import { MEILI_INDEX } from "../../assets/labelFields";
import { searchFieldAtribute } from "../../interface/types";
import { CacheKey } from "../../utils/helper/cache/cacheKey";
import { dayjsUtc, VN_TZ } from "../../assets/configs/dayjs/dayjs.config";
import { safeRedis } from "../../assets/configs/connect/redis.connect";
import { CacheManager } from "../../utils/helper/cache/cacheManager";
import { Inventory } from "../../models/warehouse/inventory/inventory";
import { PlanningPaper } from "../../models/planning/planningPaper";
import { runInTransaction } from "../../utils/helper/transactionHelper";
import { inventoryRepository } from "../../repository/warehouse/inventoryRepository";
import { orderRepository } from "../../repository/orderRepository";
import { productRepository } from "../../repository/productRepository";
import { warehouseRepository } from "../../repository/warehouse/warehouseRepository";
import { CrudHelper } from "../../repository/helper/crud.helper.repository";
import { Customer } from "../../models/customer/customer";
import {
  escapeLike,
  isMeiliUnavailableError,
  safeMeiliSearch,
} from "../../utils/helper/meiliSearchHelper";
import { exportExcelStreamResponse } from "../../utils/helper/export/excelExporter";
import { InventoryTransfers } from "../../models/warehouse/inventory/inventoryTransfers";
import { LiquidationInventory } from "../../models/warehouse/inventory/liquidationInventory";
import {
  inventoryColumns,
  mappingInventoryRow,
} from "../../utils/mapping/warehouse/inventoryRowAndColumn";
import { inventoryLogService } from "./inventoryLogService";

const devEnvironment = process.env.NODE_ENV !== "production";
const { inventory_gt, inventory_lt } = CacheKey.warehouse;

export const inventoryService = {
  getAllInventory: async (page: number, pageSize: number, filter: "gtZero" | "ltZero") => {
    const cacheKey = filter === "gtZero" ? inventory_gt.page(page) : inventory_lt.page(page);
    const cachName = filter === "gtZero" ? "inventory_gt" : "inventory_lt";

    try {
      const { isChanged } = await CacheManager.check(Inventory, cachName);

      if (isChanged) {
        await CacheManager.clear(cachName);
      } else {
        const cachedData = await safeRedis.get(cacheKey);
        if (cachedData) {
          if (devEnvironment) console.log("✅ Data inventory from Redis");
          return { ...JSON.parse(cachedData), message: `Get all inventory from cache` };
        }
      }

      const options = inventoryRepository.buildInventoryOptions({ page, pageSize, filter });
      const { rows, count } = await Inventory.findAndCountAll(options);

      const totals: any = await inventoryRepository.inventoryTotals();

      const responseData = {
        message: "Get all inventory successfully",
        data: rows,
        totalInventory: count,
        totalPages: Math.ceil(count / pageSize),
        currentPage: page,
        totalValueInventory: totals?.totalValueInventory || 0,
      };

      await safeRedis.set(cacheKey, JSON.stringify(responseData), "EX", 3600);

      return responseData;
    } catch (error) {
      console.error("Failed to get inventory:", error);
      throw AppError.ServerError(error);
    }
  },

  getInventoryByField: async ({ field, keyword, page, pageSize, filter }: searchFieldAtribute) => {
    try {
      const validFields = ["orderId", "customerName", "fullName"];
      if (!validFields.includes(field)) {
        throw AppError.BadRequest(`Field '${field}' is not supported for search`, "INVALID_FIELD");
      }

      const filterCondition = filter === "gtZero" ? "qtyInventory > 0" : "qtyInventory < 0";
      const safePage = Math.max(1, Number(page) || 1);
      const safePageSize = Math.min(100, Math.max(1, Number(pageSize) || 25));

      let inventoryIds: number[] = [];
      let totalInventory = 0;
      let totalPages = 0;
      let currentPage = safePage;
      let isDegraded = false;

      try {
        const searchResult = await safeMeiliSearch("inventories", keyword, {
          attributesToSearchOn: [field],
          attributesToRetrieve: ["inventoryId"],
          filter: filterCondition,
          page: safePage,
          hitsPerPage: safePageSize,
        });

        inventoryIds = searchResult.hits.map((hit: any) => hit.inventoryId);
        totalInventory = searchResult.totalHits ?? inventoryIds.length;
        totalPages = searchResult.totalPages ?? 1;
        currentPage = searchResult.page ?? safePage;
      } catch (err) {
        // Fallback sang MySQL bằng kỹ thuật limit + 1 (không chạy COUNT(*)) khi Meilisearch lỗi
        if (!isMeiliUnavailableError(err)) throw err;

        isDegraded = true;
        const trimmed = (keyword || "").trim();
        const escaped = escapeLike(trimmed);
        const qtyOperator = filter === "gtZero" ? Op.gt : Op.lt;
        const whereCondition: any = { qtyInventory: { [qtyOperator]: 0 } };
        const include: any[] = [];

        if (field === "orderId") {
          whereCondition.orderId = { [Op.like]: `${escaped}%` };
        } else if (field === "customerName") {
          include.push({
            model: Order,
            attributes: [],
            required: true,
            include: [
              {
                model: Customer,
                attributes: [],
                where: { customerName: { [Op.like]: `%${escaped}%` } },
                required: true,
              },
            ],
          });
        } else if (field === "fullName") {
          include.push({
            model: Order,
            attributes: [],
            required: true,
            include: [
              {
                model: User,
                attributes: [],
                where: { fullName: { [Op.like]: `%${escaped}%` } },
                required: true,
              },
            ],
          });
        }

        const matched = await Inventory.findAll({
          attributes: ["inventoryId"],
          where: whereCondition,
          include,
          offset: (safePage - 1) * safePageSize,
          limit: safePageSize + 1,
          order: [["inventoryId", "DESC"]],
          subQuery: false,
        });

        const hasMore = matched.length > safePageSize;
        const pageRows = hasMore ? matched.slice(0, safePageSize) : matched;
        inventoryIds = pageRows.map((item) => item.inventoryId);
        totalInventory = (safePage - 1) * safePageSize + inventoryIds.length + (hasMore ? 1 : 0);
        totalPages = hasMore ? safePage + 1 : safePage;
      }

      if (inventoryIds.length === 0) {
        return {
          message: "No inventories found",
          data: [],
          totalInventory: 0,
          totalPages: 0,
          currentPage: safePage,
          ...(isDegraded ? { isDegraded: true } : {}),
        };
      }

      //query db
      const options = inventoryRepository.buildInventoryOptions({
        searching: { inventoryId: { [Op.in]: inventoryIds } },
        filter: filter!,
      });
      const rows = await Inventory.findAll(options);

      const totals: any = await inventoryRepository.inventoryTotals({
        inventoryId: { [Op.in]: rows.map((inv) => inv.inventoryId) },
      });

      // Sắp xếp lại thứ tự của SQL theo đúng thứ tự của Meilisearch
      const finalData = inventoryIds
        .map((id) => rows.find((inventory) => inventory.inventoryId === id))
        .filter(Boolean);

      return {
        message: isDegraded
          ? "Get inventory from MySQL fallback successfully"
          : "Get inventory from Meilisearch & DB successfully",
        data: finalData,
        totalInventory,
        totalPages,
        currentPage,
        totalValueInventory: totals?.totalValueInventory || 0,
        ...(isDegraded ? { isDegraded: true } : {}),
      };
    } catch (error) {
      if (error instanceof AppError) throw error;
      console.error("Failed to get inventory:", error);
      throw AppError.ServerError(error);
    }
  },

  createNewInventory: async (orderId: string, transaction?: any) => {
    try {
      if (!orderId) {
        throw AppError.BadRequest("Missing orderId", "MISSING_ORDER_ID");
      }

      const existedInventory = await inventoryRepository.findInvByOrderId({
        orderId,
        transaction,
        options: { lock: transaction?.LOCK.UPDATE },
      });

      if (existedInventory) {
        return existedInventory;
      }

      return await Inventory.create({ orderId }, { transaction });
    } catch (error) {
      if (error instanceof AppError) throw error;
      console.error("Failed to create inventory:", error);
      throw AppError.ServerError(error);
    }
  },

  transferOrderQty: async (
    req: Request,
    data: {
      sourceOrderId: string;
      targetOrderId: string;
      qtyTransfer: number;
      reason?: string;
    },
  ) => {
    const { sourceOrderId, targetOrderId, qtyTransfer, reason } = data;

    try {
      return await runInTransaction(async (transaction) => {
        // Tìm và Check tồn
        const sourceInv = await inventoryRepository.findInvByOrderId({
          orderId: sourceOrderId,
          transaction,
          options: {
            include: [
              {
                model: Order,
                attributes: ["flute", "pricePaper", "lengthPaperCustomer", "paperSizeCustomer"],
              },
            ],
          },
        });

        if (!sourceInv) {
          throw AppError.NotFound(
            `Source inventory with orderId ${sourceOrderId} not found`,
            "SOURCE_INVENTORY_NOT_FOUND",
          );
        }

        // Check đủ số lượng để chuyển giao không
        if (sourceInv.qtyInventory < qtyTransfer) {
          throw AppError.BadRequest(
            `Insufficient quantity in source inventory`,
            "INSUFFICIENT_QUANTITY",
          );
        }

        //Lấy thông tin đơn hàng đích để có giá tấm
        const order = await inventoryRepository.getTargetOrder(targetOrderId, transaction);
        if (!order) {
          throw AppError.NotFound(
            `Target order with orderId ${targetOrderId} not found`,
            "TARGET_ORDER_NOT_FOUND",
          );
        }

        //xử lý cho đơn hàng nguồn
        const sourcePrice = sourceInv.Order.pricePaper || 0;
        const remainingQty = sourceInv.qtyInventory - qtyTransfer;

        const newValueSource = remainingQty > 0 ? remainingQty * sourcePrice : 0;
        const valuePriceSource = sourceInv.valueInventory - newValueSource;

        //xử lý cho đơn đích
        const unitPrice = order.pricePaper || 0;
        const addedValue = qtyTransfer * unitPrice;

        await sourceInv.decrement(
          { qtyInventory: qtyTransfer, valueInventory: valuePriceSource },
          { transaction },
        );
        await sourceInv.reload({ transaction });

        // Xử lý cộng kho đích
        let targetInv = await inventoryRepository.findInvByOrderId({
          orderId: targetOrderId,
          transaction,
          options: { lock: transaction.LOCK.UPDATE },
        });

        let newQtyTarget = 0;

        if (targetInv) {
          newQtyTarget = targetInv.qtyInventory + qtyTransfer;
          const newValueTarget = newQtyTarget > 0 ? newQtyTarget * unitPrice : 0;
          const valueDeltaTarget = newValueTarget - targetInv.valueInventory;

          await targetInv.increment(
            { qtyInventory: qtyTransfer, valueInventory: valueDeltaTarget },
            { transaction },
          );
        } else {
          newQtyTarget = qtyTransfer;
          targetInv = await Inventory.create(
            {
              orderId: targetOrderId,
              qtyInventory: qtyTransfer,
              valueInventory: addedValue,
            },
            { transaction },
          );
        }

        // Tìm các planningPaper đang ở trạng thái planning hoặc producing để trừ runningPlan
        const planningPapers = await PlanningPaper.findAll({
          where: {
            orderId: targetOrderId,
            status: { [Op.in]: ["planning", "producing"] },
          },
          order: [["planningId", "ASC"]],
          transaction,
          lock: transaction.LOCK.UPDATE,
        });

        const statusPriority: Record<string, number> = { planning: 0, producing: 1 };
        planningPapers.sort((a, b) => {
          const priorityDiff = (statusPriority[a.status] ?? 99) - (statusPriority[b.status] ?? 99);
          if (priorityDiff !== 0) return priorityDiff;
          return a.planningId - b.planningId;
        });

        let remainingTransfer = qtyTransfer;
        const updatedPlannings: Array<{
          planningId: number;
          status: string;
          runningPlan: number;
          totalPrice: number;
        }> = [];

        for (const planning of planningPapers) {
          if (remainingTransfer <= 0) break;

          const currentRunningPlan = Math.max(0, planning.runningPlan || 0);
          if (currentRunningPlan === 0) continue;

          const deductedQty = Math.min(currentRunningPlan, remainingTransfer);
          const newRunningPlan = Math.max(0, currentRunningPlan - deductedQty);
          const newTotalPrice = unitPrice * newRunningPlan;

          await planning.update(
            {
              runningPlan: newRunningPlan,
              totalPrice: newTotalPrice,
            },
            { transaction },
          );

          remainingTransfer -= deductedQty;
          updatedPlannings.push({
            planningId: planning.planningId,
            status: planning.status,
            runningPlan: newRunningPlan,
            totalPrice: newTotalPrice,
          });
        }

        // Lấy tên người dùng để ghi log
        const userName = await User.findOne({ where: { userId: req.user.userId }, transaction });

        // Ghi log chuyển kho
        await InventoryTransfers.create(
          {
            sourceId: sourceOrderId,
            targetId: targetOrderId,
            qtyTransfers: qtyTransfer,
            reason,
            transferBy: userName?.fullName,
            inventoryId: sourceInv.inventoryId,
          },
          { transaction },
        );

        // Cập nhật trạng thái đơn hàng sang "planning" nếu tổng SX + tổng chuyển tồn đã đủ SL cần SX
        if (order.status === "accept") {
          const [totalQtyProducedRaw, totalTransferredRaw] = await Promise.all([
            PlanningPaper.sum("qtyProduced", {
              where: { orderId: targetOrderId },
              transaction,
            }),
            InventoryTransfers.sum("qtyTransfers", {
              where: { targetId: targetOrderId },
              transaction,
            }),
          ]);

          const totalFulfilled =
            Number(totalQtyProducedRaw || 0) + Number(totalTransferredRaw || 0);
          if (totalFulfilled >= Number(order.quantityManufacture || 0)) {
            await order.update({ status: "planning" }, { transaction });

            if (order.orderSortValue) {
              await meiliService.syncOrUpdateMeiliData({
                indexKey: MEILI_INDEX.ORDERS,
                data: { orderSortValue: order.orderSortValue, status: "planning" },
                transaction,
                isUpdate: true,
              });
            }
          }
        }

        //inventory logs
        await inventoryLogService.followInventoryChange({
          items: [
            { inventoryId: sourceInv.inventoryId, changeQty: -qtyTransfer },
            { inventoryId: targetInv?.inventoryId || 0, changeQty: qtyTransfer },
          ],
          type: "TRANSFER",
          transaction,
        });

        //--------------------MEILISEARCH-----------------------
        //  Xử lý Source Inventory
        if (remainingQty === 0) {
          // Xuất hết tồn -> Xóa khỏi Meilisearch
          await meiliService.deleteMeiliData({
            indexKey: MEILI_INDEX.INVENTORIES,
            idOrIds: sourceInv.inventoryId,
            transaction,
          });
        } else {
          // Còn tồn -> Cập nhật lại số lượng
          await meiliService.syncOrUpdateMeiliData({
            indexKey: MEILI_INDEX.INVENTORIES,
            data: {
              inventoryId: sourceInv.inventoryId,
              qtyInventory: sourceInv.qtyInventory,
            },
            transaction,
            isUpdate: true,
          });
        }

        // Xử lý Target Inventory:
        if (newQtyTarget === 0) {
          // Nếu sau khi cộng mà bù vừa khớp về đúng 0 -> Xóa khỏi Meilisearch
          await meiliService.deleteMeiliData({
            indexKey: MEILI_INDEX.INVENTORIES,
            idOrIds: targetInv.inventoryId,
            transaction,
          });
        } else {
          // vẫn âm hoặc bù sang dương -> sync lại Meilisearch
          const targetFullInvs = await inventoryRepository.syncInventoryForMeili(
            targetOrderId,
            transaction,
          );

          if (targetFullInvs) {
            await meiliService.syncOrUpdateMeiliData({
              indexKey: MEILI_INDEX.INVENTORIES,
              data: targetFullInvs,
              transaction,
            });
          }
        }

        return {
          message: "Transfer quantity successfully",
          updatedPlannings,
        };
      });
    } catch (error) {
      if (error instanceof AppError) throw error;
      console.error("err to transfer qty: ", error);
      throw AppError.ServerError(error);
    }
  },

  transferQtyToLiquidationInv: async ({
    inventoryId,
    qtyTransfer,
    reason,
  }: {
    inventoryId: number;
    qtyTransfer: number;
    reason: string;
  }) => {
    try {
      return await runInTransaction(async (transaction) => {
        const inventory = await Inventory.findOne({
          where: { inventoryId },
          transaction,
          lock: transaction.LOCK.UPDATE,
        });
        if (!inventory) {
          throw AppError.NotFound(
            `Inventory with id ${inventoryId} not found`,
            "INVENTORY_NOT_FOUND",
          );
        }

        // Check đủ số lượng để chuyển giao không
        if (inventory.qtyInventory < qtyTransfer) {
          throw AppError.BadRequest(`Insufficient quantity in inventory`, "INSUFFICIENT_QUANTITY");
        }

        //tính giá trị chuyển đổi
        const transferValue = Math.round(
          (inventory.valueInventory / inventory.qtyInventory) * qtyTransfer,
        );

        const remainingQty = inventory.qtyInventory - qtyTransfer;
        await inventory.update(
          {
            valueInventory: remainingQty,
            qtyInventory: inventory.qtyInventory - qtyTransfer,
          },
          { transaction },
        );

        const liquidationInv = await LiquidationInventory.findOne({
          where: { inventoryId },
          transaction,
          lock: transaction.LOCK.UPDATE,
        });

        if (liquidationInv) {
          await liquidationInv.increment(
            {
              qtyTransferred: qtyTransfer,
              qtyRemaining: qtyTransfer,
              liquidationValue: transferValue,
            },
            { transaction },
          );
        } else {
          await LiquidationInventory.create(
            {
              qtyTransferred: qtyTransfer,
              qtyRemaining: qtyTransfer,
              liquidationValue: transferValue,
              reason,
              inventoryId,
              orderId: inventory.orderId,
            },
            { transaction },
          );
        }

        //inventory logs
        await inventoryLogService.followInventoryChange({
          items: [{ inventoryId: inventory.inventoryId, changeQty: -qtyTransfer }],
          type: "LIQUIDATION",
          transaction,
        });

        //--------------------MEILISEARCH-----------------------
        if (remainingQty === 0) {
          // Hết tồn kho do thanh lý toàn bộ
          await meiliService.deleteMeiliData({
            indexKey: MEILI_INDEX.INVENTORIES,
            idOrIds: inventory.inventoryId,
            transaction,
          });
        } else {
          // Vẫn còn tồn kho một phầ
          await meiliService.syncOrUpdateMeiliData({
            indexKey: MEILI_INDEX.INVENTORIES,
            data: { inventoryId: inventory.inventoryId, qtyInventory: remainingQty },
            transaction,
            isUpdate: true,
          });
        }

        return { message: "Transfer quantity to liquidation inventory successfully" };
      });
    } catch (error) {
      if (error instanceof AppError) throw error;
      console.error("err to transfer qty to liquidation inventory: ", error);
      throw AppError.ServerError(error);
    }
  },

  transferToQtyVariance: async ({ inventoryIds }: { inventoryIds: number[] }) => {
    try {
      return await runInTransaction(async (transaction) => {
        const inventories = await Inventory.findAll({
          where: { inventoryId: { [Op.in]: inventoryIds } },
          transaction,
          lock: transaction.LOCK.UPDATE,
        });

        if (inventories.length === 0) {
          throw AppError.NotFound("Inventory not found", "INVENTORY_NOT_FOUND");
        }

        const uniqueInventoryIds = [...new Set(inventories.map((inv) => inv.inventoryId))];
        const qtyVariance = inventories.reduce((total, inv) => total + inv.qtyInventory, 0);

        await Inventory.update(
          {
            qtyVariance: qtyVariance,
            qtyInventory: 0,
            valueInventory: 0,
          },
          { where: { inventoryId: { [Op.in]: uniqueInventoryIds } }, transaction },
        );

        //inventory logs
        await inventoryLogService.followInventoryChange({
          items: uniqueInventoryIds.map((id) => ({ inventoryId: id, changeQty: qtyVariance })),
          type: "ADJUSTMENT",
          transaction,
        });

        //--------------------MEILISEARCH-----------------------
        await meiliService.deleteMeiliData({
          indexKey: MEILI_INDEX.INVENTORIES,
          idOrIds: uniqueInventoryIds,
          transaction,
        });

        return { message: "Transfer quantity to variance successfully" };
      });
    } catch (error) {
      if (error instanceof AppError) throw error;
      console.error("err to transfer qty to liquidation inventory: ", error);
      throw AppError.ServerError(error);
    }
  },

  deleteFeeOrder: async (orderId: string) => {
    try {
      return await runInTransaction(async (transaction) => {
        const normalizedOrderId = orderId?.trim();
        if (!normalizedOrderId) {
          throw AppError.BadRequest("Thiếu mã đơn hàng phí", "ORDER_ID_REQUIRED");
        }

        const [order] = await orderRepository.getOrdersByIds({
          orderIds: [normalizedOrderId],
          transaction,
          options: { attributes: ["orderId", "orderSortValue", "productId", "status"] },
        });

        if (!order) {
          throw AppError.NotFound(
            `Đơn hàng ${normalizedOrderId} không tồn tại`,
            "ORDER_NOT_FOUND",
          );
        }

        const [product, inventory, outboundDetails] = await Promise.all([
          productRepository.findProductByPk(order.productId, transaction),
          inventoryRepository.findInvByOrderId({
            orderId: normalizedOrderId,
            transaction,
            options: { attributes: ["inventoryId", "totalQtyOutbound"] },
          }),
          warehouseRepository.findOutboundDetailsByOrderId(normalizedOrderId, transaction),
        ]);

        if (product?.typeProduct !== "Phí Khác") {
          throw AppError.BadRequest(
            "Chỉ được phép huỷ các đơn hàng thuộc loại Phí Khác",
            "NOT_FEE_ORDER",
          );
        }

        if (outboundDetails.length > 0 || (inventory?.totalQtyOutbound ?? 0) > 0) {
          const slipCodes = [
            ...new Set(
              outboundDetails
                .map((detail) => detail.OutboundHistory?.outboundSlipCode)
                .filter(Boolean),
            ),
          ];
          const slipInfo = slipCodes.length > 0 ? ` (${slipCodes.join(", ")})` : "";
          throw AppError.BadRequest(
            `Đơn phí ${normalizedOrderId} đã được xuất kèm vào PXK${slipInfo}. Vui lòng gỡ đơn phí này ra khỏi PXK trước khi huỷ.`,
            "FEE_ORDER_HAS_OUTBOUND",
          );
        }

        const orderSortValue = order.orderSortValue;
        const inventoryId = inventory?.inventoryId;

        await CrudHelper.deleteData({
          model: Order,
          where: { orderId: normalizedOrderId },
          transaction,
        });

        //--------------------MEILISEARCH-----------------------
        const meiliTasks: Promise<any>[] = [
          meiliService.deleteMeiliData({
            indexKey: MEILI_INDEX.ORDERS,
            idOrIds: orderSortValue,
            transaction,
          }),
        ];

        if (inventoryId !== undefined) {
          meiliTasks.push(
            meiliService.deleteMeiliData({
              indexKey: MEILI_INDEX.INVENTORIES,
              idOrIds: inventoryId,
              transaction,
            }),
          );
        }

        await Promise.all(meiliTasks);

        return { message: `Đã huỷ đơn phí ${normalizedOrderId} thành công` };
      });
    } catch (error) {
      if (error instanceof AppError) throw error;
      console.error("Failed to delete fee order:", error);
      throw AppError.ServerError(error);
    }
  },

  exportExcelInventory: async (res: Response, userName: string, date?: any) => {
    try {
      let whereCondition: any = {};

      if (date) {
        const dateTimestamp = dayjsUtc.tz(date, VN_TZ).startOf("day").toDate();

        // console.log(`date: ${date}`);
        // console.log(`dateTimestamp: ${dateTimestamp}`);

        whereCondition.dateInbound = { [Op.lt]: dateTimestamp };
      }

      const baseQuery: any = inventoryRepository.buildInventoryOptions({
        isExport: true,
        searching: whereCondition,
      });

      await exportExcelStreamResponse(res, {
        baseQuery: baseQuery,
        model: Inventory,
        sheetName: "Tồn Kho",
        fileName: "inventory",
        columns: inventoryColumns,
        rows: mappingInventoryRow,
        userName,
      });
    } catch (error) {
      if (error instanceof AppError) throw error;
      console.error("Error create inventory:", error);
      throw AppError.ServerError(error);
    }
  },
};
