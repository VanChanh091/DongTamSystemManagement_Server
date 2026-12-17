"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.CustomerCreditImage = void 0;
exports.initCustomerCreditImageModel = initCustomerCreditImageModel;
const sequelize_1 = require("sequelize");
class CustomerCreditImage extends sequelize_1.Model {
}
exports.CustomerCreditImage = CustomerCreditImage;
function initCustomerCreditImageModel(sequelize) {
    CustomerCreditImage.init({
        imageId: {
            type: sequelize_1.DataTypes.INTEGER,
            primaryKey: true,
            autoIncrement: true,
        },
        imageUrl: {
            type: sequelize_1.DataTypes.STRING,
            allowNull: false,
        },
        publicId: {
            type: sequelize_1.DataTypes.STRING,
            allowNull: false,
        },
        // FK
        requestId: {
            type: sequelize_1.DataTypes.INTEGER,
            allowNull: false,
        },
    }, {
        sequelize,
        tableName: "customer_credit_images",
        timestamps: true,
        indexes: [{ fields: ["requestId"] }],
    });
    return CustomerCreditImage;
}
//# sourceMappingURL=customerCreditImage.js.map