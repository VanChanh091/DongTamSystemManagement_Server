import { Op } from "sequelize";
import { AppError } from "../../utils/appError";
import { Order } from "../../models/order/order";
import { dayjsUtc, VN_TZ } from "../../assets/configs/dayjs/dayjs.config";
import { meiliService } from "../system/meiliService";
import { MEILI_INDEX } from "../../assets/labelFields";
import { PlanningBox } from "../../models/planning/planningBox";
import { QcSession } from "../../models/qualityControl/qcSession";
import { PlanningPaper } from "../../models/planning/planningPaper";
import { deliveryScheduleService } from "./deliveryScheduleService";
import { runInTransaction } from "../../utils/helper/transactionHelper";
import { DeliveryRequest } from "../../models/delivery/deliveryRequest";
import { deliveryRepository } from "../../repository/deliveryRepository";
import { calculateVolume } from "../../utils/helper/modelHelper/order/orderHelpers";
import { meiliClient } from "../../assets/configs/connect/meilisearch.connect";
import { PlanningBoxTime } from "../../models/planning/planningBoxMachineTime";
import { meiliTransformer } from "../../assets/configs/meilisearch/meiliTransformer";
import { warehouseRepository } from "../../repository/warehouse/warehouseRepository";
import { planningPaperRepository } from "../../repository/planning/planningPaperRepository";

export const deliveryEstimateService = {
  getPlanningEstimateTime: async ({
    page = 1,
    pageSize = 20,
    dayStart,
    estimateTime,
    userId,
    all = "false",
  }: {
    page?: number;
    pageSize?: number;
    dayStart: Date;
    estimateTime: string;
    userId: number;
    all: string;
  }) => {
    try {
      const [endHour, endMinute] = estimateTime.split(":").map(Number);

      if (
        isNaN(endHour) ||
        isNaN(endMinute) ||
        endHour < 0 ||
        endHour > 23 ||
        endMinute < 0 ||
        endMinute > 59
      ) {
        throw AppError.BadRequest("estimateTime không hợp lệ", "INVALID_ESTIMATE_TIME");
      }

      const plannings = await deliveryRepository.getPlanningEstimateTime({ dayStart, userId, all });

      //filter
      const filtered = deliveryEstimateService.filterPlanningEstimateTime({
        plannings,
        dayStart,
        estimateTime,
      });

      const sorted = sortPlanningEstimates(filtered);

      //PAGING DATA
      const totalPlannings = sorted.length;
      const { pageData, totalPages, currentPage, startIndex } = paginateByShippingDate(
        sorted,
        page,
        pageSize,
      );

      const responseData = {
        message: "get all data paper from db",
        data: pageData,
        totalPlannings,
        totalPages,
        currentPage,
        startIndex,
      };

      // await redisCache.set(cacheKey, JSON.stringify(responseData), "EX", 3600);

      return responseData;
    } catch (error) {
      console.error("❌ get planning estimate time failed:", error);
      throw AppError.ServerError(error);
    }
  },

  getPlanningEstimateByField: async ({
    page = 1,
    pageSize = 20,
    dayStart,
    estimateTime,
    userId,
    all = "false",
    field,
    keyword,
  }: {
    page?: number;
    pageSize?: number;
    dayStart: Date;
    estimateTime: string;
    userId: number;
    all: string;
    field: string;
    keyword: string;
  }) => {
    const index = meiliClient.index("planningPapers");

    try {
      const validFields = ["orderId", "customerName"];
      if (!validFields.includes(field)) {
        throw AppError.BadRequest(`Field '${field}' is not supported for search`, "INVALID_FIELD");
      }

      let filters = [`deliveryPlanned != "delivered"`, `status NOT IN ["stop", "cancel"]`];

      if (all !== "true") {
        filters.push(`userId = ${userId}`);
      }

      // console.log(`filter: ${filters.join(" AND ")}`);
      // console.log(`keyword: ${keyword}`);

      const searchResult = await index.search(keyword, {
        filter: filters.join(" AND "),
        attributesToRetrieve: ["planningId"],
        attributesToSearchOn: [field],
        page: Number(page) || 1,
        hitsPerPage: Number(pageSize) || 25, //pageSizes
      });

      const planningIds = searchResult.hits.map((hit: any) => hit.planningId);

      // console.log(`length planningIds: ${planningIds.length}`);
      // console.log(`planningIds: ${JSON.stringify(planningIds)}`);

      if (planningIds.length === 0) {
        return {
          message: "No planning papers found",
          data: [],
          totalPlannings: 0,
          totalPages: 0,
          currentPage: page,
        };
      }

      const plannings = await deliveryRepository.getPlanningEstimateByField({
        planningIds,
        dayStart,
        all: "true",
      });
      const filtered = deliveryEstimateService.filterPlanningEstimateTime({
        plannings,
        dayStart,
        estimateTime,
      });

      const data = planningIds
        .map((id) => filtered.find((p) => p.planningId === id))
        .filter(Boolean);

      const finalData = sortPlanningEstimates(
        data.map((p: any) => {
          const plain = typeof p.get === "function" ? p.get({ plain: true }) : p;
          delete plain.PlanningBox;
          return plain;
        }),
      );

      return {
        message: `Search by ${field} from Meilisearch & DB`,
        data: finalData,
        totalPlannings: searchResult.totalHits,
        totalPages: searchResult.totalPages,
        currentPage: searchResult.page,
      };
    } catch (error) {
      console.error(`Failed to get planning estimate by ${field}`, error);
      if (error instanceof AppError) throw error;
      throw AppError.ServerError(error);
    }
  },

  filterPlanningEstimateTime: ({
    plannings,
    dayStart,
    estimateTime,
  }: {
    plannings: any[];
    dayStart: Date;
    estimateTime: string;
  }) => {
    //helper đổi giờ thành phút để so sánh
    const getProductionMinutes = (timeStr: string): number => {
      if (!timeStr) return 0;
      const [h, m] = timeStr.split(":").map(Number);
      const totalMinutesFromMidnight = h * 60 + m;

      // Nếu giờ >= 6:00 sáng -> Thuộc cùng ngày dương lịch
      if (totalMinutesFromMidnight >= 360) {
        return totalMinutesFromMidnight - 360;
      }
      // Nếu giờ < 6:00 sáng (từ 00:00 đến 05:59) -> Thuộc ngày dương lịch tiếp theo
      return totalMinutesFromMidnight + 1440 - 360;
    };
    const estimateMinutes = getProductionMinutes(estimateTime);

    return plannings.filter((paper) => {
      if (paper.status === "complete") return true;

      //check day
      if (!paper.dayStart) return false;
      const paperDate = new Date(paper.dayStart).setHours(0, 0, 0, 0);
      const targetDate = new Date(dayStart).setHours(0, 0, 0, 0);

      //if paper date < target date → show
      if (paperDate < targetDate) return true;

      // KHÔNG CÓ BOX → so paper
      if (!paper.hasBox) {
        if (!paper.timeRunning) return false;

        // console.log(`time paper: ${paperMinutes}`);
        // console.log(`compare paper: ${paperMinutes <= estimateMinutes}`);

        const paperMinutes = getProductionMinutes(paper.timeRunning);
        return paperMinutes <= estimateMinutes;
      } else {
        // CÓ BOX → so theo BOX
        const boxTimes = paper.PlanningBox?.boxTimes ?? [];

        if (boxTimes.length === 0) return false;

        // Tìm Box có phút sản xuất lớn nhất
        const latestBoxMinutes = Math.max(
          ...boxTimes.map((t: any) => getProductionMinutes(t.timeRunning)),
        );

        // console.log(`latest time box: ${latestBoxMinutes}`);
        // console.log(`compare box: ${latestBoxMinutes <= estimateMinutes}`);

        return latestBoxMinutes <= estimateMinutes;
      }
    });
  },

  registerQtyDelivery: async ({
    planningId,
    userId,
    qtyRegistered,
    note,
  }: {
    planningId: number;
    qtyRegistered: number;
    userId: number;
    note?: string;
  }) => {
    try {
      return await runInTransaction(async (transaction) => {
        if (!planningId || !qtyRegistered || qtyRegistered <= 0) {
          throw AppError.BadRequest("missing parameters", "MISSING_PARAMETERS");
        }

        const planning = await deliveryRepository.getPaperWaitingRegister(planningId, transaction);
        if (!planning) {
          throw AppError.BadRequest("Planning không tồn tại", "PLANNING_NOT_FOUND");
        }

        //calculate volume
        const volume = await calculateVolume({
          flute: planning.Order.flute ?? "",
          lengthCustomer: planning.Order.lengthPaperCustomer,
          sizeCustomer: planning.Order.paperSizeCustomer,
          quantity: qtyRegistered,
          transaction,
        });

        const request = await DeliveryRequest.create(
          {
            planningId,
            userId,
            qtyRegistered,
            volume,
            note,
            orderId: planning.orderId,
            status: "requested",
          },
          { transaction },
        );

        // Cập nhật trạng thái PlanningPaper
        await PlanningPaper.update(
          { deliveryPlanned: "pending" },
          { where: { planningId }, transaction },
        );

        //--------------------MEILISEARCH-----------------------
        const requetsCreated = await deliveryRepository.syncDeliveryRequestForMeili(
          request.requestId,
          transaction,
        );

        const planningForMeili = await planningPaperRepository.syncPaperFromOrderToMeili({
          planningId,
          transaction,
        });

        if (requetsCreated) {
          const flattenData = meiliTransformer.deliveryRequest(requetsCreated);

          await meiliService.syncOrUpdateMeiliData({
            indexKey: MEILI_INDEX.DELIVERY_REQUEST,
            data: flattenData,
            transaction,
          });

          if (planningForMeili) {
            await meiliService.syncOrUpdateMeiliData({
              indexKey: MEILI_INDEX.PLANNING_PAPERS,
              data: { planningId: planningForMeili.planningId, deliveryPlanned: "pending" },
              transaction,
              isUpdate: true,
            });
          }
        }

        return { message: "Xác nhận đăng ký giao hàng thành công" };
      });
    } catch (error) {
      console.error("❌ confirm ready delivery planning failed:", error);
      if (error instanceof AppError) throw error;
      throw AppError.ServerError(error);
    }
  },

  closePlanning: async ({
    planningIds,
    isPaper = true,
  }: {
    planningIds: number | number[];
    isPaper: boolean;
  }) => {
    try {
      return await runInTransaction(async (transaction) => {
        const idArray = Array.isArray(planningIds) ? planningIds : [planningIds];

        // Lấy dữ liệu Planning
        let papers: any[] = [];
        let boxes: any[] = [];

        if (isPaper) {
          papers = await PlanningPaper.findAll({
            where: { planningId: idArray },
            transaction,
          });
        } else {
          boxes = await PlanningBox.findAll({
            where: { planningId: idArray },
            include: [
              {
                model: PlanningBoxTime,
                as: "boxTimes",
                attributes: ["qtyProduced", "machine"],
              },
            ],
            transaction,
          });
        }

        const records = isPaper ? papers : boxes;

        if (records.length === 0) {
          throw AppError.BadRequest("Không tìm thấy dữ liệu để đóng", "PLANNING_NOT_FOUND");
        }

        // Nếu là Paper: check theo planningId
        // Nếu là Box: check theo planningBoxId (PK của bảng Box)
        const checkKey = isPaper ? "planningId" : "planningBoxId";
        const targetIds = records.map((r) => r[checkKey]);

        // Kiểm tra tổng Inbound từ Warehouse
        const inboundSums = await warehouseRepository.getInboundSumByPlanning(checkKey, targetIds);

        const inboundMap = new Map(
          inboundSums.map((item: any) => [item[checkKey], Number(item.totalInbound) || 0]),
        );

        // Validation
        const orderIds = new Set<string>(); // Dùng Set để tránh trùng lặp ID

        for (const record of records) {
          const totalInbound = inboundMap.get(record[checkKey]) || 0;

          const qtyProduced = record.qtyProduced || 0;

          const orderId = record.orderId;
          if (orderId) orderIds.add(orderId);

          // Kiểm tra đã sản xuất chưa
          if (isPaper) {
            if (qtyProduced === 0) {
              throw AppError.BadRequest(
                `Không thể đóng đơn hàng chưa sản xuất: ${orderId}`,
                "CANNOT_CLOSE_EMPTY_PAPER",
              );
            }
          } else {
            const stages = record.boxTimes || [];

            if (stages.length === 0) {
              throw AppError.BadRequest(
                `Đơn hàng ${orderId} có công đoạn chưa có công đoạn sản xuất`,
                "NO_STAGES_FOUND",
              );
            }

            for (const stage of stages) {
              if ((stage.qtyProduced || 0) <= 0) {
                throw AppError.BadRequest(
                  `Đơn ${orderId}: Công đoạn ${stage.machine} chưa có sản lượng sản xuất.`,
                  "STAGE_NOT_PRODUCED",
                );
              }
            }
          }

          // Kiểm tra đã có nhập kho chưa
          if (totalInbound <= 0) {
            throw AppError.BadRequest(
              `Đơn hàng: ${orderId} chưa được nhập kho.`,
              "NO_INBOUND_HISTORY",
            );
          }
        }

        // cập nhật trạng thái (FINALIZED)
        const query: any = { where: { planningId: planningIds }, transaction };

        if (isPaper) {
          await PlanningPaper.update(
            { statusRequest: "finalize", deliveryPlanned: "delivered" },
            query,
          );
        } else {
          await PlanningBox.update({ statusRequest: "finalize" }, query);

          // Logic Master-Detail: Update Paper cha
          await PlanningPaper.update(
            { statusRequest: "finalize", deliveryPlanned: "delivered" },
            query,
          );
        }

        // Kết thúc session QC
        await QcSession.update(
          { status: "finalized" },
          { where: { [checkKey]: targetIds }, transaction },
        );

        if (orderIds.size > 0) {
          const listOrderIds = Array.from(orderIds);

          await Order.update(
            { status: "completed" },
            { where: { orderId: listOrderIds }, transaction },
          );

          //--------------------MEILISEARCH-----------------------
          await deliveryScheduleService._syncOrderForMeili(listOrderIds, transaction);

          const papers = await planningPaperRepository.syncAllPaperToMeili({
            whereCondition: { planningId: { [Op.in]: idArray } },
            transaction,
          });

          const flattenData = papers.map(meiliTransformer.planningPaper);

          await meiliService.syncOrUpdateMeiliData({
            indexKey: MEILI_INDEX.PLANNING_PAPERS,
            data: flattenData,
            transaction,
          });
        }

        return {
          message: `Đóng đơn chờ giao thành công`,
          affectedIds: idArray,
        };
      });
    } catch (error) {
      console.error("❌ Close planning failed:", error);
      if (error instanceof AppError) throw error;
      throw AppError.ServerError(error);
    }
  },
};

const viCollator = new Intl.Collator("vi");

const getShippingDateKey = (planning: any): string => {
  const rawDate = planning?.Order?.dateRequestShipping;
  if (!rawDate) return "";
  const parsed = dayjsUtc.tz(rawDate, VN_TZ);
  return parsed.isValid() ? parsed.format("YYYY-MM-DD") : "";
};

const sortPlanningEstimates = (plannings: any[]) => {
  return [...plannings].sort((a, b) => {
    const dateA = getShippingDateKey(a);
    const dateB = getShippingDateKey(b);
    if (dateA !== dateB) {
      if (!dateA) return 1;
      if (!dateB) return -1;
      return dateA < dateB ? -1 : 1;
    }

    const nameA = (a.Order?.Customer?.customerName ?? "").toString();
    const nameB = (b.Order?.Customer?.customerName ?? "").toString();
    const nameCompare = viCollator.compare(nameA, nameB);
    if (nameCompare !== 0) return nameCompare;

    const sortA = Number(a.Order?.orderSortValue ?? 0);
    const sortB = Number(b.Order?.orderSortValue ?? 0);
    return sortA - sortB;
  });
};

const paginateByShippingDate = (sorted: any[], page: number, pageSize: number) => {
  const safePageSize = pageSize > 0 ? pageSize : 20;
  const currentPage = Math.max(1, Number(page) || 1);

  if (sorted.length === 0) {
    return { pageData: [], totalPages: 0, currentPage, startIndex: 0 };
  }

  // Gom các phần tử liên tiếp có cùng ngày giao dự kiến (đã sort theo ngày)
  const groups: any[][] = [];
  let currentKey: string | null = null;

  for (const item of sorted) {
    const key = getShippingDateKey(item);
    if (groups.length === 0 || key !== currentKey) {
      groups.push([item]);
      currentKey = key;
    } else {
      groups[groups.length - 1].push(item);
    }
  }

  // Xếp từng nhóm ngày vào trang sao cho không cắt ngang 1 ngày qua 2 trang
  const pages: any[][] = [];
  let currentItems: any[] = [];

  for (const group of groups) {
    if (currentItems.length > 0 && currentItems.length + group.length > safePageSize) {
      pages.push(currentItems);
      currentItems = [];
    }
    currentItems.push(...group);
  }
  if (currentItems.length > 0) {
    pages.push(currentItems);
  }

  let startIndex = 0;
  for (let i = 0; i < Math.min(currentPage - 1, pages.length); i++) {
    startIndex += pages[i].length;
  }

  return {
    pageData: pages[currentPage - 1] ?? [],
    totalPages: pages.length,
    currentPage,
    startIndex,
  };
};
