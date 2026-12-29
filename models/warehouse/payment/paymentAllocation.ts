import { DataTypes, Model, Optional, Sequelize } from "sequelize";
import { OutboundHistory } from "../outbound/outboundHistory";
import { DebtDeductionRequest } from "../../debt/debtDeductionRequest";
import { Customer } from "../../customer/customer";
import { CustomerSurplus } from "../../customer/customerSurplus";

export type PaymentMethodType =
  | "IMPORT"
  | "MANUAL"
  | "cash"
  | "bank_transfer"
  | "surplus"
  | "write_off"
  | "reversal";

//định nghĩa trường trong bảng
interface PaymentAllocationAttributes {
  allocationId: number;
  amountAllocation: number;
  paymentMethod: PaymentMethodType;
  allocatedAt?: Date;

  //FK
  outboundId: number;
  requestId?: number;
  customerId?: string;
  surplusId?: number;

  createdAt?: Date;
  updatedAt?: Date;
}

//cho phép bỏ qua id khi tạo
export type PaymentAllocationCreationAttributes = Optional<
  PaymentAllocationAttributes,
  | "allocationId"
  | "outboundId"
  | "requestId"
  | "customerId"
  | "surplusId"
  | "paymentMethod"
  | "allocatedAt"
  | "createdAt"
  | "updatedAt"
>;

//định nghĩa kiểu OOP
export class PaymentAllocation //Phiếu phân bổ thanh toán của khách hàng
  extends Model<PaymentAllocationAttributes, PaymentAllocationCreationAttributes>
  implements PaymentAllocationAttributes
{
  declare allocationId: number;
  declare amountAllocation: number;
  declare paymentMethod: PaymentMethodType;
  declare allocatedAt?: Date;

  //FK
  declare outboundId: number;
  declare outbound: OutboundHistory;

  declare requestId?: number;
  declare debtDeduction?: DebtDeductionRequest[];

  declare customerId?: string;
  declare Customer: Customer;

  declare surplusId?: number;
  declare surplus?: CustomerSurplus;

  declare readonly createdAt?: Date;
  declare readonly updatedAt?: Date;
}

export function initPaymentAllocationModel(sequelize: Sequelize): typeof PaymentAllocation {
  PaymentAllocation.init(
    {
      allocationId: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
      amountAllocation: { type: DataTypes.DOUBLE, allowNull: false },
      paymentMethod: { type: DataTypes.STRING, allowNull: false, defaultValue: "MANUAL" },
      allocatedAt: {
        type: DataTypes.DATE,
        allowNull: false,
        defaultValue: DataTypes.NOW,
        comment: "Thời điểm phân bổ thanh toán thực tế",
      },

      //FK
      outboundId: { type: DataTypes.INTEGER, allowNull: false },
      requestId: { type: DataTypes.INTEGER },
      customerId: { type: DataTypes.STRING },
      surplusId: { type: DataTypes.INTEGER },
    },
    {
      sequelize,
      tableName: "payment_allocations",
      timestamps: true,
      indexes: [
        //FK
        { fields: ["outboundId"] },
        { fields: ["requestId"] },
        { fields: ["customerId"] },
        { fields: ["surplusId"] },

        //indexes
        { fields: ["allocatedAt"] },
        { name: "idx_payment_alloc_outbound_allocated", fields: ["outboundId", "allocatedAt"] },
      ],
    },
  );

  return PaymentAllocation;
}
