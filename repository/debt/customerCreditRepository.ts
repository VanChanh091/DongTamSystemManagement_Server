import { FindOptions, Op, Transaction } from "sequelize";
import { Customer } from "../../models/customer/customer";
import { CustomerPayment } from "../../models/customer/customerPayment";
import { CustomerCreditRequest } from "../../models/debt/customerCreditRequest";
import { User } from "../../models/user/user";

export const customerCreditRepository = {
  buildCreditRequestOptions: ({
    page,
    pageSize,
    status,
    filterUserId,
    customerId,
  }: {
    page?: number;
    pageSize?: number;
    status?: string[];
    filterUserId?: number;
    customerId?: string;
  }): FindOptions => {
    const whereCondition: Record<string, any> = {};

    if (status && status.length > 0) {
      whereCondition.status = { [Op.in]: status };
    }
    if (customerId) whereCondition.customerId = customerId;
    if (filterUserId) whereCondition.userId = filterUserId;

    const queryOptions: FindOptions = {
      where: whereCondition,
      include: [
        {
          model: Customer,
          attributes: ["customerId", "customerName", "companyName"],
          include: [
            {
              model: CustomerPayment,
              as: "payment",
              attributes: [
                "debtLimit",
                "paymentType",
                "closingDays",
                "paymentTermDays",
                "hasCredit",
              ],
            },
          ],
        },
        {
          model: User,
          attributes: ["userId", "fullName", "department"],
        },
      ],
      order: [["createdAt", "DESC"]],
    };

    if (page && pageSize) {
      queryOptions.offset = (page - 1) * pageSize;
      queryOptions.limit = pageSize;
    }

    return queryOptions;
  },

  findCreditRequestById: async ({
    requestId,
    transaction,
    lock,
    includeCustomer = false,
  }: {
    requestId: number;
    transaction?: Transaction;
    lock?: FindOptions["lock"];
    includeCustomer?: boolean;
  }) => {
    return await CustomerCreditRequest.findByPk(requestId, {
      include: includeCustomer
        ? [{ model: Customer, attributes: ["customerId", "customerName", "companyName"] }]
        : undefined,
      transaction,
      lock,
    });
  },
};
