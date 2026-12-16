import { DataTypes, Model, Optional, Sequelize } from "sequelize";
import { Customer } from "./customer";

export type PaymentType = "daily" | "weekly" | "monthly" | "custom_days";

//định nghĩa trường trong bảng
interface CustomerPaymentAttributes {
  cusPaymentId: number;
  debtCurrent?: number | null;
  debtLimit?: number | null;
  paymentType: PaymentType;
  closingDays?: number[] | null;
  paymentTermDays: number;
  hasCredit: boolean;
  surplusBalance: number;
  isAllowedToSell: boolean;
  reason?: string | null;

  //FK
  customerId: string;

  createdAt?: Date;
  updatedAt?: Date;
}

//cho phép bỏ qua id khi tạo
export type CustomerPaymentCreationAttributes = Optional<
  CustomerPaymentAttributes,
  | "cusPaymentId"
  | "debtCurrent"
  | "debtLimit"
  | "hasCredit"
  | "closingDays"
  | "surplusBalance"
  | "isAllowedToSell"
  | "reason"
  | "createdAt"
  | "updatedAt"
>;

//định nghĩa kiểu OOP
export class CustomerPayment
  extends Model<CustomerPaymentAttributes, CustomerPaymentCreationAttributes>
  implements CustomerPaymentAttributes
{
  declare cusPaymentId: number;
  declare debtCurrent?: number | null;
  declare debtLimit?: number | null;
  declare paymentType: PaymentType;
  declare closingDays?: number[];
  declare paymentTermDays: number;
  declare hasCredit: boolean;
  declare surplusBalance: number;
  declare isAllowedToSell: boolean;
  declare reason?: string | null;

  //FK
  declare customerId: string;
  declare Customer: Customer;

  declare readonly createdAt?: Date;
  declare readonly updatedAt?: Date;
}

export function initCustomerPaymentModel(sequelize: Sequelize): typeof CustomerPayment {
  CustomerPayment.init(
    {
      cusPaymentId: {
        type: DataTypes.INTEGER,
        autoIncrement: true,
        primaryKey: true,
      },
      closingDays: {
        type: DataTypes.JSON,
        defaultValue: [],
        comment: "Mảng lưu các ngày chốt nợ. VD: [15, 30] hoặc [0] cho Chủ Nhật",
      },
      paymentTermDays: {
        type: DataTypes.INTEGER,
        allowNull: false,
        defaultValue: 0,
        comment: "Số ngày được nợ thêm kể từ ngày xuất/chốt",
      },
      paymentType: {
        type: DataTypes.ENUM("daily", "weekly", "monthly", "custom_days"),
        allowNull: false,
        defaultValue: "daily",
      },
      debtCurrent: { type: DataTypes.DOUBLE, defaultValue: 0 },
      debtLimit: { type: DataTypes.DOUBLE, defaultValue: 0 },
      hasCredit: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: false,
        comment: "false: KH mới (cần có cọc > 0đ), true: KH đã được duyệt công nợ",
      },
      surplusBalance: {
        type: DataTypes.DOUBLE,
        allowNull: false,
        defaultValue: 0,
        comment: "Số dư tiền thừa của khách hàng (tự động trừ vào PXK mới)",
      },
      isAllowedToSell: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: true,
        comment: "true: Được phép bán, false: Không được phép bán",
      },
      reason: {
        type: DataTypes.TEXT,
        allowNull: true,
        comment: "Lý do được phép / không được phép bán hoặc ghi chú công nợ",
      },

      //FK
      customerId: { type: DataTypes.STRING, allowNull: false },
    },
    {
      sequelize,
      tableName: "customer_payments",
      timestamps: true,
      indexes: [{ unique: true, fields: ["customerId"] }, { fields: ["paymentType"] }],
    },
  );

  return CustomerPayment;
}
