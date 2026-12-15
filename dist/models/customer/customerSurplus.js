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
        customerId: {
            type: sequelize_1.DataTypes.STRING(14),
            allowNull: false,
            primaryKey: true,
        },
        customerName: { type: sequelize_1.DataTypes.STRING, allowNull: false },
        companyName: { type: sequelize_1.DataTypes.STRING, allowNull: false },
        companyAddress: { type: sequelize_1.DataTypes.STRING, allowNull: false },
        shippingAddress: { type: sequelize_1.DataTypes.STRING, allowNull: false },
        distance: { type: sequelize_1.DataTypes.DOUBLE },
        mst: { type: sequelize_1.DataTypes.STRING },
        phone: { type: sequelize_1.DataTypes.STRING },
        contactPerson: { type: sequelize_1.DataTypes.STRING },
        rateCustomer: { type: sequelize_1.DataTypes.STRING },
        customerSource: { type: sequelize_1.DataTypes.STRING, allowNull: false },
        cskh: { type: sequelize_1.DataTypes.STRING, allowNull: false },
        customerSeq: { type: sequelize_1.DataTypes.INTEGER, allowNull: false },
        //FK
        userId: { type: sequelize_1.DataTypes.INTEGER, allowNull: false },
    }, {
        sequelize,
        tableName: "customer_surpluses",
        timestamps: true,
        indexes: [],
    });
    return CustomerSurplus;
}
//# sourceMappingURL=customerSurplus.js.map