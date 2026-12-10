import { User } from "../models/user/user";
import { Order } from "../models/order/order";
import { Vehicle } from "../models/admin/vehicle";
import { Product } from "../models/product/product";
import { Customer } from "../models/customer/customer";
import { FindOptions, Op, Transaction } from "sequelize";
import { PlanningBox } from "../models/planning/planningBox";
import { DeliveryPlan } from "../models/delivery/deliveryPlan";
import { PlanningPaper } from "../models/planning/planningPaper";
import { Inventory } from "../models/warehouse/inventory/inventory";
import { PlanningBoxTime } from "../models/planning/planningBoxMachineTime";
import { OutboundDetail } from "../models/warehouse/outbound/outboundDetail";
import { DeliveryItem, statusDeliveryItem } from "../models/delivery/deliveryItem";
import { DeliveryRequest, statusDelivery } from "../models/delivery/deliveryRequest";

export const deliveryRepository = {
  //================================PLANNING ESTIMATE TIME==================================
  buildPlanningEstimateOptions: ({
    whereCondition,
    userId,
    all = "false",
    dayStart,
    isSearch,
  }: {
    whereCondition?: any;
    userId?: number;
    all?: string;
    dayStart: Date;
    isSearch: boolean;
  }): FindOptions => {
    const queryOptions: FindOptions = {
      where: whereCondition,
      raw: true,
      nest: true,
      attributes: [
        "planningId",
        "dayStart",
        "dayReplace",
        "matEReplace",
        "matBReplace",
        "matCReplace",
        "matAReplace",
        "matE2Replace",
        "songEReplace",
        "songBReplace",
        "songCReplace",
        "songAReplace",
        "songE2Replace",
        "qtyProduced",
        "hasBox",
        "timeRunning",
        "orderId",
        "status",
        "deliveryPlanned",
      ],
      include: [
        {
          model: Order,
          required: true,
          attributes: [
            "orderId",
            "dayReceiveOrder",
            "dateRequestShipping",
            "QC_box",
            "paperSizeManufacture",
            "lengthPaperManufacture",
            "quantityCustomer",
            "dvt",
            "isBox",
            "volume",
            "instructSpecial",
            "orderIdCustomer",
            "note",
            "orderSortValue",
            "customerId",
            "productId",
            "userId",
          ],
          include: [
            { model: Customer, attributes: ["customerName"] },
            { model: Product, attributes: ["productName"] },
            { model: User, where: all === "true" ? {} : { userId }, attributes: ["fullName"] },
            { model: Inventory, attributes: ["qtyInventory", "totalQtyOutbound"] },
          ],
        },
        {
          model: PlanningBox,
          required: false,
          attributes: ["planningBoxId"],
        },
      ],
    };

    if (!isSearch) {
      queryOptions.order = [
        [{ model: Order, as: "Order" }, { model: Customer, as: "Customer" }, "customerName", "ASC"],
        [{ model: Order, as: "Order" }, "orderSortValue", "ASC"],
      ];
      queryOptions.limit = 500;
    }

    return queryOptions;
  },

  getPlanningEstimateTime: async ({
    dayStart,
    userId,
    all,
  }: {
    dayStart: Date;
    userId: number;
    all: string;
  }) => {
    const plannings = await PlanningPaper.findAll(
      deliveryRepository.buildPlanningEstimateOptions({
        whereCondition: {
          dayStart: { [Op.lte]: dayStart },
          status: { [Op.notIn]: ["stop", "cancel"] },
          deliveryPlanned: { [Op.in]: ["none", "pending", "planned"] },
        },
        userId,
        all,
        dayStart,
        isSearch: false,
      }),
    );
    return attachBoxTimesRaw(plannings, dayStart);
  },

  getPlanningEstimateByField: async ({
    planningIds,
    dayStart,
    all,
  }: {
    planningIds: number[];
    dayStart: Date;
    all: string;
  }) => {
    const plannings = await PlanningPaper.findAll(
      deliveryRepository.buildPlanningEstimateOptions({
        whereCondition: {
          planningId: { [Op.in]: planningIds },
          dayStart: { [Op.lte]: dayStart },
        },
        dayStart,
        all,
        isSearch: true,
      }),
    );
    return attachBoxTimesRaw(plannings, dayStart);
  },

  getPaperWaitingRegister: async (planningId: number, transaction: Transaction) => {
    return await PlanningPaper.findOne({
      where: { planningId, deliveryPlanned: { [Op.ne]: "delivered" } },
      include: [
        {
          model: Order,
          attributes: ["quantityCustomer", "lengthPaperCustomer", "paperSizeCustomer", "flute"],
        },
      ],
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
  },

  getPaperWaitingClose: async (planningId: number | number[], transaction: Transaction) => {
    return await PlanningPaper.findAll({
      where: { planningId, deliveryPlanned: { [Op.ne]: "delivered" } },
      include: [
        {
          model: Order,
          attributes: ["quantityCustomer", "lengthPaperCustomer", "paperSizeCustomer", "flute"],
        },
      ],
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
  },

  //=================================PLANNING DELIVERY=====================================

  getDeliveryRequest: async ({
    isSearch,
    requestId,
  }: {
    isSearch?: string;
    requestId?: number[];
  }) => {
    const whereCondition: any = { status: "requested" };

    if (requestId && isSearch === "true") {
      whereCondition.requestId = { [Op.in]: requestId };
    }

    return await DeliveryRequest.findAll({
      where: whereCondition,
      attributes: ["requestId", "qtyRegistered", "volume", "note", "status", "planningId"],
      include: [
        {
          model: PlanningPaper,
          required: true,
          attributes: [
            "planningId",
            "lengthPaperPlanning",
            "sizePaperPLaning",
            "dayStart",
            "timeRunning",
          ],
          include: [
            {
              model: Order,
              required: true,
              attributes: [
                "orderId",
                "quantityCustomer",
                "dayReceiveOrder",
                "flute",
                "QC_box",
                "orderSortValue",
              ],
              include: [
                { model: Customer, required: true, attributes: ["customerName"] },
                { model: Product, required: true, attributes: ["productName"] },
                { model: Inventory, attributes: ["qtyInventory", "totalQtyOutbound"] },
              ],
            },
          ],
        },
      ],
      order: [
        [PlanningPaper, Order, Customer, "customerName", "ASC"],
        [PlanningPaper, Order, "orderSortValue", "ASC"],
      ],
    });
  },

  getDeliveryPlanByDate: async (deliveryDate: Date) => {
    return await DeliveryPlan.findOne({
      where: { deliveryDate },
      attributes: ["deliveryId", "deliveryDate"],
      include: [
        {
          model: DeliveryItem,
          attributes: {
            exclude: ["createdAt", "updatedAt", "recipient", "dayRequested", "dayCompleted"],
          },
          include: [
            {
              model: DeliveryRequest,
              attributes: ["requestId", "volume", "qtyRegistered", "note"],
              include: [
                {
                  model: PlanningPaper,
                  attributes: [
                    "planningId",
                    "lengthPaperPlanning",
                    "sizePaperPLaning",
                    "dayStart",
                    "timeRunning",
                  ],
                  include: [
                    {
                      model: Order,
                      attributes: [
                        "orderId",
                        "dayReceiveOrder",
                        "flute",
                        "QC_box",
                        "orderSortValue",
                      ],
                      include: [
                        { model: Customer, attributes: ["customerName"] },
                        { model: Product, attributes: ["productName"] },
                        { model: Inventory, attributes: ["qtyInventory", "totalQtyOutbound"] },
                      ],
                    },
                  ],
                },
              ],
            },
            { model: Vehicle, attributes: ["vehicleName", "licensePlate"] },
            { model: OutboundDetail, attributes: ["outboundQty"] },
          ],
        },
      ],
      order: [[DeliveryItem, "idxOrder", "ASC"]],
    });
  },

  getDeliveryPlanByIds: async ({
    requestId,
    transaction,
  }: {
    requestId: number | number[];
    transaction: Transaction;
  }) => {
    return await DeliveryRequest.findAll({
      where: { requestId, status: { [Op.ne]: "scheduled" } },
      attributes: ["requestId", "status", "planningId"],
      include: [{ model: PlanningPaper, attributes: ["planningId", "deliveryPlanned"] }],
      transaction,
    });
  },

  findOneDeliveryPlanByDate: async (deliveryDate: Date, transaction: Transaction) => {
    return await DeliveryPlan.findOne({
      where: { deliveryDate: new Date(deliveryDate) },
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
  },

  findOrCreateDeliveryPlan: async (deliveryDate: Date, transaction: Transaction) => {
    return await DeliveryPlan.findOrCreate({
      where: { deliveryDate: new Date(deliveryDate) },
      include: [
        {
          model: DeliveryItem,
          attributes: { exclude: ["createdAt", "updatedAt"] },
          include: [{ model: DeliveryRequest, attributes: ["requestId", "planningId"] }],
        },
      ],
      transaction,
    });
  },

  destroyItemById: async (itemIds: number[], transaction: Transaction) => {
    return await DeliveryItem.destroy({
      where: { deliveryItemId: { [Op.in]: itemIds } },
      transaction,
    });
  },

  updateDeliveryItemById: async ({
    statusUpdate,
    whereCondition,
    transaction,
  }: {
    statusUpdate: statusDeliveryItem;
    whereCondition: any;
    transaction: Transaction;
  }) => {
    return await DeliveryItem.update(
      { status: statusUpdate },
      { where: whereCondition, transaction },
    );
  },

  updateRequestStatus: async (
    requestIds: number[],
    status: statusDelivery,
    transaction?: Transaction,
  ) => {
    return await DeliveryRequest.update(
      { status },
      {
        where: { requestId: requestIds },
        transaction,
      },
    );
  },

  bulkUpsert: async (item: any, transaction: Transaction) => {
    return await DeliveryItem.bulkCreate(item, {
      updateOnDuplicate: ["deliveryId", "vehicleId", "sequence", "status", "idxOrder"],
      transaction,
    });
  },

  //------------------------MEILISEARCH-----------------------------
  buildMeiliDeliveryRequestOptions: ({
    whereCondition,
    transaction,
  }: {
    whereCondition?: any;
    transaction?: Transaction;
  }): FindOptions => {
    const queryOptions: FindOptions = {
      where: whereCondition,
      raw: true,
      nest: true,
      attributes: ["requestId", "status"],
      include: [
        {
          model: PlanningPaper,
          attributes: ["planningId"],
          include: [
            {
              model: Order,
              attributes: ["orderId"],
              include: [{ model: Customer, attributes: ["customerName"] }],
            },
          ],
        },
        { model: User, attributes: ["fullName"] },
      ],
      transaction,
    };

    return queryOptions;
  },

  syncDeliveryRequestForMeili: async (requestId: number, transaction: Transaction) => {
    return await DeliveryRequest.findOne(
      deliveryRepository.buildMeiliDeliveryRequestOptions({
        whereCondition: { requestId },
        transaction,
      }),
    );
  },

  syncManyDeliveryRequestForMeili: async (
    requestIds: number | number[],
    transaction?: Transaction,
  ) => {
    return await DeliveryRequest.findAll(
      deliveryRepository.buildMeiliDeliveryRequestOptions({
        whereCondition: { requestId: { [Op.in]: requestIds } },
        transaction,
      }),
    );
  },

  syncAllDeliveryRequestForMeili: async ({ whereCondition }: { whereCondition?: any }) => {
    return await DeliveryRequest.findAll(
      deliveryRepository.buildMeiliDeliveryRequestOptions({ whereCondition }),
    );
  },

  //=================================SCHEDULE DELIVERY=====================================

  getAllDeliveryPlanByDate: async ({
    deliveryDate,
    status,
    itemStatus,
  }: {
    deliveryDate: Date;
    status?: string | string[];
    itemStatus?: string[];
  }) => {
    const whereCondition: any = { deliveryDate: new Date(deliveryDate) };

    if (status) {
      whereCondition.status = { [Op.in]: Array.isArray(status) ? status : [status] };
    }

    const itemWhereCondition: any = {};
    if (itemStatus) {
      itemWhereCondition.status = { [Op.in]: itemStatus };
    }

    return await DeliveryPlan.findAll({
      attributes: { exclude: ["createdAt", "updatedAt"] },
      where: whereCondition,
      order: [
        [DeliveryItem, "sequence", "ASC"],
        [DeliveryItem, "idxOrder", "ASC"],
      ],
      include: [
        {
          model: DeliveryItem,
          where: Object.keys(itemWhereCondition).length > 0 ? itemWhereCondition : undefined,
          attributes: { exclude: ["createdAt", "updatedAt"] },
          include: [
            {
              model: DeliveryRequest,
              attributes: { exclude: ["status", "userId", "planningId", "createdAt", "updatedAt"] },
              include: [
                {
                  model: PlanningPaper,
                  attributes: ["planningId", "hasBox"],
                  include: [
                    {
                      model: Order,
                      attributes: [
                        "orderId",
                        "dayReceiveOrder",
                        "flute",
                        "QC_box",
                        "day",
                        "matE",
                        "matB",
                        "matC",
                        "matA",
                        "matE2",
                        "songE",
                        "songB",
                        "songC",
                        "songA",
                        "songE2",
                        "quantityCustomer",
                        "lengthPaperCustomer",
                        "paperSizeCustomer",
                        "lengthPaperManufacture",
                        "paperSizeManufacture",
                        "dvt",
                        "orderIdCustomer",
                        "isFSC",
                      ],
                      include: [
                        { model: Customer, attributes: ["customerName"] },
                        { model: Product, attributes: ["productName"] },
                        { model: Inventory, attributes: ["totalQtyOutbound"] },
                      ],
                    },
                  ],
                },
              ],
            },
            { model: OutboundDetail, attributes: ["outboundQty"] },
            { model: Vehicle, attributes: ["vehicleId", "vehicleName", "vehicleHouse"] },
          ],
        },
      ],
    });
  },

  deliveryCount: async (deliveryId: number, transaction: Transaction) => {
    return await DeliveryItem.count({
      where: {
        deliveryId,
        status: { [Op.notIn]: ["completed", "cancelled"] },
      },
      transaction,
    });
  },

  getDeliveryItemByIds: async (itemIds: number[], transaction: Transaction) => {
    return await DeliveryItem.findAll({
      where: { deliveryItemId: itemIds },
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
  },

  getDeliveryItemToUpdateStatus: async (itemIds: number[], transaction: Transaction) => {
    return await DeliveryItem.findAll({
      where: { deliveryItemId: { [Op.in]: itemIds } },
      attributes: { exclude: ["createdAt", "updatedAt"] },
      include: [
        {
          model: DeliveryRequest,
          attributes: ["requestId"],
          include: [
            {
              model: PlanningPaper,
              attributes: ["planningId", "hasBox", "orderId"],
              include: [{ model: PlanningBox, attributes: ["planningBoxId"] }],
            },
          ],
        },
      ],
      transaction,
    });
  },

  //start auto complete
  getDeliveryItemsById: async (deliveryItemId: number) => {
    return await DeliveryItem.findOne({
      where: { deliveryItemId, status: { [Op.notIn]: ["cancelled", "completed"] } },
      attributes: { exclude: ["createdAt", "updatedAt", "sequence", "idxOrder"] },
      include: [
        {
          model: DeliveryRequest,
          required: true,
          attributes: { exclude: ["createdAt", "updatedAt", "status", "userId", "volume"] },
          include: [
            {
              model: PlanningPaper,
              attributes: ["planningId", "orderId"],
              required: true,
              include: [
                {
                  model: Order,
                  required: true,
                  attributes: [
                    "orderId",
                    "dayReceiveOrder",
                    "lengthPaperManufacture",
                    "paperSizeManufacture",
                  ],
                  include: [{ model: Customer, attributes: ["companyName"] }],
                },
              ],
            },
          ],
        },
        { model: Vehicle, attributes: ["vehicleName"] },
      ],
    });
  },

  searchOrderIdInDeliveryItem: async (keyword: string) => {
    return await DeliveryItem.findAll({
      where: { status: { [Op.notIn]: ["cancelled", "completed"] } },
      attributes: ["deliveryItemId"],
      include: [
        { model: DeliveryPlan, attributes: ["deliveryDate"] },
        {
          model: DeliveryRequest,
          required: true,
          attributes: ["requestId"],
          include: [
            {
              model: PlanningPaper,
              attributes: ["planningId", "orderId"],
              required: true,
              include: [
                {
                  model: Order,
                  where: { orderId: { [Op.startsWith]: keyword } },
                  required: true,
                  attributes: [
                    "orderId",
                    "dayReceiveOrder",
                    "lengthPaperManufacture",
                    "paperSizeManufacture",
                  ],
                  include: [{ model: Customer, attributes: ["customerName"] }],
                },
              ],
            },
          ],
        },
      ],
    });
  },
  //end auto complete
};

const attachBoxTimesRaw = async (plannings: any[], dayStart: Date) => {
  const boxIds: number[] = [];
  for (const p of plannings) {
    p.hasBox = Boolean(p.hasBox);
    if (p.Order) {
      p.Order.isBox = Boolean(p.Order.isBox);
      if (p.Order.Inventory?.inventoryId == null) {
        p.Order.Inventory = null;
      }
    }
    if (p.PlanningBox?.planningBoxId == null) {
      p.PlanningBox = null;
    } else {
      boxIds.push(p.PlanningBox.planningBoxId);
    }
  }
  if (boxIds.length === 0) return plannings;

  const boxTimes = await PlanningBoxTime.findAll({
    where: {
      planningBoxId: { [Op.in]: boxIds },
      dayStart: { [Op.lte]: dayStart },
      timeRunning: { [Op.ne]: null },
    },
    attributes: ["planningBoxId", "timeRunning", "dayStart", "qtyProduced", "machine"],
    raw: true,
  });

  const boxTimeMap = new Map<number, any[]>();
  for (const bt of boxTimes) {
    const list = boxTimeMap.get(bt.planningBoxId);
    if (list) list.push(bt);
    else boxTimeMap.set(bt.planningBoxId, [bt]);
  }
  for (const p of plannings) {
    if (p.PlanningBox) {
      p.PlanningBox.boxTimes = boxTimeMap.get(p.PlanningBox.planningBoxId) ?? [];
    }
  }
  return plannings;
};
