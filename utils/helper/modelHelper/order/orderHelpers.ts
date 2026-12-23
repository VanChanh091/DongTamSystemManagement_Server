import { Op, Sequelize, Transaction } from "sequelize";
import { Order } from "../../../../models/order/order";
import { Product } from "../../../../models/product/product";
import { Customer } from "../../../../models/customer/customer";
import { CustomerPayment } from "../../../../models/customer/customerPayment";
import { InventoryTransfers } from "../../../../models/warehouse/inventory/inventoryTransfers";
import { orderRepository } from "../../../../repository/orderRepository";

export const validateCustomerAndProduct = async (
  customerId: string,
  productId: string,
  transaction?: Transaction,
) => {
  const customer = await Customer.findOne({
    where: { customerId },
    include: [
      {
        model: CustomerPayment,
        as: "payment",
        attributes: ["isAllowedToSell", "reason"],
        required: false,
      },
    ],
    transaction,
  });
  if (!customer) {
    return { success: false, statusCode: 404 as const, message: "Customer not found" };
  }

  if (customer.payment?.isAllowedToSell === false) {
    const reasonText = (customer.payment.reason ?? "").trim();
    return {
      success: false,
      statusCode: 403 as const,
      errorCode: "CUSTOMER_NOT_ALLOWED_TO_SELL",
      message: reasonText
        ? `Khách hàng đang bị tạm ngưng bán (${reasonText})`
        : "Khách hàng này hiện không được phép bán hàng",
    };
  }

  const product = await Product.findOne({ where: { productId }, transaction });
  if (!product) {
    return { success: false, statusCode: 404 as const, message: "Product not found" };
  }

  return { success: true, product };
};

export const generateOrderId = async (prefix: string, transaction?: Transaction) => {
  const sanitizedPrefix = prefix.trim().replace(/\s+/g, "");

  const lastOrder = await Order.findOne({
    where: { orderId: { [Op.like]: `${sanitizedPrefix}%` } },
    order: [["orderId", "DESC"]],
    transaction,
  });

  let number = 1;
  let existingCustomerId: string | null = null;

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

const calculateFlutePaper = (fields: any) => {
  const { day, matE, matB, matC, matA, matE2, songE, songB, songC, songA, songE2 } = fields;

  // 1. Đếm tổng số lớp có dữ liệu
  const allFields = [day, matE, matB, matA, matC, matE2, songE, songB, songC, songA, songE2];
  const layersCount = allFields.filter((f) => f && f.trim().length > 0).length;

  // 2. Thu thập các loại sóng hiện có
  const flutesRaw = [];
  if (songE?.trim()) flutesRaw.push("E");
  if (songB?.trim()) flutesRaw.push("B");
  if (songC?.trim()) flutesRaw.push("C");
  if (songA?.trim()) flutesRaw.push("A");
  if (songE2?.trim()) flutesRaw.push("E");

  // 3. Sắp xếp sóng theo thứ tự ưu tiên: E -> B -> C
  const fluteOrder = ["E", "B", "C", "A"];

  const sortedFlutes: any[] = [];
  for (const f of fluteOrder) {
    flutesRaw.forEach((raw) => {
      if (raw === f) sortedFlutes.push(f);
    });
  }

  // Kết quả dạng: "5EB" hoặc "3E"
  return `${layersCount}${sortedFlutes.join("")}`;
};

export const calculateOrderMetrics = async (data: any, transaction: Transaction) => {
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
  } else if (data.dvt === "Tấm Bao Khổ") {
    totalPricePaper = pricePaper;
  } else {
    totalPricePaper = Math.round(price);
  }

  // total price & vat
  const totalPrice = Math.round(qty * totalPricePaper);
  const totalPriceVAT = Math.round(totalPrice * (1 + vat / 100));

  const volume = await calculateVolume({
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

export const calculateVolume = async ({
  flute,
  lengthCustomer,
  sizeCustomer,
  quantity,
  transaction,
}: {
  flute: string;
  lengthCustomer: number;
  sizeCustomer: number;
  quantity: number;
  transaction?: Transaction;
}) => {
  const ratioData = await orderRepository.findOneFluteRatio(flute, transaction);
  const ratio = ratioData?.ratio ?? 1;

  const baseVolume = (lengthCustomer * sizeCustomer) / 10000;
  const totalVolume = baseVolume * quantity * ratio * 1.3; // công thức
  const volumeRaw = Number(Math.round(totalVolume * 100) / 100); //làm tròn, lấy 2 số sau dấu phẩy

  return volumeRaw;
};

export const createDataTable = async ({
  model,
  data,
  transaction,
}: {
  model: any;
  data: Record<string, any>;
  transaction?: Transaction;
}) => {
  try {
    if (data) {
      await model.create(data, { transaction });
    }
  } catch (error) {
    console.error(`Create table ${model} error:`, error);
    throw error;
  }
};

export const updateChildTable = async ({
  model,
  data,
  where,
  transaction,
}: {
  model: any;
  data: Record<string, any>;
  where: Record<string, any>;
  transaction?: Transaction;
}) => {
  try {
    if (!data || Object.keys(data).length === 0) return;

    const existingRecord = await model.findOne({ where, transaction });

    if (existingRecord) {
      return await model.update(data, { where, transaction });
    } else {
      return await model.create({ ...where, ...data }, { transaction });
    }
  } catch (error) {
    console.error(`Create table ${model} error:`, error);
  }
};

export const cachedStatus = async (
  parsed: any,
  prop1: string,
  prop2: string,
  userId: number | string,
  role: string,
) => {
  // Nếu redis lưu thẳng mảng thì parsed là array
  // Nếu redis lưu object {data: [...]}, thì lấy parsed.data
  const ordersArray = Array.isArray(parsed) ? parsed : parsed?.data;

  if (!Array.isArray(ordersArray)) {
    return null;
  }

  let data;
  if (role === "admin" || role === "auditor" || role === "manager") {
    data = ordersArray.filter((order) => [prop1, prop2].includes(order.status));
  } else {
    data = ordersArray.filter(
      (order) => [prop1, prop2].includes(order.status) && order.userId === userId,
    );
  }

  return data.length > 0 ? data : null;
};

export function formatterStructureOrder(cell: Record<string, any>) {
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

export const getOrderByStatus = async ({
  statusList,
  userId,
  role,
  ownOnly,
}: {
  statusList: string[];
  userId: number;
  role: string;
  ownOnly?: string;
}) => {
  let whereCondition: any = { status: { [Op.in]: statusList } };
  // whereCondition["$PlanningPapers.planningId$"] = { [Op.is]: null };

  if ((role !== "admin" && role !== "auditor" && role !== "manager") || ownOnly === "true") {
    whereCondition.userId = userId;
  }

  const queryOptions = orderRepository.buildOrdersOptions({ whereCondition });

  const rows = await Order.findAll(queryOptions);
  return { data: rows };
};

export const filterUnplannedAndPartialOrders = async (orders: any[]) => {
  if (orders.length === 0) {
    return [];
  }

  const plannedOrderIds = orders
    .filter((order) => (order.PlanningPapers || []).length > 0)
    .map((order) => order.orderId);

  const transferredMap = new Map<string, number>();

  if (plannedOrderIds.length > 0) {
    const transferTotals: any[] = await InventoryTransfers.findAll({
      where: { targetId: { [Op.in]: plannedOrderIds } },
      attributes: [
        "targetId",
        [Sequelize.fn("SUM", Sequelize.col("qtyTransfers")), "totalTransferred"],
      ],
      group: ["targetId"],
      raw: true,
    });

    for (const row of transferTotals) {
      transferredMap.set(row.targetId, Number(row.totalTransferred || 0));
    }
  }

  return orders.filter((order: any) => {
    const planningPapers = order.PlanningPapers || [];
    // Chưa xếp kế hoạch (unplanned)
    if (planningPapers.length === 0) {
      return true;
    }

    // Xếp 1 phần (partial): tổng chạy kế hoạch + điều chuyển kho < số lượng sản xuất
    const totalRunningPlan = planningPapers.reduce(
      (sum: number, p: any) => sum + Number(p.runningPlan || 0),
      0,
    );
    const totalTransferred = transferredMap.get(order.orderId) || 0;
    return totalRunningPlan + totalTransferred < Number(order.quantityManufacture || 0);
  });
};

/**
 * Cắt phần prefix đơn tổng (vd: "100/26/11/D001" -> "100/26/11/D").
 */
export const extractOrderGroupPrefix = (orderId: string): string => {
  const trimmed = (orderId || "").trim();
  if (!trimmed) return "";
  const match = trimmed.match(/^(.+\/D)\d*$/);
  if (match) return match[1];
  return trimmed.replace(/\d{3}$/, "");
};
