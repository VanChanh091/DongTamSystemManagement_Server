"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.CustomerCreditRequest = void 0;
exports.initCustomerCreditRequestModel = initCustomerCreditRequestModel;
const sequelize_1 = require("sequelize");
class CustomerCreditRequest extends sequelize_1.Model {
}
exports.CustomerCreditRequest = CustomerCreditRequest;
function initCustomerCreditRequestModel(sequelize) {
    CustomerCreditRequest.init({
        requestId: { type: sequelize_1.DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
        requestedBy: { type: sequelize_1.DataTypes.STRING, allowNull: false },
        oldDebtLimit: { type: sequelize_1.DataTypes.DOUBLE, allowNull: false, defaultValue: 0 },
        oldPaymentType: {
            type: sequelize_1.DataTypes.ENUM("daily", "weekly", "monthly", "custom_days"),
            allowNull: false,
            defaultValue: "daily",
        },
        oldClosingDays: { type: sequelize_1.DataTypes.JSON, allowNull: false, defaultValue: [] },
        oldPaymentTermDays: { type: sequelize_1.DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
        oldHasCredit: { type: sequelize_1.DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
        proposedDebtLimit: { type: sequelize_1.DataTypes.DOUBLE, allowNull: false, defaultValue: 0 },
        proposedPaymentType: {
            type: sequelize_1.DataTypes.ENUM("daily", "weekly", "monthly", "custom_days"),
            allowNull: false,
            defaultValue: "daily",
        },
        proposedClosingDays: { type: sequelize_1.DataTypes.JSON, allowNull: false, defaultValue: [] },
        proposedPaymentTermDays: { type: sequelize_1.DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
        reason: { type: sequelize_1.DataTypes.TEXT, allowNull: false },
        status: {
            type: sequelize_1.DataTypes.ENUM("pending", "pending_admin", "approved", "rejected"),
            allowNull: false,
            defaultValue: "pending",
        },
        managerBy: { type: sequelize_1.DataTypes.STRING, allowNull: true },
        approverId: { type: sequelize_1.DataTypes.INTEGER, allowNull: true },
        approvedBy: { type: sequelize_1.DataTypes.STRING, allowNull: true },
        rejectReason: { type: sequelize_1.DataTypes.STRING, allowNull: true },
        approvedAt: { type: sequelize_1.DataTypes.DATE, allowNull: true },
        //FK
        customerId: { type: sequelize_1.DataTypes.STRING, allowNull: false },
        userId: { type: sequelize_1.DataTypes.INTEGER, allowNull: false },
    }, {
        sequelize,
        tableName: "customer_credit_requests",
        timestamps: true,
        indexes: [
            { fields: ["customerId"] },
            { fields: ["userId"] },
            { fields: ["status"] },
            { fields: ["status", "createdAt"] },
        ],
    });
    return CustomerCreditRequest;
}
//# sourceMappingURL=customerCreditRequest.js.map