"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.productService = void 0;
const dotenv_1 = __importDefault(require("dotenv"));
dotenv_1.default.config();
const sequelize_1 = require("sequelize");
const redis_connect_1 = require("../assets/configs/connect/redis.connect");
const order_1 = require("../models/order/order");
const product_1 = require("../models/product/product");
const cacheKey_1 = require("../utils/helper/cache/cacheKey");
const productRepository_1 = require("../repository/productRepository");
const appError_1 = require("../utils/appError");
const cacheManager_1 = require("../utils/helper/cache/cacheManager");
const converToWebp_1 = require("../utils/image/converToWebp");
const cloudinary_connect_1 = __importDefault(require("../assets/configs/connect/cloudinary.connect"));
const excelExporter_1 = require("../utils/helper/export/excelExporter");
const productRowAndColumn_1 = require("../utils/mapping/productRowAndColumn");
const transactionHelper_1 = require("../utils/helper/transactionHelper");
const meiliSearchHelper_1 = require("../utils/helper/meiliSearchHelper");
const meiliService_1 = require("./system/meiliService");
const labelFields_1 = require("../assets/labelFields");
const devEnvironment = process.env.NODE_ENV !== "production";
const { product } = cacheKey_1.CacheKey;
exports.productService = {
    getAllProducts: async ({ page = 1, pageSize = 20, noPaging = false, }) => {
        const noPagingMode = noPaging === "true";
        const cacheKey = noPaging === "true" ? product.all : product.page(page);
        try {
            const { isChanged } = await cacheManager_1.CacheManager.check(product_1.Product, "product");
            if (isChanged) {
                await cacheManager_1.CacheManager.clear("product");
            }
            else {
                const cachedData = await redis_connect_1.safeRedis.get(cacheKey);
                if (cachedData) {
                    if (devEnvironment)
                        console.log("✅ Data Product from Redis");
                    const parsed = JSON.parse(cachedData);
                    return { ...parsed, message: `Get all products from cache` };
                }
            }
            let data, totalPages, totalProducts;
            if (noPagingMode) {
                data = await productRepository_1.productRepository.findAllProduct();
                totalProducts = data.length;
                totalPages = 1;
            }
            else {
                const options = productRepository_1.productRepository.buildProductOptions({ page, pageSize });
                const { rows, count } = await product_1.Product.findAndCountAll(options);
                data = rows;
                totalProducts = count;
                totalPages = Math.ceil(totalProducts / pageSize);
            }
            const responseData = {
                message: "get all products successfully",
                data,
                totalProducts,
                totalPages,
                currentPage: noPagingMode ? 1 : page,
            };
            await redis_connect_1.safeRedis.set(cacheKey, JSON.stringify(responseData), "EX", 3600);
            return responseData;
        }
        catch (error) {
            console.error("❌ get all product failed:", error);
            throw appError_1.AppError.ServerError(error);
        }
    },
    getProductByField: async ({ field, keyword, page, pageSize }) => {
        try {
            const validFields = ["productName", "productId"];
            if (!validFields.includes(field)) {
                throw appError_1.AppError.BadRequest(`Field '${field}' is not supported for search`, "INVALID_FIELD");
            }
            const safePage = Math.max(1, Number(page) || 1);
            const safePageSize = Math.min(100, Math.max(1, Number(pageSize) || 25));
            try {
                const searchResult = await (0, meiliSearchHelper_1.safeMeiliSearch)("products", keyword, {
                    attributesToSearchOn: [field],
                    page: safePage,
                    hitsPerPage: safePageSize,
                });
                return {
                    message: "Get products from Meilisearch",
                    data: searchResult.hits,
                    totalProducts: searchResult.totalHits,
                    totalPages: searchResult.totalPages,
                    currentPage: searchResult.page,
                };
            }
            catch (err) {
                // Fallback sang MySQL bằng kỹ thuật limit + 1 (không chạy COUNT(*)) khi Meilisearch lỗi
                if (!(0, meiliSearchHelper_1.isMeiliUnavailableError)(err))
                    throw err;
                const trimmed = (keyword || "").trim();
                const escaped = (0, meiliSearchHelper_1.escapeLike)(trimmed);
                const whereCondition = field === "productId"
                    ? { productId: { [sequelize_1.Op.like]: `${escaped}%` } }
                    : { productName: { [sequelize_1.Op.like]: `%${escaped}%` } };
                const fallbackOptions = productRepository_1.productRepository.buildProductOptions({ whereCondition });
                fallbackOptions.offset = (safePage - 1) * safePageSize;
                fallbackOptions.limit = safePageSize + 1;
                fallbackOptions.order = [["productSeq", "ASC"]];
                const rows = await product_1.Product.findAll(fallbackOptions);
                const hasMore = rows.length > safePageSize;
                const data = hasMore ? rows.slice(0, safePageSize) : rows;
                if (data.length === 0) {
                    return {
                        message: "No products found",
                        data: [],
                        totalProducts: 0,
                        totalPages: 0,
                        currentPage: safePage,
                        isDegraded: true,
                    };
                }
                const totalProducts = (safePage - 1) * safePageSize + data.length + (hasMore ? 1 : 0);
                return {
                    message: "Get products from MySQL fallback",
                    data,
                    totalProducts,
                    totalPages: hasMore ? safePage + 1 : safePage,
                    currentPage: safePage,
                    isDegraded: true,
                };
            }
        }
        catch (error) {
            console.error(`❌ Failed to get product by ${field}:`, error);
            if (error instanceof appError_1.AppError)
                throw error;
            throw appError_1.AppError.ServerError(error);
        }
    },
    createProduct: async (req, data) => {
        const { prefix = "CUSTOM", product } = data;
        const parsedProduct = typeof product === "string" ? JSON.parse(product) : product;
        try {
            return await (0, transactionHelper_1.runInTransaction)(async (transaction) => {
                const sanitizedPrefix = prefix.trim().replace(/\s+/g, "").toUpperCase();
                // Check prefix đã tồn tại chưa
                const existedPrefix = await product_1.Product.count({
                    where: { productId: { [sequelize_1.Op.like]: `${sanitizedPrefix}%` } },
                    transaction,
                });
                if (existedPrefix > 0) {
                    throw appError_1.AppError.Conflict(`Prefix '${sanitizedPrefix}' đã tồn tại, vui lòng chọn prefix khác`, "PREFIX_ALREADY_EXISTS");
                }
                const lastProduct = await product_1.Product.findOne({
                    attributes: ["productSeq"],
                    order: [["productSeq", "DESC"]],
                    lock: transaction.LOCK.UPDATE,
                    transaction,
                });
                const maxSeq = lastProduct?.productSeq ?? 0;
                //create next id
                const nextId = Number(maxSeq) + 1;
                if (nextId > 9999) {
                    throw appError_1.AppError.Conflict("Số thứ tự mã sản phẩm đã đạt giới hạn tối đa (9999)", "PRODUCT_SEQ_LIMIT_EXCEEDED");
                }
                const newProductId = `${sanitizedPrefix}-${String(nextId).padStart(4, "0")}`;
                if (req.file) {
                    const webpBuffer = await (0, converToWebp_1.convertToWebp)(req.file.buffer);
                    const result = await (0, converToWebp_1.uploadImageToCloudinary)({
                        buffer: webpBuffer,
                        folder: "products",
                        publicId: newProductId.replace(/\s+/g, "_"),
                    });
                    parsedProduct.productImage = result.secure_url;
                }
                const newProduct = await productRepository_1.productRepository.createProduct({ productId: newProductId, productSeq: nextId, ...parsedProduct }, transaction);
                //--------------------MEILISEARCH-----------------------
                await exports.productService.syncProductForMeili(newProductId, transaction);
                return { message: "Product created successfully", data: newProduct };
            });
        }
        catch (error) {
            console.error("❌ add product failed:", error);
            if (error instanceof appError_1.AppError)
                throw error;
            throw appError_1.AppError.ServerError(error);
        }
    },
    updatedProduct: async (req, producId, productData) => {
        try {
            return await (0, transactionHelper_1.runInTransaction)(async (transaction) => {
                const existingProduct = await productRepository_1.productRepository.findProductByPk(producId, transaction);
                if (!existingProduct) {
                    throw appError_1.AppError.NotFound("Product not found", "PRODUCT_NOT_FOUND");
                }
                // Nếu có ảnh mới được upload
                if (req.file) {
                    if (req.file) {
                        const webpBuffer = await (0, converToWebp_1.convertToWebp)(req.file.buffer);
                        const result = await (0, converToWebp_1.uploadImageToCloudinary)({
                            buffer: webpBuffer,
                            folder: "products",
                            publicId: producId,
                        });
                        productData.productImage = result.secure_url;
                    }
                }
                const result = await productRepository_1.productRepository.updateProduct(existingProduct, productData, transaction);
                //--------------------MEILISEARCH-----------------------
                await exports.productService.syncProductForMeili(producId, transaction);
                return { message: "Product updated successfully", data: result };
            });
        }
        catch (error) {
            console.error("❌ Update product error:", error);
            if (error instanceof appError_1.AppError)
                throw error;
            throw appError_1.AppError.ServerError(error);
        }
    },
    syncProductForMeili: async (producId, transaction) => {
        try {
            const product = await productRepository_1.productRepository.findProductByPk(producId, transaction);
            if (product) {
                await meiliService_1.meiliService.syncOrUpdateMeiliData({
                    indexKey: labelFields_1.MEILI_INDEX.PRODUCTS,
                    data: product.toJSON(),
                    transaction,
                });
            }
        }
        catch (error) {
            console.error("❌ sync product failed:", error);
            if (error instanceof appError_1.AppError)
                throw error;
            throw appError_1.AppError.ServerError(error);
        }
    },
    deletedProduct: async (productId, role) => {
        try {
            return await (0, transactionHelper_1.runInTransaction)(async (transaction) => {
                const product = await productRepository_1.productRepository.findProductByPk(productId, transaction);
                if (!product) {
                    throw appError_1.AppError.NotFound("Product not found", "PRODUCT_NOT_FOUND");
                }
                const orderCount = await order_1.Order.count({ where: { productId }, transaction });
                if (orderCount > 0) {
                    if (role != "admin") {
                        throw appError_1.AppError.Conflict(`Sản phẩm: '${product.productName}' có ${orderCount} đơn hàng, không thể xóa`, "PRODUCT_HAS_ORDERS");
                    }
                }
                const imageName = product.productImage;
                if (imageName && imageName.includes("cloudinary.com")) {
                    const publicId = (0, converToWebp_1.getCloudinaryPublicId)(imageName);
                    if (publicId) {
                        await cloudinary_connect_1.default.uploader.destroy(publicId);
                    }
                }
                await product.destroy({ transaction });
                //--------------------MEILISEARCH-----------------------
                await meiliService_1.meiliService.deleteMeiliData({
                    indexKey: labelFields_1.MEILI_INDEX.PRODUCTS,
                    idOrIds: productId,
                    transaction,
                });
                return { message: "Product deleted successfully" };
            });
        }
        catch (error) {
            console.error("❌ Delete product error:", error);
            if (error instanceof appError_1.AppError)
                throw error;
            throw appError_1.AppError.ServerError(error);
        }
    },
    exportExcelProducts: async (res, { typeProduct, all }) => {
        try {
            let whereCondition = {};
            if (all === "true") {
                // xuất toàn bộ -> để whereCondition = {}
            }
            else if (typeProduct) {
                whereCondition.typeProduct = typeProduct;
            }
            const baseQuery = productRepository_1.productRepository.buildProductOptions({
                whereCondition,
                isExport: true,
            });
            await (0, excelExporter_1.exportExcelStreamResponse)(res, {
                baseQuery: baseQuery,
                model: product_1.Product,
                sheetName: "Danh sách sản phẩm",
                fileName: "product",
                columns: productRowAndColumn_1.productColumns,
                rows: productRowAndColumn_1.mappingProductRow,
            });
        }
        catch (error) {
            console.error("❌ Export Excel error:", error);
            throw appError_1.AppError.ServerError(error);
        }
    },
};
//# sourceMappingURL=productService.js.map