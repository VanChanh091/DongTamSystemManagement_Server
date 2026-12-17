import { DataTypes, Model, Optional, Sequelize } from "sequelize";
import { Customer } from "../customer/customer";
import { PaymentType } from "../customer/customerPayment";
import { User } from "../user/user";
import { CustomerCreditImage } from "./customerCreditImage";

export type CreditRequestStatus = "pending" | "pending_admin" | "approved" | "rejected";

interface CustomerCreditRequestAttributes {
  requestId: number;
  requestedBy: string;

  oldDebtLimit: number;
  oldPaymentType: PaymentType;
  oldClosingDays: number[];
  oldPaymentTermDays: number;
  oldHasCredit: boolean;

  proposedDebtLimit: number;
  proposedPaymentType: PaymentType;
  proposedClosingDays: number[];
  proposedPaymentTermDays: number;

  reason: string;
  status: CreditRequestStatus;
  managerBy?: string | null;
  approverId?: number | null;
  approvedBy?: string | null;
  rejectReason?: string | null;
  approvedAt?: Date | null;

  //FK
  customerId: string;
  userId: number;

  createdAt?: Date;
  updatedAt?: Date;
}

export type CustomerCreditRequestCreationAttributes = Optional<
  CustomerCreditRequestAttributes,
  | "requestId"
  | "oldDebtLimit"
  | "oldPaymentType"
  | "oldClosingDays"
  | "oldPaymentTermDays"
  | "oldHasCredit"
  | "status"
  | "managerBy"
  | "approverId"
  | "approvedBy"
  | "rejectReason"
  | "approvedAt"
  | "createdAt"
  | "updatedAt"
>;

export class CustomerCreditRequest
  extends Model<CustomerCreditRequestAttributes, CustomerCreditRequestCreationAttributes>
  implements CustomerCreditRequestAttributes
{
  declare requestId: number;
  declare requestedBy: string;

  declare oldDebtLimit: number;
  declare oldPaymentType: PaymentType;
  declare oldClosingDays: number[];
  declare oldPaymentTermDays: number;
  declare oldHasCredit: boolean;

  declare proposedDebtLimit: number;
  declare proposedPaymentType: PaymentType;
  declare proposedClosingDays: number[];
  declare proposedPaymentTermDays: number;

  declare reason: string;
  declare status: CreditRequestStatus;
  declare managerBy?: string | null;
  declare approverId?: number | null;
  declare approvedBy?: string | null;
  declare rejectReason?: string | null;
  declare approvedAt?: Date | null;

  //FK

  declare customerId: string;
  declare Customer?: Customer;

  declare userId: number;
  declare User?: User;

  declare images?: CustomerCreditImage[];

  declare readonly createdAt?: Date;
  declare readonly updatedAt?: Date;
}

export function initCustomerCreditRequestModel(sequelize: Sequelize): typeof CustomerCreditRequest {
  CustomerCreditRequest.init(
    {
      requestId: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      requestedBy: { type: DataTypes.STRING, allowNull: false },

      oldDebtLimit: { type: DataTypes.DOUBLE, allowNull: false, defaultValue: 0 },
      oldPaymentType: {
        type: DataTypes.ENUM("daily", "weekly", "monthly", "custom_days"),
        allowNull: false,
        defaultValue: "daily",
      },
      oldClosingDays: { type: DataTypes.JSON, allowNull: false, defaultValue: [] },
      oldPaymentTermDays: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
      oldHasCredit: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },

      proposedDebtLimit: { type: DataTypes.DOUBLE, allowNull: false, defaultValue: 0 },
      proposedPaymentType: {
        type: DataTypes.ENUM("daily", "weekly", "monthly", "custom_days"),
        allowNull: false,
        defaultValue: "daily",
      },
      proposedClosingDays: { type: DataTypes.JSON, allowNull: false, defaultValue: [] },
      proposedPaymentTermDays: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },

      reason: { type: DataTypes.TEXT, allowNull: false },
      status: {
        type: DataTypes.ENUM("pending", "pending_admin", "approved", "rejected"),
        allowNull: false,
        defaultValue: "pending",
      },
      managerBy: { type: DataTypes.STRING, allowNull: true },
      approverId: { type: DataTypes.INTEGER, allowNull: true },
      approvedBy: { type: DataTypes.STRING, allowNull: true },
      rejectReason: { type: DataTypes.STRING, allowNull: true },
      approvedAt: { type: DataTypes.DATE, allowNull: true },

      //FK
      customerId: { type: DataTypes.STRING, allowNull: false },
      userId: { type: DataTypes.INTEGER, allowNull: false },
    },
    {
      sequelize,
      tableName: "customer_credit_requests",
      timestamps: true,
      indexes: [
        { fields: ["customerId"] },
        { fields: ["userId"] },
        { fields: ["status"] },
        { fields: ["status", "createdAt"] },
      ],
    },
  );

  return CustomerCreditRequest;
}
