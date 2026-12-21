import { Order } from "../../../models/order/order";
import { NextFunction, Request, Response } from "express";
import { customerService } from "../../../service/customerService";
import { AppError } from "../../../utils/appError";
import { setDegradedHeaderIfNeeded } from "../../../utils/helper/meiliSearchHelper";

export const getCustomers = async (req: Request, res: Response, next: NextFunction) => {
  const {
    field,
    keyword,
    page = 1,
    pageSize = 20,
    noPaging = false,
    startDate,
    endDate,
  } = req.query as {
    field?: string;
    keyword?: string;
    page: string;
    pageSize: string;
    noPaging?: string | boolean;
    startDate?: string;
    endDate?: string;
  };

  try {
    let response;

    // 1. Nhánh tìm kiếm theo field
    if (field && keyword) {
      response = await customerService.getCustomerByFields({
        field,
        keyword,
        page: Number(page),
        pageSize: Number(pageSize),
        startDate,
        endDate,
      });
    }
    // 2. Nhánh lấy tất cả
    else {
      response = await customerService.getAllCustomers({
        page: Number(page),
        pageSize: Number(pageSize),
        noPaging,
      });
    }

    if (res.headersSent || req.abortSignal?.aborted) return;
    setDegradedHeaderIfNeeded(res, response);
    return res.status(200).json(response);
  } catch (error) {
    next(error);
  }
};

//get customerId in orders
export const checkCustomerInOrders = async (req: Request, res: Response, next: NextFunction) => {
  const { customerId } = req.query as { customerId: string };

  try {
    const orderCount = await Order.count({ where: { customerId: customerId } });

    return res.status(200).json({ hasOrders: orderCount > 0, orderCount });
  } catch (error) {
    next(error);
  }
};

export const getUserSales = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const users = await customerService.getUserSales();
    return res.status(200).json({ message: "Get user sales successfully", data: users });
  } catch (error) {
    next(error);
  }
};

//create customer
export const createCustomer = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const response = await customerService.createCustomer(req.body, req.user);
    return res.status(201).json(response);
  } catch (error) {
    next(error);
  }
};

// update
export const updateCustomer = async (req: Request, res: Response, next: NextFunction) => {
  const { customerId } = req.query as { customerId: string };

  try {
    const response = await customerService.updateCustomer(customerId, req.body, req.user);
    return res.status(201).json(response);
  } catch (error) {
    next(error);
  }
};

// delete
export const deleteCustomer = async (req: Request, res: Response, next: NextFunction) => {
  const { customerId } = req.query as { customerId: string };

  try {
    const response = await customerService.deleteCustomer(customerId, req.user.role);
    return res.status(200).json(response);
  } catch (error) {
    next(error);
  }
};

//export excel
export const exportExcelCustomer = async (req: Request, res: Response, next: NextFunction) => {
  const { fromDate, toDate, all = false } = req.body;

  try {
    await customerService.exportExcelCustomer(res, { fromDate, toDate, all });
  } catch (error) {
    next(error);
  }
};

//export pdf
export const exportFilePDFCustomer = async (req: Request, res: Response, next: NextFunction) => {
  const { customerId } = req.body as { customerId?: string };

  try {
    if (!customerId || !customerId.trim()) {
      throw AppError.BadRequest("Thiếu mã khách hàng (customerId)", "MISSING_CUSTOMER_ID");
    }
    await customerService.exportFilePDFCustomer(res, customerId.trim());
  } catch (error) {
    next(error);
  }
};
