"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.Customer = void 0;
exports.initCustomerModel = initCustomerModel;
const sequelize_1 = require("sequelize");
//định nghĩa kiểu OOP
class Customer extends sequelize_1.Model {
}
exports.Customer = Customer;
function initCustomerModel(sequelize) {
    Customer.init({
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
        email: {
            type: sequelize_1.DataTypes.STRING,
            allowNull: true,
            comment: "Email liên hệ khách hàng",
        },
        contactPerson: { type: sequelize_1.DataTypes.STRING },
        rateCustomer: { type: sequelize_1.DataTypes.STRING },
        legalRepresentative: {
            type: sequelize_1.DataTypes.STRING,
            allowNull: true,
            comment: "Tên người đại diện pháp luật",
        },
        invoiceRate: {
            type: sequelize_1.DataTypes.DOUBLE,
            allowNull: true,
            defaultValue: 0,
            comment: "Tỷ lệ xuất hóa đơn (%)",
        },
        customerSource: { type: sequelize_1.DataTypes.STRING, allowNull: false },
        cskh: { type: sequelize_1.DataTypes.STRING, allowNull: false },
        customerSeq: { type: sequelize_1.DataTypes.INTEGER, allowNull: false },
        //FK
        userId: { type: sequelize_1.DataTypes.INTEGER, allowNull: false },
    }, {
        sequelize,
        tableName: "Customers",
        timestamps: true,
        indexes: [{ fields: ["userId"] }, { fields: ["customerSeq"] }],
    });
    return Customer;
}
//# sourceMappingURL=customer.js.map