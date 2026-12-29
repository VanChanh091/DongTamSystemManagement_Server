import { Customer } from "../../models/customer/customer";
import { FindOptions, Includeable, Op, Transaction } from "sequelize";
import { DebtDeductionRequest } from "../../models/debt/debtDeductionRequest";

export const debtDeductionRepository = {
  buildDebtDeductionOptions: ({
    page,
    pageSize,
    isExport = false,
    status,
    filterUserId,
    requestType,
    whereCondition,
  }: {
    page?: number;
    pageSize?: number;
    isExport?: boolean;
    status?: string[];
    filterUserId?: number;
    requestType?: string;
    whereCondition?: any;
  }) => {
    const debtCondition: any = whereCondition ? { ...whereCondition } : {};

    if (!whereCondition && status) debtCondition.status = { [Op.in]: status };
    if (filterUserId) debtCondition.userId = filterUserId;
    if (requestType) debtCondition.requestType = requestType;

    const queryOptions: FindOptions = {
      where: debtCondition,
      attributes: { exclude: ["updatedAt"] },
      include: [{ model: Customer, attributes: ["customerId", "customerName", "companyName"] }],
    };

    if (!isExport && page && pageSize) {
      queryOptions.offset = (page - 1) * pageSize;
      queryOptions.limit = pageSize;
      queryOptions.order = [["createdAt", "DESC"]];
    }

    if (isExport) {
      queryOptions.raw = true;
      queryOptions.nest = true;
    }

    return queryOptions;
  },

  getDebtDeductionById: async ({
    requestId,
    options,
  }: {
    requestId: number;
    options?: {
      transaction?: Transaction;
      lock?: FindOptions["lock"];
      includeCustomer?: boolean;
    };
  }) => {
    const include: Includeable[] = [];
    if (options?.includeCustomer) {
      include.push({
        model: Customer,
        attributes: ["customerId", "customerName", "companyName"],
      });
    }

    return await DebtDeductionRequest.findByPk(requestId, {
      include: include.length > 0 ? include : undefined,
      lock: options?.lock,
      transaction: options?.transaction,
    });
  },

  getDebtDeductionByIds: async ({
    requestIds,
    options,
  }: {
    requestIds: number[];
    options?: {
      transaction?: Transaction;
      lock?: FindOptions["lock"];
      includeCustomer?: boolean;
    };
  }) => {
    const include: Includeable[] = [];
    if (options?.includeCustomer) {
      include.push({
        model: Customer,
        attributes: ["customerId", "customerName", "companyName"],
      });
    }

    return await DebtDeductionRequest.findAll({
      where: { requestId: { [Op.in]: requestIds } },
      include: include.length > 0 ? include : undefined,
      lock: options?.lock,
      transaction: options?.transaction,
    });
  },

  deleteById: (requestId: number, transaction?: Transaction) => {
    return DebtDeductionRequest.destroy({
      where: { requestId },
      transaction,
    });
  },

  getDebtDeductionByOrderGroup: async ({
    customerId,
    groupCodes,
    transaction,
  }: {
    customerId: string;
    groupCodes: string[];
    transaction: Transaction;
  }) => {
    return await DebtDeductionRequest.findAll({
      where: {
        customerId,
        orderGroupCode: { [Op.in]: groupCodes },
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
  },

  getDepositRequestIdsByIds: async ({
    requestIds,
    transaction,
  }: {
    requestIds: number[];
    transaction?: Transaction;
  }): Promise<number[]> => {
    if (requestIds.length === 0) return [];
    const rows = await DebtDeductionRequest.findAll({
      where: {
        requestId: { [Op.in]: requestIds },
        requestType: "ORDER_DEPOSIT",
      },
      attributes: ["requestId"],
      raw: true,
      transaction,
    });
    return rows.map((r) => r.requestId);
  },

  getDepositOrderGroupsByIds: async ({
    requestIds,
    transaction,
  }: {
    requestIds: number[];
    transaction?: Transaction;
  }): Promise<Array<{ requestId: number; orderGroupCode: string }>> => {
    if (requestIds.length === 0) return [];
    const rows = await DebtDeductionRequest.findAll({
      where: { requestId: { [Op.in]: requestIds }, requestType: "ORDER_DEPOSIT" },
      attributes: ["requestId", "orderGroupCode"],
      raw: true,
      transaction,
    });

    return rows.flatMap((r) => {
      const code = typeof r.orderGroupCode === "string" ? r.orderGroupCode.trim() : "";
      return code ? [{ requestId: Number(r.requestId), orderGroupCode: code }] : [];
    });
  },

  //------------------------MEILISEARCH-----------------------------
  buildMeiliDebtDeductionOptions: ({
    whereCondition,
    transaction,
  }: {
    whereCondition?: any;
    transaction?: Transaction;
  }): FindOptions => ({
    where: whereCondition,
    attributes: [
      "requestId",
      "requestType",
      "status",
      "userId",
      "orderGroupCode",
      "requestedBy",
      "createdAt",
    ],
    include: [{ model: Customer, attributes: ["customerName"] }],
    order: [["createdAt", "DESC"]],
    raw: true,
    nest: true,
    transaction,
  }),

  syncDebtDeductionForMeili: async (requestId: number, transaction?: Transaction) => {
    return await DebtDeductionRequest.findOne(
      debtDeductionRepository.buildMeiliDebtDeductionOptions({
        whereCondition: { requestId, status: "approved" },
        transaction,
      }),
    );
  },

  syncAllDebtDeductionsForMeili: async () => {
    return await DebtDeductionRequest.findAll(
      debtDeductionRepository.buildMeiliDebtDeductionOptions({
        whereCondition: { status: "approved" },
      }),
    );
  },
};
