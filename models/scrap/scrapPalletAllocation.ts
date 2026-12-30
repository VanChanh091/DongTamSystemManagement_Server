import { DataTypes, Model, Optional, Sequelize } from "sequelize";

export interface ScrapPalletAllocationAttributes {
  allocationId: number;
  palletScrapId: number;
  dayCompleted: string; // DATEONLY YYYY-MM-DD (denormalize để query báo cáo theo khoảng ngày nhanh)
  machine: string;
  paperUsedKg: number;
  allocationRatio: number;
  allocatedScrapKg: number;

  createdAt?: Date;
  updatedAt?: Date;
}

export type ScrapPalletAllocationCreationAttributes = Optional<
  ScrapPalletAllocationAttributes,
  "allocationId" | "createdAt" | "updatedAt"
>;

export class ScrapPalletAllocation
  extends Model<ScrapPalletAllocationAttributes, ScrapPalletAllocationCreationAttributes>
  implements ScrapPalletAllocationAttributes
{
  declare allocationId: number;
  declare palletScrapId: number;
  declare dayCompleted: string;
  declare machine: string;
  declare paperUsedKg: number;
  declare allocationRatio: number;
  declare allocatedScrapKg: number;

  declare readonly createdAt?: Date;
  declare readonly updatedAt?: Date;
}

export function initScrapPalletAllocationModel(
  sequelize: Sequelize,
): typeof ScrapPalletAllocation {
  ScrapPalletAllocation.init(
    {
      allocationId: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      palletScrapId: { type: DataTypes.INTEGER, allowNull: false },
      dayCompleted: { type: DataTypes.DATEONLY, allowNull: false },
      machine: { type: DataTypes.STRING, allowNull: false },
      paperUsedKg: {
        type: DataTypes.DECIMAL(12, 2),
        allowNull: false,
        get() {
          const rawValue = this.getDataValue("paperUsedKg");
          return rawValue === null || rawValue === undefined ? 0 : Number(rawValue);
        },
      },
      allocationRatio: {
        type: DataTypes.DECIMAL(6, 2),
        allowNull: false,
        get() {
          const rawValue = this.getDataValue("allocationRatio");
          return rawValue === null || rawValue === undefined ? 0 : Number(rawValue);
        },
      },
      allocatedScrapKg: {
        type: DataTypes.DECIMAL(10, 2),
        allowNull: false,
        get() {
          const rawValue = this.getDataValue("allocatedScrapKg");
          return rawValue === null || rawValue === undefined ? 0 : Number(rawValue);
        },
      },
    },
    {
      sequelize,
      tableName: "scrap_pallet_allocations",
      timestamps: true,
      indexes: [
        // Chặn trùng máy trong cùng 1 phiếu phân bổ
        { unique: true, fields: ["palletScrapId", "machine"] },
        // Tối ưu truy vấn Báo cáo Sản xuất theo khoảng ngày + lọc máy
        { fields: ["dayCompleted", "machine"] },
      ],
    },
  );

  return ScrapPalletAllocation;
}
