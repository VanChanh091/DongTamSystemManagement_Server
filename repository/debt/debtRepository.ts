import { Order } from "../../models/order/order";
import { Customer } from "../../models/customer/customer";
import { round2 } from "../../utils/helper/core_debt_helper";
import { Inventory } from "../../models/warehouse/inventory/inventory";
import { CustomerPayment } from "../../models/customer/customerPayment";
import { CustomerSurplus } from "../../models/customer/customerSurplus";
import { dayjsUtc, VN_TZ } from "../../assets/configs/dayjs/dayjs.config";
import { DebtDeductionRequest } from "../../models/debt/debtDeductionRequest";
import { OutboundDetail } from "../../models/warehouse/outbound/outboundDetail";
import { OutboundHistory } from "../../models/warehouse/outbound/outboundHistory";
import { PaymentAllocation } from "../../models/warehouse/payment/paymentAllocation";
import { col, FindOptions, fn, Op, Sequelize, Transaction, WhereOptions } from "sequelize";
import { extractOrderGroupPrefix } from "../../utils/helper/modelHelper/order/orderHelpers";

export interface CustomerOverdueSummary {
  hasOverdueDebt: boolean;
  maxOverdueDays: number;
  totalOverdueAmount: number;
  overdueOutboundCount: number;
}

export const EMPTY_OVERDUE_SUMMARY: CustomerOverdueSummary = {
  hasOverdueDebt: false,
  maxOverdueDays: 0,
  totalOverdueAmount: 0,
  overdueOutboundCount: 0,
};

const parseVnDayjs = (val: Date | string) =>
  val instanceof Date || (typeof val === "string" && /(?:Z|[+-]\d{2}:?\d{2})$/i.test(val))
    ? dayjsUtc(val).tz(VN_TZ)
    : dayjsUtc.tz(val, VN_TZ);

export const debtRepository = {
  findOneCustomerPayment: async (customerId: string, transaction: Transaction) => {
    return await CustomerPayment.findOne({
      where: { customerId },
      attributes: ["paymentTermDays"],
      raw: true,
      transaction,
    });
  },

  findAllRawCustomerPayment: async () => {
    return await CustomerPayment.findAll({
      attributes: ["customerId", "paymentType", "closingDays", "paymentTermDays"],
      raw: true,
    });
  },

  findOutboundUnpaid: async ({
    customerId,
    userId,
    targetDate,
    search,
    lock,
    transaction,
    includeCustomer = true,
  }: {
    customerId?: string | string[];
    userId?: number;
    targetDate?: Date | string;
    search?: string;
    lock?: FindOptions["lock"]; // lấy kiểu lock của Sequelize
    transaction?: Transaction;
    includeCustomer?: boolean;
  }) => {
    const customerFilter = customerId
      ? Array.isArray(customerId)
        ? { [Op.in]: customerId }
        : customerId
      : undefined;

    const todayEndStr = dayjsUtc.tz(new Date(), VN_TZ).endOf("day").format("YYYY-MM-DD HH:mm:ss");
    const targetEndStr = targetDate
      ? dayjsUtc.tz(targetDate, VN_TZ).endOf("day").format("YYYY-MM-DD HH:mm:ss")
      : null;
    const isHistoricalQuery = Boolean(targetEndStr && targetEndStr < todayEndStr);

    // Điều kiện lọc cho bảng Customer
    const customerWhere: WhereOptions = {};
    if (userId) {
      customerWhere.userId = userId;
    }

    if (search && search.trim()) {
      const keyword = `%${search.trim()}%`;
      customerWhere.customerName = { [Op.like]: keyword };
    }

    const customerInclude = includeCustomer
      ? [
          {
            model: Customer,
            required: true,
            where: customerWhere,
            attributes: ["customerId", "customerName", "companyName"],
          },
        ]
      : [];

    if (!isHistoricalQuery) {
      const whereCondition: WhereOptions = {
        status: { [Op.in]: ["unpaid", "partial"] },
        remainingAmount: { [Op.gt]: 0 },
      };

      if (targetEndStr) {
        whereCondition.dateOutbound = { [Op.lte]: targetEndStr };
      }

      if (customerFilter !== undefined) {
        whereCondition.customerId = customerFilter;
      }

      return await OutboundHistory.findAll({
        attributes: { exclude: ["createdAt", "updatedAt"] },
        where: whereCondition,
        include: customerInclude,
        order: [["dateOutbound", "ASC"]],
        raw: true,
        nest: true, // cần có để lấy được thông tin customer
        lock,
        transaction,
      });
    }

    // Truy xuất công nợ quá khứ: cộng ngược các khoản phân bổ phát sinh sau cuối ngày targetDate
    const futureAllocations = await PaymentAllocation.findAll({
      attributes: [
        "outboundId",
        [Sequelize.fn("SUM", Sequelize.col("amountAllocation")), "totalAfterTarget"],
      ],
      where: {
        allocatedAt: { [Op.gt]: targetEndStr! },
        ...(customerFilter !== undefined ? { customerId: customerFilter } : {}),
      },
      group: ["outboundId"],
      raw: true,
      transaction,
    });

    const futureAllocationMap = new Map<number, number>();
    for (const row of futureAllocations as any[]) {
      const sumAfter = round2(Number(row.totalAfterTarget || 0));
      if (sumAfter !== 0) {
        futureAllocationMap.set(Number(row.outboundId), sumAfter);
      }
    }
    const futureOutboundIds = Array.from(futureAllocationMap.keys());

    const historicalWhere: WhereOptions = {
      dateOutbound: { [Op.lte]: targetEndStr! },
      [Op.or]: [
        { remainingAmount: { [Op.gt]: 0 } },
        ...(futureOutboundIds.length > 0 ? [{ outboundId: { [Op.in]: futureOutboundIds } }] : []),
      ],
    };

    if (customerFilter !== undefined) {
      historicalWhere.customerId = customerFilter;
    }

    const outbounds = await OutboundHistory.findAll({
      attributes: { exclude: ["createdAt", "updatedAt"] },
      where: historicalWhere,
      include: customerInclude,
      order: [["dateOutbound", "ASC"]],
      raw: true,
      nest: true,
      lock,
      transaction,
    });

    return outbounds
      .map((ob: any) => {
        const paidAfterTarget = futureAllocationMap.get(Number(ob.outboundId)) || 0;
        const reconstructedRemaining = Math.max(
          0,
          round2(Number(ob.remainingAmount || 0) + paidAfterTarget),
        );
        const reconstructedPaid = Math.max(0, round2(Number(ob.paidAmount || 0) - paidAfterTarget));
        return {
          ...ob,
          remainingAmount: reconstructedRemaining,
          paidAmount: reconstructedPaid,
        };
      })
      .filter((ob: any) => ob.remainingAmount > 0);
  },

  sumOutboundUnpaidByCustomer: async ({
    userId,
  }: {
    userId?: number;
  }): Promise<Array<{ customerId: string; totalDebt: number }>> => {
    return (await OutboundHistory.findAll({
      attributes: [
        [col("OutboundHistory.customerId"), "customerId"],
        [
          fn("COALESCE", fn("SUM", fn("ROUND", col("OutboundHistory.remainingAmount"))), 0),
          "totalDebt",
        ],
      ],
      where: {
        status: { [Op.in]: ["unpaid", "partial"] },
        remainingAmount: { [Op.gt]: 0 },
      },
      include: userId
        ? [{ model: Customer, required: true, attributes: [], where: { userId } }]
        : [],
      group: [col("OutboundHistory.customerId")],
      raw: true,
    })) as any;
  },

  findOutboundById: async ({
    outboundSlipCode,
    options,
  }: {
    outboundSlipCode: string;
    options: FindOptions;
  }) => {
    return await OutboundHistory.findOne({
      where: {
        status: { [Op.in]: ["unpaid", "partial"] },
        remainingAmount: { [Op.gt]: 0 },
        outboundSlipCode,
      },
      ...options,
    });
  },

  updateDueDateForOutbound: async ({
    dueDate,
    customerId,
    closingDate,
    transaction,
  }: {
    dueDate: Date;
    customerId: string | string[];
    closingDate: Date;
    transaction: Transaction;
  }) => {
    const customerIds = Array.isArray(customerId) ? customerId : [customerId];

    return await OutboundHistory.update(
      { dueDate, closedAt: closingDate },
      {
        where: {
          customerId: { [Op.in]: customerIds },
          dueDate: null,
          status: { [Op.in]: ["unpaid", "partial"] },
          dateOutbound: { [Op.lte]: closingDate },
          remainingAmount: { [Op.gt]: 0 },
        },
        transaction,
      },
    );
  },

  bulkUpdateOutboundStatus: async (
    updateData: {
      paidAmount: number;
      remainingAmount: number;
      status: string;
    }[],
    transaction?: Transaction,
  ) => {
    return await OutboundHistory.bulkCreate(updateData as any, {
      updateOnDuplicate: ["paidAmount", "remainingAmount", "status"],
      transaction,
    });
  },

  bulkCreatePaymentAllocation: async (allocationsToCreate: any[], transaction: Transaction) => {
    return await PaymentAllocation.bulkCreate(allocationsToCreate, { transaction });
  },

  getCustomerCurrentDebt: async (
    customerId: string,
    transaction?: Transaction,
  ): Promise<number> => {
    const total = await OutboundHistory.sum("remainingAmount", {
      where: {
        customerId,
        status: { [Op.in]: ["unpaid", "partial"] },
        remainingAmount: { [Op.gt]: 0 },
      },
      transaction,
    });
    return Number(total || 0);
  },

  getCustomersCurrentDebt: async (customerIds: string[]): Promise<Map<string, number>> => {
    const records = await OutboundHistory.findAll({
      attributes: [
        "customerId",
        [Sequelize.fn("SUM", Sequelize.col("remainingAmount")), "totalDebt"],
      ],
      where: {
        customerId: { [Op.in]: customerIds },
        status: { [Op.in]: ["unpaid", "partial"] },
        remainingAmount: { [Op.gt]: 0 },
      },
      group: ["customerId"],
      raw: true,
    });

    const map = new Map<string, number>();
    for (const record of records as any[]) {
      map.set(record.customerId, Number(record.totalDebt || 0));
    }
    return map;
  },

  getCustomersOverdueSummary: async (
    customerIds: string[],
    transaction?: Transaction,
  ): Promise<Map<string, CustomerOverdueSummary>> => {
    const map = new Map<string, CustomerOverdueSummary>();
    if (customerIds.length === 0) return map;

    const todayStartDayjs = dayjsUtc.tz(new Date(), VN_TZ).startOf("day");
    const startOfToday = todayStartDayjs.toDate();

    const rows = await OutboundHistory.findAll({
      attributes: [
        "customerId",
        [Sequelize.fn("MIN", Sequelize.col("dueDate")), "oldestDueDate"],
        [Sequelize.fn("SUM", Sequelize.col("remainingAmount")), "totalOverdueAmount"],
        [Sequelize.fn("COUNT", Sequelize.col("outboundId")), "overdueOutboundCount"],
      ],
      where: {
        customerId: { [Op.in]: customerIds },
        status: { [Op.in]: ["unpaid", "partial"] },
        remainingAmount: { [Op.gt]: 0 },
        dueDate: { [Op.ne]: null, [Op.lt]: startOfToday },
      },
      group: ["customerId"],
      raw: true,
      transaction,
    });

    for (const row of rows as any[]) {
      const totalOverdueAmount = round2(Number(row.totalOverdueAmount || 0));
      const overdueOutboundCount = Number(row.overdueOutboundCount || 0);
      if (totalOverdueAmount <= 0 || !row.oldestDueDate) continue;

      const oldestDueStart = parseVnDayjs(row.oldestDueDate).startOf("day");
      const maxOverdueDays = Math.max(1, todayStartDayjs.diff(oldestDueStart, "day"));

      map.set(row.customerId, {
        hasOverdueDebt: true,
        maxOverdueDays,
        totalOverdueAmount,
        overdueOutboundCount,
      });
    }

    return map;
  },

  getCustomerOverdueSummary: async (
    customerId: string,
    transaction?: Transaction,
  ): Promise<CustomerOverdueSummary> => {
    if (!customerId) return { ...EMPTY_OVERDUE_SUMMARY };
    const map = await debtRepository.getCustomersOverdueSummary([customerId], transaction);
    return map.get(customerId) ?? { ...EMPTY_OVERDUE_SUMMARY };
  },

  hasOverdueOutbound: async (customerId: string, transaction?: Transaction): Promise<boolean> => {
    const startOfToday = dayjsUtc.tz(new Date(), VN_TZ).startOf("day").toDate();

    const overdueRecord = await OutboundHistory.findOne({
      where: {
        customerId,
        status: { [Op.in]: ["unpaid", "partial"] },
        remainingAmount: { [Op.gt]: 0 },
        dueDate: { [Op.ne]: null, [Op.lt]: startOfToday },
      },
      attributes: ["outboundId"],
      transaction,
    });

    return !!overdueRecord;
  },

  getOverdueCustomerIds: async (customerIds: string[]): Promise<Set<string>> => {
    if (customerIds.length === 0) return new Set();
    const startOfToday = dayjsUtc.tz(new Date(), VN_TZ).startOf("day").toDate();

    const rows = await OutboundHistory.findAll({
      attributes: [[Sequelize.fn("DISTINCT", Sequelize.col("customerId")), "customerId"]],
      where: {
        customerId: { [Op.in]: customerIds },
        status: { [Op.in]: ["unpaid", "partial"] },
        remainingAmount: { [Op.gt]: 0 },
        dueDate: { [Op.ne]: null, [Op.lt]: startOfToday },
      },
      raw: true,
    });

    return new Set((rows as any[]).map((r) => r.customerId));
  },

  getAvailableOrderDepositsByGroups: async (
    items: { customerId: string; groupPrefix: string }[],
    transaction?: Transaction,
  ): Promise<Map<string, number>> => {
    const map = new Map<string, number>();
    const normalizedPairs = items
      .map((item) => ({
        customerId: item.customerId,
        groupPrefix: extractOrderGroupPrefix(item.groupPrefix),
      }))
      .filter((item) => Boolean(item.customerId && item.groupPrefix));

    if (normalizedPairs.length === 0) return map;

    const customerIds = [...new Set(normalizedPairs.map((p) => p.customerId))];
    const groupCodes = [...new Set(normalizedPairs.map((p) => p.groupPrefix))];
    const allowedKeys = new Set(normalizedPairs.map((p) => `${p.customerId}::${p.groupPrefix}`));

    const rows = await CustomerSurplus.findAll({
      attributes: [
        "customerId",
        "orderGroupCode",
        [Sequelize.fn("SUM", Sequelize.col("remainingAmount")), "totalRemaining"],
      ],
      where: {
        customerId: { [Op.in]: customerIds },
        orderGroupCode: { [Op.in]: groupCodes },
        sourceType: "ORDER_DEPOSIT",
        status: "available",
        remainingAmount: { [Op.gte]: 1 },
      },
      group: ["customerId", "orderGroupCode"],
      raw: true,
      transaction,
    });

    for (const r of rows as any[]) {
      if (!r.customerId || !r.orderGroupCode) continue;
      const key = `${r.customerId}::${extractOrderGroupPrefix(r.orderGroupCode)}`;
      if (!allowedKeys.has(key)) continue;
      map.set(key, Math.round(Number(r.totalRemaining || 0)));
    }

    return map;
  },

  getCustomersPendingOutboundBreakdown: async (
    customerIds: string[],
    transaction?: Transaction,
  ): Promise<{
    pendingDebtByCustomer: Map<string, number>;
    unexportedByGroup: Map<string, number>;
  }> => {
    const pendingDebtByCustomer = new Map<string, number>();
    const unexportedByGroup = new Map<string, number>();
    if (customerIds.length === 0) return { pendingDebtByCustomer, unexportedByGroup };

    const approvedOrders = await Order.findAll({
      where: {
        customerId: { [Op.in]: customerIds },
        status: { [Op.in]: ["accept", "planning"] },
      },
      attributes: ["orderId", "customerId", "quantityCustomer", "vat", "totalPriceVAT"],
      include: [
        {
          model: Inventory,
          attributes: ["totalQtyInbound", "totalQtyOutbound", "qtyInventory", "valueInventory"],
          required: false,
        },
      ],
      transaction,
    });

    const orderIds = (approvedOrders as any[]).map((o) => o.orderId).filter(Boolean);
    const outboundDetailSums = orderIds.length
      ? await OutboundDetail.findAll({
          attributes: [
            "orderId",
            [Sequelize.fn("SUM", Sequelize.col("outboundQty")), "totalOutbound"],
          ],
          where: { orderId: { [Op.in]: orderIds } },
          group: ["orderId"],
          raw: true,
          transaction,
        })
      : [];
    const detailExportedMap = new Map<string, number>(
      (outboundDetailSums as any[]).map((r) => [r.orderId, Number(r.totalOutbound || 0)]),
    );

    const groupPairs: { customerId: string; groupPrefix: string }[] = [];
    for (const order of approvedOrders as any[]) {
      const qtyCustomer = Number(order.quantityCustomer || 0);
      const totalPriceVAT = Number(order.totalPriceVAT || 0);
      const totalQtyInbound = Number(order.Inventory?.totalQtyInbound || 0);
      const qtyInventory = Number(order.Inventory?.qtyInventory || 0);
      const valueInventory = Number(order.Inventory?.valueInventory || 0);
      const vatRate = Number(order.vat || 0) / 100;
      const exportedQty = Math.max(
        Number(order.Inventory?.totalQtyOutbound || 0),
        detailExportedMap.get(order.orderId) || 0,
      );

      let unexportedValue = 0;
      if (qtyCustomer > 0) {
        if (totalQtyInbound >= qtyCustomer) {
          unexportedValue = qtyInventory > 0 ? Math.max(0, valueInventory) * (1 + vatRate) : 0;
        } else {
          const remainingRatio = Math.max(0, (qtyCustomer - exportedQty) / qtyCustomer);
          unexportedValue = totalPriceVAT * remainingRatio;
        }
      } else if (exportedQty <= 0) {
        unexportedValue = totalPriceVAT;
      }

      if (unexportedValue > 0) {
        const groupPrefix = extractOrderGroupPrefix(order.orderId);
        const groupKey = `${order.customerId}::${groupPrefix}`;
        if (!unexportedByGroup.has(groupKey)) {
          groupPairs.push({ customerId: order.customerId, groupPrefix });
        }
        unexportedByGroup.set(groupKey, (unexportedByGroup.get(groupKey) || 0) + unexportedValue);
      }
    }

    const remainingDepositByGroup =
      groupPairs.length > 0
        ? await debtRepository.getAvailableOrderDepositsByGroups(groupPairs, transaction)
        : new Map<string, number>();

    for (const [groupKey, groupUnexported] of unexportedByGroup.entries()) {
      const customerId = groupKey.split("::")[0];
      const remainingDeposit = remainingDepositByGroup.get(groupKey) || 0;
      const netGroupPending = Math.max(0, groupUnexported - remainingDeposit);
      if (netGroupPending > 0) {
        pendingDebtByCustomer.set(
          customerId,
          (pendingDebtByCustomer.get(customerId) || 0) + netGroupPending,
        );
      }
    }

    for (const [custId, val] of pendingDebtByCustomer.entries()) {
      pendingDebtByCustomer.set(custId, Math.round(val));
    }
    for (const [groupKey, val] of unexportedByGroup.entries()) {
      unexportedByGroup.set(groupKey, Math.round(val));
    }

    return { pendingDebtByCustomer, unexportedByGroup };
  },

  getCustomersPendingOutboundDebt: async (
    customerIds: string[],
    transaction?: Transaction,
  ): Promise<Map<string, number>> => {
    const { pendingDebtByCustomer } = await debtRepository.getCustomersPendingOutboundBreakdown(
      customerIds,
      transaction,
    );
    return pendingDebtByCustomer;
  },

  getCustomerPendingOutboundDebt: async (
    customerId: string,
    transaction?: Transaction,
  ): Promise<number> => {
    const map = await debtRepository.getCustomersPendingOutboundDebt([customerId], transaction);
    return map.get(customerId) || 0;
  },

  getGroupTotalsByOrderGroups: async (
    groupPrefixes: string[],
    transaction?: Transaction,
  ): Promise<Map<string, { totalPriceVAT: number; itemCount: number }>> => {
    const map = new Map<string, { totalPriceVAT: number; itemCount: number }>();
    const uniquePrefixes = [...new Set(groupPrefixes.map(extractOrderGroupPrefix).filter(Boolean))];
    if (uniquePrefixes.length === 0) return map;

    const orders = await Order.findAll({
      where: {
        [Op.or]: uniquePrefixes.map((prefix) => ({ orderId: { [Op.like]: `${prefix}%` } })),
        status: { [Op.notIn]: ["reject", "stop"] },
      },
      attributes: ["orderId", "totalPriceVAT"],
      raw: true,
      transaction,
    });

    const prefixSet = new Set(uniquePrefixes);
    for (const row of orders as any[]) {
      const prefix = extractOrderGroupPrefix(row.orderId);
      if (!prefixSet.has(prefix)) continue;

      const current = map.get(prefix) ?? { totalPriceVAT: 0, itemCount: 0 };
      current.totalPriceVAT += Number(row.totalPriceVAT || 0);
      current.itemCount += 1;
      map.set(prefix, current);
    }

    for (const [prefix, group] of map.entries()) {
      map.set(prefix, {
        totalPriceVAT: Math.round(group.totalPriceVAT),
        itemCount: group.itemCount,
      });
    }
    return map;
  },

  getGroupTotalByOrderGroup: async (
    groupPrefix: string,
    transaction?: Transaction,
  ): Promise<{ totalPriceVAT: number; itemCount: number }> => {
    const normalized = extractOrderGroupPrefix(groupPrefix);
    const map = await debtRepository.getGroupTotalsByOrderGroups([normalized], transaction);
    return map.get(normalized) ?? { totalPriceVAT: 0, itemCount: 0 };
  },

  getApprovedDepositsByOrderGroups: async (
    groupPrefixes: string[],
    transaction?: Transaction,
  ): Promise<Map<string, number>> => {
    const map = new Map<string, number>();
    const uniquePrefixes = [...new Set(groupPrefixes.map(extractOrderGroupPrefix).filter(Boolean))];
    if (uniquePrefixes.length === 0) return map;

    const rows = await DebtDeductionRequest.findAll({
      attributes: [
        "orderGroupCode",
        [Sequelize.fn("SUM", Sequelize.col("amountRequested")), "totalDeposit"],
      ],
      where: {
        orderGroupCode: { [Op.in]: uniquePrefixes },
        requestType: "ORDER_DEPOSIT",
        status: "approved",
      },
      group: ["orderGroupCode"],
      raw: true,
      transaction,
    });

    for (const r of rows as any[]) {
      if (r.orderGroupCode) {
        map.set(r.orderGroupCode, Math.round(Number(r.totalDeposit || 0)));
      }
    }
    return map;
  },

  getApprovedDepositByOrderGroup: async (
    groupPrefix: string,
    transaction?: Transaction,
  ): Promise<number> => {
    const normalized = extractOrderGroupPrefix(groupPrefix);
    const map = await debtRepository.getApprovedDepositsByOrderGroups([normalized], transaction);
    return map.get(normalized) || 0;
  },
};
