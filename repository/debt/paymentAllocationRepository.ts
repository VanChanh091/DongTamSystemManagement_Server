import { Customer } from "../../models/customer/customer";
import { CustomerSurplus } from "../../models/customer/customerSurplus";
import { dayjsUtc, VN_TZ } from "../../assets/configs/dayjs/dayjs.config";
import { DebtDeductionRequest } from "../../models/debt/debtDeductionRequest";
import { OutboundHistory } from "../../models/warehouse/outbound/outboundHistory";
import { FindOptions, Op, Sequelize, Transaction, WhereOptions } from "sequelize";
import { PaymentAllocation } from "../../models/warehouse/payment/paymentAllocation";

export const paymentAllocationRepository = {
  getOutboundAllocationHistory: async (outboundId: number) => {
    return await PaymentAllocation.findAll({
      where: { outboundId },
      attributes: ["allocationId", "surplusId", "amountAllocation", "paymentMethod", "createdAt"],
      include: [
        {
          model: CustomerSurplus,
          as: "surplus",
          attributes: ["note"],
          required: false,
        },
      ],
      raw: true,
      nest: true,
      order: [
        ["createdAt", "ASC"],
        ["allocationId", "ASC"],
      ],
    });
  },

  buildAllocationQuery: ({
    fromDate,
    toDate,
    customerId,
    search,
    isExport = false,
  }: {
    fromDate?: string | Date;
    toDate?: string | Date;
    customerId?: number;
    search?: string;
    isExport?: boolean;
  }): FindOptions => {
    const where: WhereOptions = {};

    if (fromDate && toDate) {
      const start = dayjsUtc.tz(fromDate, VN_TZ).startOf("day").toDate();
      const end = dayjsUtc.tz(toDate, VN_TZ).endOf("day").toDate();
      where.createdAt = { [Op.between]: [start, end] };
    }

    if (customerId) where.customerId = customerId;

    const outboundWhere: WhereOptions = {};
    if (search && search.trim() !== "") {
      outboundWhere.outboundSlipCode = { [Op.like]: `%${search.trim()}%` };
    }

    const queryOptions: FindOptions = {
      where,
      include: [
        {
          model: OutboundHistory,
          as: "outbound",
          attributes: [
            "outboundId",
            "outboundSlipCode",
            "dateOutbound",
            "totalPricePayment",
            "status",
          ],
          where: Object.keys(outboundWhere).length > 0 ? outboundWhere : undefined,
          required: Object.keys(outboundWhere).length > 0,
        },
        {
          model: Customer,
          attributes: ["customerId", "customerName", "companyName"],
        },
        {
          model: DebtDeductionRequest,
          as: "debtDeduction",
          required: false,
          attributes: ["requestId", "requestedBy", "approvedBy"],
        },
      ],
      order: [["createdAt", "DESC"]],
    };

    if (isExport) {
      queryOptions.raw = true;
      queryOptions.nest = true;
    }

    return queryOptions;
  },

  getPaymentAllocationById: async ({
    requestIds,
    transaction,
  }: {
    requestIds: number[];
    transaction: Transaction;
  }) => {
    return await PaymentAllocation.findAll({
      attributes: [
        "requestId",
        [Sequelize.fn("SUM", Sequelize.col("amountAllocation")), "totalAllocated"],
      ],
      where: { requestId: { [Op.in]: requestIds } },
      group: ["requestId"],
      raw: true,
      transaction,
    });
  },

  getAllocationsByOutboundId: async ({
    outboundId,
    transaction,
    lock,
  }: {
    outboundId: number;
    transaction?: Transaction;
    lock?: FindOptions["lock"];
  }) => {
    return await PaymentAllocation.findAll({
      where: { outboundId },
      attributes: [
        "allocationId",
        "requestId",
        "surplusId",
        "amountAllocation",
        "paymentMethod",
        "allocatedAt",
        "createdAt",
      ],
      order: [["allocationId", "ASC"]],
      transaction,
      lock,
    });
  },

  findOutboundByPkForUpdate: async ({
    outboundId,
    transaction,
  }: {
    outboundId: number;
    transaction: Transaction;
  }) => {
    return await OutboundHistory.findByPk(outboundId, {
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
  },

  deleteAllocationsByIds: async ({
    allocationIds,
    transaction,
  }: {
    allocationIds: number[];
    transaction?: Transaction;
  }) => {
    if (allocationIds.length === 0) return 0;
    return await PaymentAllocation.destroy({
      where: { allocationId: { [Op.in]: allocationIds } },
      transaction,
    });
  },

  deleteAllocationsByOutboundId: async ({
    outboundId,
    transaction,
  }: {
    outboundId: number;
    transaction?: Transaction;
  }) => {
    return await PaymentAllocation.destroy({
      where: { outboundId },
      transaction,
    });
  },
};
