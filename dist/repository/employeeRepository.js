"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.employeeRepository = void 0;
const sequelize_1 = require("sequelize");
const employeeBasicInfo_1 = require("../models/employee/employeeBasicInfo");
const employeeCompanyInfo_1 = require("../models/employee/employeeCompanyInfo");
exports.employeeRepository = {
    buildEmployeeOptions: ({ page, pageSize, whereCondition = {}, companyWhere, isExport = false, }) => {
        const queryOptions = {
            where: whereCondition,
            attributes: { exclude: ["createdAt", "updatedAt"] },
            include: [
                {
                    model: employeeCompanyInfo_1.EmployeeCompanyInfo,
                    as: "companyInfo",
                    attributes: { exclude: ["createdAt", "updatedAt"] },
                    ...(companyWhere ? { where: companyWhere, required: true } : {}),
                },
            ],
        };
        if (page && pageSize) {
            queryOptions.offset = (page - 1) * pageSize;
            queryOptions.limit = pageSize;
            queryOptions.order = [["employeeId", "ASC"]];
        }
        if (isExport) {
            queryOptions.raw = true;
            queryOptions.nest = true;
        }
        return queryOptions;
    },
    findEmployeeByPK: async (employeeId, transaction) => {
        return await employeeBasicInfo_1.EmployeeBasicInfo.findByPk(employeeId, {
            attributes: { exclude: ["createdAt", "updatedAt"] },
            include: [
                {
                    model: employeeCompanyInfo_1.EmployeeCompanyInfo,
                    as: "companyInfo",
                    attributes: { exclude: ["createdAt", "updatedAt"] },
                },
            ],
            transaction,
        });
    },
    findEmployeeByPk: async (employeeId, transaction) => {
        return await employeeBasicInfo_1.EmployeeBasicInfo.findByPk(employeeId, { transaction });
    },
    findAllEmployee: async () => {
        return await employeeBasicInfo_1.EmployeeBasicInfo.findAll({
            attributes: { exclude: ["createdAt", "updatedAt"] },
            include: [
                {
                    model: employeeCompanyInfo_1.EmployeeCompanyInfo,
                    as: "companyInfo",
                    attributes: { exclude: ["createdAt", "updatedAt"] },
                },
            ],
        });
    },
    findEmployeeByPosition: async (leaderTargets = []) => {
        const positionFilter = leaderTargets.length > 0
            ? {
                [sequelize_1.Op.or]: leaderTargets.map((target) => ({
                    [sequelize_1.Op.and]: [
                        (0, sequelize_1.where)((0, sequelize_1.fn)("LOWER", (0, sequelize_1.fn)("TRIM", (0, sequelize_1.col)("companyInfo.position"))), target.positionName),
                        (0, sequelize_1.where)((0, sequelize_1.fn)("LOWER", (0, sequelize_1.fn)("TRIM", (0, sequelize_1.col)("companyInfo.department"))), target.department),
                    ],
                })),
            }
            : (0, sequelize_1.where)((0, sequelize_1.fn)("LOWER", (0, sequelize_1.col)("companyInfo.position")), {
                [sequelize_1.Op.like]: "%trưởng máy%",
            });
        return await employeeBasicInfo_1.EmployeeBasicInfo.findAll({
            attributes: ["employeeId", "fullName"],
            include: [
                {
                    model: employeeCompanyInfo_1.EmployeeCompanyInfo,
                    as: "companyInfo",
                    attributes: ["position", "department"],
                    where: {
                        [sequelize_1.Op.and]: [positionFilter, { status: "working" }],
                    },
                },
            ],
        });
    },
    createEmployee: async (model, data, transaction) => {
        return await model.create(data, { transaction });
    },
    updateEmployee: async (employee, data, transaction) => {
        return await employee.update(data, { transaction });
    },
    deleteEmployee: async (employee, transaction) => {
        return await employee.destroy(transaction);
    },
    //------------------------MEILISEARCH-----------------------------
    buildMeiliEmployeeOptions: ({ whereCondition, transaction, }) => {
        const queryOptions = {
            where: whereCondition,
            attributes: ["employeeId", "fullName", "phoneNumber"],
            include: [
                {
                    model: employeeCompanyInfo_1.EmployeeCompanyInfo,
                    as: "companyInfo",
                    attributes: ["employeeCode", "status"],
                },
            ],
            order: [["employeeId", "ASC"]],
            transaction,
        };
        return queryOptions;
    },
    syncEmployeeForMeili: async (employeeId, transaction) => {
        return await employeeBasicInfo_1.EmployeeBasicInfo.findOne(exports.employeeRepository.buildMeiliEmployeeOptions({ whereCondition: { employeeId }, transaction }));
    },
    syncAllEmployeesForMeili: async () => {
        return await employeeBasicInfo_1.EmployeeBasicInfo.findAll(exports.employeeRepository.buildMeiliEmployeeOptions({}));
    },
};
//# sourceMappingURL=employeeRepository.js.map