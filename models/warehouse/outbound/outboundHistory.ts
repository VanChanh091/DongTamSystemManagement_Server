import { DataTypes, Model, Optional, Sequelize } from "sequelize";
import { OutboundDetail } from "./outboundDetail";
import { Customer } from "../../customer/customer";

export type statusOutbound = "paid" | "unpaid" | "partial";

//định nghĩa trường trong bảng
interface OutboundHistoryAttributes {
  outboundId: number;
  dateOutbound: Date;
  outboundSlipCode: string;

  totalPriceOrder: number;
  totalPriceVAT?: number;
  totalPricePayment: number;
  totalOutboundQty: number;

  paidAmount?: number;
  remainingAmount?: number;

  outboundBy: string;
  updatedBy?: string;

  dueDate?: Date | null;
  closedAt?: Date | null;
  status: statusOutbound;

  writeOffAmount?: number;

  //FK
  customerId: string;

  createdAt?: Date;
  updatedAt?: Date;
}

//cho phép bỏ qua id khi tạo
export type OutboundHistoryCreationAttributes = Optional<
  OutboundHistoryAttributes,
  "outboundId" | "customerId" | "outboundBy" | "updatedBy" | "closedAt" | "createdAt" | "updatedAt"
>;

//định nghĩa kiểu OOP
export class OutboundHistory
  extends Model<OutboundHistoryAttributes, OutboundHistoryCreationAttributes>
  implements OutboundHistoryAttributes
{
  declare outboundId: number;
  declare dateOutbound: Date;
  declare outboundSlipCode: string;

  declare totalPriceOrder: number;
  declare totalPriceVAT?: number;
  declare totalPricePayment: number;
  declare totalOutboundQty: number;

  declare paidAmount?: number;
  declare remainingAmount?: number;

  declare outboundBy: string;
  declare updatedBy?: string;

  declare dueDate?: Date | null;
  declare closedAt?: Date | null;
  declare status: statusOutbound;

  declare writeOffAmount?: number;

  declare readonly createdAt?: Date;
  declare readonly updatedAt?: Date;

  //association
  declare detail: OutboundDetail[];

  declare customerId: string;
  declare Customer: Customer;
}

export function initOutboundHistoryModel(sequelize: Sequelize): typeof OutboundHistory {
  OutboundHistory.init(
    {
      outboundId: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      dateOutbound: {
        type: DataTypes.DATE,
        allowNull: false,
        get() {
          const rawValue = this.getDataValue("dateOutbound");
          if (!rawValue) return null;
          return new Date(rawValue.getTime() - rawValue.getTimezoneOffset() * 60000).toISOString();
        },
      },
      outboundSlipCode: { type: DataTypes.STRING, allowNull: false, unique: true },

      totalPriceOrder: { type: DataTypes.DOUBLE, allowNull: false },
      totalPriceVAT: { type: DataTypes.DOUBLE },
      totalPricePayment: { type: DataTypes.DOUBLE, allowNull: false },
      totalOutboundQty: { type: DataTypes.INTEGER, allowNull: false },

      dueDate: { type: DataTypes.DATE, comment: "Thời hạn thanh toán PXK" },
      closedAt: { type: DataTypes.DATE, allowNull: true, comment: "Thời điểm chốt công nợ PXK" },

      paidAmount: { type: DataTypes.DOUBLE, comment: "Số tiền đã thanh toán" },
      remainingAmount: { type: DataTypes.DOUBLE, comment: "Số tiền còn lại phải thanh toán" },

      outboundBy: { type: DataTypes.STRING, allowNull: false },
      updatedBy: { type: DataTypes.STRING },

      status: {
        type: DataTypes.ENUM("paid", "unpaid", "partial"),
        defaultValue: "unpaid",
        allowNull: false,
      },

      writeOffAmount: { type: DataTypes.DOUBLE, comment: "Số tiền đã xóa nợ" },

      //FK
      customerId: { type: DataTypes.STRING, allowNull: false },
    },
    {
      sequelize,
      tableName: "outbound_histories",
      timestamps: true,
      indexes: [
        //indexes
        { fields: ["dateOutbound"] },
        { fields: ["outboundSlipCode"] },

        //composite indexes
        { name: "idx_outbound_summary", fields: ["customerId", "status", "outboundSlipCode"] },

        //index phục vụ cho việc tìm các KH chưa chốt công nợ
        {
          name: "idx_outbound_unpaid_summary",
          fields: ["customerId", "dueDate", "status", "dateOutbound", "remainingAmount"],
        },

        //index phục vụ cho việc tìm các PXK chưa thanh toán
        {
          // case: Theo ngày xuất kho
          name: "idx_outbound_debt_by_date",
          fields: ["status", "remainingAmount", "dateOutbound"],
        },
        {
          // case: Theo mã khách hàng
          name: "idx_outbound_debt_by_customer",
          fields: ["status", "customerId", "remainingAmount"],
        },

        //index phục vụ cho việc gom nhóm báo cáo doanh thu theo năm
        {
          name: "idx_outbound_summary_by_year",
          fields: ["dateOutbound", "customerId", "totalPricePayment"],
        },

        //index phục vụ kiểm tra công nợ quá hạn khi duyệt đơn
        {
          name: "idx_outbound_cus_status_due",
          fields: ["customerId", "status", "dueDate", "remainingAmount"],
        },
      ],
    },
  );

  return OutboundHistory;
}
