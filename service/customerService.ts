import dotenv from "dotenv";
dotenv.config();

import { Op, Sequelize } from "sequelize";
import { Response } from "express";
import { AppError } from "../utils/appError";
import { Order } from "../models/order/order";
import { meiliService } from "./system/meiliService";
import { MEILI_INDEX } from "../assets/labelFields";
import { Customer } from "../models/customer/customer";
import { searchFieldAtribute } from "../interface/types";
import { CacheKey } from "../utils/helper/cache/cacheKey";
import { dayjsUtc, VN_TZ } from "../assets/configs/dayjs/dayjs.config";
import { safeRedis } from "../assets/configs/connect/redis.connect";
import { CacheManager } from "../utils/helper/cache/cacheManager";
import { CustomerPayment } from "../models/customer/customerPayment";
import { runInTransaction } from "../utils/helper/transactionHelper";
import { customerRepository } from "../repository/customerRepository";
import { exportExcelStreamResponse } from "../utils/helper/export/excelExporter";
import { exportCustomerInfoPDF } from "../utils/helper/export/exportPDF";
import {
  escapeLike,
  isMeiliUnavailableError,
  safeMeiliSearch,
} from "../utils/helper/meiliSearchHelper";
import { meiliTransformer } from "../assets/configs/meilisearch/meiliTransformer";
import { customerColumns, mappingCustomerRow } from "../utils/mapping/customerRowAndColumn";
import { createDataTable, updateChildTable } from "../utils/helper/modelHelper/order/orderHelpers";
import { User } from "../models/user/user";
import { debtRepository } from "../repository/debt/debtRepository";
import {
  getMinDepositRate,
  hasCreditPaymentConfig,
  validateAndNormalizePaymentConfig,
} from "../utils/helper/paymentConfigValidator";

const devEnvironment = process.env.NODE_ENV !== "production";
const { customer } = CacheKey;

export const customerService = {
  getAllCustomers: async ({
    page = 1,
    pageSize = 20,
    noPaging = false,
  }: {
    page?: number;
    pageSize?: number;
    noPaging?: string | boolean;
  }) => {
    const noPagingMode = noPaging === "true";
    const cacheKey = noPaging === "true" ? customer.all : customer.page(page);

    try {
      const { isChanged } = await CacheManager.check(
        [{ model: Customer }, { model: CustomerPayment }],
        "customer",
      );

      if (isChanged) {
        await CacheManager.clear("customer");
      } else {
        const cachedData = await safeRedis.get(cacheKey);
        if (cachedData) {
          if (devEnvironment) console.log("✅ Data Customer from Redis");
          return { ...JSON.parse(cachedData), message: `Get all customers from cache` };
        }
      }

      let data, totalPages, totalCustomers;
      if (noPagingMode) {
        data = await customerRepository.findAllCustomer();
        totalCustomers = data.length;
        totalPages = 1;
      } else {
        const options = customerRepository.buildCustomersOptions({ page, pageSize });
        const { rows, count } = await Customer.findAndCountAll(options);

        data = rows;
        totalCustomers = count;
        totalPages = Math.ceil(totalCustomers / pageSize);
      }

      // Gắn nợ động từ debtRepository
      const customerIds = data.map((c: any) => c.customerId).filter(Boolean);
      if (customerIds.length > 0) {
        const debtMap = await debtRepository.getCustomersCurrentDebt(customerIds);
        for (const cust of data) {
          if (cust.payment) {
            const currentDebt = debtMap.get(cust.customerId) || 0;
            (cust.payment as any).setDataValue("debtCurrent", currentDebt);
          }
        }
      }

      const responseData = {
        message: "Get all customers successfully",
        data,
        totalCustomers,
        totalPages,
        currentPage: noPagingMode ? 1 : page,
      };

      await safeRedis.set(cacheKey, JSON.stringify(responseData), "EX", 3600);

      return responseData;
    } catch (error) {
      console.error("❌ get all customer failed:", error);
      throw AppError.ServerError(error);
    }
  },

  getCustomerByFields: async ({
    field,
    keyword,
    page,
    pageSize,
    startDate,
    endDate,
  }: searchFieldAtribute) => {
    try {
      const validFields = ["customerId", "customerName", "cskh", "phone", "createdAt"];
      if (!validFields.includes(field)) {
        throw AppError.BadRequest(`Field '${field}' is not supported for search`, "INVALID_FIELD");
      }

      // Lọc theo ngày nếu có
      let searchKeyword = keyword;
      let filters = [];

      if (field === "createdAt") {
        searchKeyword = "";

        if (startDate && endDate) {
          const startTimestamp = dayjsUtc.tz(startDate, VN_TZ).startOf("day").unix();
          filters.push(`createdAt >= ${startTimestamp}`);

          const endTimestamp = dayjsUtc.tz(endDate, VN_TZ).endOf("day").unix();
          filters.push(`createdAt <= ${endTimestamp}`);
        }
      }

      const safePage = Math.max(1, Number(page) || 1);
      const safePageSize = Math.min(100, Math.max(1, Number(pageSize) || 25));

      let finalData: Customer[] = [];
      let totalCustomers = 0;
      let totalPages = 0;
      let currentPage = safePage;
      let isDegraded = false;

      try {
        const searchResult = await safeMeiliSearch("customers", searchKeyword, {
          filter: filters.join(" AND "),
          attributesToRetrieve: ["customerId"],
          attributesToSearchOn: searchKeyword ? [field] : [],
          sort: ["customerSeq:desc"],
          page: safePage,
          hitsPerPage: safePageSize,
        });

        const customerIds = searchResult.hits.map((hit: any) => hit.customerId);
        if (customerIds.length === 0) {
          return {
            message: "No customers found",
            data: [],
            totalCustomers: 0,
            totalPages: 0,
            currentPage: safePage,
          };
        }

        //query db
        const options = customerRepository.buildCustomersOptions({
          whereCondition: { customerId: { [Op.in]: customerIds } },
        });
        const customers = await Customer.findAll(options);

        // Sắp xếp lại thứ tự của SQL theo đúng thứ tự của Meilisearch
        finalData = customerIds
          .map((id) => customers.find((customer) => customer.customerId === id))
          .filter((customer): customer is Customer => Boolean(customer));
        totalCustomers = searchResult.totalHits ?? finalData.length;
        totalPages = searchResult.totalPages ?? 1;
        currentPage = searchResult.page ?? safePage;
      } catch (err) {
        // Fallback sang MySQL bằng kỹ thuật limit + 1 khi Meilisearch lỗi
        if (!isMeiliUnavailableError(err)) throw err;

        isDegraded = true;
        const trimmed = (keyword || "").trim();
        const escaped = escapeLike(trimmed);
        const whereCondition: any = {};

        if (field === "customerId" || field === "phone") {
          whereCondition[field] = { [Op.like]: `${escaped}%` };
        } else if (field === "customerName" || field === "cskh") {
          whereCondition[field] = { [Op.like]: `%${escaped}%` };
        } else if (field === "createdAt" && !startDate && !endDate) {
          return {
            message: "No customers found",
            data: [],
            totalCustomers: 0,
            totalPages: 0,
            currentPage: safePage,
            isDegraded: true,
          };
        }

        // Lọc theo ngày độc lập (hỗ trợ cả lọc 1 đầu ngày hoặc kết hợp với field khác)
        if (startDate || endDate) {
          const createdAtRange: any = {};
          if (startDate) {
            createdAtRange[Op.gte] = dayjsUtc.tz(startDate, VN_TZ).startOf("day").toDate();
          }
          if (endDate) {
            createdAtRange[Op.lte] = dayjsUtc.tz(endDate, VN_TZ).endOf("day").toDate();
          }
          whereCondition.createdAt = createdAtRange;
        }

        const fallbackOptions = customerRepository.buildCustomersOptions({ whereCondition });
        fallbackOptions.offset = (safePage - 1) * safePageSize;
        fallbackOptions.limit = safePageSize + 1;
        fallbackOptions.order = [["customerSeq", "DESC"]];

        const rows = await Customer.findAll(fallbackOptions);
        const hasMore = rows.length > safePageSize;
        finalData = hasMore ? rows.slice(0, safePageSize) : rows;

        if (finalData.length === 0) {
          return {
            message: "No customers found",
            data: [],
            totalCustomers: 0,
            totalPages: 0,
            currentPage: safePage,
            isDegraded: true,
          };
        }

        totalCustomers = (safePage - 1) * safePageSize + finalData.length + (hasMore ? 1 : 0);
        totalPages = hasMore ? safePage + 1 : safePage;
      }

      // Gắn nợ động từ debtRepository (giống luồng duyệt đơn)
      const validCustomerIds = finalData.map((c) => c.customerId).filter(Boolean);
      const minDepositRate = getMinDepositRate();
      const [debtMap, pendingOutboundDebtMap, overdueSummaryMap] =
        validCustomerIds.length > 0
          ? await Promise.all([
              debtRepository.getCustomersCurrentDebt(validCustomerIds),
              debtRepository.getCustomersPendingOutboundDebt(validCustomerIds),
              debtRepository.getCustomersOverdueSummary(validCustomerIds),
            ])
          : [new Map<string, number>(), new Map<string, number>(), new Map()];

      const enrichedData = finalData.map((cust) => {
        const overdueInfo = overdueSummaryMap.get(cust.customerId);
        return {
          ...cust.toJSON(),
          payment: cust.payment
            ? {
                ...cust.payment.toJSON(),
                debtCurrent: Math.round(debtMap.get(cust.customerId) ?? 0),
                pendingOutboundDebt: pendingOutboundDebtMap.get(cust.customerId) ?? 0,
              }
            : null,
          hasOverdueDebt: overdueInfo?.hasOverdueDebt ?? false,
          maxOverdueDays: overdueInfo?.maxOverdueDays ?? 0,
          totalOverdueAmount: overdueInfo?.totalOverdueAmount ?? 0,
          minDepositRate,
        };
      });

      return {
        message: isDegraded
          ? "Get customers from MySQL fallback successfully"
          : "Get customers from Meilisearch & DB successfully",
        data: enrichedData,
        totalCustomers,
        totalPages,
        currentPage,
        ...(isDegraded ? { isDegraded: true } : {}),
      };
    } catch (error) {
      console.error(`Failed to get customers by ${field}`, error);
      if (error instanceof AppError) throw error;
      throw AppError.ServerError(error);
    }
  },

  //auto generate username and userId
  getUserSales: async () => {
    try {
      return await User.findAll({
        where: Sequelize.where(
          Sequelize.fn("JSON_CONTAINS", Sequelize.col("permissions"), JSON.stringify("sale")),
          1,
        ),
        attributes: ["userId", "fullName"],
        raw: true,
      });
    } catch (error) {
      console.error("Failed to get all user sale", error);
      if (error instanceof AppError) throw error;
      throw AppError.ServerError(error);
    }
  },

  createCustomer: async (data: any, currentUser?: { role?: string }) => {
    const {
      prefix = "CUSTOM",
      payment,
      userId,
      isAllowedToSell: _ignoredAllowSell,
      reason: _ignoredReason,
      ...rawCustomerData
    } = data;
    const isAdmin = currentUser?.role === "admin";
    const extraCustomerFields = normalizeCustomerExtraFields(rawCustomerData);
    const customerData = { ...rawCustomerData, ...extraCustomerFields };

    let initialPayment: Record<string, any> = {
      debtLimit: 0,
      paymentType: "daily",
      closingDays: [],
      paymentTermDays: 0,
      hasCredit: false,
      isAllowedToSell: true,
      reason: null,
    };

    if (isAdmin && payment) {
      initialPayment = buildAdminPaymentPayload(payment);
    }

    try {
      return await runInTransaction(async (transaction) => {
        const sanitizedPrefix = prefix.trim().replace(/\s+/g, "").toUpperCase();

        const existedCustomers = await customerRepository.findByIdOrMst(
          sanitizedPrefix,
          customerData.mst,
          transaction,
        );

        const prefixExists = existedCustomers.some((c) => c.customerId.startsWith(sanitizedPrefix));
        const mstExists =
          customerData.mst && customerData.mst.trim() !== ""
            ? existedCustomers.some((c) => c.mst === customerData.mst)
            : false;

        if (prefixExists) {
          throw AppError.Conflict(
            `Prefix '${sanitizedPrefix}' đã tồn tại, vui lòng chọn prefix khác`,
            "PREFIX_ALREADY_EXISTS",
          );
        }

        if (mstExists) {
          throw AppError.Conflict(`MST '${customerData.mst}' đã tồn tại`, "MST_ALREADY_EXISTS");
        }

        const maxSeq = (await Customer.max("customerSeq", { transaction })) ?? 0;

        //create next id
        const nextId = Number(maxSeq) + 1;
        const newCustomerId = `${prefix}${String(nextId).padStart(4, "0")}`;

        const newCustomer = await Customer.create(
          { customerId: newCustomerId, customerSeq: nextId, userId, ...customerData },
          { transaction },
        );

        //create customer payment
        await createDataTable({
          model: CustomerPayment,
          data: { customerId: newCustomerId, ...initialPayment },
          transaction,
        });

        //--------------------MEILISEARCH-----------------------
        await customerService.syncCustomerForMeili(newCustomerId, transaction);

        return { message: "Customer created successfully", data: newCustomer };
      });
    } catch (error) {
      console.error("❌ Failed to create customer:", error);
      if (error instanceof AppError) throw error;
      throw AppError.ServerError(error);
    }
  },

  updateCustomer: async (
    customerId: string,
    customerData: any,
    currentUser?: { role?: string },
  ) => {
    const {
      payment,
      userId,
      isAllowedToSell: _ignoredAllowSell,
      reason: _ignoredReason,
      ...rawCustomerData
    } = customerData;
    const isAdmin = currentUser?.role === "admin";
    const extraCustomerFields = normalizeCustomerExtraFields(rawCustomerData);
    const restCustomerData = { ...rawCustomerData, ...extraCustomerFields };

    try {
      return await runInTransaction(async (transaction) => {
        const customer = await customerRepository.findCustomerByPk({
          customerId,
          options: { transaction, includePayment: true },
        });
        if (!customer) {
          throw AppError.NotFound("Customer not found", "CUSTOMER_NOT_FOUND");
        }

        await customer.update({ userId, ...restCustomerData }, { transaction });

        // Sale/Manager bị khóa sửa trực tiếp CustomerPayment; Admin sửa qua validate & cập nhật hasCredit, isAllowedToSell, reason
        if (isAdmin && payment) {
          const adminPaymentData = buildAdminPaymentPayload(payment, customer.payment);

          await updateChildTable({
            model: CustomerPayment,
            where: { customerId },
            data: { customerId, ...adminPaymentData },
            transaction,
          });
        }

        //--------------------MEILISEARCH-----------------------
        const customerUpdated = await customerService.syncCustomerForMeili(customerId, transaction);

        return { message: "Customer updated successfully", data: customerUpdated };
      });
    } catch (error) {
      console.error("❌ Update customer failed:", error);
      if (error instanceof AppError) throw error;
      throw AppError.ServerError(error);
    }
  },

  syncCustomerForMeili: async (customerId: string, transaction: any) => {
    try {
      const customer = await customerRepository.syncCustomerForMeili(customerId, transaction);

      if (customer) {
        const flattenData = meiliTransformer.customer(customer);
        await meiliService.syncOrUpdateMeiliData({
          indexKey: MEILI_INDEX.CUSTOMERS,
          data: flattenData,
          transaction,
        });
      }
    } catch (error) {
      console.error("❌ sync customer failed:", error);
      if (error instanceof AppError) throw error;
      throw AppError.ServerError(error);
    }
  },

  deleteCustomer: async (customerId: string, role: string) => {
    try {
      return await runInTransaction(async (transaction) => {
        const customer = await Customer.findByPk(customerId, {
          attributes: ["customerId"],
          transaction,
        });
        if (!customer) {
          throw AppError.NotFound("Customer not found", "CUSTOMER_NOT_FOUND");
        }

        const orderCount = await Order.count({ where: { customerId }, transaction });
        if (orderCount > 0) {
          if (role != "admin") {
            throw AppError.Conflict(
              `Khách hàng: ${customer.customerName} có ${orderCount} đơn hàng, không thể xóa`,
              "CUSTOMER_HAS_ORDERS",
            );
          }
        }

        await customer.destroy({ transaction });

        //--------------------MEILISEARCH-----------------------
        await meiliService.deleteMeiliData({
          indexKey: MEILI_INDEX.CUSTOMERS,
          idOrIds: customerId,
          transaction,
        });

        return { message: "Customer deleted successfully" };
      });
    } catch (error) {
      console.error("❌ Delete customer failed:", error);
      if (error instanceof AppError) throw error;
      throw AppError.ServerError(error);
    }
  },

  exportExcelCustomer: async (res: Response, { fromDate, toDate, all = false }: any) => {
    try {
      let whereCondition: any = {};

      if (all === "true") {
        // xuất toàn bộ -> để whereCondition = {}
      } else if (fromDate && toDate) {
        const start = new Date(fromDate);
        start.setHours(0, 0, 0, 0);
        const end = new Date(toDate);
        end.setHours(23, 59, 59, 999);

        whereCondition.timePayment = { [Op.between]: [start, end] };
      }

      const baseQuery: any = customerRepository.buildCustomersOptions({
        whereCondition,
        isExport: true,
      });

      await exportExcelStreamResponse(res, {
        baseQuery: baseQuery,
        model: Customer,
        sheetName: "Danh sách khách hàng",
        fileName: "customer",
        columns: customerColumns,
        rows: mappingCustomerRow,
      });
    } catch (error) {
      console.error("❌ Export Excel error:", error);
      throw AppError.ServerError(error);
    }
  },

  exportFilePDFCustomer: async (res: Response, customerId: string) => {
    try {
      await exportCustomerInfoPDF(res, customerId);
    } catch (error) {
      console.error("❌ Export Customer PDF error:", error);
      if (error instanceof AppError) throw error;
      throw AppError.ServerError(error);
    }
  },
};

const normalizeCustomerExtraFields = (data: Record<string, any>) => {
  const result: {
    legalRepresentative?: string | null;
    invoiceRate?: number | null;
    email?: string | null;
  } = {};

  if (data.email !== undefined) {
    const trimmed = String(data.email ?? "").trim();
    if (trimmed !== "" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
      throw AppError.BadRequest("Email không hợp lệ", "INVALID_EMAIL");
    }
    result.email = trimmed !== "" ? trimmed : null;
  }

  if (data.legalRepresentative !== undefined) {
    const trimmed = String(data.legalRepresentative ?? "").trim();
    result.legalRepresentative = trimmed !== "" ? trimmed : null;
  }

  if (data.invoiceRate !== undefined && data.invoiceRate !== null && data.invoiceRate !== "") {
    const rate = Number(data.invoiceRate);
    if (!Number.isFinite(rate) || rate < 0 || rate > 100) {
      throw AppError.BadRequest(
        "Tỷ lệ xuất hóa đơn phải nằm trong khoảng 0 - 100%",
        "INVALID_INVOICE_RATE",
      );
    }
    result.invoiceRate = rate;
  } else if (data.invoiceRate === null || data.invoiceRate === "") {
    result.invoiceRate = 0;
  }

  return result;
};

const buildAdminPaymentPayload = (
  payment: Record<string, any>,
  existingPayment?: CustomerPayment | null,
) => {
  const normalized = validateAndNormalizePaymentConfig({
    debtLimit: payment.debtLimit,
    paymentType: payment.paymentType || "daily",
    closingDays: payment.closingDays,
    paymentTermDays: payment.paymentTermDays,
  });

  const hasCredit =
    payment.hasCredit !== undefined
      ? Boolean(payment.hasCredit)
      : Boolean(existingPayment?.hasCredit) || hasCreditPaymentConfig(normalized);

  const isAllowedToSell =
    payment.isAllowedToSell !== undefined
      ? Boolean(payment.isAllowedToSell)
      : (existingPayment?.isAllowedToSell ?? true);

  const reason =
    payment.reason !== undefined
      ? typeof payment.reason === "string" && payment.reason.trim() !== ""
        ? payment.reason.trim()
        : null
      : (existingPayment?.reason ?? null);

  return {
    ...normalized,
    hasCredit,
    isAllowedToSell,
    reason,
  };
};
