"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.OrderDeliveryConfirmation = void 0;
exports.initOrderDeliveryConfirmationModel = initOrderDeliveryConfirmationModel;
const sequelize_1 = require("sequelize");
class OrderDeliveryConfirmation extends sequelize_1.Model {
}
exports.OrderDeliveryConfirmation = OrderDeliveryConfirmation;
function initOrderDeliveryConfirmationModel(sequelize) {
    OrderDeliveryConfirmation.init({
        confirmationId: { type: sequelize_1.DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
        orderId: { type: sequelize_1.DataTypes.STRING, allowNull: false },
        requestedShippingDate: { type: sequelize_1.DataTypes.DATE, allowNull: false },
        minRequiredDays: { type: sequelize_1.DataTypes.INTEGER, allowNull: false },
        status: {
            type: sequelize_1.DataTypes.ENUM("pending", "confirmed", "rejected"),
            allowNull: false,
            defaultValue: "pending",
        },
        handledBy: { type: sequelize_1.DataTypes.STRING, allowNull: true },
        handledAt: { type: sequelize_1.DataTypes.DATE, allowNull: true },
        rejectReason: { type: sequelize_1.DataTypes.STRING, allowNull: true },
    }, {
        sequelize,
        tableName: "order_delivery_confirmations",
        timestamps: true,
        indexes: [
            { fields: ["orderId"] },
            { fields: ["status"] },
            { fields: ["orderId", "confirmationId"] },
        ],
    });
    return OrderDeliveryConfirmation;
}
//# sourceMappingURL=orderDeliveryConfirmation.js.map