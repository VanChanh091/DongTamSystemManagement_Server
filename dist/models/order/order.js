"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.Order = void 0;
exports.initOrderModel = initOrderModel;
const sequelize_1 = require("sequelize");
//định nghĩa kiểu OOP
class Order extends sequelize_1.Model {
}
exports.Order = Order;
function initOrderModel(sequelize) {
    const priorityMap = {
        pending: 1,
        accept: 2,
        reject: 3,
        planning: 4,
        stop: 5,
        completed: 6,
        waiting_plan_confirm: 7,
    };
    Order.init({
        orderId: { type: sequelize_1.DataTypes.STRING(15), allowNull: false, primaryKey: true },
        dayReceiveOrder: { type: sequelize_1.DataTypes.DATE, allowNull: false },
        dateRequestShipping: { type: sequelize_1.DataTypes.DATE, allowNull: false },
        dayApproved: { type: sequelize_1.DataTypes.DATE },
        flute: { type: sequelize_1.DataTypes.STRING },
        QC_box: { type: sequelize_1.DataTypes.STRING },
        canLan: { type: sequelize_1.DataTypes.STRING },
        daoXa: { type: sequelize_1.DataTypes.STRING },
        day: { type: sequelize_1.DataTypes.STRING },
        matE: { type: sequelize_1.DataTypes.STRING },
        matB: { type: sequelize_1.DataTypes.STRING },
        matC: { type: sequelize_1.DataTypes.STRING },
        matA: { type: sequelize_1.DataTypes.STRING },
        matE2: { type: sequelize_1.DataTypes.STRING },
        songE: { type: sequelize_1.DataTypes.STRING },
        songB: { type: sequelize_1.DataTypes.STRING },
        songC: { type: sequelize_1.DataTypes.STRING },
        songA: { type: sequelize_1.DataTypes.STRING },
        songE2: { type: sequelize_1.DataTypes.STRING },
        lengthPaperCustomer: { type: sequelize_1.DataTypes.DOUBLE, allowNull: false },
        lengthPaperManufacture: { type: sequelize_1.DataTypes.DOUBLE, allowNull: false },
        paperSizeCustomer: { type: sequelize_1.DataTypes.DOUBLE, allowNull: false },
        paperSizeManufacture: { type: sequelize_1.DataTypes.DOUBLE, allowNull: false },
        quantityCustomer: { type: sequelize_1.DataTypes.INTEGER, allowNull: false },
        quantityManufacture: { type: sequelize_1.DataTypes.INTEGER, allowNull: false },
        numberChild: { type: sequelize_1.DataTypes.INTEGER, allowNull: false },
        acreage: { type: sequelize_1.DataTypes.DOUBLE, allowNull: false },
        dvt: { type: sequelize_1.DataTypes.STRING, allowNull: false },
        price: { type: sequelize_1.DataTypes.DOUBLE, allowNull: false },
        pricePaper: { type: sequelize_1.DataTypes.DOUBLE, allowNull: false },
        discount: { type: sequelize_1.DataTypes.DOUBLE },
        profit: { type: sequelize_1.DataTypes.DOUBLE },
        totalPrice: { type: sequelize_1.DataTypes.DOUBLE, allowNull: false },
        vat: { type: sequelize_1.DataTypes.INTEGER },
        totalPriceVAT: { type: sequelize_1.DataTypes.DOUBLE, allowNull: false },
        volume: { type: sequelize_1.DataTypes.DOUBLE, allowNull: false },
        instructSpecial: { type: sequelize_1.DataTypes.STRING },
        status: {
            type: sequelize_1.DataTypes.ENUM("pending", "accept", "reject", "planning", "stop", "completed", "waiting_plan_confirm"), //1-2-3-4-5-6-7
            allowNull: false,
            defaultValue: "pending",
        },
        rejectReason: { type: sequelize_1.DataTypes.STRING },
        orderIdCustomer: { type: sequelize_1.DataTypes.STRING }, //PO khach hang cung cap
        note: { type: sequelize_1.DataTypes.STRING },
        isEscalated: {
            type: sequelize_1.DataTypes.BOOLEAN,
            allowNull: false,
            defaultValue: false,
            comment: "true: Quản lý Sale đã đẩy đơn xin Admin duyệt",
        },
        chongTham: { type: sequelize_1.DataTypes.BOOLEAN, defaultValue: false, allowNull: false },
        isBox: { type: sequelize_1.DataTypes.BOOLEAN, defaultValue: false, allowNull: false },
        isFSC: { type: sequelize_1.DataTypes.BOOLEAN, defaultValue: false, allowNull: false },
        //sort
        orderSortValue: { type: sequelize_1.DataTypes.BIGINT, allowNull: false, defaultValue: 0 },
        statusPriority: { type: sequelize_1.DataTypes.INTEGER, allowNull: false, defaultValue: 1 },
        //FK
        customerId: { type: sequelize_1.DataTypes.STRING },
        productId: { type: sequelize_1.DataTypes.STRING },
        userId: { type: sequelize_1.DataTypes.INTEGER },
    }, {
        sequelize,
        tableName: "Orders",
        timestamps: true,
        hooks: {
            beforeSave: (order) => {
                if (order.changed("status")) {
                    order.statusPriority = priorityMap[order.status] || 1;
                }
                if (order.changed("orderId") && order.orderId) {
                    const parts = order.orderId.split("/"); // Ví dụ: [1234, 11, 25, D001]
                    if (parts.length >= 4) {
                        const po = parseInt(parts[0], 10) || 0;
                        const month = parseInt(parts[1], 10) || 0;
                        const year = parseInt(parts[2], 10) || 0;
                        const suffix = parseInt(parts[3].replace(/\D/g, ""), 10) || 0; // Tách số từ hậu tố "D002" -> 002
                        // Công thức: Value = (Year * 10^11) + (Month * 10^9) + (PO * 10^4) + Suffix
                        order.orderSortValue = year * 100000000000 + month * 1000000000 + po * 10000 + suffix;
                    }
                }
            },
        },
        indexes: [
            //FK
            { fields: ["customerId"] },
            { fields: ["productId"] },
            { fields: ["userId"] },
            //other field
            { fields: ["status"] },
            { fields: ["createdAt"] },
            { fields: ["dayApproved"] },
            { fields: ["orderSortValue"] },
            //sort
            { fields: ["statusPriority", "orderSortValue"] },
            //revenue & production reporting
            { fields: ["status", "dayApproved", "userId"], name: "idx_orders_status_approved_user" },
            { fields: ["isBox", "status", "userId"], name: "idx_orders_box_status_user" },
        ],
    });
    return Order;
}
//# sourceMappingURL=order.js.map