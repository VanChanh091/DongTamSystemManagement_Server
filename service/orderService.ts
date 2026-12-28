import dotenv from "dotenv";
dotenv.config();

import { ForeignKeyConstraintError, Op, Transaction } from "sequelize";
import { Request } from "express";
import { Box } from "../models/order/box";
import { AppError } from "../utils/appError";
import { Order, OrderStatus } from "../models/order/order";
import { OrderDeliveryConfirmation } from "../models/order/orderDeliveryConfirmation";
import { User } from "../models/user/user";
import { UserNotifications } from "../models/notification/userNotifications";
import { notificationRepository } from "../repository/notificationRepository";
import { REQUEST_CONFIG, RequestAction, RequestType } from "./notification/requestType";
import { dayjsUtc, VN_TZ } from "../assets/configs/dayjs/dayjs.config";
import {
  evaluateOrderDeliveryLeadTime,
  getLatestDeliveryConfirmationsMap,
  parseOrderShippingDate,
} from "../utils/helper/modelHelper/order/deliveryLeadTimeHelper";
import { PlanningPaper } from "../models/planning/planningPaper";
import { InventoryTransfers } from "../models/warehouse/inventory/inventoryTransfers";
import { meiliService } from "./system/meiliService";
import { OrderImage } from "../models/order/orderImage";
import { CacheKey } from "../utils/helper/cache/cacheKey";
import { orderRepository } from "../repository/orderRepository";
import { debtRepository } from "../repository/debt/debtRepository";
import { safeRedis } from "../assets/configs/connect/redis.connect";
import { CacheManager } from "../utils/helper/cache/cacheManager";
import { runInTransaction } from "../utils/helper/transactionHelper";
import { CrudHelper } from "../repository/helper/crud.helper.repository";
import { Customer } from "../models/customer/customer";
import { Product } from "../models/product/product";
import { PaperClassifications } from "../models/admin/paperClassifications/paperClassifications";
import { SupplierPaperCodes } from "../models/admin/paperClassifications/supplierPaperCodes";
import { Suppliers } from "../models/admin/paperClassifications/suppliers";
import {
  escapeLike,
  isMeiliUnavailableError,
  safeMeiliSearch,
} from "../utils/helper/meiliSearchHelper";
import {
  calculateOrderMetrics,
  createDataTable,
  extractOrderGroupPrefix,
  filterUnplannedAndPartialOrders,
  generateOrderId,
  getOrderByStatus,
  updateChildTable,
  validateCustomerAndProduct,
} from "../utils/helper/modelHelper/order/orderHelpers";
import { getMinDepositRate } from "../utils/helper/paymentConfigValidator";
import { meiliTransformer } from "../assets/configs/meilisearch/meiliTransformer";
import { searchFieldAtribute } from "../interface/types";
import { MEILI_INDEX } from "../assets/labelFields";

const devEnvironment = process.env.NODE_ENV !== "production";
const { order } = CacheKey;

export const orderService = {
  getOrderAcceptted: async (ownOnly: string, user: any) => {
    const { userId, role } = user;

    try {
      const keyRole =
        role === "admin" || role === "auditor" || role === "manager" ? "all" : `userId:${userId}`;
      const cacheKey = order.accept(keyRole, ownOnly); //orders:all:accept:page:1

      const { isChanged } = await CacheManager.check(
        [
          { model: Order, where: { status: ["accept"] } },
          { model: PlanningPaper },
          { model: InventoryTransfers },
        ],
        "orderAccept",
      );

      if (isChanged) {
        await CacheManager.clear("orderAcceptted", keyRole);
      } else {
        const cachedData = await safeRedis.get(cacheKey);
        if (cachedData) {
          if (devEnvironment) console.log("✅ Data Order accept from Redis");
          const parsed = JSON.parse(cachedData);
          return { message: "Get Order from cache", ...parsed };
        }
      }

      // Lấy data đã lọc từ cachedStatus
      const result = await getOrderByStatus({
        statusList: ["accept"],
        userId,
        role,
        ownOnly,
      });
      const filteredOrders = await filterUnplannedAndPartialOrders(result.data);
      const finalResult = { data: filteredOrders };

      await safeRedis.set(cacheKey, JSON.stringify(finalResult), "EX", 3600);

      return { message: "Get all orders from DB with status: accept", ...finalResult };
    } catch (error) {
      console.error("Error get order acceptted:", error);
      if (error instanceof AppError) throw error;
      throw AppError.ServerError(error);
    }
  },

  getOrderPendingAndReject: async (ownOnly: string, user: any) => {
    const { userId, role } = user;

    try {
      const keyRole =
        role === "admin" || role === "auditor" || role === "manager" ? "all" : `userId:${userId}`;
      const cacheKey = order.pendingReject(keyRole, ownOnly);

      const { isChanged } = await CacheManager.check(
        [
          { model: Order, where: { status: ["waiting_plan_confirm", "pending", "reject"] } },
          { model: OrderDeliveryConfirmation },
        ],
        "orderPending",
      );

      if (isChanged) {
        await CacheManager.clear("orderPendingReject", keyRole);
      } else {
        const cachedData = await safeRedis.get(cacheKey);
        if (cachedData) {
          if (devEnvironment) console.log("✅ Data Order pending_reject from Redis");
          const parsed = JSON.parse(cachedData);
          return { message: "Get Order from cache", ...parsed };
        }
      }

      const result = await getOrderByStatus({
        statusList: ["waiting_plan_confirm", "pending", "reject"],
        userId,
        role,
        ownOnly,
      });

      const orderIds = result.data.map((o: any) => o.orderId);
      const confirmationMap = await getLatestDeliveryConfirmationsMap(orderIds);
      const enrichedData = result.data.map((o: any) => {
        const latest = confirmationMap.get(o.orderId);
        return {
          ...o.toJSON(),
          latestDeliveryConfirmation: latest ? latest.toJSON() : null,
        };
      });

      const finalResult = { data: enrichedData };
      await safeRedis.set(cacheKey, JSON.stringify(finalResult), "EX", 3600);

      return {
        message: "Get all orders from DB with status: waiting_plan_confirm, pending and reject",
        ...finalResult,
      };
    } catch (error) {
      console.error("Error in getOrderPendingAndReject:", error);
      if (error instanceof AppError) throw error;
      throw AppError.ServerError(error);
    }
  },

  getOrderByField: async ({ field, keyword, user }: searchFieldAtribute) => {
    const { userId, role } = user;

    try {
      const validFields = ["orderId", "customerName", "productName", "QC_box", "price"];
      if (!validFields.includes(field)) {
        throw AppError.BadRequest(`Field '${field}' is not supported for search`, "INVALID_FIELD");
      }

      // Phân quyền và Trạng thái
      let filters = [`status IN ["accept"]`];
      if (role !== "admin" && role !== "auditor" && role !== "manager") {
        filters.push(`userId = ${userId}`);
      }

      // 1. Tìm kiếm trên Meilisearch (có timeout 850ms + Circuit Breaker + AsyncLocalStorage abortSignal)
      let searchResult;
      try {
        searchResult = await safeMeiliSearch("orders", keyword, {
          filter: filters.join(" AND "),
          attributesToSearchOn: [field],
          attributesToRetrieve: ["orderId"], // Chỉ lấy orderId
        });
      } catch (err) {
        // Fallback sang MySQL (Sequelize ORM 2 bước lấy orderId -> load full, tránh hasMany cắt LIMIT)
        if (isMeiliUnavailableError(err)) {
          const trimmed = (keyword || "").trim();
          const escaped = escapeLike(trimmed);
          const whereCondition: any = { status: "accept" };
          if (role !== "admin" && role !== "auditor" && role !== "manager") {
            whereCondition.userId = userId;
          }

          const filterInclude: any[] = [];
          if (field === "orderId") {
            whereCondition.orderId = { [Op.like]: `${escaped}%` };
          } else if (field === "QC_box") {
            whereCondition.QC_box = { [Op.like]: `%${escaped}%` };
          } else if (field === "price") {
            const numPrice = Number(trimmed);
            if (!trimmed || Number.isNaN(numPrice)) {
              return { message: "No orders found", data: [], isDegraded: true };
            }
            whereCondition.price = numPrice;
          } else if (field === "customerName") {
            filterInclude.push({
              model: Customer,
              attributes: [],
              where: { customerName: { [Op.like]: `%${escaped}%` } },
              required: true,
            });
          } else if (field === "productName") {
            filterInclude.push({
              model: Product,
              attributes: [],
              where: { productName: { [Op.like]: `%${escaped}%` } },
              required: true,
            });
          }

          const matchedOrders = await Order.findAll({
            attributes: ["orderId"],
            where: whereCondition,
            include: filterInclude,
            order: [
              ["statusPriority", "DESC"],
              ["orderSortValue", "ASC"],
            ],
            limit: 100,
            subQuery: false,
          });

          const fallbackOrderIds = matchedOrders.map((o) => o.orderId);
          if (fallbackOrderIds.length === 0) {
            return { message: "No orders found", data: [], isDegraded: true };
          }

          const fallbackQuery = orderRepository.buildOrdersOptions({
            whereCondition: { orderId: { [Op.in]: fallbackOrderIds } },
          });
          const fallbackOrders = await Order.findAll(fallbackQuery);
          const filteredFallback = await filterUnplannedAndPartialOrders(fallbackOrders);

          return {
            message: "Get orders from MySQL fallback successfully",
            data: filteredFallback,
            isDegraded: true,
          };
        }
        throw err;
      }

      const orderIds = searchResult.hits.map((hit: any) => hit.orderId);

      if (orderIds.length === 0) {
        return { message: "No orders found", data: [] };
      }

      // Truy vấn DB để lấy data dựa trên orderIds
      const query = orderRepository.buildOrdersOptions({
        whereCondition: { orderId: { [Op.in]: orderIds } },
      });
      const fullOrders = await Order.findAll(query);
      const filteredOrders = await filterUnplannedAndPartialOrders(fullOrders);

      // Sắp xếp lại thứ tự của SQL theo đúng thứ tự của Meilisearch
      const finalData = orderIds
        .map((id) => filteredOrders.find((order) => order.orderId === id))
        .filter(Boolean);

      return {
        message: "Get orders from Meilisearch & DB successfully",
        data: finalData,
      };
    } catch (error) {
      console.error(`❌ Failed to get orders by ${field}:`, error);
      if (error instanceof AppError) throw error;
      throw AppError.ServerError(error);
    }
  },

  //start get Order for auto complete
  getOrderIdRaw: async (orderId: string) => {
    try {
      const data = await orderRepository.getOrderIdRaw(orderId);

      if (data.length === 0) {
        return { message: "No orderId found", data: [] };
      }

      return { message: "Get orderId raw successfully", data };
    } catch (error) {
      console.error("Error in getOrderIdRaw:", error);
      if (error instanceof AppError) throw error;
      throw AppError.ServerError(error);
    }
  },

  getPendingOrdersByCustomer: async (customerId: string) => {
    try {
      const trimmedId = customerId?.trim();
      if (!trimmedId) {
        return { message: "No pending orders found", data: [] };
      }

      const orders = await orderRepository.getPendingOrdersByCustomer(trimmedId);
      const minDepositRate = getMinDepositRate();

      // Gom các mã hàng thành đơn tổng (prefix) — chỉ giữ nhóm có ít nhất 1 mã pending
      const groupMap = new Map<
        string,
        { totalPriceVAT: number; itemCount: number; hasPending: boolean }
      >();

      for (const item of orders as any[]) {
        const prefix = extractOrderGroupPrefix(item.orderId);
        if (!prefix) continue;

        const existing = groupMap.get(prefix) ?? {
          totalPriceVAT: 0,
          itemCount: 0,
          hasPending: false,
        };
        existing.totalPriceVAT += Number(item.totalPriceVAT || 0);
        existing.itemCount += 1;
        if (item.status === "pending") existing.hasPending = true;
        groupMap.set(prefix, existing);
      }

      const data = Array.from(groupMap.entries())
        .filter(([, group]) => group.hasPending)
        .map(([prefix, group]) => ({
          orderId: prefix,
          totalPriceVAT: Math.round(group.totalPriceVAT),
          itemCount: group.itemCount,
          minDepositRate,
        }));

      return { message: "Get pending orders by customer successfully", data };
    } catch (error) {
      console.error("Error in getPendingOrdersByCustomer:", error);
      if (error instanceof AppError) throw error;
      throw AppError.ServerError(error);
    }
  },

  getOrderDetail: async (orderId: string) => {
    try {
      const data = await orderRepository.getOrderDetail(orderId);

      if (!data) {
        throw AppError.NotFound("OrderId not found", "ORDER_ID_NOT_FOUND");
      }

      const customerId = data.customerId;
      const [currentDebt, pendingOutboundDebt, overdueSummary] = customerId
        ? await Promise.all([
            debtRepository.getCustomerCurrentDebt(customerId),
            debtRepository.getCustomerPendingOutboundDebt(customerId),
            debtRepository.getCustomerOverdueSummary(customerId),
          ])
        : [
            0,
            0,
            {
              hasOverdueDebt: false,
              maxOverdueDays: 0,
              totalOverdueAmount: 0,
              overdueOutboundCount: 0,
            },
          ];

      const plainData = {
        ...data.toJSON(),
        Customer: data.Customer
          ? {
              ...data.Customer.toJSON(),
              payment: data.Customer.payment
                ? {
                    ...data.Customer.payment.toJSON(),
                    debtCurrent: Math.round(currentDebt),
                    pendingOutboundDebt,
                  }
                : null,
            }
          : null,
        hasOverdueDebt: overdueSummary.hasOverdueDebt,
        maxOverdueDays: overdueSummary.maxOverdueDays,
        totalOverdueAmount: overdueSummary.totalOverdueAmount,
        minDepositRate: getMinDepositRate(),
      };

      return { message: "Get orderId autocomplete successfully", data: plainData };
    } catch (error) {
      console.error("Error in getOrderAutocomplete:", error);
      if (error instanceof AppError) throw error;
      throw AppError.ServerError(error);
    }
  },
  //end get Order for auto complete

  //create order service
  createOrder: async (req: Request) => {
    const { userId } = req.user;
    const { orderData } = req.body;
    const parsedOrderData = typeof orderData === "string" ? JSON.parse(orderData) : orderData;
    const {
      prefix = "DH",
      customerId,
      productId,
      box,
      imageData,
      status: _ignoredClientStatus,
      ...restOrderData
    } = parsedOrderData;

    try {
      let planNotif: any = null;

      const createdResult = await runInTransaction(async (transaction) => {
        if (!userId) {
          throw AppError.BadRequest("Invalid userId parameter", "INVALID_FIELD");
        }

        const validation = await validateCustomerAndProduct(customerId, productId, transaction);
        if (!validation.success) {
          if (validation.statusCode === 403) {
            throw AppError.Forbidden(validation.message, validation.errorCode);
          }
          throw AppError.NotFound(validation.message);
        }

        //create id + number auto increase
        const metrics = await calculateOrderMetrics(restOrderData, transaction);
        const { newOrderId, existingCustomerId } = await generateOrderId(prefix, transaction);

        if (existingCustomerId && existingCustomerId !== customerId) {
          throw AppError.Conflict(
            `Mã đơn hàng: ${newOrderId} đã liên kết với khách hàng ${existingCustomerId}.`,
            "PREFIX_CUSTOMER_MISMATCH",
          );
        }

        const now = new Date();
        const shippingDate = parseOrderShippingDate(restOrderData.dateRequestShipping, now);

        const leadTimeEval = await evaluateOrderDeliveryLeadTime({
          orderFields: restOrderData,
          isBox: Boolean(restOrderData.isBox),
          typeProduct: validation.product?.typeProduct,
          baseDate: now,
          shippingDate,
          transaction,
        });

        const initialStatus: OrderStatus = leadTimeEval.requiresPlanConfirm
          ? "waiting_plan_confirm"
          : "pending";

        //create order
        const newOrder = await Order.create(
          {
            orderId: newOrderId,
            customerId: customerId,
            productId: productId,
            userId: userId,
            dayReceiveOrder: now,
            ...restOrderData,
            dateRequestShipping: shippingDate,
            status: initialStatus,
            price: Number(restOrderData.price ?? 0),
            ...metrics,
          },
          { transaction },
        );

        if (leadTimeEval.requiresPlanConfirm) {
          await OrderDeliveryConfirmation.create(
            {
              orderId: newOrderId,
              requestedShippingDate: shippingDate,
              minRequiredDays: leadTimeEval.minRequiredDays,
              status: "pending",
            },
            { transaction },
          );

          planNotif = await notifyPlanningForDeliveryConfirm({
            req,
            orderId: newOrderId,
            requestedShippingDate: shippingDate,
            minRequiredDays: leadTimeEval.minRequiredDays,
            transaction,
          });
        }

        //Cập nhật thông tin hình ảnh
        if (imageData && imageData.imageUrl && imageData.publicId) {
          const newImagePayload = {
            orderId: newOrderId,
            publicId: imageData.publicId,
            imageUrl: imageData.imageUrl,
          };

          await OrderImage.create(newImagePayload, { transaction });
        }

        //create table data
        if (newOrder.isBox) {
          try {
            await createDataTable({
              model: Box,
              data: { orderId: newOrderId, ...box },
              transaction,
            });
          } catch (error) {
            console.error("Error creating related data:", error);
            if (error instanceof AppError) throw error;
            throw AppError.ServerError(error);
          }
        }

        //--------------------MEILISEARCH-----------------------
        const orderCreated = await orderRepository.syncOrderForMeili({
          orderId: newOrderId,
          transaction,
        });
        if (orderCreated) {
          const flattenData = meiliTransformer.order(orderCreated);
          await meiliService.syncOrUpdateMeiliData({
            indexKey: MEILI_INDEX.ORDERS,
            data: flattenData,
            transaction,
          });
        }

        return {
          order: newOrder,
          orderId: newOrderId,
          status: initialStatus,
          requiresPlanConfirm: leadTimeEval.requiresPlanConfirm,
        };
      });

      await Promise.all([
        CacheManager.clear("orderPendingReject", "all"),
        CacheManager.clear("orderPendingReject", `userId:${userId}`),
      ]);

      if (planNotif) {
        for (const recipientId of planNotif.recipientIds) {
          req.io?.to(`user-${recipientId}`).emit("new-notification", planNotif.notif);
        }
      }

      return createdResult;
    } catch (error) {
      console.error("Error in createOrder:", error);
      if (error instanceof AppError) throw error;
      throw AppError.ServerError(error);
    }
  },

  //update order service
  updateOrder: async (req: Request, orderId: string) => {
    const { orderData } = req.body;
    const parsedOrderData = typeof orderData === "string" ? JSON.parse(orderData) : orderData;
    const {
      box,
      imageData,
      isDeleteImage,
      status: _ignoredClientStatus,
      ...restOrderData
    } = parsedOrderData;

    try {
      let planNotif: any = null;
      let ownerIdToClear: number | null = null;

      const updatedResult = await runInTransaction(async (transaction) => {
        const order = await CrudHelper.findOne({
          model: Order,
          where: { orderId },
          options: { transaction, lock: transaction.LOCK.UPDATE },
        });
        if (!order) {
          throw AppError.NotFound("Order not found");
        }
        ownerIdToClear = order.userId;

        if (restOrderData.customerId === null || restOrderData.productId === null) {
          throw AppError.BadRequest("customerId and productId cannot be null", "INVALID_FIELD");
        }

        const targetCustomerId = restOrderData.customerId ?? order.customerId;
        const targetProductId = restOrderData.productId ?? order.productId;
        const validation = await validateCustomerAndProduct(
          targetCustomerId,
          targetProductId,
          transaction,
        );
        if (!validation.success) {
          if (validation.statusCode === 403) {
            throw AppError.Forbidden(validation.message, validation.errorCode);
          }
          throw AppError.NotFound(validation.message);
        }

        const now = new Date();
        const newShippingDate = restOrderData.dateRequestShipping
          ? parseOrderShippingDate(restOrderData.dateRequestShipping, now)
          : order.dateRequestShipping;

        const mergedData = {
          ...order.toJSON(),
          ...restOrderData,
          dateRequestShipping: newShippingDate,
        };
        const metrics = await calculateOrderMetrics(mergedData, transaction);

        // Kiểm tra định mức ngày giao & luồng xác nhận Kế hoạch
        const latestConfirmation = await OrderDeliveryConfirmation.findOne({
          where: { orderId },
          order: [["confirmationId", "DESC"]],
          transaction,
        });

        let nextStatus: OrderStatus = order.status;
        let nextRejectReason: string | null | undefined = restOrderData.rejectReason;

        if (["waiting_plan_confirm", "pending", "reject"].includes(order.status)) {
          const isRejectedByPlan =
            order.status === "reject" && latestConfirmation?.status === "rejected";

          if (isRejectedByPlan && latestConfirmation) {
            const rejectedDay = dayjsUtc(latestConfirmation.requestedShippingDate)
              .tz(VN_TZ)
              .format("YYYY-MM-DD");
            const newDay = dayjsUtc(newShippingDate).tz(VN_TZ).format("YYYY-MM-DD");

            if (newDay <= rejectedDay) {
              throw AppError.BadRequest(
                `Đơn hàng đã bị Kế hoạch từ chối ngày giao (${dayjsUtc(latestConfirmation.requestedShippingDate).tz(VN_TZ).format("DD/MM/YYYY")}). Vui lòng chọn ngày giao muộn hơn!`,
                "SHIPPING_DATE_MUST_INCREASE",
              );
            }
          }

          const leadTimeEval = await evaluateOrderDeliveryLeadTime({
            orderFields: mergedData,
            isBox: Boolean(mergedData.isBox),
            typeProduct: validation.product?.typeProduct,
            baseDate: now,
            shippingDate: newShippingDate,
            transaction,
          });

          if (order.status === "waiting_plan_confirm") {
            if (leadTimeEval.requiresPlanConfirm) {
              nextStatus = "waiting_plan_confirm";
              nextRejectReason = null;
              if (latestConfirmation && latestConfirmation.status === "pending") {
                await latestConfirmation.update(
                  {
                    requestedShippingDate: newShippingDate,
                    minRequiredDays: leadTimeEval.minRequiredDays,
                  },
                  { transaction },
                );
              } else {
                await OrderDeliveryConfirmation.create(
                  {
                    orderId,
                    requestedShippingDate: newShippingDate,
                    minRequiredDays: leadTimeEval.minRequiredDays,
                    status: "pending",
                  },
                  { transaction },
                );
              }
            } else {
              nextStatus = "pending";
              nextRejectReason = null;
              if (latestConfirmation && latestConfirmation.status === "pending") {
                await latestConfirmation.destroy({ transaction });
              }
            }
          } else if (order.status === "reject") {
            nextRejectReason = null;
            if (leadTimeEval.requiresPlanConfirm) {
              nextStatus = "waiting_plan_confirm";
              await OrderDeliveryConfirmation.create(
                {
                  orderId,
                  requestedShippingDate: newShippingDate,
                  minRequiredDays: leadTimeEval.minRequiredDays,
                  status: "pending",
                },
                { transaction },
              );
              planNotif = await notifyPlanningForDeliveryConfirm({
                req,
                orderId,
                requestedShippingDate: newShippingDate,
                minRequiredDays: leadTimeEval.minRequiredDays,
                transaction,
              });
            } else {
              nextStatus = "pending";
            }
          } else if (order.status === "pending") {
            if (latestConfirmation?.status === "confirmed") {
              const confirmedDay = dayjsUtc(latestConfirmation.requestedShippingDate)
                .tz(VN_TZ)
                .format("YYYY-MM-DD");
              const newDay = dayjsUtc(newShippingDate).tz(VN_TZ).format("YYYY-MM-DD");
              const needReconfirm =
                leadTimeEval.requiresPlanConfirm &&
                (newDay < confirmedDay ||
                  leadTimeEval.minRequiredDays > latestConfirmation.minRequiredDays);

              if (needReconfirm) {
                nextStatus = "waiting_plan_confirm";
                await OrderDeliveryConfirmation.create(
                  {
                    orderId,
                    requestedShippingDate: newShippingDate,
                    minRequiredDays: leadTimeEval.minRequiredDays,
                    status: "pending",
                  },
                  { transaction },
                );
                planNotif = await notifyPlanningForDeliveryConfirm({
                  req,
                  orderId,
                  requestedShippingDate: newShippingDate,
                  minRequiredDays: leadTimeEval.minRequiredDays,
                  transaction,
                });
              }
            } else if (leadTimeEval.requiresPlanConfirm) {
              nextStatus = "waiting_plan_confirm";
              await OrderDeliveryConfirmation.create(
                {
                  orderId,
                  requestedShippingDate: newShippingDate,
                  minRequiredDays: leadTimeEval.minRequiredDays,
                  status: "pending",
                },
                { transaction },
              );
              planNotif = await notifyPlanningForDeliveryConfirm({
                req,
                orderId,
                requestedShippingDate: newShippingDate,
                minRequiredDays: leadTimeEval.minRequiredDays,
                transaction,
              });
            }
          }
        }

        //Cập nhật thông tin hoặc xóa hình ảnh
        if (isDeleteImage) {
          await OrderImage.destroy({ where: { orderId }, transaction });
        } else if (imageData && imageData.imageUrl && imageData.publicId) {
          const existedImg = await OrderImage.findOne({
            where: { orderId },
            transaction,
          });

          const newImagePayload = {
            orderId: orderId,
            publicId: imageData.publicId,
            imageUrl: imageData.imageUrl,
          };

          if (existedImg) {
            await existedImg.update(newImagePayload, { transaction });
          } else {
            await OrderImage.create(newImagePayload, { transaction });
          }
        }

        await order.update(
          {
            ...restOrderData,
            dateRequestShipping: newShippingDate,
            status: nextStatus,
            ...(nextRejectReason !== undefined ? { rejectReason: nextRejectReason } : {}),
            price: Number(restOrderData.price ?? order.price ?? 0),
            ...metrics,
          },
          { transaction },
        );

        if (order.isBox) {
          await updateChildTable({
            model: Box,
            where: { orderId },
            data: { orderId, ...box },
            transaction,
          });
        } else {
          await Box.destroy({ where: { orderId }, transaction });
        }

        //update socket for reject order
        const ownerId = order.userId;
        const badgeCount = await Order.count({
          where: { status: "reject", userId: ownerId },
          transaction,
        });

        req.io?.to(`reject-order-${ownerId}`).emit("updateBadgeCount", {
          type: "REJECTED_ORDER",
          count: badgeCount,
        });

        //--------------------MEILISEARCH-----------------------
        const orderUpdated = await orderRepository.syncOrderForMeili({ orderId, transaction });

        if (orderUpdated) {
          const flattenData = meiliTransformer.order(orderUpdated);
          await meiliService.syncOrUpdateMeiliData({
            indexKey: MEILI_INDEX.ORDERS,
            data: flattenData,
            transaction,
            isUpdate: true,
          });
        }

        return {
          message: "Order updated successfully",
          data: order,
          orderId,
          status: nextStatus,
        };
      });

      await Promise.all([
        CacheManager.clear("orderPendingReject", "all"),
        ownerIdToClear
          ? CacheManager.clear("orderPendingReject", `userId:${ownerIdToClear}`)
          : Promise.resolve(),
      ]);

      if (planNotif) {
        for (const recipientId of planNotif.recipientIds) {
          req.io?.to(`user-${recipientId}`).emit("new-notification", planNotif.notif);
        }
      }

      return updatedResult;
    } catch (error) {
      console.error("Error in updateOrder:", error);
      if (error instanceof AppError) throw error;
      if (error instanceof ForeignKeyConstraintError) {
        throw AppError.BadRequest(
          "Invalid customerId or productId reference",
          "FOREIGN_KEY_CONSTRAINT",
        );
      }
      throw AppError.ServerError(error);
    }
  },

  //delete order service
  deleteOrder: async (orderId: string) => {
    try {
      return await runInTransaction(async (transaction) => {
        const order = await Order.findOne({ where: { orderId }, transaction });
        if (!order) {
          throw AppError.NotFound("Order không tồn tại");
        }

        //save value before delete for meilisearch
        const orderValue = order.orderSortValue;

        await order.destroy({ transaction });

        //--------------------MEILISEARCH-----------------------
        await meiliService.deleteMeiliData({
          indexKey: MEILI_INDEX.ORDERS,
          idOrIds: orderValue,
          transaction,
        });

        return { message: "Order deleted successfully" };
      });
    } catch (error) {
      console.error("Error in getOrderPendingAndReject:", error);
      if (error instanceof AppError) throw error;
      throw AppError.ServerError(error);
    }
  },

  //-------------------- PAPER CODE -----------------------
  //using for structure order
  getMasterDataForStructure: async () => {
    try {
      const cacheKey = order.paperCodes;
      const { isChanged } = await CacheManager.check(
        [{ model: PaperClassifications }, { model: SupplierPaperCodes }, { model: Suppliers }],
        "paperCodes",
      );

      if (isChanged) {
        await CacheManager.clear("paperCodes");
      } else {
        const cachedData = await safeRedis.get(cacheKey);
        if (cachedData) {
          if (devEnvironment) console.log("✅ Data paperCodes from Redis");
          return JSON.parse(cachedData);
        }
      }

      const records = await orderRepository.getAllPaperClassifications();

      const papers = records.map((item: any) => ({
        classificationId: item.classificationId,
        paperCode: item.paperCode,
        layerType: item.supplierPaper?.layerType,
        supplierName: item.supplierPaper?.Supplier?.supplierName,
      }));

      const responseData = {
        message: "Successfully retrieved master data for structure",
        data: papers,
      };
      await safeRedis.set(cacheKey, JSON.stringify(responseData), "EX", 3600);

      return responseData;
    } catch (error) {
      console.error("get master data for structure failed:", error);
      throw AppError.ServerError(error);
    }
  },
};

// Tạo thông báo gửi phòng Kế hoạch khi có đơn giao gấp.
const notifyPlanningForDeliveryConfirm = async ({
  req,
  orderId,
  requestedShippingDate,
  minRequiredDays,
  transaction,
}: {
  req: Request;
  orderId: string;
  requestedShippingDate: Date;
  minRequiredDays: number;
  transaction: Transaction;
}) => {
  const operationUsers = await User.findAll({
    where: { department: "Operation" },
    attributes: ["userId", "department", "role", "permissions"],
    transaction,
  });

  const recipients = operationUsers.filter(
    (u) => Array.isArray(u.permissions) && u.permissions.includes("plan"),
  );
  if (recipients.length === 0) return null;

  const type = RequestType.ORDER_DELIVERY_CONFIRM_REQUEST;
  const config = REQUEST_CONFIG[type];
  const notif = await notificationRepository.createNotification({
    title: config.titleCreate(orderId),
    type,
    targetType: "department",
    senderId: req.user.userId,
    senderName: req.user.fullName,
    senderDept: req.user.department,
    status: "pending",
    payload: {
      orderId,
      requestedShippingDate: requestedShippingDate.toISOString(),
      minRequiredDays,
      action: RequestAction.REQUEST,
    },
    transaction,
  });

  await UserNotifications.bulkCreate(
    recipients.map((u) => ({
      notificationId: notif.notificationId,
      receiverId: u.userId,
      receiverDept: u.department,
    })),
    { transaction },
  );

  return {
    notif,
    recipientIds: recipients.map((u) => u.userId),
  };
};
