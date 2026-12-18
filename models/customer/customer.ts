import { DataTypes, Model, Optional, Sequelize } from "sequelize";
import { CustomerPayment } from "./customerPayment";
import { OutboundHistory } from "../warehouse/outbound/outboundHistory";
import { User } from "../user/user";

//định nghĩa trường trong bảng
interface CustomerAttributes {
  customerId: string;
  customerName: string;
  companyName: string;
  companyAddress: string;
  shippingAddress: string;
  customerSource: string;
  customerSeq: number;
  cskh: string;

  distance?: number | null;
  mst?: string | null;
  phone?: string | null;
  email?: string | null;
  contactPerson?: string | null;
  rateCustomer?: string | null;
  legalRepresentative?: string | null;
  invoiceRate?: number | null;

  //FK
  userId?: number;

  createdAt?: Date;
  updatedAt?: Date;
}

//cho phép bỏ qua id khi tạo
export type CustomerCreationAttributes = Optional<
  CustomerAttributes,
  | "distance"
  | "mst"
  | "phone"
  | "email"
  | "contactPerson"
  | "rateCustomer"
  | "legalRepresentative"
  | "invoiceRate"
  | "createdAt"
  | "updatedAt"
>;

//định nghĩa kiểu OOP
export class Customer
  extends Model<CustomerAttributes, CustomerCreationAttributes>
  implements CustomerAttributes
{
  declare customerId: string;
  declare customerName: string;
  declare companyName: string;
  declare companyAddress: string;
  declare shippingAddress: string;
  declare distance?: number | null;
  declare mst?: string | null;
  declare phone?: string | null;
  declare email?: string | null;
  declare contactPerson?: string | null;
  declare rateCustomer?: string | null;
  declare legalRepresentative?: string | null;
  declare invoiceRate?: number | null;
  declare customerSource: string;
  declare cskh: string;
  declare customerSeq: number;

  //association
  declare payment?: CustomerPayment;
  declare OutboundHistory?: OutboundHistory[];

  declare userId?: number;
  declare User?: User;

  declare readonly createdAt?: Date;
  declare readonly updatedAt?: Date;
}

export function initCustomerModel(sequelize: Sequelize): typeof Customer {
  Customer.init(
    {
      customerId: {
        type: DataTypes.STRING(14),
        allowNull: false,
        primaryKey: true,
      },
      customerName: { type: DataTypes.STRING, allowNull: false },
      companyName: { type: DataTypes.STRING, allowNull: false },
      companyAddress: { type: DataTypes.STRING, allowNull: false },
      shippingAddress: { type: DataTypes.STRING, allowNull: false },
      distance: { type: DataTypes.DOUBLE },
      mst: { type: DataTypes.STRING },
      phone: { type: DataTypes.STRING },
      email: {
        type: DataTypes.STRING,
        allowNull: true,
        comment: "Email liên hệ khách hàng",
      },
      contactPerson: { type: DataTypes.STRING },
      rateCustomer: { type: DataTypes.STRING },
      legalRepresentative: {
        type: DataTypes.STRING,
        allowNull: true,
        comment: "Tên người đại diện pháp luật",
      },
      invoiceRate: {
        type: DataTypes.DOUBLE,
        allowNull: true,
        defaultValue: 0,
        comment: "Tỷ lệ xuất hóa đơn (%)",
      },
      customerSource: { type: DataTypes.STRING, allowNull: false },
      cskh: { type: DataTypes.STRING, allowNull: false },
      customerSeq: { type: DataTypes.INTEGER, allowNull: false },

      //FK
      userId: { type: DataTypes.INTEGER, allowNull: false },
    },
    {
      sequelize,
      tableName: "Customers",
      timestamps: true,
      indexes: [{ fields: ["userId"] }, { fields: ["customerSeq"] }],
    },
  );

  return Customer;
}
