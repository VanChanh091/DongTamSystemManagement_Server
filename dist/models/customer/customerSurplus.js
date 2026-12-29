"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.CustomerSurplus = void 0;
exports.initCustomerSurplusModel = initCustomerSurplusModel;
const sequelize_1 = require("sequelize");
//định nghĩa kiểu OOP
class CustomerSurplus extends sequelize_1.Model {
}
exports.CustomerSurplus = CustomerSurplus;
function initCustomerSurplusModel(sequelize) {
    CustomerSurplus.init({
        surplusId: {
            type: sequelize_1.DataTypes.INTEGER,
            allowNull: false,
            autoIncrement: true,
            primaryKey: true,
        },
        sourceType: {
            type: sequelize_1.DataTypes.ENUM("DEBT_DEDUCTION", "ORDER_DEPOSIT", "DIRECT_PAYMENT", "EXCEL_IMPORT", "PAYMENT_REVERSAL"),
            allowNull: false,
        },
        orderGroupCode: { type: sequelize_1.DataTypes.STRING, allowNull: true },
        paymentMethod: { type: sequelize_1.DataTypes.STRING, allowNull: false, defaultValue: "MANUAL" },
        initialAmount: { type: sequelize_1.DataTypes.DOUBLE, allowNull: false },
        usedAmount: { type: sequelize_1.DataTypes.DOUBLE, allowNull: false, defaultValue: 0 },
        remainingAmount: { type: sequelize_1.DataTypes.DOUBLE, allowNull: false },
        status: {
            type: sequelize_1.DataTypes.ENUM("available", "exhausted"),
            allowNull: false,
            defaultValue: "available",
        },
        note: { type: sequelize_1.DataTypes.STRING(255), allowNull: true },
        createdAt: {
            type: sequelize_1.DataTypes.DATE,
            allowNull: false,
            defaultValue: sequelize_1.DataTypes.NOW,
            get() {
                const rawValue = this.getDataValue("createdAt");
                if (!rawValue)
                    return null;
                return new Date(rawValue.getTime() - rawValue.getTimezoneOffset() * 60000).toISOString();
            },
        },
        //FK
        customerId: { type: sequelize_1.DataTypes.STRING, allowNull: false },
        requestId: { type: sequelize_1.DataTypes.INTEGER, allowNull: true },
    }, {
        sequelize,
        tableName: "customer_surpluses",
        timestamps: true,
        indexes: [
            { fields: ["customerId", "status"] },
            { fields: ["requestId"] },
            { fields: ["orderGroupCode"] },
        ],
    });
    return CustomerSurplus;
}
//# sourceMappingURL=customerSurplus.js.map