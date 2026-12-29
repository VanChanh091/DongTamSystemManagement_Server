import { DataTypes, Model, Optional, Sequelize } from "sequelize";
import { Customer } from "./customer";
import { DebtDeductionRequest } from "../debt/debtDeductionRequest";

export type SurplusSourceType =
  | "DEBT_DEDUCTION"
  | "ORDER_DEPOSIT"
  | "DIRECT_PAYMENT"
  | "EXCEL_IMPORT"
  | "PAYMENT_REVERSAL";

//định nghĩa trường trong bảng
export type CustomerSurplusStatus = "available" | "exhausted";

interface CustomerSurplusAttributes {
  surplusId: number;
  sourceType: SurplusSourceType;
  orderGroupCode?: string | null;
  paymentMethod: string;
  initialAmount: number;
  usedAmount: number;
  remainingAmount: number;
  status: CustomerSurplusStatus;
  note?: string | null;

  //FK
  customerId: string;
  requestId?: number | null;

  createdAt?: Date;
  updatedAt?: Date;
}

//cho phép bỏ qua id khi tạo
export type CustomerSurplusCreationAttributes = Optional<
  CustomerSurplusAttributes,
  | "surplusId"
  | "requestId"
  | "orderGroupCode"
  | "paymentMethod"
  | "usedAmount"
  | "status"
  | "note"
  | "createdAt"
  | "updatedAt"
>;

//định nghĩa kiểu OOP
export class CustomerSurplus
  extends Model<CustomerSurplusAttributes, CustomerSurplusCreationAttributes>
  implements CustomerSurplusAttributes
{
  declare surplusId: number;
  declare sourceType: SurplusSourceType;
  declare orderGroupCode?: string | null;
  declare paymentMethod: string;
  declare initialAmount: number;
  declare usedAmount: number;
  declare remainingAmount: number;
  declare status: CustomerSurplusStatus;
  declare note?: string | null;

  //FK
  declare customerId: string;
  declare Customer: Customer;

  declare requestId?: number | null;
  declare request?: DebtDeductionRequest;

  declare readonly createdAt?: Date;
  declare readonly updatedAt?: Date;
}

export function initCustomerSurplusModel(sequelize: Sequelize): typeof CustomerSurplus {
  CustomerSurplus.init(
    {
      surplusId: {
        type: DataTypes.INTEGER,
        allowNull: false,
        autoIncrement: true,
        primaryKey: true,
      },
      sourceType: {
        type: DataTypes.ENUM(
          "DEBT_DEDUCTION",
          "ORDER_DEPOSIT",
          "DIRECT_PAYMENT",
          "EXCEL_IMPORT",
          "PAYMENT_REVERSAL",
        ),
        allowNull: false,
      },
      orderGroupCode: { type: DataTypes.STRING, allowNull: true },
      paymentMethod: { type: DataTypes.STRING, allowNull: false, defaultValue: "MANUAL" },
      initialAmount: { type: DataTypes.DOUBLE, allowNull: false },
      usedAmount: { type: DataTypes.DOUBLE, allowNull: false, defaultValue: 0 },
      remainingAmount: { type: DataTypes.DOUBLE, allowNull: false },
      status: {
        type: DataTypes.ENUM("available", "exhausted"),
        allowNull: false,
        defaultValue: "available",
      },
      note: { type: DataTypes.STRING(255), allowNull: true },
      createdAt: {
        type: DataTypes.DATE,
        allowNull: false,
        defaultValue: DataTypes.NOW,
        get() {
          const rawValue = this.getDataValue("createdAt");
          if (!rawValue) return null;
          return new Date(rawValue.getTime() - rawValue.getTimezoneOffset() * 60000).toISOString();
        },
      },

      //FK
      customerId: { type: DataTypes.STRING, allowNull: false },
      requestId: { type: DataTypes.INTEGER, allowNull: true },
    },
    {
      sequelize,
      tableName: "customer_surpluses",
      timestamps: true,
      indexes: [
        { fields: ["customerId", "status"] },
        { fields: ["requestId"] },
        { fields: ["orderGroupCode"] },
      ],
    },
  );

  return CustomerSurplus;
}
