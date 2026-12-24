"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.MasterDictionary = void 0;
exports.initMasterDictionaryModel = initMasterDictionaryModel;
const sequelize_1 = require("sequelize");
class MasterDictionary extends sequelize_1.Model {
}
exports.MasterDictionary = MasterDictionary;
function initMasterDictionaryModel(sequelize) {
    MasterDictionary.init({
        dictionaryId: { type: sequelize_1.DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
        category: { type: sequelize_1.DataTypes.STRING(64), allowNull: false },
        itemCode: { type: sequelize_1.DataTypes.STRING(100), allowNull: false },
        itemName: { type: sequelize_1.DataTypes.STRING(255), allowNull: false },
        scope: { type: sequelize_1.DataTypes.STRING(100), allowNull: false, defaultValue: "" },
        extraData: { type: sequelize_1.DataTypes.JSON, allowNull: true },
        sortOrder: { type: sequelize_1.DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
        isActive: { type: sequelize_1.DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
        updatedBy: { type: sequelize_1.DataTypes.INTEGER, allowNull: true },
    }, {
        sequelize,
        tableName: "admin_master_dictionaries",
        timestamps: true,
        indexes: [
            {
                unique: true,
                fields: ["category", "itemCode", "scope"],
                name: "uq_admin_master_dict_cat_code_scope",
            },
            { fields: ["category", "scope", "isActive"], name: "idx_admin_master_dict_lookup" },
        ],
    });
    return MasterDictionary;
}
//# sourceMappingURL=masterDictionary.js.map