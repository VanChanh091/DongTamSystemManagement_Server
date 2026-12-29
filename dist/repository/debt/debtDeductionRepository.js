"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.debtDeductionRepository = void 0;
const customer_1 = require("../../models/customer/customer");
const sequelize_1 = require("sequelize");
const debtDeductionRequest_1 = require("../../models/debt/debtDeductionRequest");
exports.debtDeductionRepository = {
    buildDebtDeductionOptions: ({ page, pageSize, isExport = false, status, filterUserId, requestType, whereCondition, }) => {
        const debtCondition = whereCondition ? { ...whereCondition } : {};
        if (!whereCondition && status)
            debtCondition.status = { [sequelize_1.Op.in]: status };
        if (filterUserId)
            debtCondition.userId = filterUserId;
        if (requestType)
            debtCondition.requestType = requestType;
        const queryOptions = {
            where: debtCondition,
            attributes: { exclude: ["updatedAt"] },
            include: [{ model: customer_1.Customer, attributes: ["customerId", "customerName", "companyName"] }],
        };
        if (!isExport && page && pageSize) {
            queryOptions.offset = (page - 1) * pageSize;
            queryOptions.limit = pageSize;
            queryOptions.order = [["createdAt", "DESC"]];
        }
        if (isExport) {
            queryOptions.raw = true;
            queryOptions.nest = true;
        }
        return queryOptions;
    },
    getDebtDeductionById: async ({ requestId, options, }) => {
        const include = [];
        if (options?.includeCustomer) {
            include.push({
                model: customer_1.Customer,
                attributes: ["customerId", "customerName", "companyName"],
            });
        }
        return await debtDeductionRequest_1.DebtDeductionRequest.findByPk(requestId, {
            include: include.length > 0 ? include : undefined,
            lock: options?.lock,
            transaction: options?.transaction,
        });
    },
    getDebtDeductionByIds: async ({ requestIds, options, }) => {
        const include = [];
        if (options?.includeCustomer) {
            include.push({
                model: customer_1.Customer,
                attributes: ["customerId", "customerName", "companyName"],
            });
        }
        return await debtDeductionRequest_1.DebtDeductionRequest.findAll({
            where: { requestId: { [sequelize_1.Op.in]: requestIds } },
            include: include.length > 0 ? include : undefined,
            lock: options?.lock,
            transaction: options?.transaction,
        });
    },
    deleteById: (requestId, transaction) => {
        return debtDeductionRequest_1.DebtDeductionRequest.destroy({
            where: { requestId },
            transaction,
        });
    },
    getDebtDeductionByOrderGroup: async ({ customerId, groupCodes, transaction, }) => {
        return await debtDeductionRequest_1.DebtDeductionRequest.findAll({
            where: {
                customerId,
                orderGroupCode: { [sequelize_1.Op.in]: groupCodes },
                requestType: "ORDER_DEPOSIT",
                status: "approved",
            },
            order: [
                ["createdAt", "ASC"],
                ["requestId", "ASC"],
            ],
            transaction,
            lock: transaction.LOCK.UPDATE,
        });
    },
    getDepositRequestIdsByIds: async ({ requestIds, transaction, }) => {
        if (requestIds.length === 0)
            return [];
        const rows = await debtDeductionRequest_1.DebtDeductionRequest.findAll({
            where: {
                requestId: { [sequelize_1.Op.in]: requestIds },
                requestType: "ORDER_DEPOSIT",
            },
            attributes: ["requestId"],
            raw: true,
            transaction,
        });
        return rows.map((r) => r.requestId);
    },
    getDepositOrderGroupsByIds: async ({ requestIds, transaction, }) => {
        if (requestIds.length === 0)
            return [];
        const rows = await debtDeductionRequest_1.DebtDeductionRequest.findAll({
            where: { requestId: { [sequelize_1.Op.in]: requestIds }, requestType: "ORDER_DEPOSIT" },
            attributes: ["requestId", "orderGroupCode"],
            raw: true,
            transaction,
        });
        return rows.flatMap((r) => {
            const code = typeof r.orderGroupCode === "string" ? r.orderGroupCode.trim() : "";
            return code ? [{ requestId: Number(r.requestId), orderGroupCode: code }] : [];
        });
    },
    //------------------------MEILISEARCH-----------------------------
    buildMeiliDebtDeductionOptions: ({ whereCondition, transaction, }) => ({
        where: whereCondition,
        attributes: [
            "requestId",
            "requestType",
            "status",
            "userId",
            "orderGroupCode",
            "requestedBy",
            "createdAt",
        ],
        include: [{ model: customer_1.Customer, attributes: ["customerName"] }],
        order: [["createdAt", "DESC"]],
        raw: true,
        nest: true,
        transaction,
    }),
    syncDebtDeductionForMeili: async (requestId, transaction) => {
        return await debtDeductionRequest_1.DebtDeductionRequest.findOne(exports.debtDeductionRepository.buildMeiliDebtDeductionOptions({
            whereCondition: { requestId, status: "approved" },
            transaction,
        }));
    },
    syncAllDebtDeductionsForMeili: async () => {
        return await debtDeductionRequest_1.DebtDeductionRequest.findAll(exports.debtDeductionRepository.buildMeiliDebtDeductionOptions({
            whereCondition: { status: "approved" },
        }));
    },
};
//# sourceMappingURL=debtDeductionRepository.js.map