import dotenv from "dotenv";
dotenv.config();

import { Op } from "sequelize";
import { Response } from "express";
import { AppError } from "../utils/appError";
import { meiliService } from "./system/meiliService";
import { MEILI_INDEX } from "../assets/labelFields";
import { searchFieldAtribute } from "../interface/types";
import { CacheKey } from "../utils/helper/cache/cacheKey";
import { safeRedis } from "../assets/configs/connect/redis.connect";
import { CacheManager } from "../utils/helper/cache/cacheManager";
import { exportExcelStreamResponse } from "../utils/helper/export/excelExporter";
import { runInTransaction } from "../utils/helper/transactionHelper";
import { employeeRepository } from "../repository/employeeRepository";
import { EmployeeBasicInfo } from "../models/employee/employeeBasicInfo";
import { safeMeiliSearch } from "../utils/helper/meiliSearchHelper";
import {
  EMPLOYEE_STATUS_VALUES,
  EmployeeCompanyInfo,
  EmployeeStatus,
} from "../models/employee/employeeCompanyInfo";
import { meiliTransformer } from "../assets/configs/meilisearch/meiliTransformer";
import { createDataTable, updateChildTable } from "../utils/helper/modelHelper/order/orderHelpers";
import { employeeColumns, mappingEmployeeRow } from "../utils/mapping/employeeRowAndColumn";
import { DICTIONARY_CATEGORIES } from "../utils/config/masterDictionaryRegistry";
import { masterDictionaryService } from "./admin/masterDictionaryService";

const devEnvironment = process.env.NODE_ENV !== "production";
const { employee } = CacheKey;

const isValidEmployeeStatus = (status: unknown): status is EmployeeStatus =>
  typeof status === "string" && EMPLOYEE_STATUS_VALUES.includes(status as EmployeeStatus);

export const employeeService = {
  getAllEmployees: async ({
    page = 1,
    pageSize = 20,
    noPaging = false,
  }: {
    page?: number;
    pageSize?: number;
    noPaging?: string | boolean;
  }) => {
    const noPagingMode = noPaging === "true";
    const cacheKey = noPaging === "true" ? employee.all : employee.page(page);

    try {
      const { isChanged } = await CacheManager.check(
        [{ model: EmployeeBasicInfo }, { model: EmployeeCompanyInfo }],
        "employee",
      );

      if (isChanged) {
        await CacheManager.clear("employee");
      } else {
        const cachedData = await safeRedis.get(cacheKey);
        if (cachedData) {
          if (devEnvironment) console.log("✅ Data Employees from Redis");
          const parsed = JSON.parse(cachedData);
          return { ...parsed, message: `Get all employees from cache` };
        }
      }

      let data, totalPages, totalEmployees;

      if (noPagingMode) {
        data = await employeeRepository.findAllEmployee();
        totalEmployees = data.length;
        totalPages = 1;
      } else {
        const queryOptions = employeeRepository.buildEmployeeOptions({ page, pageSize });
        const { rows, count } = await EmployeeBasicInfo.findAndCountAll(queryOptions);

        data = rows;
        totalEmployees = count;
        totalPages = Math.ceil(totalEmployees / pageSize);
      }

      const responseData = {
        message: "Get all employees successfully",
        data,
        totalEmployees,
        totalPages,
        currentPage: page,
      };

      await safeRedis.set(cacheKey, JSON.stringify(responseData), "EX", 3600);

      return responseData;
    } catch (error) {
      console.error("get all employees failed:", error);
      throw AppError.ServerError(error);
    }
  },

  getEmployeesByField: async ({ field, keyword, page, pageSize }: searchFieldAtribute) => {
    try {
      const validFields = ["fullName", "phoneNumber", "employeeCode", "status"];
      if (!validFields.includes(field)) {
        throw AppError.BadRequest(`Field '${field}' is not supported for search`, "INVALID_FIELD");
      }

      if (field === "status") {
        const normalizedStatus = String(keyword ?? "").toLowerCase().trim();
        if (!isValidEmployeeStatus(normalizedStatus)) {
          throw AppError.BadRequest(
            `Invalid employee status '${keyword}'`,
            "INVALID_EMPLOYEE_STATUS",
          );
        }

        const currentPage = Number(page) || 1;
        const currentPageSize = Number(pageSize) || 25;
        const queryOptions = employeeRepository.buildEmployeeOptions({
          page: currentPage,
          pageSize: currentPageSize,
          companyWhere: { status: normalizedStatus },
        });
        const { rows, count } = await EmployeeBasicInfo.findAndCountAll(queryOptions);

        return {
          message: "Get employees by status successfully",
          data: rows,
          totalEmployees: count,
          totalPages: Math.max(1, Math.ceil(count / currentPageSize)),
          currentPage,
        };
      }

      const searchResult = await safeMeiliSearch("employees", keyword, {
        attributesToSearchOn: [field],
        attributesToRetrieve: ["employeeId"],
        page: Number(page) || 1,
        hitsPerPage: Number(pageSize) || 25,
      });

      const employeeIds = searchResult.hits.map((hit: any) => hit.employeeId);
      if (employeeIds.length === 0) {
        return {
          message: "No employees found",
          data: [],
          totalEmployees: 0,
          totalPages: 1,
          currentPage: page,
        };
      }

      //query db
      const queryOptions = employeeRepository.buildEmployeeOptions({
        whereCondition: { employeeId: { [Op.in]: employeeIds } },
      });
      const fullEmployees = await EmployeeBasicInfo.findAll(queryOptions);

      // Sắp xếp lại thứ tự của SQL theo đúng thứ tự của Meilisearch
      const finalData = employeeIds
        .map((id) => fullEmployees.find((employee) => employee.employeeId === id))
        .filter(Boolean);

      return {
        message: "Get employees from Meilisearch & DB successfully",
        data: finalData,
        totalEmployees: searchResult.totalHits,
        totalPages: searchResult.totalPages,
        currentPage: searchResult.page,
      };
    } catch (error) {
      if (error instanceof AppError) throw error;
      console.error(`Failed to get employees by ${field}:`, error);
      throw AppError.ServerError(error);
    }
  },

  //this func use to get list shift management for report manufacture
  getEmployeeByPosition: async () => {
    try {
      const items = await masterDictionaryService.getItems({
        category: DICTIONARY_CATEGORIES.COMPANY_POSITION,
      });

      const uniqueTargets = new Map<string, { positionName: string; department: string }>();
      for (const item of items) {
        if (item.extraData?.isMachineLeader !== true) continue;
        const positionName = String(item.itemName ?? "").trim().toLowerCase();
        const department = String(item.scope ?? "").trim().toLowerCase();
        if (!positionName || !department) continue;
        uniqueTargets.set(`${positionName}::${department}`, { positionName, department });
      }

      const data = await employeeRepository.findEmployeeByPosition(
        Array.from(uniqueTargets.values()),
      );

      return { message: "Get all employee by position sucessfully", data };
    } catch (error) {
      if (error instanceof AppError) throw error;
      console.error(`Failed to get employees by position`, error);
      throw AppError.ServerError(error);
    }
  },

  createEmployee: async (data: any) => {
    const { companyInfo, ...basicInfo } = data;
    const normalizedStatus = companyInfo?.status
      ? String(companyInfo.status).toLowerCase().trim()
      : "working";
    if (!isValidEmployeeStatus(normalizedStatus)) {
      throw AppError.BadRequest("Invalid employee status", "INVALID_EMPLOYEE_STATUS");
    }

    try {
      return await runInTransaction(async (transaction) => {
        const lastEmployee = await EmployeeCompanyInfo.findOne({
          attributes: ["employeeCode"],
          order: [["companyInfoId", "DESC"]],
          lock: transaction.LOCK.UPDATE,
          transaction,
        });

        let nextNumber = 1;
        if (lastEmployee && lastEmployee.employeeCode) {
          const part = lastEmployee.employeeCode.split("-");
          const lastNumber = parseInt(part[1], 10) || 0;
          nextNumber = lastNumber + 1;
        }

        // Generate next employee code - format: PREFIX-XXX
        const prefix = companyInfo.employeeCode.toUpperCase();
        const nextCode = `${prefix}-${nextNumber.toString().padStart(3, "0")}`;

        const newBasicInfo = await employeeRepository.createEmployee(
          EmployeeBasicInfo,
          basicInfo,
          transaction,
        );

        const employeeId = newBasicInfo.employeeId;

        await createDataTable({
          model: EmployeeCompanyInfo,
          data: {
            ...companyInfo,
            status: normalizedStatus,
            employeeId: employeeId,
            employeeCode: nextCode,
          },
          transaction,
        });

        //--------------------MEILISEARCH-----------------------
        await employeeService.syncEmployeeForMeili(employeeId, transaction);

        return { message: "create new employee successfully" };
      });
    } catch (error) {
      if (error instanceof AppError) throw error;
      console.error("create employee failed:", error);
      throw AppError.ServerError(error);
    }
  },

  updateEmployee: async (employeeId: number, data: any) => {
    const { companyInfo, ...basicInfo } = data;
    const normalizedCompanyInfo = { ...companyInfo };
    if (normalizedCompanyInfo.status !== undefined) {
      const normalizedStatus = String(normalizedCompanyInfo.status).toLowerCase().trim();
      if (!isValidEmployeeStatus(normalizedStatus)) {
        throw AppError.BadRequest("Invalid employee status", "INVALID_EMPLOYEE_STATUS");
      }
      normalizedCompanyInfo.status = normalizedStatus;
    }

    try {
      return await runInTransaction(async (transaction) => {
        const result = await employeeRepository.findEmployeeByPk(employeeId, transaction);
        if (!result) {
          throw AppError.NotFound("Employee not found", "EMPLOYEE_NOT_FOUND");
        }

        //update basic info
        if (basicInfo) {
          await employeeRepository.updateEmployee(result, basicInfo, transaction);
        }

        //update company info if existed
        await updateChildTable({
          model: EmployeeCompanyInfo,
          where: { employeeId: result.employeeId },
          data: { employeeId: result.employeeId, ...normalizedCompanyInfo },
          transaction,
        });

        //--------------------MEILISEARCH-----------------------
        await employeeService.syncEmployeeForMeili(employeeId, transaction);

        return { message: "Cập nhật nhân viên thành công" };
      });
    } catch (error) {
      if (error instanceof AppError) throw error;
      console.error("updated employees failed:", error);
      throw AppError.ServerError(error);
    }
  },

  syncEmployeeForMeili: async (employeeId: number, transaction: any) => {
    try {
      const employee = await employeeRepository.syncEmployeeForMeili(employeeId, transaction);

      if (employee) {
        const flattenData = meiliTransformer.employee(employee);
        await meiliService.syncOrUpdateMeiliData({
          indexKey: MEILI_INDEX.EMPLOYEES,
          data: flattenData,
          transaction,
        });
      }
    } catch (error) {
      if (error instanceof AppError) throw error;
      console.error("❌ sync employee failed:", error);
      throw AppError.ServerError(error);
    }
  },

  deleteEmployee: async (employeeId: number) => {
    try {
      return await runInTransaction(async (transaction) => {
        const employee = await employeeRepository.findEmployeeByPk(employeeId, transaction);
        if (!employee) {
          throw AppError.NotFound("Employee not found", "EMPLOYEE_NOT_FOUND");
        }

        // Xóa bản ghi chính
        await employee.destroy({ transaction });

        //--------------------MEILISEARCH-----------------------
        await meiliService.deleteMeiliData({
          indexKey: MEILI_INDEX.EMPLOYEES,
          idOrIds: employeeId,
          transaction,
        });

        return { message: "delete employee successfully" };
      });
    } catch (error) {
      if (error instanceof AppError) throw error;
      console.error("delete employees failed:", error);
      throw AppError.ServerError(error);
    }
  },

  exportExcelEmployee: async (res: Response, { status, joinDate, all = false }: any) => {
    try {
      let whereCondition: any = {};
      let companyWhere: any = undefined;
      if (all === "true" || all === true) {
        // no filtering; fetch all employees
      } else if (status) {
        const normalizedStatus = String(status).toLowerCase().trim();
        if (!isValidEmployeeStatus(normalizedStatus)) {
          throw AppError.BadRequest("Invalid employee status", "INVALID_EMPLOYEE_STATUS");
        }
        companyWhere = { status: normalizedStatus };
      } else if (joinDate) {
        const start = new Date(joinDate);
        start.setHours(0, 0, 0, 0);

        const end = new Date();
        end.setHours(23, 59, 59, 999);

        whereCondition["$companyInfo.joinDate$"] = { [Op.between]: [start, end] };
      }

      const baseQuery: any = employeeRepository.buildEmployeeOptions({
        whereCondition,
        companyWhere,
        isExport: true,
      });

      await exportExcelStreamResponse(res, {
        baseQuery: baseQuery,
        model: EmployeeBasicInfo,
        sheetName: "Danh sách nhân viên",
        fileName: "employees",
        columns: employeeColumns,
        rows: mappingEmployeeRow,
      });
    } catch (error) {
      if (error instanceof AppError) throw error;
      console.error("export excel employee failed:", error);
      throw AppError.ServerError(error);
    }
  },
};
