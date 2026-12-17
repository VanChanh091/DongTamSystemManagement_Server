"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.customerCreditRepository = void 0;
const user_1 = require("../../models/user/user");
const sequelize_1 = require("sequelize");
const customer_1 = require("../../models/customer/customer");
const customerPayment_1 = require("../../models/customer/customerPayment");
const customerCreditRequest_1 = require("../../models/debt/customerCreditRequest");
const customerCreditImage_1 = require("../../models/debt/customerCreditImage");
exports.customerCreditRepository = {
    buildCreditRequestOptions: ({ page, pageSize, status, filterUserId, customerId, }) => {
        const whereCondition = {};
        if (status && status.length > 0) {
            whereCondition.status = { [sequelize_1.Op.in]: status };
        }
        if (customerId)
            whereCondition.customerId = customerId;
        if (filterUserId)
            whereCondition.userId = filterUserId;
        const queryOptions = {
            where: whereCondition,
            include: [
                {
                    model: customer_1.Customer,
                    attributes: ["customerId", "customerName", "companyName"],
                    include: [
                        {
                            model: customerPayment_1.CustomerPayment,
                            as: "payment",
                            attributes: [
                                "debtLimit",
                                "paymentType",
                                "closingDays",
                                "paymentTermDays",
                                "hasCredit",
                            ],
                        },
                    ],
                },
                {
                    model: user_1.User,
                    attributes: ["userId", "fullName", "department"],
                },
                {
                    model: customerCreditImage_1.CustomerCreditImage,
                    as: "images",
                    attributes: ["imageId", "imageUrl", "publicId"],
                },
            ],
            order: [["createdAt", "DESC"]],
        };
        if (page && pageSize) {
            queryOptions.offset = (page - 1) * pageSize;
            queryOptions.limit = pageSize;
        }
        return queryOptions;
    },
    findCreditRequestById: async ({ requestId, transaction, lock, includeCustomer = false, includeImages = false, }) => {
        const include = [];
        if (includeCustomer) {
            include.push({ model: customer_1.Customer, attributes: ["customerId", "customerName", "companyName"] });
        }
        if (includeImages) {
            include.push({
                model: customerCreditImage_1.CustomerCreditImage,
                as: "images",
                attributes: ["imageId", "imageUrl", "publicId"],
            });
        }
        return await customerCreditRequest_1.CustomerCreditRequest.findByPk(requestId, {
            include: include.length > 0 ? include : undefined,
            transaction,
            lock,
        });
    },
};
//# sourceMappingURL=customerCreditRepository.js.map