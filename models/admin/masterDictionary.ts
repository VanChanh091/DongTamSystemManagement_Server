import { DataTypes, Model, Optional, Sequelize } from "sequelize";

export interface MasterDictionaryAttributes {
  dictionaryId: number;
  category: string;
  itemCode: string;
  itemName: string;
  scope: string;
  extraData?: Record<string, unknown> | null;
  sortOrder: number;
  isActive: boolean;
  updatedBy?: number | null;

  createdAt?: Date;
  updatedAt?: Date;
}

export type MasterDictionaryCreationAttributes = Optional<
  MasterDictionaryAttributes,
  | "dictionaryId"
  | "scope"
  | "extraData"
  | "sortOrder"
  | "isActive"
  | "updatedBy"
  | "createdAt"
  | "updatedAt"
>;

export class MasterDictionary
  extends Model<MasterDictionaryAttributes, MasterDictionaryCreationAttributes>
  implements MasterDictionaryAttributes
{
  declare dictionaryId: number;
  declare category: string;
  declare itemCode: string;
  declare itemName: string;
  declare scope: string;
  declare extraData?: Record<string, unknown> | null;
  declare sortOrder: number;
  declare isActive: boolean;
  declare updatedBy?: number | null;

  declare readonly createdAt?: Date;
  declare readonly updatedAt?: Date;
}

export function initMasterDictionaryModel(sequelize: Sequelize): typeof MasterDictionary {
  MasterDictionary.init(
    {
      dictionaryId: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      category: { type: DataTypes.STRING(64), allowNull: false },
      itemCode: { type: DataTypes.STRING(100), allowNull: false },
      itemName: { type: DataTypes.STRING(255), allowNull: false },
      scope: { type: DataTypes.STRING(100), allowNull: false, defaultValue: "" },
      extraData: { type: DataTypes.JSON, allowNull: true },
      sortOrder: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
      isActive: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
      updatedBy: { type: DataTypes.INTEGER, allowNull: true },
    },
    {
      sequelize,
      tableName: "admin_master_dictionaries",
      timestamps: true,
      indexes: [
        {
          unique: true,
          fields: ["category", "itemCode", "scope"],
          name: "uq_admin_master_dict_cat_code_scope",
        },
        { fields: ["category", "scope", "isActive"], name: "idx_admin_master_dict_lookup" },
      ],
    },
  );

  return MasterDictionary;
}
