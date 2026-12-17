import { Op, Sequelize, Transaction } from "sequelize";
import { Box } from "../../models/order/box";
import { User } from "../../models/user/user";
import { Order } from "../../models/order/order";
import { Product } from "../../models/product/product";
import { Customer } from "../../models/customer/customer";
import { OrderImage } from "../../models/order/orderImage";
import { CustomerPayment } from "../../models/customer/customerPayment";
import { SupplierPaperCodes } from "../../models/admin/paperClassifications/supplierPaperCodes";
import { Suppliers } from "../../models/admin/paperClassifications/suppliers";
import { PaperTypes } from "../../models/admin/paperClassifications/paperTypes";
import { PaperClassifications } from "../../models/admin/paperClassifications/paperClassifications";
import { PaperBasisWeights } from "../../models/admin/paperClassifications/paperBasisWeights";

export const adminRepository = {
  //===============================ADMIN ORDER=====================================

  findOrderPending: async () => {
    return await Order.findAll({
      where: { status: "pending" },
      attributes: [
        "orderId",
        "orderIdCustomer",
        "customerId",
        "dayReceiveOrder",
        "dateRequestShipping",
        "quantityCustomer",
        "quantityManufacture",
        "totalPrice",
        "totalPriceVAT",
        "isBox",
        "isFSC",
        "chongTham",
        "isEscalated",
        "flute",
        "day",
        "songE",
        "matE",
        "songB",
        "matB",
        "songC",
        "matC",
        "songA",
        "matA",
        "songE2",
        "matE2",
        "QC_box",
        "canLan",
        "lengthPaperCustomer",
        "lengthPaperManufacture",
        "paperSizeCustomer",
        "paperSizeManufacture",
        "numberChild",
        "acreage",
        "daoXa",
        "instructSpecial",
        "note",
        "price",
        "pricePaper",
        "dvt",
        "vat",
        "discount",
        "profit",
      ],
      include: [
        {
          model: Customer,
          attributes: ["customerId", "customerName", "companyName"],
          include: [
            {
              model: CustomerPayment,
              as: "payment",
              attributes: [
                "cusPaymentId",
                "customerId",
                "debtLimit",
                "hasCredit",
                "isAllowedToSell",
                "paymentType",
                "closingDays",
                "paymentTermDays",
              ],
            },
          ],
        },
        {
          model: Product,
          attributes: ["productId", "typeProduct", "productName", "productImage"],
        },
        {
          model: Box,
          as: "box",
          attributes: [
            "inMatTruoc",
            "inMatSau",
            "dongGoi",
            "maKhuon",
            "canMang",
            "Xa",
            "catKhe",
            "be",
            "dan_1_Manh",
            "dan_2_Manh",
            "chongTham",
            "dongGhim1Manh",
            "dongGhim2Manh",
          ],
        },
        { model: OrderImage, attributes: ["imageUrl"] },
        { model: User, attributes: ["fullName"] },
      ],
      order: [["orderSortValue", "ASC"]],
    });
  },

  findByOrderId: async (orderId: string, transaction: Transaction) => {
    return await Order.findOne({
      where: { orderId },
      attributes: [
        "orderId",
        "price",
        "totalPrice",
        "totalPriceVAT",
        "status",
        "rejectReason",
        "customerId",
        "productId",
        "userId",
        "quantityCustomer",
        "orderSortValue",
        "isEscalated",
      ],
      include: [
        {
          model: Customer,
          attributes: ["customerId", "customerName"],
          include: [
            {
              model: CustomerPayment,
              as: "payment",
              attributes: [
                "cusPaymentId",
                "customerId",
                "debtLimit",
                "hasCredit",
                "paymentType",
                "closingDays",
                "paymentTermDays",
              ],
            },
          ],
        },
        {
          model: Product,
          attributes: ["productId", "typeProduct"],
        },
        { model: Box, as: "box" },
        { model: User, attributes: ["fullName", "department"] },
      ],
      lock: transaction.LOCK.UPDATE,
      transaction,
    });
  },

  //===============================ADMIN USER=====================================

  getAllUser: async () => {
    return await User.findAll({
      where: { role: { [Op.ne]: "admin" } },
      attributes: { exclude: ["password", "createdAt", "updatedAt"] },
      order: [
        [Sequelize.literal("CASE WHEN role = 'manager' THEN 0 ELSE 1 END"), "ASC"],
        ["department", "ASC"],
      ],
    });
  },

  getUserByPk: async (userId: number, transaction?: Transaction) => {
    return await User.findByPk(userId, {
      attributes: { exclude: ["password", "createdAt", "updatedAt"] },
      transaction,
    });
  },

  //===============================PAPER CODE=====================================
  getAllSupplierPaperCode: async () => {
    return await SupplierPaperCodes.findAll({
      attributes: { exclude: ["createdAt", "updatedAt"] },
      include: [
        {
          model: Suppliers,
          attributes: ["supplierName", "supplierCode", "grade"],
          where: { isActive: true },
        },
        { model: PaperTypes, attributes: ["paperName", "paperCode"] },
      ],
      order: [[Suppliers, "supplierName", "ASC"]],
    });
  },

  getPaperClassification: async ({ page, pageSize }: { page: number; pageSize: number }) => {
    return await PaperClassifications.findAndCountAll({
      attributes: { exclude: ["createdAt", "updatedAt"] },
      include: [
        { model: PaperBasisWeights, attributes: ["basisWeight"], as: "basisWeight" },
        {
          model: SupplierPaperCodes,
          attributes: ["companyCode"],
          as: "supplierPaper",
          include: [
            {
              model: Suppliers,
              attributes: ["supplierName", "supplierCode", "grade"],
              required: false,
              where: { isActive: true },
            },
            { model: PaperTypes, attributes: ["paperName", "paperCode"] },
          ],
        },
      ],

      offset: (page - 1) * pageSize,
      limit: pageSize,
      order: [
        [{ model: SupplierPaperCodes, as: "supplierPaper" }, Suppliers, "supplierName", "ASC"],
        [{ model: PaperBasisWeights, as: "basisWeight" }, "basisWeight", "ASC"],
      ],
    });
  },
};
