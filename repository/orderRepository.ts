import { FindOptions, Op, Transaction } from "sequelize";
import { Customer } from "../models/customer/customer";
import { CustomerPayment } from "../models/customer/customerPayment";
import { Box } from "../models/order/box";
import { Product } from "../models/product/product";
import { User } from "../models/user/user";
import { Order } from "../models/order/order";
import { systemConfigService } from "../service/admin/systemConfigService";
import {
  FluteRatioItem,
  normalizeMatchKey,
  SYSTEM_CONFIG_KEYS,
} from "../utils/config/systemConfigRegistry";
import { OrderImage } from "../models/order/orderImage";
import { PlanningPaper } from "../models/planning/planningPaper";
import { PaperClassifications } from "../models/admin/paperClassifications/paperClassifications";
import { SupplierPaperCodes } from "../models/admin/paperClassifications/supplierPaperCodes";
import { Suppliers } from "../models/admin/paperClassifications/suppliers";

export const orderRepository = {
  buildOrdersOptions: ({
    whereCondition = {},
    isExport = false,
  }: {
    whereCondition: any;
    isExport?: boolean;
  }): FindOptions => {
    const queryOptions: FindOptions = {
      where: whereCondition,
      attributes: { exclude: ["createdAt", "updatedAt"] },

      include: [
        { model: Customer, attributes: ["customerName", "companyName"] },
        { model: Product, attributes: ["typeProduct", "productName", "maKhuon"] },
        { model: Box, as: "box", attributes: { exclude: ["createdAt", "updatedAt"] } },
        { model: OrderImage, attributes: ["imageUrl"] },
        { model: User, attributes: ["fullName"] },
        { model: PlanningPaper, attributes: ["planningId", "runningPlan"], required: false },
      ],

      order: [
        // sort theo accept -> planning | pending -> reject
        ["statusPriority", "DESC"],
        // sort theo orderId
        ["orderSortValue", "ASC"],
      ],
    };

    if (isExport) {
      queryOptions.raw = true;
      queryOptions.nest = true;
    }

    return queryOptions;
  },

  findOneFluteRatio: async (flute: string, transaction?: Transaction) => {
    const list = await systemConfigService.getValue<FluteRatioItem[]>(
      SYSTEM_CONFIG_KEYS.PAPER_FLUTE_RATIOS,
      transaction,
    );
    const target = normalizeMatchKey(flute);
    const found = list.find((item) => normalizeMatchKey(item.fluteName) === target);
    return found ? { ratio: found.ratio } : null;
  },

  getOrdersByIds: async ({
    orderIds,
    transaction,
    options = {},
  }: {
    orderIds: string[];
    transaction: Transaction;
    options?: FindOptions;
  }) => {
    return await Order.findAll({
      where: { orderId: { [Op.in]: orderIds } },
      transaction,
      lock: transaction.LOCK.UPDATE,
      ...options,
    });
  },

  ///start auto complete
  getOrderIdRaw: async (orderId: string) => {
    return await Order.findAll({
      where: { orderId: { [Op.like]: `%${orderId}%` } },
      attributes: ["orderId", "dayReceiveOrder"],
      include: [{ model: Customer, attributes: ["customerName"] }],
      order: [["createdAt", "DESC"]],
      limit: 15,
    });
  },

  getPendingOrdersByCustomer: async (customerId: string) => {
    return await Order.findAll({
      where: {
        customerId,
        status: { [Op.notIn]: ["reject", "stop"] },
      },
      attributes: ["orderId", "totalPriceVAT", "status"],
      order: [["createdAt", "DESC"]],
      raw: true,
    });
  },

  getOrderDetail: async (orderId: string) => {
    return await Order.findOne({
      where: { orderId },
      attributes: {
        exclude: [
          "flute",
          "acreage",
          "totalPrice",
          "totalPriceVAT",
          "status",
          "rejectReason",
          "volume",
          "orderSortValue",
          "statusPriority",
          "createdAt",
          "updatedAt",
        ],
      },
      include: [
        {
          model: Customer,
          attributes: ["customerId", "customerName", "companyName"],
          include: [
            {
              model: CustomerPayment,
              as: "payment",
              attributes: { exclude: ["createdAt", "updatedAt"] },
            },
          ],
        },
        { model: Product, attributes: ["maKhuon"] },
        {
          model: Box,
          as: "box",
          attributes: { exclude: ["boxId", "createdAt", "updatedAt", "orderId"] },
        },
      ],
    });
  },
  ///end auto complete

  getAllPaperClassifications: async () => {
    return await PaperClassifications.findAll({
      attributes: ["classificationId", "paperCode"],
      where: { pricePaper: { [Op.gt]: 0 }, isActive: true },
      include: [
        {
          model: SupplierPaperCodes,
          as: "supplierPaper",
          attributes: ["layerType"],
          required: true,
          include: [
            {
              model: Suppliers,
              as: "Supplier",
              where: { isActive: true },
              attributes: ["supplierName"],
              required: true,
            },
          ],
        },
      ],
      order: [
        [
          { model: SupplierPaperCodes, as: "supplierPaper" },
          { model: Suppliers, as: "Supplier" },
          "supplierName",
          "ASC",
        ],
      ],
    });
  },

  //------------------------MEILISEARCH-----------------------------
  buildMeiliOrderOptions: ({
    whereCondition,
    transaction,
  }: {
    whereCondition?: any;
    transaction?: Transaction;
  }): FindOptions => {
    const queryOptions: FindOptions = {
      where: whereCondition,
      attributes: [
        "orderId",
        "dayReceiveOrder",
        "flute",
        "QC_box",
        "status",
        "userId",
        "orderSortValue",
      ],
      include: [
        { model: Customer, attributes: ["customerName"] },
        { model: Product, attributes: ["productName"] },
        { model: User, attributes: ["fullName"] },
      ],
      transaction,
    };

    return queryOptions;
  },

  syncOrderForMeili: async ({
    orderId,
    transaction,
  }: {
    orderId: string;
    transaction: Transaction;
  }) => {
    return await Order.findOne(
      orderRepository.buildMeiliOrderOptions({ whereCondition: { orderId }, transaction }),
    );
  },

  syncOrdersForMeili: async ({
    orderIds,
    transaction,
  }: {
    orderIds: string[];
    transaction: Transaction;
  }) => {
    return await Order.findAll(
      orderRepository.buildMeiliOrderOptions({
        whereCondition: { orderId: { [Op.in]: orderIds } },
        transaction,
      }),
    );
  },

  syncAllOrdersForMeili: async () => {
    return await Order.findAll(orderRepository.buildMeiliOrderOptions({}));
  },
};
