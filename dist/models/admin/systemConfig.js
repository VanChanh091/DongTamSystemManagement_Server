"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.SystemConfig = void 0;
exports.initSystemConfigModel = initSystemConfigModel;
const sequelize_1 = require("sequelize");
class SystemConfig extends sequelize_1.Model {
}
exports.SystemConfig = SystemConfig;
function initSystemConfigModel(sequelize) {
    SystemConfig.init({
        configKey: { type: sequelize_1.DataTypes.STRING(100), primaryKey: true, allowNull: false },
        groupCode: { type: sequelize_1.DataTypes.STRING(50), allowNull: false },
        valueType: {
            type: sequelize_1.DataTypes.ENUM("NUMBER", "BOOLEAN", "STRING", "SELECT", "OBJECT", "TABLE"),
            allowNull: false,
        },
        configValue: { type: sequelize_1.DataTypes.JSON, allowNull: false },
        description: { type: sequelize_1.DataTypes.STRING(255), allowNull: true },
        isActive: { type: sequelize_1.DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
        updatedBy: { type: sequelize_1.DataTypes.INTEGER, allowNull: true },
    }, {
        sequelize,
        tableName: "admin_system_configs",
        timestamps: true,
        indexes: [{ fields: ["groupCode"], name: "idx_admin_system_configs_group" }],
    });
    return SystemConfig;
}
//# sourceMappingURL=systemConfig.js.map