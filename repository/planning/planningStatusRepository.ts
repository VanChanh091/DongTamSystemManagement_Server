import { Op, Sequelize, Transaction } from "sequelize";
import { Box } from "../../models/order/box";
import { Order } from "../../models/order/order";
import { Product } from "../../models/product/product";
import { Customer } from "../../models/customer/customer";
import { PlanningBoxTime } from "../../models/planning/planningBoxMachineTime";
import { PlanningPaper, planningPaperStatus } from "../../models/planning/planningPaper";
import { InventoryTransfers } from "../../models/warehouse/inventory/inventoryTransfers";
import { CrudHelper } from "../helper/crud.helper.repository";

export const planningStatusRepository = {
  //====================================PLANNING ORDER========================================
  getOrderAccept: async (type: string) => {
    const whereOrder: any = { status: "accept" };

    //flag use to inner join or left join with PlanningPaper
    let isPlanningRequired = false;

    //lọc theo planned/unplanned
    if (type === "planned") {
      isPlanningRequired = true;
    } else if (type === "unplanned") {
      whereOrder["$PlanningPapers.planningId$"] = { [Op.is]: null };
      isPlanningRequired = false;
    } else if (type === "partial") {
      whereOrder[Op.and] = [{ "$PlanningPapers.planningId$": { [Op.ne]: null } }];
      isPlanningRequired = true;
    }

    const orders = await Order.findAll({
      where: whereOrder,
      attributes: {
        exclude: [
          "lengthPaperCustomer",
          "paperSizeCustomer",
          "quantityCustomer",
          "acreage",
          "price",
          "pricePaper",
          "discount",
          "profit",
          "vat",
          "rejectReason",
          "createdAt",
          "updatedAt",
        ],
      },
      include: [
        {
          model: Customer,
          attributes: ["customerName", "companyName"],
        },
        { model: Product, attributes: ["typeProduct", "productName"] },
        {
          model: PlanningPaper,
          attributes: ["planningId", "runningPlan", "qtyProduced"],
          required: isPlanningRequired,
        },
      ],
      order: [
        ["orderSortValue", "ASC"],
        ["dateRequestShipping", "ASC"],
      ],
      subQuery: false,
    });

    if (type !== "partial" || orders.length === 0) {
      return orders;
    }

    const orderIds = orders.map((o) => o.orderId);
    const transferTotals: any[] = await InventoryTransfers.findAll({
      where: { targetId: { [Op.in]: orderIds } },
      attributes: [
        "targetId",
        [Sequelize.fn("SUM", Sequelize.col("qtyTransfers")), "totalTransferred"],
      ],
      group: ["targetId"],
      raw: true,
    });

    const transferredMap = new Map<string, number>();
    for (const row of transferTotals) {
      transferredMap.set(row.targetId, Number(row.totalTransferred || 0));
    }

    return orders.filter((order: any) => {
      const totalRunningPlan = (order.PlanningPapers || []).reduce(
        (sum: number, p: any) => sum + Number(p.runningPlan || 0),
        0,
      );
      const totalTransferred = transferredMap.get(order.orderId) || 0;
      return totalRunningPlan + totalTransferred < Number(order.quantityManufacture || 0);
    });
  },

  findOrderById: async (orderId: string, transaction: Transaction) => {
    return await Order.findOne({
      where: { orderId },
      attributes: {
        exclude: [
          "lengthPaperCustomer",
          "paperSizeCustomer",
          "acreage",
          "dvt",
          "price",
          "discount",
          "profit",
          "vat",
          "totalPriceVAT",
          "rejectReason",
          "createdAt",
          "updatedAt",
        ],
      },
      include: [
        {
          model: Customer,
          attributes: ["customerName", "companyName"],
        },
        { model: Product, attributes: ["typeProduct", "productName"] },
        { model: Box, as: "box" },
        { model: PlanningPaper, attributes: ["planningId", "runningPlan"] },
      ],
      transaction,
    });
  },

  createPlanningBoxTime: async (machineTimes: any[], transaction: Transaction) => {
    return await PlanningBoxTime.bulkCreate(machineTimes, { validate: true, transaction });
  },

  //====================================PLANNING STOP========================================

  getStopByIds: async (planningIds: number[], transaction?: Transaction) => {
    return PlanningPaper.findAll({
      where: { planningId: { [Op.in]: planningIds } },
      attributes: [
        "planningId",
        "dayCompleted",
        "dayStart",
        "timeRunning",
        "status",
        "sortPlanning",
      ],
      transaction,
    });
  },

  updateStatusPlanning: async ({
    planningIds,
    action,
    transaction,
  }: {
    planningIds: number[];
    action: planningPaperStatus;
    transaction: Transaction;
  }) => {
    const data =
      action === "planning"
        ? {
            status: action,
            dayCompleted: null,
            dayStart: null,
            timeRunning: null,
            sortPlanning: null,
          }
        : { status: action };

    return CrudHelper.updateData({
      model: PlanningPaper,
      data,
      options: { where: { planningId: { [Op.in]: planningIds } }, transaction },
    });
  },
};
