import { DataTypes, Model, Optional, Sequelize } from "sequelize";

export type DeliveryLeadTimeCategory = "PAPER" | "BOX" | "ROLL_PAPER";

interface DeliveryLeadTimeAttributes {
  leadTimeId: number;
  category: DeliveryLeadTimeCategory;
  layerCount?: number | null;
  minDays: number;
  isActive: boolean;

  createdAt?: Date;
  updatedAt?: Date;
}

export type DeliveryLeadTimeCreationAttributes = Optional<
  DeliveryLeadTimeAttributes,
  "leadTimeId" | "layerCount" | "isActive" | "createdAt" | "updatedAt"
>;

export class DeliveryLeadTime
  extends Model<DeliveryLeadTimeAttributes, DeliveryLeadTimeCreationAttributes>
  implements DeliveryLeadTimeAttributes
{
  declare leadTimeId: number;
  declare category: DeliveryLeadTimeCategory;
  declare layerCount?: number | null;
  declare minDays: number;
  declare isActive: boolean;

  declare readonly createdAt?: Date;
  declare readonly updatedAt?: Date;
}

export function initDeliveryLeadTimeModel(sequelize: Sequelize): typeof DeliveryLeadTime {
  DeliveryLeadTime.init(
    {
      leadTimeId: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      category: { type: DataTypes.ENUM("PAPER", "BOX", "ROLL_PAPER"), allowNull: false },
      layerCount: { type: DataTypes.INTEGER, allowNull: true },
      minDays: { type: DataTypes.INTEGER, allowNull: false },
      isActive: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
    },
    {
      sequelize,
      tableName: "admin_delivery_lead_times",
      timestamps: true,
      indexes: [
        { unique: true, fields: ["category", "layerCount"], name: "uq_lead_time_cat_layer" },
      ],
    },
  );

  return DeliveryLeadTime;
}
