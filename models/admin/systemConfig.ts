import { DataTypes, Model, Optional, Sequelize } from "sequelize";

export type SystemConfigValueType = "NUMBER" | "BOOLEAN" | "STRING" | "SELECT" | "OBJECT" | "TABLE";

export interface SystemConfigAttributes {
  configKey: string;
  groupCode: string;
  valueType: SystemConfigValueType;
  configValue: unknown;
  description?: string | null;
  isActive: boolean;
  updatedBy?: number | null;

  createdAt?: Date;
  updatedAt?: Date;
}

export type SystemConfigCreationAttributes = Optional<
  SystemConfigAttributes,
  "description" | "isActive" | "updatedBy" | "createdAt" | "updatedAt"
>;

export class SystemConfig
  extends Model<SystemConfigAttributes, SystemConfigCreationAttributes>
  implements SystemConfigAttributes
{
  declare configKey: string;
  declare groupCode: string;
  declare valueType: SystemConfigValueType;
  declare configValue: unknown;
  declare description?: string | null;
  declare isActive: boolean;
  declare updatedBy?: number | null;

  declare readonly createdAt?: Date;
  declare readonly updatedAt?: Date;
}

export function initSystemConfigModel(sequelize: Sequelize): typeof SystemConfig {
  SystemConfig.init(
    {
      configKey: { type: DataTypes.STRING(100), primaryKey: true, allowNull: false },
      groupCode: { type: DataTypes.STRING(50), allowNull: false },
      valueType: {
        type: DataTypes.ENUM("NUMBER", "BOOLEAN", "STRING", "SELECT", "OBJECT", "TABLE"),
        allowNull: false,
      },
      configValue: { type: DataTypes.JSON, allowNull: false },
      description: { type: DataTypes.STRING(255), allowNull: true },
      isActive: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
      updatedBy: { type: DataTypes.INTEGER, allowNull: true },
    },
    {
      sequelize,
      tableName: "admin_system_configs",
      timestamps: true,
      indexes: [{ fields: ["groupCode"], name: "idx_admin_system_configs_group" }],
    },
  );

  return SystemConfig;
}
