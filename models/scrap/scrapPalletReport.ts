import { DataTypes, Model, Optional, Sequelize } from "sequelize";

export type ScrapPalletStatus = "pending" | "allocated" | "rejected";

export interface ScrapPalletReportAttributes {
  palletScrapId: number;
  dayCompleted: string; // DATEONLY YYYY-MM-DD
  qtyPalletScrap: number;
  status: ScrapPalletStatus;
  reportedBy: string;
  reportedAt: Date;
  allocatedBy?: string | null;
  allocatedAt?: Date | null;
  rejectReason?: string | null;
  note?: string | null;

  createdAt?: Date;
  updatedAt?: Date;
}

export type ScrapPalletReportCreationAttributes = Optional<
  ScrapPalletReportAttributes,
  | "palletScrapId"
  | "status"
  | "reportedAt"
  | "allocatedBy"
  | "allocatedAt"
  | "rejectReason"
  | "note"
  | "createdAt"
  | "updatedAt"
>;

export class ScrapPalletReport
  extends Model<ScrapPalletReportAttributes, ScrapPalletReportCreationAttributes>
  implements ScrapPalletReportAttributes
{
  declare palletScrapId: number;
  declare dayCompleted: string;
  declare qtyPalletScrap: number;
  declare status: ScrapPalletStatus;
  declare reportedBy: string;
  declare reportedAt: Date;
  declare allocatedBy?: string | null;
  declare allocatedAt?: Date | null;
  declare rejectReason?: string | null;
  declare note?: string | null;

  declare readonly createdAt?: Date;
  declare readonly updatedAt?: Date;
}

export function initScrapPalletReportModel(sequelize: Sequelize): typeof ScrapPalletReport {
  ScrapPalletReport.init(
    {
      palletScrapId: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      dayCompleted: { type: DataTypes.DATEONLY, allowNull: false },
      qtyPalletScrap: {
        type: DataTypes.DECIMAL(10, 2),
        allowNull: false,
        validate: { min: 0.01 },
        // mysql2 trả cột DECIMAL dưới dạng string → ép sang number để JSON & phép tính luôn đồng nhất
        get() {
          const rawValue = this.getDataValue("qtyPalletScrap");
          return rawValue === null || rawValue === undefined ? 0 : Number(rawValue);
        },
      },
      status: {
        type: DataTypes.ENUM("pending", "allocated", "rejected"),
        allowNull: false,
        defaultValue: "pending",
      },
      reportedBy: { type: DataTypes.STRING, allowNull: false },
      reportedAt: { type: DataTypes.DATE, allowNull: false },
      allocatedBy: { type: DataTypes.STRING, allowNull: true },
      allocatedAt: { type: DataTypes.DATE, allowNull: true },
      rejectReason: { type: DataTypes.TEXT, allowNull: true },
      note: { type: DataTypes.TEXT, allowNull: true },
    },
    {
      sequelize,
      tableName: "scrap_pallet_reports",
      timestamps: true,
      indexes: [
        { fields: ["dayCompleted"] },
        { fields: ["status", "palletScrapId"] },
      ],
    },
  );

  return ScrapPalletReport;
}
