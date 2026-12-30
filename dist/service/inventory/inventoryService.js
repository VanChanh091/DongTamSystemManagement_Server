"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.inventoryService = void 0;
const dotenv_1 = __importDefault(require("dotenv"));
dotenv_1.default.config();
const sequelize_1 = require("sequelize");
const user_1 = require("../../models/user/user");
const meiliService_1 = require("../system/meiliService");
const appError_1 = require("../../utils/appError");
const order_1 = require("../../models/order/order");
const labelFields_1 = require("../../assets/labelFields");
const cacheKey_1 = require("../../utils/helper/cache/cacheKey");
const dayjs_config_1 = require("../../assets/configs/dayjs/dayjs.config");
const redis_connect_1 = require("../../assets/configs/connect/redis.connect");
const cacheManager_1 = require("../../utils/helper/cache/cacheManager");
const inventory_1 = require("../../models/warehouse/inventory/inventory");
const planningPaper_1 = require("../../models/planning/planningPaper");
const transactionHelper_1 = require("../../utils/helper/transactionHelper");
const inventoryRepository_1 = require("../../repository/warehouse/inventoryRepository");
const orderRepository_1 = require("../../repository/orderRepository");
const productRepository_1 = require("../../repository/productRepository");
const warehouseRepository_1 = require("../../repository/warehouse/warehouseRepository");
const crud_helper_repository_1 = require("../../repository/helper/crud.helper.repository");
const customer_1 = require("../../models/customer/customer");
const meiliSearchHelper_1 = require("../../utils/helper/meiliSearchHelper");
const excelExporter_1 = require("../../utils/helper/export/excelExporter");
const inventoryTransfers_1 = require("../../models/warehouse/inventory/inventoryTransfers");
const liquidationInventory_1 = require("../../models/warehouse/inventory/liquidationInventory");
const inventoryRowAndColumn_1 = require("../../utils/mapping/warehouse/inventoryRowAndColumn");
const inventoryLogService_1 = require("./inventoryLogService");
const devEnvironment = process.env.NODE_ENV !== "production";
const { inventory_gt, inventory_lt } = cacheKey_1.CacheKey.warehouse;
exports.inventoryService = {
    getAllInventory: async (page, pageSize, filter) => {
        const cacheKey = filter === "gtZero" ? inventory_gt.page(page) : inventory_lt.page(page);
        const cachName = filter === "gtZero" ? "inventory_gt" : "inventory_lt";
        try {
            const { isChanged } = await cacheManager_1.CacheManager.check(inventory_1.Inventory, cachName);
            if (isChanged) {
                await cacheManager_1.CacheManager.clear(cachName);
            }
            else {
                const cachedData = await redis_connect_1.safeRedis.get(cacheKey);
                if (cachedData) {
                    if (devEnvironment)
                        console.log("✅ Data inventory from Redis");
                    return { ...JSON.parse(cachedData), message: `Get all inventory from cache` };
                }
            }
            const options = inventoryRepository_1.inventoryRepository.buildInventoryOptions({ page, pageSize, filter });
            const { rows, count } = await inventory_1.Inventory.findAndCountAll(options);
            const totals = await inventoryRepository_1.inventoryRepository.inventoryTotals();
            const responseData = {
                message: "Get all inventory successfully",
                data: rows,
                totalInventory: count,
                totalPages: Math.ceil(count / pageSize),
                currentPage: page,
                totalValueInventory: totals?.totalValueInventory || 0,
            };
            await redis_connect_1.safeRedis.set(cacheKey, JSON.stringify(responseData), "EX", 3600);
            return responseData;
        }
        catch (error) {
            console.error("Failed to get inventory:", error);
            throw appError_1.AppError.ServerError(error);
        }
    },
    getInventoryByField: async ({ field, keyword, page, pageSize, filter }) => {
        try {
            const validFields = ["orderId", "customerName", "fullName"];
            if (!validFields.includes(field)) {
                throw appError_1.AppError.BadRequest(`Field '${field}' is not supported for search`, "INVALID_FIELD");
            }
            const filterCondition = filter === "gtZero" ? "qtyInventory > 0" : "qtyInventory < 0";
            const safePage = Math.max(1, Number(page) || 1);
            const safePageSize = Math.min(100, Math.max(1, Number(pageSize) || 25));
            let inventoryIds = [];
            let totalInventory = 0;
            let totalPages = 0;
            let currentPage = safePage;
            let isDegraded = false;
            try {
                const searchResult = await (0, meiliSearchHelper_1.safeMeiliSearch)("inventories", keyword, {
                    attributesToSearchOn: [field],
                    attributesToRetrieve: ["inventoryId"],
                    filter: filterCondition,
                    page: safePage,
                    hitsPerPage: safePageSize,
                });
                inventoryIds = searchResult.hits.map((hit) => hit.inventoryId);
                totalInventory = searchResult.totalHits ?? inventoryIds.length;
                totalPages = searchResult.totalPages ?? 1;
                currentPage = searchResult.page ?? safePage;
            }
            catch (err) {
                // Fallback sang MySQL bằng kỹ thuật limit + 1 (không chạy COUNT(*)) khi Meilisearch lỗi
                if (!(0, meiliSearchHelper_1.isMeiliUnavailableError)(err))
                    throw err;
                isDegraded = true;
                const trimmed = (keyword || "").trim();
                const escaped = (0, meiliSearchHelper_1.escapeLike)(trimmed);
                const qtyOperator = filter === "gtZero" ? sequelize_1.Op.gt : sequelize_1.Op.lt;
                const whereCondition = { qtyInventory: { [qtyOperator]: 0 } };
                const include = [];
                if (field === "orderId") {
                    whereCondition.orderId = { [sequelize_1.Op.like]: `${escaped}%` };
                }
                else if (field === "customerName") {
                    include.push({
                        model: order_1.Order,
                        attributes: [],
                        required: true,
                        include: [
                            {
                                model: customer_1.Customer,
                                attributes: [],
                                where: { customerName: { [sequelize_1.Op.like]: `%${escaped}%` } },
                                required: true,
                            },
                        ],
                    });
                }
                else if (field === "fullName") {
                    include.push({
                        model: order_1.Order,
                        attributes: [],
                        required: true,
                        include: [
                            {
                                model: user_1.User,
                                attributes: [],
                                where: { fullName: { [sequelize_1.Op.like]: `%${escaped}%` } },
                                required: true,
                            },
                        ],
                    });
                }
                const matched = await inventory_1.Inventory.findAll({
                    attributes: ["inventoryId"],
                    where: whereCondition,
                    include,
                    offset: (safePage - 1) * safePageSize,
                    limit: safePageSize + 1,
                    order: [["inventoryId", "DESC"]],
                    subQuery: false,
                });
                const hasMore = matched.length > safePageSize;
                const pageRows = hasMore ? matched.slice(0, safePageSize) : matched;
                inventoryIds = pageRows.map((item) => item.inventoryId);
                totalInventory = (safePage - 1) * safePageSize + inventoryIds.length + (hasMore ? 1 : 0);
                totalPages = hasMore ? safePage + 1 : safePage;
            }
            if (inventoryIds.length === 0) {
                return {
                    message: "No inventories found",
                    data: [],
                    totalInventory: 0,
                    totalPages: 0,
                    currentPage: safePage,
                    ...(isDegraded ? { isDegraded: true } : {}),
                };
            }
            //query db
            const options = inventoryRepository_1.inventoryRepository.buildInventoryOptions({
                searching: { inventoryId: { [sequelize_1.Op.in]: inventoryIds } },
                filter: filter,
            });
            const rows = await inventory_1.Inventory.findAll(options);
            const totals = await inventoryRepository_1.inventoryRepository.inventoryTotals({
                inventoryId: { [sequelize_1.Op.in]: rows.map((inv) => inv.inventoryId) },
            });
            // Sắp xếp lại thứ tự của SQL theo đúng thứ tự của Meilisearch
            const finalData = inventoryIds
                .map((id) => rows.find((inventory) => inventory.inventoryId === id))
                .filter(Boolean);
            return {
                message: isDegraded
                    ? "Get inventory from MySQL fallback successfully"
                    : "Get inventory from Meilisearch & DB successfully",
                data: finalData,
                totalInventory,
                totalPages,
                currentPage,
                totalValueInventory: totals?.totalValueInventory || 0,
                ...(isDegraded ? { isDegraded: true } : {}),
            };
        }
        catch (error) {
            if (error instanceof appError_1.AppError)
                throw error;
            console.error("Failed to get inventory:", error);
            throw appError_1.AppError.ServerError(error);
        }
    },
    createNewInventory: async (orderId, transaction) => {
        try {
            if (!orderId) {
                throw appError_1.AppError.BadRequest("Missing orderId", "MISSING_ORDER_ID");
            }
            const existedInventory = await inventoryRepository_1.inventoryRepository.findInvByOrderId({
                orderId,
                transaction,
                options: { lock: transaction?.LOCK.UPDATE },
            });
            if (existedInventory) {
                return existedInventory;
            }
            return await inventory_1.Inventory.create({ orderId }, { transaction });
        }
        catch (error) {
            if (error instanceof appError_1.AppError)
                throw error;
            console.error("Failed to create inventory:", error);
            throw appError_1.AppError.ServerError(error);
        }
    },
    transferOrderQty: async (req, data) => {
        const { sourceOrderId, targetOrderId, qtyTransfer, reason } = data;
        try {
            return await (0, transactionHelper_1.runInTransaction)(async (transaction) => {
                // Tìm và Check tồn
                const sourceInv = await inventoryRepository_1.inventoryRepository.findInvByOrderId({
                    orderId: sourceOrderId,
                    transaction,
                    options: {
                        include: [
                            {
                                model: order_1.Order,
                                attributes: ["flute", "pricePaper", "lengthPaperCustomer", "paperSizeCustomer"],
                            },
                        ],
                    },
                });
                if (!sourceInv) {
                    throw appError_1.AppError.NotFound(`Source inventory with orderId ${sourceOrderId} not found`, "SOURCE_INVENTORY_NOT_FOUND");
                }
                // Check đủ số lượng để chuyển giao không
                if (sourceInv.qtyInventory < qtyTransfer) {
                    throw appError_1.AppError.BadRequest(`Insufficient quantity in source inventory`, "INSUFFICIENT_QUANTITY");
                }
                //Lấy thông tin đơn hàng đích để có giá tấm
                const order = await inventoryRepository_1.inventoryRepository.getTargetOrder(targetOrderId, transaction);
                if (!order) {
                    throw appError_1.AppError.NotFound(`Target order with orderId ${targetOrderId} not found`, "TARGET_ORDER_NOT_FOUND");
                }
                //xử lý cho đơn hàng nguồn
                const sourcePrice = sourceInv.Order.pricePaper || 0;
                const remainingQty = sourceInv.qtyInventory - qtyTransfer;
                const newValueSource = remainingQty > 0 ? remainingQty * sourcePrice : 0;
                const valuePriceSource = sourceInv.valueInventory - newValueSource;
                //xử lý cho đơn đích
                const unitPrice = order.pricePaper || 0;
                const addedValue = qtyTransfer * unitPrice;
                await sourceInv.decrement({ qtyInventory: qtyTransfer, valueInventory: valuePriceSource }, { transaction });
                await sourceInv.reload({ transaction });
                // Xử lý cộng kho đích
                let targetInv = await inventoryRepository_1.inventoryRepository.findInvByOrderId({
                    orderId: targetOrderId,
                    transaction,
                    options: { lock: transaction.LOCK.UPDATE },
                });
                let newQtyTarget = 0;
                if (targetInv) {
                    newQtyTarget = targetInv.qtyInventory + qtyTransfer;
                    const newValueTarget = newQtyTarget > 0 ? newQtyTarget * unitPrice : 0;
                    const valueDeltaTarget = newValueTarget - targetInv.valueInventory;
                    await targetInv.increment({ qtyInventory: qtyTransfer, valueInventory: valueDeltaTarget }, { transaction });
                }
                else {
                    newQtyTarget = qtyTransfer;
                    targetInv = await inventory_1.Inventory.create({
                        orderId: targetOrderId,
                        qtyInventory: qtyTransfer,
                        valueInventory: addedValue,
                    }, { transaction });
                }
                // Tìm các planningPaper đang ở trạng thái planning hoặc producing để trừ runningPlan
                const planningPapers = await planningPaper_1.PlanningPaper.findAll({
                    where: {
                        orderId: targetOrderId,
                        status: { [sequelize_1.Op.in]: ["planning", "producing"] },
                    },
                    order: [["planningId", "ASC"]],
                    transaction,
                    lock: transaction.LOCK.UPDATE,
                });
                const statusPriority = { planning: 0, producing: 1 };
                planningPapers.sort((a, b) => {
                    const priorityDiff = (statusPriority[a.status] ?? 99) - (statusPriority[b.status] ?? 99);
                    if (priorityDiff !== 0)
                        return priorityDiff;
                    return a.planningId - b.planningId;
                });
                let remainingTransfer = qtyTransfer;
                const updatedPlannings = [];
                for (const planning of planningPapers) {
                    if (remainingTransfer <= 0)
                        break;
                    const currentRunningPlan = Math.max(0, planning.runningPlan || 0);
                    if (currentRunningPlan === 0)
                        continue;
                    const deductedQty = Math.min(currentRunningPlan, remainingTransfer);
                    const newRunningPlan = Math.max(0, currentRunningPlan - deductedQty);
                    const newTotalPrice = unitPrice * newRunningPlan;
                    await planning.update({
                        runningPlan: newRunningPlan,
                        totalPrice: newTotalPrice,
                    }, { transaction });
                    remainingTransfer -= deductedQty;
                    updatedPlannings.push({
                        planningId: planning.planningId,
                        status: planning.status,
                        runningPlan: newRunningPlan,
                        totalPrice: newTotalPrice,
                    });
                }
                // Lấy tên người dùng để ghi log
                const userName = await user_1.User.findOne({ where: { userId: req.user.userId }, transaction });
                // Ghi log chuyển kho
                await inventoryTransfers_1.InventoryTransfers.create({
                    sourceId: sourceOrderId,
                    targetId: targetOrderId,
                    qtyTransfers: qtyTransfer,
                    reason,
                    transferBy: userName?.fullName,
                    inventoryId: sourceInv.inventoryId,
                }, { transaction });
                // Cập nhật trạng thái đơn hàng sang "planning" nếu tổng SX + tổng chuyển tồn đã đủ SL cần SX
                if (order.status === "accept") {
                    const [totalQtyProducedRaw, totalTransferredRaw] = await Promise.all([
                        planningPaper_1.PlanningPaper.sum("qtyProduced", {
                            where: { orderId: targetOrderId },
                            transaction,
                        }),
                        inventoryTransfers_1.InventoryTransfers.sum("qtyTransfers", {
                            where: { targetId: targetOrderId },
                            transaction,
                        }),
                    ]);
                    const totalFulfilled = Number(totalQtyProducedRaw || 0) + Number(totalTransferredRaw || 0);
                    if (totalFulfilled >= Number(order.quantityManufacture || 0)) {
                        await order.update({ status: "planning" }, { transaction });
                        if (order.orderSortValue) {
                            await meiliService_1.meiliService.syncOrUpdateMeiliData({
                                indexKey: labelFields_1.MEILI_INDEX.ORDERS,
                                data: { orderSortValue: order.orderSortValue, status: "planning" },
                                transaction,
                                isUpdate: true,
                            });
                        }
                    }
                }
                //inventory logs
                await inventoryLogService_1.inventoryLogService.followInventoryChange({
                    items: [
                        { inventoryId: sourceInv.inventoryId, changeQty: -qtyTransfer },
                        { inventoryId: targetInv?.inventoryId || 0, changeQty: qtyTransfer },
                    ],
                    type: "TRANSFER",
                    transaction,
                });
                //--------------------MEILISEARCH-----------------------
                //  Xử lý Source Inventory
                if (remainingQty === 0) {
                    // Xuất hết tồn -> Xóa khỏi Meilisearch
                    await meiliService_1.meiliService.deleteMeiliData({
                        indexKey: labelFields_1.MEILI_INDEX.INVENTORIES,
                        idOrIds: sourceInv.inventoryId,
                        transaction,
                    });
                }
                else {
                    // Còn tồn -> Cập nhật lại số lượng
                    await meiliService_1.meiliService.syncOrUpdateMeiliData({
                        indexKey: labelFields_1.MEILI_INDEX.INVENTORIES,
                        data: {
                            inventoryId: sourceInv.inventoryId,
                            qtyInventory: sourceInv.qtyInventory,
                        },
                        transaction,
                        isUpdate: true,
                    });
                }
                // Xử lý Target Inventory:
                if (newQtyTarget === 0) {
                    // Nếu sau khi cộng mà bù vừa khớp về đúng 0 -> Xóa khỏi Meilisearch
                    await meiliService_1.meiliService.deleteMeiliData({
                        indexKey: labelFields_1.MEILI_INDEX.INVENTORIES,
                        idOrIds: targetInv.inventoryId,
                        transaction,
                    });
                }
                else {
                    // vẫn âm hoặc bù sang dương -> sync lại Meilisearch
                    const targetFullInvs = await inventoryRepository_1.inventoryRepository.syncInventoryForMeili(targetOrderId, transaction);
                    if (targetFullInvs) {
                        await meiliService_1.meiliService.syncOrUpdateMeiliData({
                            indexKey: labelFields_1.MEILI_INDEX.INVENTORIES,
                            data: targetFullInvs,
                            transaction,
                        });
                    }
                }
                return {
                    message: "Transfer quantity successfully",
                    updatedPlannings,
                };
            });
        }
        catch (error) {
            if (error instanceof appError_1.AppError)
                throw error;
            console.error("err to transfer qty: ", error);
            throw appError_1.AppError.ServerError(error);
        }
    },
    transferQtyToLiquidationInv: async ({ inventoryId, qtyTransfer, reason, }) => {
        try {
            return await (0, transactionHelper_1.runInTransaction)(async (transaction) => {
                const inventory = await inventory_1.Inventory.findOne({
                    where: { inventoryId },
                    transaction,
                    lock: transaction.LOCK.UPDATE,
                });
                if (!inventory) {
                    throw appError_1.AppError.NotFound(`Inventory with id ${inventoryId} not found`, "INVENTORY_NOT_FOUND");
                }
                // Check đủ số lượng để chuyển giao không
                if (inventory.qtyInventory < qtyTransfer) {
                    throw appError_1.AppError.BadRequest(`Insufficient quantity in inventory`, "INSUFFICIENT_QUANTITY");
                }
                //tính giá trị chuyển đổi
                const transferValue = Math.round((inventory.valueInventory / inventory.qtyInventory) * qtyTransfer);
                const remainingQty = inventory.qtyInventory - qtyTransfer;
                await inventory.update({
                    valueInventory: remainingQty,
                    qtyInventory: inventory.qtyInventory - qtyTransfer,
                }, { transaction });
                const liquidationInv = await liquidationInventory_1.LiquidationInventory.findOne({
                    where: { inventoryId },
                    transaction,
                    lock: transaction.LOCK.UPDATE,
                });
                if (liquidationInv) {
                    await liquidationInv.increment({
                        qtyTransferred: qtyTransfer,
                        qtyRemaining: qtyTransfer,
                        liquidationValue: transferValue,
                    }, { transaction });
                }
                else {
                    await liquidationInventory_1.LiquidationInventory.create({
                        qtyTransferred: qtyTransfer,
                        qtyRemaining: qtyTransfer,
                        liquidationValue: transferValue,
                        reason,
                        inventoryId,
                        orderId: inventory.orderId,
                    }, { transaction });
                }
                //inventory logs
                await inventoryLogService_1.inventoryLogService.followInventoryChange({
                    items: [{ inventoryId: inventory.inventoryId, changeQty: -qtyTransfer }],
                    type: "LIQUIDATION",
                    transaction,
                });
                //--------------------MEILISEARCH-----------------------
                if (remainingQty === 0) {
                    // Hết tồn kho do thanh lý toàn bộ
                    await meiliService_1.meiliService.deleteMeiliData({
                        indexKey: labelFields_1.MEILI_INDEX.INVENTORIES,
                        idOrIds: inventory.inventoryId,
                        transaction,
                    });
                }
                else {
                    // Vẫn còn tồn kho một phầ
                    await meiliService_1.meiliService.syncOrUpdateMeiliData({
                        indexKey: labelFields_1.MEILI_INDEX.INVENTORIES,
                        data: { inventoryId: inventory.inventoryId, qtyInventory: remainingQty },
                        transaction,
                        isUpdate: true,
                    });
                }
                return { message: "Transfer quantity to liquidation inventory successfully" };
            });
        }
        catch (error) {
            if (error instanceof appError_1.AppError)
                throw error;
            console.error("err to transfer qty to liquidation inventory: ", error);
            throw appError_1.AppError.ServerError(error);
        }
    },
    transferToQtyVariance: async ({ inventoryIds }) => {
        try {
            return await (0, transactionHelper_1.runInTransaction)(async (transaction) => {
                const inventories = await inventory_1.Inventory.findAll({
                    where: { inventoryId: { [sequelize_1.Op.in]: inventoryIds } },
                    transaction,
                    lock: transaction.LOCK.UPDATE,
                });
                if (inventories.length === 0) {
                    throw appError_1.AppError.NotFound("Inventory not found", "INVENTORY_NOT_FOUND");
                }
                const uniqueInventoryIds = [...new Set(inventories.map((inv) => inv.inventoryId))];
                const qtyVariance = inventories.reduce((total, inv) => total + inv.qtyInventory, 0);
                await inventory_1.Inventory.update({
                    qtyVariance: qtyVariance,
                    qtyInventory: 0,
                    valueInventory: 0,
                }, { where: { inventoryId: { [sequelize_1.Op.in]: uniqueInventoryIds } }, transaction });
                //inventory logs
                await inventoryLogService_1.inventoryLogService.followInventoryChange({
                    items: uniqueInventoryIds.map((id) => ({ inventoryId: id, changeQty: qtyVariance })),
                    type: "ADJUSTMENT",
                    transaction,
                });
                //--------------------MEILISEARCH-----------------------
                await meiliService_1.meiliService.deleteMeiliData({
                    indexKey: labelFields_1.MEILI_INDEX.INVENTORIES,
                    idOrIds: uniqueInventoryIds,
                    transaction,
                });
                return { message: "Transfer quantity to variance successfully" };
            });
        }
        catch (error) {
            if (error instanceof appError_1.AppError)
                throw error;
            console.error("err to transfer qty to liquidation inventory: ", error);
            throw appError_1.AppError.ServerError(error);
        }
    },
    deleteFeeOrder: async (orderId) => {
        try {
            return await (0, transactionHelper_1.runInTransaction)(async (transaction) => {
                const normalizedOrderId = orderId?.trim();
                if (!normalizedOrderId) {
                    throw appError_1.AppError.BadRequest("Thiếu mã đơn hàng phí", "ORDER_ID_REQUIRED");
                }
                const [order] = await orderRepository_1.orderRepository.getOrdersByIds({
                    orderIds: [normalizedOrderId],
                    transaction,
                    options: { attributes: ["orderId", "orderSortValue", "productId", "status"] },
                });
                if (!order) {
                    throw appError_1.AppError.NotFound(`Đơn hàng ${normalizedOrderId} không tồn tại`, "ORDER_NOT_FOUND");
                }
                const [product, inventory, outboundDetails] = await Promise.all([
                    productRepository_1.productRepository.findProductByPk(order.productId, transaction),
                    inventoryRepository_1.inventoryRepository.findInvByOrderId({
                        orderId: normalizedOrderId,
                        transaction,
                        options: { attributes: ["inventoryId", "totalQtyOutbound"] },
                    }),
                    warehouseRepository_1.warehouseRepository.findOutboundDetailsByOrderId(normalizedOrderId, transaction),
                ]);
                if (product?.typeProduct !== "Phí Khác") {
                    throw appError_1.AppError.BadRequest("Chỉ được phép huỷ các đơn hàng thuộc loại Phí Khác", "NOT_FEE_ORDER");
                }
                if (outboundDetails.length > 0 || (inventory?.totalQtyOutbound ?? 0) > 0) {
                    const slipCodes = [
                        ...new Set(outboundDetails
                            .map((detail) => detail.OutboundHistory?.outboundSlipCode)
                            .filter(Boolean)),
                    ];
                    const slipInfo = slipCodes.length > 0 ? ` (${slipCodes.join(", ")})` : "";
                    throw appError_1.AppError.BadRequest(`Đơn phí ${normalizedOrderId} đã được xuất kèm vào PXK${slipInfo}. Vui lòng gỡ đơn phí này ra khỏi PXK trước khi huỷ.`, "FEE_ORDER_HAS_OUTBOUND");
                }
                const orderSortValue = order.orderSortValue;
                const inventoryId = inventory?.inventoryId;
                await crud_helper_repository_1.CrudHelper.deleteData({
                    model: order_1.Order,
                    where: { orderId: normalizedOrderId },
                    transaction,
                });
                //--------------------MEILISEARCH-----------------------
                const meiliTasks = [
                    meiliService_1.meiliService.deleteMeiliData({
                        indexKey: labelFields_1.MEILI_INDEX.ORDERS,
                        idOrIds: orderSortValue,
                        transaction,
                    }),
                ];
                if (inventoryId !== undefined) {
                    meiliTasks.push(meiliService_1.meiliService.deleteMeiliData({
                        indexKey: labelFields_1.MEILI_INDEX.INVENTORIES,
                        idOrIds: inventoryId,
                        transaction,
                    }));
                }
                await Promise.all(meiliTasks);
                return { message: `Đã huỷ đơn phí ${normalizedOrderId} thành công` };
            });
        }
        catch (error) {
            if (error instanceof appError_1.AppError)
                throw error;
            console.error("Failed to delete fee order:", error);
            throw appError_1.AppError.ServerError(error);
        }
    },
    exportExcelInventory: async (res, userName, date) => {
        try {
            let whereCondition = {};
            if (date) {
                const dateTimestamp = dayjs_config_1.dayjsUtc.tz(date, dayjs_config_1.VN_TZ).startOf("day").toDate();
                // console.log(`date: ${date}`);
                // console.log(`dateTimestamp: ${dateTimestamp}`);
                whereCondition.dateInbound = { [sequelize_1.Op.lt]: dateTimestamp };
            }
            const baseQuery = inventoryRepository_1.inventoryRepository.buildInventoryOptions({
                isExport: true,
                searching: whereCondition,
            });
            await (0, excelExporter_1.exportExcelStreamResponse)(res, {
                baseQuery: baseQuery,
                model: inventory_1.Inventory,
                sheetName: "Tồn Kho",
                fileName: "inventory",
                columns: inventoryRowAndColumn_1.inventoryColumns,
                rows: inventoryRowAndColumn_1.mappingInventoryRow,
                userName,
            });
        }
        catch (error) {
            if (error instanceof appError_1.AppError)
                throw error;
            console.error("Error create inventory:", error);
            throw appError_1.AppError.ServerError(error);
        }
    },
};
//# sourceMappingURL=inventoryService.js.map