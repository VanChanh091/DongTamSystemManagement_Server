import { DataTypes, Model, Optional, Sequelize } from "sequelize";
import { Order } from "./order";

export type DeliveryConfirmationStatus = "pending" | "confirmed" | "rejected";

interface OrderDeliveryConfirmationAttributes {
  confirmationId: number;
  orderId: string;
  requestedShippingDate: Date;
  minRequiredDays: number;
  status: DeliveryConfirmationStatus;
  handledBy?: string | null;
  handledAt?: Date | null;
  rejectReason?: string | null;

  createdAt?: Date;
  updatedAt?: Date;
}

export type OrderDeliveryConfirmationCreationAttributes = Optional<
  OrderDeliveryConfirmationAttributes,
  "confirmationId" | "status" | "handledBy" | "handledAt" | "rejectReason" | "createdAt" | "updatedAt"
>;

export class OrderDeliveryConfirmation
  extends Model<OrderDeliveryConfirmationAttributes, OrderDeliveryConfirmationCreationAttributes>
  implements OrderDeliveryConfirmationAttributes
{
  declare confirmationId: number;
  declare orderId: string;
  declare requestedShippingDate: Date;
  declare minRequiredDays: number;
  declare status: DeliveryConfirmationStatus;
  declare handledBy?: string | null;
  declare handledAt?: Date | null;
  declare rejectReason?: string | null;

  declare Order?: Order;

  declare readonly createdAt?: Date;
  declare readonly updatedAt?: Date;
}

export function initOrderDeliveryConfirmationModel(
  sequelize: Sequelize,
): typeof OrderDeliveryConfirmation {
  OrderDeliveryConfirmation.init(
    {
      confirmationId: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      orderId: { type: DataTypes.STRING, allowNull: false },
      requestedShippingDate: { type: DataTypes.DATE, allowNull: false },
      minRequiredDays: { type: DataTypes.INTEGER, allowNull: false },
      status: {
        type: DataTypes.ENUM("pending", "confirmed", "rejected"),
        allowNull: false,
        defaultValue: "pending",
      },
      handledBy: { type: DataTypes.STRING, allowNull: true },
      handledAt: { type: DataTypes.DATE, allowNull: true },
      rejectReason: { type: DataTypes.STRING, allowNull: true },
    },
    {
      sequelize,
      tableName: "order_delivery_confirmations",
      timestamps: true,
      indexes: [
        { fields: ["orderId"] },
        { fields: ["status"] },
        { fields: ["orderId", "confirmationId"] },
      ],
    },
  );

  return OrderDeliveryConfirmation;
}
