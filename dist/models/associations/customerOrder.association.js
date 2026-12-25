"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.default = customerOrderAssociations;
function customerOrderAssociations(models) {
    const { Customer, CustomerPayment, Order, OutboundHistory, Product, Box, OrderImage, OrderApproved, OrderDeliveryConfirmation, User, PaymentAllocation, DebtDeductionRequest, CustomerCreditRequest, CustomerCreditImage, CustomerSurplus, } = models;
    // CUSTOMER & PAYMENT
    Customer.hasOne(CustomerPayment, {
        foreignKey: "customerId",
        as: "payment",
        onDelete: "CASCADE",
    });
    CustomerPayment.belongsTo(Customer, { foreignKey: "customerId" });
    Customer.hasMany(Order, { foreignKey: "customerId", onDelete: "CASCADE" });
    Order.belongsTo(Customer, { foreignKey: "customerId" });
    Customer.hasMany(OutboundHistory, { foreignKey: "customerId", onDelete: "RESTRICT" });
    OutboundHistory.belongsTo(Customer, { foreignKey: "customerId" });
    // PRODUCT
    Product.hasMany(Order, { foreignKey: "productId", onDelete: "CASCADE" });
    Order.belongsTo(Product, { foreignKey: "productId" });
    // ORDER
    Order.hasOne(Box, { foreignKey: "orderId", as: "box", onDelete: "CASCADE" });
    Box.belongsTo(Order, { foreignKey: "orderId" });
    Order.hasOne(OrderImage, { foreignKey: "orderId", onDelete: "CASCADE" });
    OrderImage.belongsTo(Order, { foreignKey: "orderId" });
    Order.hasMany(OrderApproved, { foreignKey: "orderId", onDelete: "CASCADE" });
    OrderApproved.belongsTo(Order, { foreignKey: "orderId" });
    Order.hasMany(OrderDeliveryConfirmation, {
        foreignKey: "orderId",
        as: "deliveryConfirmations",
        onDelete: "CASCADE",
    });
    OrderDeliveryConfirmation.belongsTo(Order, { foreignKey: "orderId" });
    // USER
    User.hasMany(Order, { foreignKey: "userId", onDelete: "RESTRICT" });
    Order.belongsTo(User, { foreignKey: "userId" });
    User.hasMany(Customer, { foreignKey: "userId", onDelete: "RESTRICT" });
    Customer.belongsTo(User, { foreignKey: "userId" });
    // PAYMENT ALLOCATION
    OutboundHistory.hasMany(PaymentAllocation, {
        foreignKey: "outboundId",
        as: "allocations",
        onDelete: "CASCADE",
    });
    PaymentAllocation.belongsTo(OutboundHistory, { foreignKey: "outboundId", as: "outbound" });
    Customer.hasMany(PaymentAllocation, {
        foreignKey: "customerId",
        as: "allocations",
        onDelete: "CASCADE",
    });
    PaymentAllocation.belongsTo(Customer, { foreignKey: "customerId" });
    // DEBT DEDUCTION REQUEST
    Customer.hasMany(DebtDeductionRequest, {
        foreignKey: "customerId",
        as: "debtDeduction",
        onDelete: "CASCADE",
    });
    DebtDeductionRequest.belongsTo(Customer, { foreignKey: "customerId" });
    User.hasMany(DebtDeductionRequest, {
        foreignKey: "userId",
        as: "debtDeduction",
        onDelete: "CASCADE",
    });
    DebtDeductionRequest.belongsTo(User, { foreignKey: "userId" });
    DebtDeductionRequest.hasMany(PaymentAllocation, {
        foreignKey: "requestId",
        as: "allocations",
        onDelete: "CASCADE",
    });
    PaymentAllocation.belongsTo(DebtDeductionRequest, {
        foreignKey: "requestId",
        as: "debtDeduction",
    });
    // CUSTOMER CREDIT REQUEST
    Customer.hasMany(CustomerCreditRequest, {
        foreignKey: "customerId",
        as: "creditRequests",
        onDelete: "CASCADE",
    });
    CustomerCreditRequest.belongsTo(Customer, { foreignKey: "customerId" });
    User.hasMany(CustomerCreditRequest, {
        foreignKey: "userId",
        as: "creditRequests",
        onDelete: "CASCADE",
    });
    CustomerCreditRequest.belongsTo(User, { foreignKey: "userId" });
    CustomerCreditRequest.hasMany(CustomerCreditImage, {
        foreignKey: "requestId",
        as: "images",
        onDelete: "CASCADE",
    });
    CustomerCreditImage.belongsTo(CustomerCreditRequest, { foreignKey: "requestId" });
    // CUSTOMER SURPLUS
    Customer.hasMany(CustomerSurplus, {
        foreignKey: "customerId",
        as: "surpluses",
        onDelete: "CASCADE",
    });
    CustomerSurplus.belongsTo(Customer, { foreignKey: "customerId" });
    DebtDeductionRequest.hasMany(CustomerSurplus, {
        foreignKey: "requestId",
        as: "surpluses",
        onDelete: "SET NULL",
    });
    CustomerSurplus.belongsTo(DebtDeductionRequest, {
        foreignKey: "requestId",
        as: "request",
    });
    CustomerSurplus.hasMany(PaymentAllocation, {
        foreignKey: "surplusId",
        as: "allocations",
        onDelete: "SET NULL",
    });
    PaymentAllocation.belongsTo(CustomerSurplus, {
        foreignKey: "surplusId",
        as: "surplus",
    });
}
//# sourceMappingURL=customerOrder.association.js.map