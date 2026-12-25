"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.DeliveryLeadTime = void 0;
exports.initDeliveryLeadTimeModel = initDeliveryLeadTimeModel;
const sequelize_1 = require("sequelize");
class DeliveryLeadTime extends sequelize_1.Model {
}
exports.DeliveryLeadTime = DeliveryLeadTime;
function initDeliveryLeadTimeModel(sequelize) {
    DeliveryLeadTime.init({
        leadTimeId: { type: sequelize_1.DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
        category: { type: sequelize_1.DataTypes.ENUM("PAPER", "BOX", "ROLL_PAPER"), allowNull: false },
        layerCount: { type: sequelize_1.DataTypes.INTEGER, allowNull: true },
        minDays: { type: sequelize_1.DataTypes.INTEGER, allowNull: false },
        isActive: { type: sequelize_1.DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
    }, {
        sequelize,
        tableName: "admin_delivery_lead_times",
        timestamps: true,
        indexes: [
            { unique: true, fields: ["category", "layerCount"], name: "uq_lead_time_cat_layer" },
        ],
    });
    return DeliveryLeadTime;
}
//# sourceMappingURL=deliveryLeadTime.js.map