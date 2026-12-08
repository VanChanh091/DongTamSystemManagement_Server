"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.DebtDeductionRequest = void 0;
exports.initdebtDeductionRequestModel = initdebtDeductionRequestModel;
const sequelize_1 = require("sequelize");
//định nghĩa kiểu OOP
class DebtDeductionRequest extends sequelize_1.Model {
}
exports.DebtDeductionRequest = DebtDeductionRequest;
function initdebtDeductionRequestModel(sequelize) {
    DebtDeductionRequest.init({
        requestId: { type: sequelize_1.DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
        requestType: {
            type: sequelize_1.DataTypes.STRING(30),
            allowNull: false,
            defaultValue: "DEBT_DEDUCTION",
        },
        amountRequested: { type: sequelize_1.DataTypes.DOUBLE, allowNull: false },
        paymentMethod: { type: sequelize_1.DataTypes.STRING, allowNull: false },
        requestedBy: { type: sequelize_1.DataTypes.STRING, allowNull: false },
        approvedBy: { type: sequelize_1.DataTypes.STRING },
        rejectReason: { type: sequelize_1.DataTypes.STRING },
        note: { type: sequelize_1.DataTypes.STRING(255) },
        isUrgent: {
            type: sequelize_1.DataTypes.BOOLEAN,
            allowNull: false,
            defaultValue: false,
            comment: "đánh dấu yêu cầu khẩn cấp duyệt qua OTP",
        },
        status: {
            type: sequelize_1.DataTypes.ENUM("pending", "approved", "rejected", "cancelled"),
            allowNull: false,
            defaultValue: "pending",
        },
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
        orderGroupCode: {
            type: sequelize_1.DataTypes.STRING(30),
            allowNull: true,
            comment: "Mã đơn hàng tổng (prefix tới /D, vd: 100/26/11/D) cho phiếu cọc",
        },
        //FK
        customerId: { type: sequelize_1.DataTypes.STRING, allowNull: false },
        userId: { type: sequelize_1.DataTypes.INTEGER, allowNull: false },
    }, {
        sequelize,
        tableName: "debt_deduction_request",
        timestamps: true,
        indexes: [
            //FK
            { fields: ["customerId"] },
            { fields: ["userId"] },
            //index
            { fields: ["status"] },
            //composite index
            { fields: ["status", "createdAt"] },
            {
                name: "idx_debt_deduction_group_type_status",
                fields: ["orderGroupCode", "requestType", "status", "customerId"],
            },
        ],
    });
    return DebtDeductionRequest;
}
//# sourceMappingURL=debtDeductionRequest.js.map