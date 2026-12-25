"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.extractOrderGroupPrefix = exports.filterUnplannedAndPartialOrders = exports.getOrderByStatus = exports.cachedStatus = exports.updateChildTable = exports.createDataTable = exports.calculateVolume = exports.calculateOrderMetrics = exports.generateOrderId = exports.validateCustomerAndProduct = void 0;
exports.formatterStructureOrder = formatterStructureOrder;
const sequelize_1 = require("sequelize");
const order_1 = require("../../../../models/order/order");
const product_1 = require("../../../../models/product/product");
const customer_1 = require("../../../../models/customer/customer");
const customerPayment_1 = require("../../../../models/customer/customerPayment");
const inventoryTransfers_1 = require("../../../../models/warehouse/inventory/inventoryTransfers");
const orderRepository_1 = require("../../../../repository/orderRepository");
const validateCustomerAndProduct = async (customerId, productId, transaction) => {
    const customer = await customer_1.Customer.findOne({
        where: { customerId },
        include: [
            {
                model: customerPayment_1.CustomerPayment,
                as: "payment",
                attributes: ["isAllowedToSell", "reason"],
                required: false,
            },
        ],
        transaction,
    });
    if (!customer) {
        return { success: false, statusCode: 404, message: "Customer not found" };
    }
    if (customer.payment?.isAllowedToSell === false) {
        const reasonText = (customer.payment.reason ?? "").trim();
        return {
            success: false,
            statusCode: 403,
            errorCode: "CUSTOMER_NOT_ALLOWED_TO_SELL",
            message: reasonText
                ? `Khách hàng đang bị tạm ngưng bán (${reasonText})`
                : "Khách hàng này hiện không được phép bán hàng",
        };
    }
    const product = await product_1.Product.findOne({ where: { productId }, transaction });
    if (!product) {
        return { success: false, statusCode: 404, message: "Product not found" };
    }
    return { success: true, product };
};
exports.validateCustomerAndProduct = validateCustomerAndProduct;
const generateOrderId = async (prefix, transaction) => {
    const sanitizedPrefix = prefix.trim().replace(/\s+/g, "");
    const lastOrder = await order_1.Order.findOne({
        where: { orderId: { [sequelize_1.Op.like]: `${sanitizedPrefix}%` } },
        order: [["orderId", "DESC"]],
        transaction,
    });
    let number = 1;
    let existingCustomerId = null;
    if (lastOrder && lastOrder.orderId) {
        existingCustomerId = lastOrder.customerId;
        const lastNumber = parseInt(lastOrder.orderId.slice(sanitizedPrefix.length), 10);
        if (!isNaN(lastNumber)) {
            number = lastNumber + 1;
        }
    }
    const formattedNumber = number.toString().padStart(3, "0");
    return {
        newOrderId: `${sanitizedPrefix}${formattedNumber}`,
        existingCustomerId,
    };
};
exports.generateOrderId = generateOrderId;
const calculateFlutePaper = (fields) => {
    const { day, matE, matB, matC, matA, matE2, songE, songB, songC, songA, songE2 } = fields;
    // 1. Đếm tổng số lớp có dữ liệu
    const allFields = [day, matE, matB, matA, matC, matE2, songE, songB, songC, songA, songE2];
    const layersCount = allFields.filter((f) => f && f.trim().length > 0).length;
    // 2. Thu thập các loại sóng hiện có
    const flutesRaw = [];
    if (songE?.trim())
        flutesRaw.push("E");
    if (songB?.trim())
        flutesRaw.push("B");
    if (songC?.trim())
        flutesRaw.push("C");
    if (songA?.trim())
        flutesRaw.push("A");
    if (songE2?.trim())
        flutesRaw.push("E");
    // 3. Sắp xếp sóng theo thứ tự ưu tiên: E -> B -> C
    const fluteOrder = ["E", "B", "C", "A"];
    const sortedFlutes = [];
    for (const f of fluteOrder) {
        flutesRaw.forEach((raw) => {
            if (raw === f)
                sortedFlutes.push(f);
        });
    }
    // Kết quả dạng: "5EB" hoặc "3E"
    return `${layersCount}${sortedFlutes.join("")}`;
};
const calculateOrderMetrics = async (data, transaction) => {
    const qty = parseInt(data.quantityCustomer) || 0;
    const length = parseFloat(data.lengthPaperCustomer) || 0;
    const size = parseFloat(data.paperSizeCustomer) || 0;
    const price = parseFloat(data.price) || 0;
    const pricePaper = parseFloat(data.pricePaper) || 0;
    const vat = parseInt(data.vat) || 0;
    // flute
    const flute = calculateFlutePaper(data);
    // acreage
    const acreage = Math.round((length * size * qty) / 10000);
    // price paper
    let totalPricePaper = 0;
    if (data.dvt === "M2") {
        totalPricePaper = Math.round((length * size * price) / 10000);
    }
    else if (data.dvt === "Tấm Bao Khổ") {
        totalPricePaper = pricePaper;
    }
    else {
        totalPricePaper = Math.round(price);
    }
    // total price & vat
    const totalPrice = Math.round(qty * totalPricePaper);
    const totalPriceVAT = Math.round(totalPrice * (1 + vat / 100));
    const volume = await (0, exports.calculateVolume)({
        flute,
        lengthCustomer: length,
        sizeCustomer: size,
        quantity: qty,
        transaction,
    });
    const responseData = {
        flute,
        acreage,
        pricePaper: totalPricePaper,
        totalPrice,
        totalPriceVAT,
        volume,
    };
    return responseData;
};
exports.calculateOrderMetrics = calculateOrderMetrics;
const calculateVolume = async ({ flute, lengthCustomer, sizeCustomer, quantity, transaction, }) => {
    const ratioData = await orderRepository_1.orderRepository.findOneFluteRatio(flute, transaction);
    const ratio = ratioData?.ratio ?? 1;
    const baseVolume = (lengthCustomer * sizeCustomer) / 10000;
    const totalVolume = baseVolume * quantity * ratio * 1.3; // công thức
    const volumeRaw = Number(Math.round(totalVolume * 100) / 100); //làm tròn, lấy 2 số sau dấu phẩy
    return volumeRaw;
};
exports.calculateVolume = calculateVolume;
const createDataTable = async ({ model, data, transaction, }) => {
    try {
        if (data) {
            await model.create(data, { transaction });
        }
    }
    catch (error) {
        console.error(`Create table ${model} error:`, error);
        throw error;
    }
};
exports.createDataTable = createDataTable;
const updateChildTable = async ({ model, data, where, transaction, }) => {
    try {
        if (!data || Object.keys(data).length === 0)
            return;
        const existingRecord = await model.findOne({ where, transaction });
        if (existingRecord) {
            return await model.update(data, { where, transaction });
        }
        else {
            return await model.create({ ...where, ...data }, { transaction });
        }
    }
    catch (error) {
        console.error(`Create table ${model} error:`, error);
    }
};
exports.updateChildTable = updateChildTable;
const cachedStatus = async (parsed, prop1, prop2, userId, role) => {
    // Nếu redis lưu thẳng mảng thì parsed là array
    // Nếu redis lưu object {data: [...]}, thì lấy parsed.data
    const ordersArray = Array.isArray(parsed) ? parsed : parsed?.data;
    if (!Array.isArray(ordersArray)) {
        return null;
    }
    let data;
    if (role === "admin" || role === "auditor" || role === "manager") {
        data = ordersArray.filter((order) => [prop1, prop2].includes(order.status));
    }
    else {
        data = ordersArray.filter((order) => [prop1, prop2].includes(order.status) && order.userId === userId);
    }
    return data.length > 0 ? data : null;
};
exports.cachedStatus = cachedStatus;
function formatterStructureOrder(cell) {
    const parts = [
        cell.dayReplace || cell.day,
        cell.songEReplace || cell.songE,
        cell.matEReplace || cell.matE,
        cell.songBReplace || cell.songB,
        cell.matBReplace || cell.matB,
        cell.songCReplace || cell.songC,
        cell.matCReplace || cell.matC,
        cell.songAReplace || cell.songA,
        cell.matAReplace || cell.matA,
        cell.songE2Replace || cell.songE2,
    ];
    const formattedParts = [];
    for (const part of parts) {
        if (part && String(part).trim() !== "") {
            formattedParts.push(part);
        }
    }
    return formattedParts.join("/");
}
const getOrderByStatus = async ({ statusList, userId, role, ownOnly, }) => {
    let whereCondition = { status: { [sequelize_1.Op.in]: statusList } };
    // whereCondition["$PlanningPapers.planningId$"] = { [Op.is]: null };
    if ((role !== "admin" && role !== "auditor" && role !== "manager") || ownOnly === "true") {
        whereCondition.userId = userId;
    }
    const queryOptions = orderRepository_1.orderRepository.buildOrdersOptions({ whereCondition });
    const rows = await order_1.Order.findAll(queryOptions);
    return { data: rows };
};
exports.getOrderByStatus = getOrderByStatus;
const filterUnplannedAndPartialOrders = async (orders) => {
    if (orders.length === 0) {
        return [];
    }
    const plannedOrderIds = orders
        .filter((order) => (order.PlanningPapers || []).length > 0)
        .map((order) => order.orderId);
    const transferredMap = new Map();
    if (plannedOrderIds.length > 0) {
        const transferTotals = await inventoryTransfers_1.InventoryTransfers.findAll({
            where: { targetId: { [sequelize_1.Op.in]: plannedOrderIds } },
            attributes: [
                "targetId",
                [sequelize_1.Sequelize.fn("SUM", sequelize_1.Sequelize.col("qtyTransfers")), "totalTransferred"],
            ],
            group: ["targetId"],
            raw: true,
        });
        for (const row of transferTotals) {
            transferredMap.set(row.targetId, Number(row.totalTransferred || 0));
        }
    }
    return orders.filter((order) => {
        const planningPapers = order.PlanningPapers || [];
        // Chưa xếp kế hoạch (unplanned)
        if (planningPapers.length === 0) {
            return true;
        }
        // Xếp 1 phần (partial): tổng chạy kế hoạch + điều chuyển kho < số lượng sản xuất
        const totalRunningPlan = planningPapers.reduce((sum, p) => sum + Number(p.runningPlan || 0), 0);
        const totalTransferred = transferredMap.get(order.orderId) || 0;
        return totalRunningPlan + totalTransferred < Number(order.quantityManufacture || 0);
    });
};
exports.filterUnplannedAndPartialOrders = filterUnplannedAndPartialOrders;
/**
 * Cắt phần prefix đơn tổng (vd: "100/26/11/D001" -> "100/26/11/D").
 */
const extractOrderGroupPrefix = (orderId) => {
    const trimmed = (orderId || "").trim();
    if (!trimmed)
        return "";
    const match = trimmed.match(/^(.+\/D)\d*$/);
    if (match)
        return match[1];
    return trimmed.replace(/\d{3}$/, "");
};
exports.extractOrderGroupPrefix = extractOrderGroupPrefix;
//# sourceMappingURL=orderHelpers.js.map