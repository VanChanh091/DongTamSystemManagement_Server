"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ScrapPalletReport = void 0;
exports.initScrapPalletReportModel = initScrapPalletReportModel;
const sequelize_1 = require("sequelize");
class ScrapPalletReport extends sequelize_1.Model {
}
exports.ScrapPalletReport = ScrapPalletReport;
function initScrapPalletReportModel(sequelize) {
    ScrapPalletReport.init({
        palletScrapId: { type: sequelize_1.DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
        dayCompleted: { type: sequelize_1.DataTypes.DATEONLY, allowNull: false },
        qtyPalletScrap: {
            type: sequelize_1.DataTypes.DECIMAL(10, 2),
            allowNull: false,
            validate: { min: 0.01 },
            // mysql2 trả cột DECIMAL dưới dạng string → ép sang number để JSON & phép tính luôn đồng nhất
            get() {
                const rawValue = this.getDataValue("qtyPalletScrap");
                return rawValue === null || rawValue === undefined ? 0 : Number(rawValue);
            },
        },
        status: {
            type: sequelize_1.DataTypes.ENUM("pending", "allocated", "rejected"),
            allowNull: false,
            defaultValue: "pending",
        },
        reportedBy: { type: sequelize_1.DataTypes.STRING, allowNull: false },
        reportedAt: { type: sequelize_1.DataTypes.DATE, allowNull: false },
        allocatedBy: { type: sequelize_1.DataTypes.STRING, allowNull: true },
        allocatedAt: { type: sequelize_1.DataTypes.DATE, allowNull: true },
        rejectReason: { type: sequelize_1.DataTypes.TEXT, allowNull: true },
        note: { type: sequelize_1.DataTypes.TEXT, allowNull: true },
    }, {
        sequelize,
        tableName: "scrap_pallet_reports",
        timestamps: true,
        indexes: [
            { fields: ["dayCompleted"] },
            { fields: ["status", "palletScrapId"] },
        ],
    });
    return ScrapPalletReport;
}
//# sourceMappingURL=scrapPalletReport.js.map