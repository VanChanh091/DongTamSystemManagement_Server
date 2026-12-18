import { AppError } from "../../../utils/appError";
import { NextFunction, Request, Response } from "express";
import { syntheticOrderService } from "../../../service/synthetic/synthetic.orderService";

export const getAllSyntheticOrders = async (req: Request, res: Response, next: NextFunction) => {
  const {
    page,
    pageSize,
    status,
    allOrders,
    orderId,
    field,
    keyword,
    startDate,
    endDate,
    saleUserId,
  } = req.query as {
    page?: string;
    pageSize?: string;
    allOrders?: string;
    orderId?: string;
    status: string | string[];
    field?: string;
    keyword?: string;
    startDate?: string;
    endDate?: string;
    saleUserId?: string;
  };

  try {
    let parsedSaleUserId: number | undefined;
    if (saleUserId !== undefined && saleUserId !== "") {
      parsedSaleUserId = Number(saleUserId);
      if (Number.isNaN(parsedSaleUserId)) {
        throw AppError.BadRequest("saleUserId không hợp lệ", "INVALID_SALE_USER_ID");
      }
    }

    // Xử lý trường hợp status truyền vào là chuỗi phẩy "pending,accepted"
    // hoặc là mảng có sẵn từ query của Express
    let response;
    let statusArray: string | string[] = [];
    if (status) {
      if (typeof status === "string" && status.includes(",")) {
        statusArray = status.split(",");
      } else {
        statusArray = status as string | string[];
      }
    }

    if (orderId) {
      response = await syntheticOrderService.getPlanningBoxDetail(orderId);
    } else if (field && keyword) {
      response = await syntheticOrderService.getSyntheticOrderByField({
        field,
        keyword,
        page: Number(page),
        pageSize: Number(pageSize),
        status: statusArray,
        allOrders,
        startDate,
        endDate,
        user: req.user,
        saleUserId: parsedSaleUserId,
      });
    } else {
      response = await syntheticOrderService.getAllOrderByStatus({
        page: Number(page),
        pageSize: Number(pageSize),
        status: statusArray,
        allOrders,
        user: req.user,
        saleUserId: parsedSaleUserId,
      });
    }

    return res.status(200).json(response);
  } catch (error) {
    next(error);
  }
};

export const completeOrder = async (req: Request, res: Response, next: NextFunction) => {
  const { orderIds } = req.body as { orderIds: string[] };

  try {
    if (!orderIds || (Array.isArray(orderIds) && orderIds.length === 0)) {
      throw AppError.BadRequest("Danh sách orderIds không được để trống", "ORDER_IDS_REQUIRED");
    }

    const orderIdsToArray = Array.isArray(orderIds) ? orderIds.map(String) : [String(orderIds)];

    const response = await syntheticOrderService.completeOrder(orderIdsToArray);
    return res.status(200).json(response);
  } catch (error) {
    next(error);
  }
};

//export excel
export const exportExcelOrders = async (req: Request, res: Response, next: NextFunction) => {
  const { fromDate, toDate } = req.body;

  try {
    await syntheticOrderService.exportExcelOrder(res, { fromDate, toDate }, req.user.email);
  } catch (error) {
    next(error);
  }
};
