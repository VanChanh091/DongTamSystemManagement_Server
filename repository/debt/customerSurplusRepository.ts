import { FindOptions, Op, Sequelize, Transaction, WhereOptions } from "sequelize";
import { CustomerSurplus } from "../../models/customer/customerSurplus";
import { Customer } from "../../models/customer/customer";
import { DebtDeductionRequest } from "../../models/debt/debtDeductionRequest";

export const customerSurplusRepo = {
  buldSurplusOptions: ({
    page,
    pageSize,
    customerId,
    status,
    sourceType,
  }: {
    page: number;
    pageSize: number;
    customerId?: string;
    status?: string;
    sourceType?: string;
  }): FindOptions => {
    const whereCondition: WhereOptions = {};
    if (customerId) whereCondition.customerId = customerId;
    if (status) whereCondition.status = status;
    if (sourceType) whereCondition.sourceType = sourceType;

    const queryOptions: FindOptions = {
      where: whereCondition,
      include: [
        { model: Customer, attributes: ["customerId", "customerName", "companyName"] },
        {
          model: DebtDeductionRequest,
          as: "request",
          required: false,
          attributes: ["requestId", "requestType", "amountRequested", "requestedBy", "approvedBy"],
        },
      ],
    };

    if (page && pageSize) {
      queryOptions.offset = (page - 1) * pageSize;
      queryOptions.limit = pageSize;
      queryOptions.order = [
        ["createdAt", "DESC"],
        ["surplusId", "DESC"],
      ];
    }

    return queryOptions;
  },

  //get amount avaiable for customer (amount >= 1)
  getAvailableByCustomer: async ({
    customerId,
    transaction,
    lock,
  }: {
    customerId: string;
    transaction: Transaction;
    lock: FindOptions["lock"];
  }) => {
    return await CustomerSurplus.findAll({
      where: {
        customerId,
        status: "available",
        remainingAmount: { [Op.gte]: 1 },
      },
      order: [
        ["createdAt", "ASC"],
        ["surplusId", "ASC"],
      ],
      transaction,
      lock,
    });
  },

  getSurplusByIds: async ({
    surplusIds,
    transaction,
    lock,
  }: {
    surplusIds: number[];
    transaction?: Transaction;
    lock?: FindOptions["lock"];
  }) => {
    if (surplusIds.length === 0) return [];

    return await CustomerSurplus.findAll({
      where: { surplusId: { [Op.in]: surplusIds } },
      transaction,
      lock,
    });
  },

  /**
   * Tổng số tiền cọc ORDER_DEPOSIT đã từng được giải phóng sang CustomerSurplus theo requestId.
   * Dùng initialAmount (không đổi khi đã tiêu) để chống giải phóng trùng hoặc chi trùng cọc cũ.
   */
  sumReleasedByRequestIds: async ({
    requestIds,
    transaction,
  }: {
    requestIds: number[];
    transaction?: Transaction;
  }): Promise<Map<number, number>> => {
    const map = new Map<number, number>();
    if (requestIds.length === 0) return map;

    const rows = await CustomerSurplus.findAll({
      where: {
        requestId: { [Op.in]: requestIds },
        sourceType: "ORDER_DEPOSIT",
      },
      attributes: [
        "requestId",
        [Sequelize.fn("SUM", Sequelize.col("initialAmount")), "totalReleased"],
      ],
      group: ["requestId"],
      raw: true,
      transaction,
    });

    // Convert the result to a Map for easier access
    for (const row of rows as any[]) {
      if (row.requestId) {
        map.set(Number(row.requestId), Number(row.totalReleased || 0));
      }
    }

    return map;
  },

  getSurplusBalancesByCustomers: async ({
    customerIds,
    transaction,
  }: {
    customerIds: string[];
    transaction?: Transaction;
  }): Promise<Map<string, number>> => {
    const map = new Map<string, number>();
    if (customerIds.length === 0) return map;

    const rows = await CustomerSurplus.findAll({
      where: {
        customerId: { [Op.in]: customerIds },
        status: "available",
        remainingAmount: { [Op.gte]: 1 },
      },
      attributes: [
        "customerId",
        [Sequelize.fn("SUM", Sequelize.col("remainingAmount")), "totalSurplus"],
      ],
      group: ["customerId"],
      raw: true,
      transaction,
    });

    // Convert the result to a Map for easier access
    for (const row of rows as any[]) {
      map.set(row.customerId, Number(row.totalSurplus || 0));
    }
    return map;
  },
};
