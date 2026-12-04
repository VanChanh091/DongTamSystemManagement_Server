import dotenv from "dotenv";
dotenv.config();

import { Response } from "express";
import { Op, Sequelize, Transaction } from "sequelize";
import { AppError } from "../../utils/appError";
import { Order } from "../../models/order/order";
import { DebtDeductionRequest } from "../../models/debt/debtDeductionRequest";
import { PaymentAllocation } from "../../models/warehouse/payment/paymentAllocation";
import { round2 } from "../../utils/helper/core_debt_helper";
import { meiliService } from "../system/meiliService";
import { MEILI_INDEX } from "../../assets/labelFields";
import { Product } from "../../models/product/product";
import { Customer } from "../../models/customer/customer";
import { CacheKey } from "../../utils/helper/cache/cacheKey";
import { exportWarehouse } from "../../utils/helper/exportPDF";
import { DeliveryItem } from "../../models/delivery/deliveryItem";
import { dayjsUtc, VN_TZ } from "../../assets/configs/dayjs/dayjs.config";
import redisCache from "../../assets/configs/connect/redis.connect";
import { CacheManager } from "../../utils/helper/cache/cacheManager";
import { Inventory } from "../../models/warehouse/inventory/inventory";
import { runInTransaction } from "../../utils/helper/transactionHelper";
import { warehouseRepository } from "../../repository/warehouse/warehouseRepository";
import { inventoryRepository } from "../../repository/warehouse/inventoryRepository";
import { exportExcelStreamResponse } from "../../utils/helper/excelExporter";
import { meiliClient } from "../../assets/configs/connect/meilisearch.connect";
import { OutboundDetail } from "../../models/warehouse/outbound/outboundDetail";
import { OutboundHistory } from "../../models/warehouse/outbound/outboundHistory";
import { meiliTransformer } from "../../assets/configs/meilisearch/meiliTransformer";
import {
  mappingOutboundDetailRow,
  outboundDetailColumns,
} from "../../utils/mapping/outboundDetailRowAndColumn";
import { inventoryLogService } from "../inventory/inventoryLogService";
import {
  buildSearchWhereCondition,
  calculateGrandTotal,
  calculateTotalPriceByDate,
} from "../../utils/helper/modelHelper/warehouseHelper";
import { CrudHelper } from "../../repository/helper/crud.helper.repository";

const devEnvironment = process.env.NODE_ENV !== "production";
const { outbound } = CacheKey.warehouse;

export const outboundService = {
  getAllOutboundHistory: async (page: number, pageSize: number) => {
    try {
      const cacheKey = outbound.page(page);
      const globalGrandTotalKey = "outbound:grand_total";

      const { isChanged } = await CacheManager.check(OutboundHistory, "outbound");

      if (isChanged) {
        await CacheManager.clear("outbound");
        await redisCache.del(globalGrandTotalKey);
      } else {
        const cachedData = await redisCache.get(cacheKey);
        if (cachedData) {
          if (devEnvironment) console.log("✅ Data outbound from Redis");
          const parsed = JSON.parse(cachedData);
          return { ...parsed, message: `Get all outbound from cache` };
        }
      }

      const { rows, count } = await warehouseRepository.getOutboundByPage({ page, pageSize });

      //tính tổng tiền theo ngày
      const totalPriceByDate = await calculateTotalPriceByDate(rows);

      //tính tổng 3 cột tiền
      let grandTotal: any = null;
      const cachedGrandTotal = await redisCache.get(globalGrandTotalKey);

      if (cachedGrandTotal) {
        grandTotal = JSON.parse(cachedGrandTotal);
      } else {
        grandTotal = await calculateGrandTotal();
        await redisCache.set(globalGrandTotalKey, JSON.stringify(grandTotal), "EX", 3600);
      }

      const responseData = {
        message: "Get all outbound history successfully",
        data: rows,
        totalOutbounds: count,
        totalPages: Math.ceil(count / pageSize),
        currentPage: page,
        totalPriceByDate,
        grandTotal,
      };

      await redisCache.set(cacheKey, JSON.stringify(responseData), "EX", 3600);

      return responseData;
    } catch (error) {
      console.error("Failed to get all outbound history:", error);
      throw AppError.ServerError(error);
    }
  },

  getOutboundDetail: async (outboundId: number) => {
    try {
      if (!outboundId) {
        throw AppError.BadRequest("missing parameters", "INVALID_OUTBOUND_ID");
      }

      const outbound = await warehouseRepository.findByPK(outboundId);
      if (!outbound) {
        throw AppError.NotFound("outbound not found", "OUTBOUND_NOT_FOUND");
      }

      const details = await warehouseRepository.getOutboundDetail(outboundId);

      return { message: "get outbound detail successfully", data: details };
    } catch (error) {
      if (error instanceof AppError) throw error;
      throw AppError.ServerError(error);
    }
  },

  getOutboundByField: async ({
    field,
    keyword,
    page,
    pageSize,
    startDate,
    endDate,
  }: {
    field: string;
    keyword: string;
    page: number;
    pageSize: number;
    startDate?: string;
    endDate?: string;
  }) => {
    try {
      const validFields = ["dateOutbound", "customerName"];
      if (!validFields.includes(field)) {
        throw AppError.BadRequest(`Field '${field}' is not supported for search`, "INVALID_FIELD");
      }

      const index = meiliClient.index("outbounds");

      let searchKeyword = keyword;
      let filter = [];

      if (field === "dateOutbound") {
        searchKeyword = "";

        if (startDate && endDate) {
          const startTimestamp = dayjsUtc.tz(startDate, VN_TZ).startOf("day").unix();
          filter.push(`dateOutbound >= ${startTimestamp}`);

          const endTimestamp = dayjsUtc.tz(endDate, VN_TZ).endOf("day").unix();
          filter.push(`dateOutbound <= ${endTimestamp}`);
        }

        // console.log(`start: ${startDate} - end: ${endDate}`);
        // console.log(`filter: ${filter.join(" AND ")}`);
      }

      const searchOptions: any = {
        filter: filter.join(" AND "),
        attributesToSearchOn: searchKeyword ? [field] : [],
        attributesToRetrieve: ["outboundId"],
        sort: ["outboundId:desc"],
        page: Number(page) || 1,
        hitsPerPage: Number(pageSize) || 25,
      };

      const searchResult = await index.search(searchKeyword, searchOptions);
      const outboundIds = searchResult.hits.map((hit: any) => hit.outboundId);

      if (outboundIds.length === 0) {
        return {
          message: "No outbound records found",
          data: [],
          totalOutbounds: 0,
          totalPages: 0,
          currentPage: page,
        };
      }

      //query db
      const { rows } = await warehouseRepository.getOutboundByPage({
        whereCondition: { outboundId: { [Op.in]: outboundIds } },
      });

      // Sắp xếp lại thứ tự của SQL theo đúng thứ tự của Meilisearch
      const finalData = outboundIds
        .map((id) => rows.find((o) => o.outboundId === id))
        .filter(Boolean);

      //total price by date
      const searchWhereCondition = await buildSearchWhereCondition(
        field,
        keyword,
        startDate,
        endDate,
      );

      // console.log("condition:", searchWhereCondition);

      //dùng bộ lọc chung đó vào cho để tự tính toán độc lập
      const totalPriceByDate = await calculateTotalPriceByDate(finalData, searchWhereCondition);
      const grandTotal = await calculateGrandTotal(searchWhereCondition);

      return {
        message: "Get outbound records from Meilisearch & DB successfully",
        data: finalData,
        totalOutbounds: searchResult.totalHits,
        totalPages: searchResult.totalPages,
        currentPage: searchResult.page,
        totalPriceByDate,
        grandTotal,
      };
    } catch (error) {
      console.error(`Failed to get outbound history by ${field}:`, error);
      throw AppError.ServerError(error);
    }
  },

  //use to auto complete
  searchOrderIds: async (keyword: string) => {
    try {
      const orders = await warehouseRepository.searchOrderIds(keyword);

      return { message: "Get orderId suggestions successfully", data: orders };
    } catch (error) {
      console.error("Error search orderIds:", error);
      throw AppError.ServerError(error);
    }
  },

  //this func use to get planning has qtyProduced > 0
  getOrderInboundQty: async (orderId: string) => {
    try {
      const order = await warehouseRepository.getOrderInboundQty(orderId);
      if (!order) {
        throw AppError.NotFound("Order not found", "ORDER_NOT_FOUND");
      }

      const inventory = await inventoryRepository.findInventoryByOrderId(orderId);

      const remainingQty = inventory?.qtyInventory ?? 0;
      const totalOutbound = inventory?.totalQtyOutbound ?? 0;

      return {
        message: "Get all order inbound quantities successfully",
        data: { ...order.toJSON(), remainingQty, totalOutbound },
      };
    } catch (error) {
      if (error instanceof AppError) throw error;
      throw AppError.ServerError(error);
    }
  },

  createOutbound: async ({
    outboundBy,
    outboundDetails,
  }: {
    outboundBy: string;
    outboundDetails: {
      orderId: string;
      outboundQty: number;
      deliveryItemId?: number;
      isPromotion?: boolean;
    }[];
  }) => {
    try {
      return await runInTransaction(async (transaction) => {
        if (!outboundDetails || outboundDetails.length === 0) {
          throw AppError.BadRequest("Phải chọn ít nhất 1 đơn hàng", "EMPTY_ORDER_LIST");
        }

        // Dùng Map để theo dõi và cập nhật tồn kho lũy kế của từng orderId trong vòng lặp
        let inventoryMap = new Map<
          string,
          { inventoryId: number; qtyInventory: number; totalQtyOutbound: number }
        >();
        const orderIds = outboundDetails.map((d) => d.orderId);

        //map inventory lại để query 1 lần
        const allInventories = await Inventory.findAll({
          where: { orderId: orderIds },
          attributes: ["orderId", "inventoryId", "qtyInventory", "totalQtyOutbound"],
          transaction,
          lock: transaction.LOCK.UPDATE,
        });

        inventoryMap = new Map(allInventories.map((inv) => [inv.orderId, inv]));

        //map các order lại để query 1 lần
        const allOrders = await Order.findAll({
          where: { orderId: { [Op.in]: orderIds } },
          include: [{ model: Product, attributes: ["typeProduct"] }],
          transaction,
        });
        const orderMap = new Map(allOrders.map((o) => [o.orderId, o]));

        let customerId: string | null = null;
        let totalPriceOrder = 0;
        let totalPriceVAT = 0;
        let totalOutboundQty = 0;

        const preparedDetails: {
          orderId: string;
          outboundQty: number;
          price: number;
          totalPriceOutbound: number;
          deliveredQty: number;
          deliveryItemId?: number;
          isPromotion: boolean;
          currentQtyInventory: number;
          currentTotalQtyOutbound: number;
        }[] = [];

        for (const item of outboundDetails) {
          // check order is exist
          const order = orderMap.get(item.orderId);
          if (!order) {
            throw AppError.NotFound(`Order ${item.orderId} không tồn tại`, "ORDER_NOT_FOUND");
          }

          if (order.Product?.typeProduct !== "Phí Khác") {
            const prefix = item.orderId.slice(0, -3); // Lấy cụm phía trước chữ D

            const feeOrders = await Order.findAll({
              where: { orderId: { [Op.like]: `${prefix}%` } },
              attributes: ["orderId"],
              include: { model: Product, required: true, where: { typeProduct: "Phí Khác" } },
              transaction,
            });

            for (const feeOrder of feeOrders) {
              // Kiểm tra xem mã này đã nằm trong danh sách đang tích chọn xuất kho hay chưa
              const isFeeIncluded = outboundDetails.some(
                (detail) => detail.orderId === feeOrder.orderId,
              );

              if (!isFeeIncluded) {
                const feeInventory = await inventoryRepository.findInvByOrderId({
                  orderId: feeOrder.orderId,
                  transaction,
                });

                if (feeInventory && feeInventory.qtyInventory >= 1) {
                  throw AppError.BadRequest(
                    `Mã đơn này có phí khác chưa được xuất kèm theo: ${feeOrder.orderId} `,
                    "FEE_ORDER_NOT_INCLUDED",
                  );
                }
              }
            }
          }

          // check customer
          if (customerId === null) {
            customerId = order.customerId;
          } else if (customerId !== order.customerId) {
            throw AppError.BadRequest("Các đơn hàng không cùng khách hàng", "CUSTOMER_MISMATCH");
          }

          let inventory = inventoryMap.get(item.orderId);
          if (!inventory) {
            throw AppError.BadRequest(
              `Order: ${item.orderId} chưa có tồn kho`,
              "INVENTORY_NOT_FOUND",
            );
          }

          //calculate price
          const isPromotion = !!item.isPromotion;
          const price = isPromotion ? 0 : order.pricePaper;
          const totalPriceOutbound = Math.round(price * item.outboundQty);

          const vatRate = isPromotion ? 0 : (order?.vat ?? 0) / 100;
          const vatAmount = Math.round(totalPriceOutbound * vatRate);

          const exportedQty = await warehouseRepository.sumOutboundQty(item.orderId, transaction);

          totalPriceOrder += totalPriceOutbound;
          totalPriceVAT += vatAmount;
          totalOutboundQty += item.outboundQty;

          preparedDetails.push({
            orderId: item.orderId,
            outboundQty: item.outboundQty,
            price,
            totalPriceOutbound,
            deliveredQty: Number(exportedQty ?? 0),
            deliveryItemId: item.deliveryItemId,
            isPromotion,
            currentQtyInventory: inventory.qtyInventory,
            currentTotalQtyOutbound: inventory.totalQtyOutbound,
          });

          inventory.qtyInventory -= item.outboundQty;
          inventory.totalQtyOutbound += item.outboundQty;
        }

        // Generate slip code
        const now = new Date();
        const month = (now.getMonth() + 1).toString().padStart(2, "0");
        const year = now.getFullYear().toString().slice(-2);

        const prefix = `XKBH${year}${month}`;

        //index chỉ có tác dụng với like có dấu % ở cuối
        const lastOutbound = await OutboundHistory.findOne({
          where: { outboundSlipCode: { [Op.like]: `${prefix}%` } },
          order: [["outboundSlipCode", "DESC"]],
          transaction,
          lock: transaction.LOCK.UPDATE,
        });

        let number = 1;
        if (lastOutbound && lastOutbound.outboundSlipCode) {
          const lastCode = lastOutbound.outboundSlipCode;
          const lastNumberStr = lastCode.replace(prefix, "");
          const lastNumber = parseInt(lastNumberStr, 10);

          if (!isNaN(lastNumber)) {
            number = lastNumber + 1;
          }
        }

        // tạo slipCode với số thứ tự tăng dần và có 4 số
        const slipCode = `${prefix}${number.toString().padStart(4, "0")}`; //XKBH26040001

        // Làm tròn số tiền nguyên VNĐ
        const roundedTotalPriceOrder = Math.round(totalPriceOrder);
        const roundedTotalPriceVAT = Math.round(totalPriceVAT);
        const roundedTotalPricePayment = roundedTotalPriceOrder + roundedTotalPriceVAT;

        // Tạo outbound
        const outbound = await CrudHelper.createData({
          model: OutboundHistory,
          data: {
            customerId,
            dateOutbound: now,
            outboundSlipCode: slipCode,
            totalPriceOrder: roundedTotalPriceOrder,
            totalPriceVAT: roundedTotalPriceVAT,
            totalPricePayment: roundedTotalPricePayment,
            paidAmount: 0,
            remainingAmount: roundedTotalPricePayment,
            totalOutboundQty,
            outboundBy,
          },
          transaction,
        });

        // Tự động khấu trừ tiền cọc ORDER_DEPOSIT đã duyệt của các đơn hàng trong PXK
        if (customerId) {
          const uniqueOrderIds = Array.from(new Set(preparedDetails.map((item) => item.orderId)));
          await applyOrderDepositsToOutbound({
            outbound,
            orderIds: uniqueOrderIds,
            customerId,
            transaction,
          });
        }

        // Tạo outbound detail
        for (const item of preparedDetails) {
          if (item.deliveryItemId) {
            const itemIdExists = await DeliveryItem.findByPk(item.deliveryItemId, { transaction });
            if (!itemIdExists) {
              throw AppError.BadRequest(
                `Mã tham chiếu giao hàng cho đơn hàng đã bị xóa hoặc thay đổi. Vui lòng tải lại trang!`,
                "DELIVERY_ITEM_NOT_FOUND",
              );
            }
          }

          await CrudHelper.createData({
            model: OutboundDetail,
            data: {
              outboundId: outbound.outboundId,
              orderId: item.orderId,
              outboundQty: item.outboundQty,
              price: item.price,
              totalPriceOutbound: item.totalPriceOutbound,
              deliveredQty: item.deliveredQty,
              deliveryItemId: item.deliveryItemId,
              isPromotion: item.isPromotion,
            },
            transaction,
          });

          // Cập nhật tồn kho
          const finalQty = item.currentQtyInventory - item.outboundQty;
          const finalValue = finalQty < 0 ? 0 : Math.round(finalQty * item.price);

          await Inventory.update(
            {
              totalQtyOutbound: item.currentTotalQtyOutbound + item.outboundQty,
              qtyInventory: finalQty,
              valueInventory: finalValue,
            },
            { where: { orderId: item.orderId }, transaction },
          );

          // Cập nhật trạng thái lịch giao hàng nếu có
          if (item.deliveryItemId) {
            await DeliveryItem.update(
              { status: "outbound" },
              { where: { deliveryItemId: item.deliveryItemId }, transaction },
            );
          }
        }

        //inventory logs
        const logItems = preparedDetails.map((item) => {
          const inv = inventoryMap.get(item.orderId);
          return {
            inventoryId: inv!.inventoryId,
            changeQty: -item.outboundQty,
          };
        });

        await inventoryLogService.followInventoryChange({
          items: logItems,
          type: "OUTBOUND",
          transaction,
        });

        //--------------------MEILISEARCH-----------------------
        const orderIdMeili = preparedDetails.map((item) => item.orderId);
        await syncDataOutbound(outbound.outboundId, orderIdMeili, transaction);

        return outbound;
      });
    } catch (error) {
      console.log("err to create outbound: ", error);
      if (error instanceof AppError) throw error;
      throw AppError.ServerError(error);
    }
  },

  updateOutbound: async ({
    outboundId,
    updatedBy,
    outboundDetails,
  }: {
    outboundId: number;
    updatedBy: string;
    outboundDetails: {
      orderId: string;
      outboundQty: number;
      outboundDetailId: number;
      deliveryItemId?: number;
      isPromotion?: boolean;
    }[];
  }) => {
    try {
      return await runInTransaction(async (transaction) => {
        if (!outboundDetails || outboundDetails.length === 0) {
          throw AppError.BadRequest("Phải chọn ít nhất 1 đơn hàng", "EMPTY_ORDER_LIST");
        }

        const outbound = await OutboundHistory.findByPk(outboundId, {
          include: [{ model: OutboundDetail, as: "detail" }],
          transaction,
          lock: transaction.LOCK.UPDATE,
        });
        if (!outbound) {
          throw AppError.NotFound("Phiếu xuất kho không tồn tại", "OUTBOUND_NOT_FOUND");
        }

        const logItems: { inventoryId: number; changeQty: number }[] = [];
        const oldDetails = outbound.detail ?? [];
        const usedOldDetailIds = new Set<number>();

        let customerId: string | null = null;
        let totalPriceOrder = 0;
        let totalPriceVAT = 0;
        let totalPricePayment = 0;
        let totalOutboundQty = 0;

        // UPDATE
        for (const item of outboundDetails) {
          const order = await Order.findByPk(item.orderId, { transaction });
          if (!order) {
            throw AppError.NotFound(`Order ${item.orderId} không tồn tại`, "ORDER_NOT_FOUND");
          }

          // check customer
          if (customerId === null) {
            customerId = order.customerId;
          } else if (customerId !== order.customerId) {
            throw AppError.BadRequest("Các đơn hàng không cùng khách hàng", "CUSTOMER_MISMATCH");
          }

          //check tồn kho
          const inventory = await inventoryRepository.findInvByOrderId({
            orderId: item.orderId,
            transaction,
            options: { lock: transaction.LOCK.UPDATE },
          });
          if (!inventory) {
            throw AppError.BadRequest(
              `Order ${item.orderId} chưa có tồn kho`,
              "INVENTORY_NOT_FOUND",
            );
          }

          const oldDetail = item.outboundDetailId
            ? oldDetails.find((d) => d.outboundDetailId === item.outboundDetailId)
            : oldDetails.find(
                (d) => d.orderId === item.orderId && !usedOldDetailIds.has(d.outboundDetailId),
              );

          // Logic giá & khuyến mãi
          const isPromotion = !!item.isPromotion;
          const currentPrice = isPromotion ? 0 : order.pricePaper;
          const currentTotalPrice = Math.round(currentPrice * item.outboundQty);

          const oldQty = oldDetail ? oldDetail.outboundQty : 0;
          const qtyDiff = item.outboundQty - oldQty;

          // Chỉ cập nhật tồn kho theo chênh lệch thực tế để bảo toàn các biến động khác (chuyển đơn, thanh lý, chênh lệch...)
          if (qtyDiff !== 0) {
            const newTotalQtyOutbound = Math.max(0, inventory.totalQtyOutbound + qtyDiff);
            const finalQty = inventory.qtyInventory - qtyDiff;
            const finalValue =
              finalQty <= 0 ? 0 : Math.round(finalQty * (order.pricePaper ?? currentPrice));
            const actualChangeQty = finalQty - inventory.qtyInventory;

            await Inventory.update(
              {
                totalQtyOutbound: newTotalQtyOutbound,
                qtyInventory: finalQty,
                valueInventory: finalValue,
              },
              { where: { orderId: item.orderId }, transaction },
            );

            // inventory logs theo biến động tồn kho thực tế
            if (actualChangeQty !== 0) {
              logItems.push({ inventoryId: inventory.inventoryId, changeQty: actualChangeQty });
            }
          }

          const vatRate = isPromotion ? 0 : (order.vat ?? 0) / 100;
          const vatAmount = Math.round(currentTotalPrice * vatRate);

          totalPriceOrder += currentTotalPrice;
          totalPriceVAT += vatAmount;
          totalOutboundQty += item.outboundQty;

          if (oldDetail) {
            // Đánh dấu dòng cũ này ĐƯỢC GIỮ LẠI
            usedOldDetailIds.add(oldDetail.outboundDetailId);

            await oldDetail.update(
              {
                outboundQty: item.outboundQty,
                price: currentPrice,
                totalPriceOutbound: currentTotalPrice,
                deliveryItemId: item.deliveryItemId,
                isPromotion: isPromotion,
              },
              { transaction },
            );
          } else {
            const exportedQty = await warehouseRepository.sumOutboundQtyExcludeOutbound({
              orderId: item.orderId,
              outboundId,
              transaction,
            });

            await OutboundDetail.create(
              {
                outboundId,
                orderId: item.orderId,
                outboundQty: item.outboundQty,
                price: currentPrice,
                totalPriceOutbound: currentTotalPrice,
                deliveredQty: Number(exportedQty ?? 0),
                deliveryItemId: item.deliveryItemId,
                isPromotion: isPromotion,
              },
              { transaction },
            );

            if (item.deliveryItemId) {
              await DeliveryItem.update(
                { status: "outbound" },
                { where: { deliveryItemId: item.deliveryItemId }, transaction },
              );
            }
          }
        }

        // XỬ LÝ DELETE đơn bị xóa khỏi phiếu
        for (const oldDetail of oldDetails) {
          if (!usedOldDetailIds.has(oldDetail.outboundDetailId)) {
            const inv = await inventoryRepository.findInvByOrderId({
              orderId: oldDetail.orderId,
              transaction,
              options: { lock: transaction.LOCK.UPDATE },
            });

            // hoàn kho theo tồn kho thực tế hiện tại
            if (inv) {
              const newTotalQtyOutbound = Math.max(0, inv.totalQtyOutbound - oldDetail.outboundQty);
              const finalQty = inv.qtyInventory + oldDetail.outboundQty;
              const finalValue = finalQty < 0 ? 0 : Math.round(finalQty * oldDetail.price);
              const actualChangeQty = finalQty - inv.qtyInventory;

              await Inventory.update(
                {
                  totalQtyOutbound: newTotalQtyOutbound,
                  qtyInventory: finalQty,
                  valueInventory: finalValue,
                },
                { where: { orderId: oldDetail.orderId }, transaction },
              );

              // Ghi log đúng bằng lượng tồn kho thực tế được hoàn lại
              if (actualChangeQty !== 0) {
                logItems.push({ inventoryId: inv.inventoryId, changeQty: actualChangeQty });
              }
            }

            if (oldDetail.deliveryItemId) {
              await DeliveryItem.update(
                { status: "planned" },
                { where: { deliveryItemId: oldDetail.deliveryItemId }, transaction },
              );
            }

            await oldDetail.destroy({ transaction });
          }
        }

        // Tính toán lại: Tổng thanh toán = Tổng tiền hàng + Tiền VAT
        const roundedTotalPriceOrder = Math.round(totalPriceOrder);
        const roundedTotalPriceVAT = Math.round(totalPriceVAT);
        const roundedTotalPricePayment = roundedTotalPriceOrder + roundedTotalPriceVAT;

        // Làm tròn số tiền đã trả và công nợ còn lại
        const paidAmount = Math.round(Number(outbound.paidAmount ?? 0));
        const remainingAmount = roundedTotalPricePayment - paidAmount;

        // Cập nhật outbound header
        await outbound.update(
          {
            customerId: customerId || outbound.customerId,
            totalPriceOrder: roundedTotalPriceOrder,
            totalPriceVAT: roundedTotalPriceVAT,
            totalPricePayment: roundedTotalPricePayment,
            remainingAmount,
            totalOutboundQty,
            updatedBy,
          },
          { transaction },
        );

        // Cập nhật log inventory
        if (logItems.length > 0) {
          await inventoryLogService.followInventoryChange({
            items: logItems,
            type: "ADJUSTMENT_OUTBOUND",
            transaction,
          });
        }

        //--------------------MEILISEARCH-----------------------
        // Thu thập TẤT CẢ orderId bị ảnh hưởng (bao gồm đơn hàng trong đợt update này VÀ đơn hàng cũ có thể đã bị xóa)
        const currentOrderIds = outboundDetails.map((item) => item.orderId);
        const oldOrderIds = oldDetails.map((detail) => detail.orderId);

        // Gộp mảng và sử dụng Set để loại bỏ các orderId trùng lặp
        const affectedOrderIds = [...new Set([...currentOrderIds, ...oldOrderIds])];

        await syncDataOutbound(outboundId, affectedOrderIds, transaction);

        return outbound;
      });
    } catch (error) {
      console.log("err to update outbound: ", error);
      if (error instanceof AppError) throw error;
      throw AppError.ServerError(error);
    }
  },

  deleteOutbound: async (outboundId: number) => {
    try {
      return await runInTransaction(async (transaction) => {
        const outbound = await OutboundHistory.findByPk(outboundId, {
          include: [{ model: OutboundDetail, as: "detail" }],
          transaction,
          lock: transaction.LOCK.UPDATE,
        });
        if (!outbound) {
          throw AppError.NotFound("Phiếu xuất kho không tồn tại", "OUTBOUND_NOT_FOUND");
        }

        if (outbound.status !== "unpaid" || (outbound.paidAmount && outbound.paidAmount > 0)) {
          throw AppError.BadRequest(
            "Không thể hủy phiếu xuất kho đã có thanh toán!",
            "OUTBOUND_ALREADY_PAID",
          );
        }

        const logItems: { inventoryId: number; changeQty: number }[] = [];
        const details = outbound.detail ?? [];

        // Hoàn kho cho từng order
        for (const detail of details) {
          // Bật Row Lock cho từng dòng Inventory tương ứng
          const inv = await inventoryRepository.findInvByOrderId({
            orderId: detail.orderId,
            transaction,
            options: { lock: transaction.LOCK.UPDATE },
          });

          if (inv) {
            // Hoàn kho theo tồn kho thực tế hiện tại
            const newTotalQtyOutbound = Math.max(0, inv.totalQtyOutbound - detail.outboundQty);
            const finalQty = inv.qtyInventory + detail.outboundQty;
            const finalValue = finalQty < 0 ? 0 : Math.round(finalQty * detail.price);
            const actualChangeQty = finalQty - inv.qtyInventory;

            await Inventory.update(
              {
                totalQtyOutbound: newTotalQtyOutbound,
                qtyInventory: finalQty,
                valueInventory: finalValue,
              },
              {
                where: { orderId: detail.orderId },
                transaction,
              },
            );

            if (actualChangeQty !== 0) {
              logItems.push({
                inventoryId: inv.inventoryId,
                changeQty: actualChangeQty,
              });
            }
          }

          if (detail.deliveryItemId) {
            await DeliveryItem.update(
              { status: "planned" },
              { where: { deliveryItemId: detail.deliveryItemId }, transaction },
            );
          }
        }

        // Xóa outbound detail
        await OutboundDetail.destroy({
          where: { outboundId },
          transaction,
        });

        // Xóa outbound history
        await outbound.destroy({ transaction });

        // Cập nhật log inventory
        if (logItems.length > 0) {
          await inventoryLogService.followInventoryChange({
            items: logItems,
            type: "CANCEL_OUTBOUND",
            transaction,
          });
        }

        //--------------------MEILISEARCH-----------------------
        await meiliService.deleteMeiliData({
          indexKey: MEILI_INDEX.OUTBOUNDS,
          idOrIds: outboundId,
          transaction,
        });

        //update inventory in meilisearch
        const orderIds = details.map((d) => d.orderId);
        if (orderIds.length > 0) {
          const updatedInvs = await inventoryRepository.syncAllInventoryToMeili(
            orderIds,
            transaction,
          );

          const validInventories: any[] = [];
          const deleteInventoryIds: number[] = [];

          for (const inv of updatedInvs) {
            if (inv.qtyInventory !== 0) {
              validInventories.push(inv);
            } else {
              deleteInventoryIds.push(inv.inventoryId);
            }
          }

          if (validInventories.length > 0) {
            const flattenInventory = validInventories.map(meiliTransformer.inventory);
            await meiliService.syncOrUpdateMeiliData({
              indexKey: MEILI_INDEX.INVENTORIES,
              data: flattenInventory,
              transaction,
            });
          }

          if (deleteInventoryIds.length > 0) {
            await meiliService.deleteMeiliData({
              indexKey: MEILI_INDEX.INVENTORIES,
              idOrIds: deleteInventoryIds,
              transaction,
            });
          }
        }

        return { message: "Hủy phiếu xuất kho thành công" };
      });
    } catch (error) {
      console.log("err to delete outbound: ", error);
      if (error instanceof AppError) throw error;
      throw AppError.ServerError(error);
    }
  },

  exportFilePDFOutbound: async (res: Response, outboundId: number, hasMoney: boolean) => {
    try {
      await exportWarehouse(res, outboundId, hasMoney);
    } catch (error) {
      console.error("Error export file outbound:", error);
      if (error instanceof AppError) throw error;
      throw AppError.ServerError(error);
    }
  },

  exportExcelOutboundDetail: async (
    res: Response,
    fromDate: string | Date,
    toDate: string | Date,
    userName: string,
  ) => {
    try {
      let whereCondition: any = {};

      if (fromDate && toDate) {
        const startTimestamp = dayjsUtc.tz(fromDate, VN_TZ).startOf("day").toDate();
        const endTimestamp = dayjsUtc.tz(toDate, VN_TZ).endOf("day").toDate();

        // console.log(`start: ${fromDate} - end: ${toDate}`);
        // console.log(`startTimestamp: ${startTimestamp} - endTimestamp: ${endTimestamp}`);

        whereCondition.dateOutbound = { [Op.between]: [startTimestamp, endTimestamp] };
      }

      const baseQuery: any = {
        attributes: [
          "outboundDetailId",
          "orderId",
          "outboundQty",
          "price",
          "totalPriceOutbound",
          "deliveredQty",
          "isPromotion",
        ],
        include: [
          {
            model: OutboundHistory,
            where: whereCondition,
            attributes: ["outboundSlipCode", "dateOutbound"],
            required: true,
          },
          {
            model: Order,
            attributes: [
              "orderId",
              "dvt",
              "flute",
              "QC_box",
              "discount",
              "lengthPaperManufacture",
              "paperSizeManufacture",
              "vat",
            ],
            required: true,
            include: [
              { model: Customer, attributes: ["customerName"] },
              { model: Product, attributes: ["typeProduct", "productName"] },
            ],
          },
        ],
      };

      await exportExcelStreamResponse(res, {
        baseQuery: baseQuery,
        model: OutboundDetail,
        sheetName: "Chi tiết xuất kho",
        fileName: `outbound_detail`,
        columns: outboundDetailColumns,
        rows: mappingOutboundDetailRow,
        userName: userName,
      });
    } catch (error) {
      console.error("Error export Excel outbound detail:", error);
      if (error instanceof AppError) throw error;
      throw AppError.ServerError(error);
    }
  },
};

const syncDataOutbound = async (
  outboundId: number,
  orderIds: string | string[],
  transaction: Transaction,
) => {
  try {
    const listOrderIds = Array.isArray(orderIds) ? orderIds : [orderIds];

    const [outbound, inventories] = await Promise.all([
      warehouseRepository.syncOutboundForMeili(outboundId, transaction),
      inventoryRepository.syncAllInventoryToMeili(listOrderIds, transaction),
    ]);

    if (outbound) {
      const meiliFormatted = meiliTransformer.outbound(outbound);
      await meiliService.syncOrUpdateMeiliData({
        indexKey: MEILI_INDEX.OUTBOUNDS,
        data: meiliFormatted,
        transaction,
      });
    }

    // Phân loại: Khác 0 thì giữ/cập nhật, Bằng 0 thì xóa
    const validInventories: any[] = [];
    const deleteInventoryIds: number[] = [];

    for (const inv of inventories) {
      if (inv.qtyInventory !== 0) {
        validInventories.push(inv);
      } else {
        deleteInventoryIds.push(inv.inventoryId);
      }
    }

    // Upsert các đơn còn tồn kho
    if (validInventories.length > 0) {
      const flattenInventory = validInventories.map(meiliTransformer.inventory);
      await meiliService.syncOrUpdateMeiliData({
        indexKey: MEILI_INDEX.INVENTORIES,
        data: flattenInventory,
        transaction,
      });
    }

    // Delete khỏi Meilisearch các đơn đã hết tồn kho
    if (deleteInventoryIds.length > 0) {
      await meiliService.deleteMeiliData({
        indexKey: MEILI_INDEX.INVENTORIES,
        idOrIds: deleteInventoryIds,
        transaction,
      });
    }
  } catch (error) {
    console.log("err to sync data outbound: ", error);
    throw AppError.ServerError(error);
  }
};

const applyOrderDepositsToOutbound = async ({
  outbound,
  orderIds,
  customerId,
  transaction,
}: {
  outbound: OutboundHistory;
  orderIds: string[];
  customerId: string;
  transaction: Transaction;
}) => {
  if (orderIds.length === 0) return;

  const approvedDeposits = await DebtDeductionRequest.findAll({
    where: {
      customerId,
      orderId: { [Op.in]: orderIds },
      requestType: "ORDER_DEPOSIT",
      status: "approved",
    },
    order: [
      ["createdAt", "ASC"],
      ["requestId", "ASC"],
    ],
    transaction,
    lock: transaction.LOCK.UPDATE,
  });

  if (approvedDeposits.length === 0) return;

  const requestIds = approvedDeposits.map((d) => d.requestId);
  const existingAllocations = await PaymentAllocation.findAll({
    attributes: [
      "requestId",
      [Sequelize.fn("SUM", Sequelize.col("amountAllocation")), "totalAllocated"],
    ],
    where: { requestId: { [Op.in]: requestIds } },
    group: ["requestId"],
    raw: true,
    transaction,
  });

  const allocatedMap = new Map<number, number>();
  for (const row of existingAllocations as any[]) {
    allocatedMap.set(Number(row.requestId), Number(row.totalAllocated || 0));
  }

  let outboundPaid = Number(outbound.paidAmount || 0);
  let outboundRemaining = Number(outbound.remainingAmount || 0);
  const allocationsToCreate: any[] = [];

  for (const deposit of approvedDeposits) {
    if (outboundRemaining <= 0) break;

    const alreadyAllocated = allocatedMap.get(deposit.requestId) || 0;
    const remainingDeposit = round2(Number(deposit.amountRequested || 0) - alreadyAllocated);
    if (remainingDeposit <= 0) continue;

    // Cấn trừ theo Math.min(remainingDeposit, outbound.remainingAmount) -> hỗ trợ đơn giao nhiều lần
    const applyAmount = round2(Math.min(remainingDeposit, outboundRemaining));
    if (applyAmount <= 0) continue;

    outboundPaid = round2(outboundPaid + applyAmount);
    outboundRemaining = Math.max(0, round2(outboundRemaining - applyAmount));

    allocationsToCreate.push({
      outboundId: outbound.outboundId,
      requestId: deposit.requestId,
      customerId,
      amountAllocation: applyAmount,
      paymentMethod: "MANUAL",
    });
  }

  if (allocationsToCreate.length > 0) {
    await PaymentAllocation.bulkCreate(allocationsToCreate, { transaction });
    await outbound.update(
      {
        paidAmount: outboundPaid,
        remainingAmount: outboundRemaining,
        status: outboundRemaining === 0 ? "paid" : outboundPaid > 0 ? "partial" : "unpaid",
      },
      { transaction },
    );
  }
};
