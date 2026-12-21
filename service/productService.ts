import dotenv from "dotenv";
dotenv.config();

import { Op } from "sequelize";
import { safeRedis } from "../assets/configs/connect/redis.connect";
import { Request, Response } from "express";
import { Order } from "../models/order/order";
import { Product } from "../models/product/product";
import { CacheKey } from "../utils/helper/cache/cacheKey";
import { productRepository } from "../repository/productRepository";
import { AppError } from "../utils/appError";
import { CacheManager } from "../utils/helper/cache/cacheManager";
import {
  convertToWebp,
  getCloudinaryPublicId,
  uploadImageToCloudinary,
} from "../utils/image/converToWebp";
import cloudinary from "../assets/configs/connect/cloudinary.connect";
import { exportExcelStreamResponse } from "../utils/helper/export/excelExporter";
import { mappingProductRow, productColumns } from "../utils/mapping/productRowAndColumn";
import { runInTransaction } from "../utils/helper/transactionHelper";
import {
  escapeLike,
  isMeiliUnavailableError,
  safeMeiliSearch,
} from "../utils/helper/meiliSearchHelper";
import { meiliService } from "./system/meiliService";
import { searchFieldAtribute } from "../interface/types";
import { MEILI_INDEX } from "../assets/labelFields";

const devEnvironment = process.env.NODE_ENV !== "production";
const { product } = CacheKey;

export const productService = {
  getAllProducts: async ({
    page = 1,
    pageSize = 20,
    noPaging = false,
  }: {
    page?: number;
    pageSize?: number;
    noPaging?: string | boolean;
  }) => {
    const noPagingMode = noPaging === "true";
    const cacheKey = noPaging === "true" ? product.all : product.page(page);

    try {
      const { isChanged } = await CacheManager.check(Product, "product");

      if (isChanged) {
        await CacheManager.clear("product");
      } else {
        const cachedData = await safeRedis.get(cacheKey);
        if (cachedData) {
          if (devEnvironment) console.log("✅ Data Product from Redis");
          const parsed = JSON.parse(cachedData);
          return { ...parsed, message: `Get all products from cache` };
        }
      }

      let data, totalPages, totalProducts;

      if (noPagingMode) {
        data = await productRepository.findAllProduct();
        totalProducts = data.length;
        totalPages = 1;
      } else {
        const options = productRepository.buildProductOptions({ page, pageSize });
        const { rows, count } = await Product.findAndCountAll(options);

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

      await safeRedis.set(cacheKey, JSON.stringify(responseData), "EX", 3600);

      return responseData;
    } catch (error) {
      console.error("❌ get all product failed:", error);
      throw AppError.ServerError(error);
    }
  },

  getProductByField: async ({ field, keyword, page, pageSize }: searchFieldAtribute) => {
    try {
      const validFields = ["productName", "productId"];
      if (!validFields.includes(field)) {
        throw AppError.BadRequest(`Field '${field}' is not supported for search`, "INVALID_FIELD");
      }

      const safePage = Math.max(1, Number(page) || 1);
      const safePageSize = Math.min(100, Math.max(1, Number(pageSize) || 25));

      try {
        const searchResult = await safeMeiliSearch("products", keyword, {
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
      } catch (err) {
        // Fallback sang MySQL bằng kỹ thuật limit + 1 (không chạy COUNT(*)) khi Meilisearch lỗi
        if (!isMeiliUnavailableError(err)) throw err;

        const trimmed = (keyword || "").trim();
        const escaped = escapeLike(trimmed);
        const whereCondition =
          field === "productId"
            ? { productId: { [Op.like]: `${escaped}%` } }
            : { productName: { [Op.like]: `%${escaped}%` } };

        const fallbackOptions = productRepository.buildProductOptions({ whereCondition });
        fallbackOptions.offset = (safePage - 1) * safePageSize;
        fallbackOptions.limit = safePageSize + 1;
        fallbackOptions.order = [["productSeq", "ASC"]];

        const rows = await Product.findAll(fallbackOptions);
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
    } catch (error) {
      console.error(`❌ Failed to get product by ${field}:`, error);
      if (error instanceof AppError) throw error;
      throw AppError.ServerError(error);
    }
  },

  createProduct: async (req: Request, data: any) => {
    const { prefix = "CUSTOM", product } = data;
    const parsedProduct = typeof product === "string" ? JSON.parse(product) : product;

    try {
      return await runInTransaction(async (transaction) => {
        const sanitizedPrefix = prefix.trim().replace(/\s+/g, "").toUpperCase();

        // Check prefix đã tồn tại chưa
        const existedPrefix = await Product.count({
          where: { productId: { [Op.like]: `${sanitizedPrefix}%` } },
          transaction,
        });

        if (existedPrefix > 0) {
          throw AppError.Conflict(
            `Prefix '${sanitizedPrefix}' đã tồn tại, vui lòng chọn prefix khác`,
            "PREFIX_ALREADY_EXISTS",
          );
        }

        const lastProduct = await Product.findOne({
          attributes: ["productSeq"],
          order: [["productSeq", "DESC"]],
          lock: transaction.LOCK.UPDATE,
          transaction,
        });
        const maxSeq = lastProduct?.productSeq ?? 0;

        //create next id
        const nextId = Number(maxSeq) + 1;
        if (nextId > 9999) {
          throw AppError.Conflict(
            "Số thứ tự mã sản phẩm đã đạt giới hạn tối đa (9999)",
            "PRODUCT_SEQ_LIMIT_EXCEEDED",
          );
        }
        const newProductId = `${sanitizedPrefix}-${String(nextId).padStart(4, "0")}`;

        if (req.file) {
          const webpBuffer = await convertToWebp(req.file.buffer);
          const result = await uploadImageToCloudinary({
            buffer: webpBuffer,
            folder: "products",
            publicId: newProductId.replace(/\s+/g, "_"),
          });
          parsedProduct.productImage = result.secure_url;
        }

        const newProduct = await productRepository.createProduct(
          { productId: newProductId, productSeq: nextId, ...parsedProduct },
          transaction,
        );

        //--------------------MEILISEARCH-----------------------
        await productService.syncProductForMeili(newProductId, transaction);

        return { message: "Product created successfully", data: newProduct };
      });
    } catch (error) {
      console.error("❌ add product failed:", error);
      if (error instanceof AppError) throw error;
      throw AppError.ServerError(error);
    }
  },

  updatedProduct: async (req: Request, producId: string, productData: any) => {
    try {
      return await runInTransaction(async (transaction) => {
        const existingProduct = await productRepository.findProductByPk(producId, transaction);
        if (!existingProduct) {
          throw AppError.NotFound("Product not found", "PRODUCT_NOT_FOUND");
        }

        // Nếu có ảnh mới được upload
        if (req.file) {
          if (req.file) {
            const webpBuffer = await convertToWebp(req.file.buffer);
            const result = await uploadImageToCloudinary({
              buffer: webpBuffer,
              folder: "products",
              publicId: producId,
            });
            productData.productImage = result.secure_url;
          }
        }

        const result = await productRepository.updateProduct(
          existingProduct,
          productData,
          transaction,
        );

        //--------------------MEILISEARCH-----------------------
        await productService.syncProductForMeili(producId, transaction);

        return { message: "Product updated successfully", data: result };
      });
    } catch (error) {
      console.error("❌ Update product error:", error);
      if (error instanceof AppError) throw error;
      throw AppError.ServerError(error);
    }
  },

  syncProductForMeili: async (producId: string, transaction: any) => {
    try {
      const product = await productRepository.findProductByPk(producId, transaction);

      if (product) {
        await meiliService.syncOrUpdateMeiliData({
          indexKey: MEILI_INDEX.PRODUCTS,
          data: product.toJSON(),
          transaction,
        });
      }
    } catch (error) {
      console.error("❌ sync product failed:", error);
      if (error instanceof AppError) throw error;
      throw AppError.ServerError(error);
    }
  },

  deletedProduct: async (productId: string, role: string) => {
    try {
      return await runInTransaction(async (transaction) => {
        const product = await productRepository.findProductByPk(productId, transaction);
        if (!product) {
          throw AppError.NotFound("Product not found", "PRODUCT_NOT_FOUND");
        }

        const orderCount = await Order.count({ where: { productId }, transaction });
        if (orderCount > 0) {
          if (role != "admin") {
            throw AppError.Conflict(
              `Sản phẩm: '${product.productName}' có ${orderCount} đơn hàng, không thể xóa`,
              "PRODUCT_HAS_ORDERS",
            );
          }
        }

        const imageName = product.productImage;
        if (imageName && imageName.includes("cloudinary.com")) {
          const publicId = getCloudinaryPublicId(imageName);
          if (publicId) {
            await cloudinary.uploader.destroy(publicId);
          }
        }

        await product.destroy({ transaction });

        //--------------------MEILISEARCH-----------------------
        await meiliService.deleteMeiliData({
          indexKey: MEILI_INDEX.PRODUCTS,
          idOrIds: productId,
          transaction,
        });

        return { message: "Product deleted successfully" };
      });
    } catch (error) {
      console.error("❌ Delete product error:", error);
      if (error instanceof AppError) throw error;
      throw AppError.ServerError(error);
    }
  },

  exportExcelProducts: async (
    res: Response,
    { typeProduct, all }: { typeProduct: string; all: string | boolean },
  ) => {
    try {
      let whereCondition: any = {};

      if (all === "true") {
        // xuất toàn bộ -> để whereCondition = {}
      } else if (typeProduct) {
        whereCondition.typeProduct = typeProduct;
      }

      const baseQuery: any = productRepository.buildProductOptions({
        whereCondition,
        isExport: true,
      });

      await exportExcelStreamResponse(res, {
        baseQuery: baseQuery,
        model: Product,
        sheetName: "Danh sách sản phẩm",
        fileName: "product",
        columns: productColumns,
        rows: mappingProductRow,
      });
    } catch (error) {
      console.error("❌ Export Excel error:", error);
      throw AppError.ServerError(error);
    }
  },
};
