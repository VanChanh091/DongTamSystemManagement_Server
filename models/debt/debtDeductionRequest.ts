import { DataTypes, Model, Optional, Sequelize } from "sequelize";
import { Customer } from "../customer/customer";
import { User } from "../user/user";

export type DebtDeductionRequestStatus = "pending" | "approved" | "rejected" | "cancelled";
export type DebtRequestType = "DEBT_DEDUCTION" | "ORDER_DEPOSIT";

//định nghĩa trường trong bảng
interface DebtDeductionRequestAttributes {
  requestId: number;
  requestType: DebtRequestType;
  amountRequested: number;
  paymentMethod: string;
  requestedBy: string;
  approvedBy?: string | null;
  rejectReason?: string | null;
  note?: string | null;
  isUrgent: boolean;
  status: DebtDeductionRequestStatus;

  // Mã đơn tổng (prefix tới /D, vd: 100/26/11/D) cho phiếu cọc - không FK cứng tới Order
  orderGroupCode?: string | null;

  //FK
  customerId: string;
  userId: number;

  createdAt?: Date;
  updatedAt?: Date;
}

//cho phép bỏ qua id khi tạo
export type DebtDeductionRequestCreationAttributes = Optional<
  DebtDeductionRequestAttributes,
  | "requestId"
  | "requestType"
  | "status"
  | "approvedBy"
  | "rejectReason"
  | "note"
  | "orderGroupCode"
  | "isUrgent"
  | "createdAt"
  | "updatedAt"
>;

//định nghĩa kiểu OOP
export class DebtDeductionRequest
  extends Model<DebtDeductionRequestAttributes, DebtDeductionRequestCreationAttributes>
  implements DebtDeductionRequestAttributes
{
  declare requestId: number;
  declare requestType: DebtRequestType;
  declare amountRequested: number;
  declare paymentMethod: string;
  declare requestedBy: string;
  declare approvedBy?: string | null;
  declare rejectReason?: string | null;
  declare note?: string | null;
  declare isUrgent: boolean;
  declare status: DebtDeductionRequestStatus;
  declare orderGroupCode?: string | null;

  //FK
  declare customerId: string;
  declare Customer: Customer;

  declare userId: number;
  declare User: User;

  declare readonly createdAt?: Date;
  declare readonly updatedAt?: Date;
}

export function initdebtDeductionRequestModel(sequelize: Sequelize): typeof DebtDeductionRequest {
  DebtDeductionRequest.init(
    {
      requestId: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      requestType: {
        type: DataTypes.STRING(30),
        allowNull: false,
        defaultValue: "DEBT_DEDUCTION",
      },
      amountRequested: { type: DataTypes.DOUBLE, allowNull: false },
      paymentMethod: { type: DataTypes.STRING, allowNull: false },
      requestedBy: { type: DataTypes.STRING, allowNull: false },
      approvedBy: { type: DataTypes.STRING },
      rejectReason: { type: DataTypes.STRING },
      note: { type: DataTypes.STRING(255) },
      isUrgent: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: false,
        comment: "đánh dấu yêu cầu khẩn cấp duyệt qua OTP",
      },
      status: {
        type: DataTypes.ENUM("pending", "approved", "rejected", "cancelled"),
        allowNull: false,
        defaultValue: "pending",
      },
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

      orderGroupCode: {
        type: DataTypes.STRING(30),
        allowNull: true,
        comment: "Mã đơn hàng tổng (prefix tới /D, vd: 100/26/11/D) cho phiếu cọc",
      },

      //FK
      customerId: { type: DataTypes.STRING, allowNull: false },
      userId: { type: DataTypes.INTEGER, allowNull: false },
    },
    {
      sequelize,
      tableName: "debt_deduction_request",
      timestamps: true,
      indexes: [
        //FK
        { fields: ["customerId"] },
        { fields: ["userId"] },

        //index
        { fields: ["status"] },

        //composite index
        { fields: ["status", "createdAt"] },
        {
          name: "idx_debt_deduction_group_type_status",
          fields: ["orderGroupCode", "requestType", "status", "customerId"],
        },
      ],
    },
  );

  return DebtDeductionRequest;
}
