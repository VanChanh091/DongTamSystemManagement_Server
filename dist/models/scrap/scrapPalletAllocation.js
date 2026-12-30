"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ScrapPalletAllocation = void 0;
exports.initScrapPalletAllocationModel = initScrapPalletAllocationModel;
const sequelize_1 = require("sequelize");
class ScrapPalletAllocation extends sequelize_1.Model {
}
exports.ScrapPalletAllocation = ScrapPalletAllocation;
function initScrapPalletAllocationModel(sequelize) {
    ScrapPalletAllocation.init({
        allocationId: { type: sequelize_1.DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
        palletScrapId: { type: sequelize_1.DataTypes.INTEGER, allowNull: false },
        dayCompleted: { type: sequelize_1.DataTypes.DATEONLY, allowNull: false },
        machine: { type: sequelize_1.DataTypes.STRING, allowNull: false },
        paperUsedKg: {
            type: sequelize_1.DataTypes.DECIMAL(12, 2),
            allowNull: false,
            get() {
                const rawValue = this.getDataValue("paperUsedKg");
                return rawValue === null || rawValue === undefined ? 0 : Number(rawValue);
            },
        },
        allocationRatio: {
            type: sequelize_1.DataTypes.DECIMAL(6, 2),
            allowNull: false,
            get() {
                const rawValue = this.getDataValue("allocationRatio");
                return rawValue === null || rawValue === undefined ? 0 : Number(rawValue);
            },
        },
        allocatedScrapKg: {
            type: sequelize_1.DataTypes.DECIMAL(10, 2),
            allowNull: false,
            get() {
                const rawValue = this.getDataValue("allocatedScrapKg");
                return rawValue === null || rawValue === undefined ? 0 : Number(rawValue);
            },
        },
    }, {
        sequelize,
        tableName: "scrap_pallet_allocations",
        timestamps: true,
        indexes: [
            // Chặn trùng máy trong cùng 1 phiếu phân bổ
            { unique: true, fields: ["palletScrapId", "machine"] },
            // Tối ưu truy vấn Báo cáo Sản xuất theo khoảng ngày + lọc máy
            { fields: ["dayCompleted", "machine"] },
        ],
    });
    return ScrapPalletAllocation;
}
//# sourceMappingURL=scrapPalletAllocation.js.map