import dotenv from "dotenv";
dotenv.config();

import { Op } from "sequelize";
import { Request, Response } from "express";
import { meiliService } from "../system/meiliService";
import { AppError } from "../../utils/appError";
import { Order } from "../../models/order/order";
import { isRollPaperMachine, MEILI_INDEX } from "../../assets/labelFields";
import { CacheKey } from "../../utils/helper/cache/cacheKey";
import { normalizeVN } from "../../utils/helper/normalizeVN";
import { MachinePaper } from "../../models/admin/machine/machinePaper";
import { PlanningBox } from "../../models/planning/planningBox";
import { safeRedis } from "../../assets/configs/connect/redis.connect";
import { CacheManager } from "../../utils/helper/cache/cacheManager";
import { runInTransaction } from "../../utils/helper/transactionHelper";
import { Customer } from "../../models/customer/customer";
import {
  escapeLike,
  isMeiliUnavailableError,
  safeMeiliSearch,
} from "../../utils/helper/meiliSearchHelper";
import { PlanningBoxTime } from "../../models/planning/planningBoxMachineTime";
import { timeOverflowPlanning } from "../../models/planning/timeOverflowPlanning";
import { calculateTimeRunning, updateSortPlanning } from "./helper/timeRunningPaper";
import { PlanningPaper } from "../../models/planning/planningPaper";
import { planningPaperRepository } from "../../repository/planning/planningPaperRepository";
import {
  mapPlanningPaperRow,
  planningPaperColumns,
} from "../../utils/mapping/planningPaperRowAndColumn";
import { exportExcelResponse } from "../../utils/helper/export/excelExporter";
import { updateStatusPaper } from "../../utils/helper/modelHelper/manufactureHelper";
import { PaperRequirements } from "../../models/planning/requirement/paperRequirements";
import { CrudHelper } from "../../repository/helper/crud.helper.repository";
import { OrderApproved } from "../../models/order/orderApproved";
import { InspectionRequest } from "../../models/qualityControl/inspection/inspection_request";
import { cancelInspectionTimers } from "../../assets/configs/queue/inspection.queue";

const devEnvironment = process.env.NODE_ENV !== "production";
const { paper } = CacheKey.planning;

const filterStatus = ["planning", "lackQty", "producing", "requested"];

export const planningPaperService = {
  //====================================PLANNING PAPER========================================
  getPlanningPaperByMachine: async (machine: string) => {
    try {
      const cacheKey = paper.machine(machine);
      const { isChanged } = await CacheManager.check(
        [
          { model: PlanningPaper },
          { model: timeOverflowPlanning, where: { planningId: { [Op.ne]: null } } },
        ],
        "planningPaper",
      );

      if (isChanged) {
        await CacheManager.clear("planningPaper");
      } else {
        const cachedData = await safeRedis.get(cacheKey);
        if (cachedData) {
          if (devEnvironment) console.log("✅ Data PlanningPaper from Redis");
          return {
            ...JSON.parse(cachedData),
            message: `get all cache planning:machine:${machine}`,
          };
        }
      }

      const data = await planningPaperService.getPlanningPaperSorted(machine);
      const totals: any = await planningPaperRepository.planningPaperTotals({
        chooseMachine: machine,
        status: { [Op.in]: filterStatus },
      });

      const responseData = {
        message: `get planning by machine: ${machine}`,
        totalPrice: totals.totalPrice,
        data,
      };

      await safeRedis.set(cacheKey, JSON.stringify(responseData), "EX", 1800);

      return responseData;
    } catch (error) {
      if (error instanceof AppError) throw error;
      console.error("❌ get planning paper by machine failed:", error);
      throw AppError.ServerError(error);
    }
  },

  //get sort planning
  getPlanningPaperSorted: async (machine: string) => {
    try {
      const { rows: data } = await planningPaperRepository.getPlanningPaper({
        whereCondition: { chooseMachine: machine, status: { [Op.in]: filterStatus } },
      });
      const allPlannings = planningPaperService.applyPlanningSortAndOverflow(data);

      return allPlannings;
    } catch (error) {
      console.error("Error fetching planning by machine:", error);
      throw AppError.ServerError(error);
    }
  },

  //helper function: sắp xếp planning paper theo sortPlanning + ghepKho, sau đó gộp overflow vào sau đơn gốc
  applyPlanningSortAndOverflow: (data: any[]) => {
    // Phân loại
    const withSort = data.filter((item: any) => item.sortPlanning !== null);
    const noSort = data.filter((item: any) => item.sortPlanning === null);

    // Sắp xếp đơn có sortPlanning (sắp tăng)
    withSort.sort((a, b) => (a.sortPlanning ?? 0) - (b.sortPlanning ?? 0));

    // Sắp xếp đơn chưa có sortPlanning (sắp giảm theo ghepKho)
    noSort.sort((a, b) => (b.ghepKho ?? 0) - (a.ghepKho ?? 0));

    const sortedPlannings = [...withSort, ...noSort];

    // Gộp overflow vào liền sau đơn gốc
    const allPlannings: any[] = [];
    const overflowRemoveFields = ["runningPlan", "quantityManufacture"];

    sortedPlannings.forEach((planning) => {
      const planningJson = typeof planning.toJSON === "function" ? planning.toJSON() : planning;

      const original = {
        ...planningJson,
        timeRunning: planning.timeRunning,
        dayStart: planning.dayStart,
      };
      allPlannings.push(original);

      if (planning.timeOverFlow) {
        const overflow: any = { ...planningJson };
        overflow.isOverflow = true;
        overflow.dayStart = planning.timeOverFlow.overflowDayStart;
        overflow.timeRunning = planning.timeOverFlow.overflowTimeRunning;
        overflow.dayCompleted = planning.timeOverFlow.overflowDayCompleted;

        overflowRemoveFields.forEach((f) => delete overflow[f]);
        if (overflow.Order) {
          ["quantityManufacture", "totalPrice", "totalPriceVAT"].forEach(
            (item) => delete overflow.Order[item],
          );
        }
        allPlannings.push(overflow);
      }
    });

    return allPlannings;
  },

  getPlanningByField: async ({
    machine,
    field,
    keyword,
  }: {
    machine: string;
    field: string;
    keyword: string;
  }) => {
    try {
      const validFields = ["orderId", "customerName", "ghepKho"];
      if (!validFields.includes(field)) {
        throw AppError.BadRequest(`Field '${field}' is not supported for search`, "INVALID_FIELD");
      }

      let planningIds: number[] = [];
      let isDegraded = false;

      try {
        const searchResult = await safeMeiliSearch("planningPapers", keyword, {
          attributesToSearchOn: [field],
          attributesToRetrieve: ["planningId"],
          filter: `chooseMachine = "${machine}" AND status IN ${JSON.stringify(filterStatus)}`,
          limit: 100,
        });
        planningIds = searchResult.hits.map((hit: any) => hit.planningId);
      } catch (err) {
        // Fallback sang MySQL (Sequelize ORM, giới hạn 100 bản ghi) khi Meilisearch lỗi
        if (!isMeiliUnavailableError(err)) throw err;

        isDegraded = true;
        const trimmed = (keyword || "").trim();
        const escaped = escapeLike(trimmed);
        const whereCondition: any = {
          chooseMachine: machine,
          status: { [Op.in]: filterStatus },
        };
        const include: any[] = [];

        if (field === "orderId") {
          whereCondition.orderId = { [Op.like]: `${escaped}%` };
        } else if (field === "ghepKho") {
          const numVal = Number(trimmed);
          if (!trimmed || Number.isNaN(numVal)) {
            return { message: "No planning papers found", data: [], isDegraded: true };
          }
          whereCondition.ghepKho = numVal;
        } else if (field === "customerName") {
          include.push({
            model: Order,
            attributes: [],
            required: true,
            include: [
              {
                model: Customer,
                attributes: [],
                where: { customerName: { [Op.like]: `%${escaped}%` } },
                required: true,
              },
            ],
          });
        }

        const matched = await PlanningPaper.findAll({
          attributes: ["planningId"],
          where: whereCondition,
          include,
          order: [["planningId", "DESC"]],
          limit: 100,
        });
        planningIds = matched.map((m) => m.planningId);
      }

      if (!planningIds || planningIds.length === 0) {
        return {
          message: "No planning papers found",
          data: [],
          ...(isDegraded ? { isDegraded: true } : {}),
        };
      }

      //query db
      const { rows } = await planningPaperRepository.getPlanningPaper({
        whereCondition: { planningId: { [Op.in]: planningIds } },
      });

      // Sắp xếp lại thứ tự của SQL theo đúng thứ tự của Meilisearch
      const finalData = planningIds
        .map((id) => rows.find((p) => p.planningId === id))
        .filter(Boolean);

      return {
        message: isDegraded
          ? `Search by ${field} from MySQL fallback`
          : `Search by ${field} from Meilisearch & DB`,
        data: finalData,
        ...(isDegraded ? { isDegraded: true } : {}),
      };
    } catch (error) {
      if (error instanceof AppError) throw error;
      console.error(`Failed to get planning paper by ${field}`, error);
      throw AppError.ServerError(error);
    }
  },

  changeMachinePlanning: async (planningIds: number[], newMachine: string) => {
    try {
      return await runInTransaction(async (transaction) => {
        const targetMachine = newMachine?.trim();
        if (!targetMachine) {
          throw AppError.BadRequest("newMachine is required", "INVALID_MACHINE");
        }

        const machineExists = await MachinePaper.findOne({
          where: { machineName: targetMachine },
          attributes: ["machineId"],
          transaction,
        });
        if (!machineExists) {
          throw AppError.BadRequest(`Invalid machine: ${newMachine}`, "INVALID_MACHINE");
        }

        const plannings = await planningPaperRepository.getPapersById({
          planningIds,
          options: { include: [{ model: Order, attributes: ["flute"] }] },
          transaction,
        });

        if (plannings.length === 0) {
          throw AppError.NotFound("planning not found", "PLANNING_NOT_FOUND");
        }

        const hasOneLayer = plannings.some((p) => (p.Order?.flute ?? "").trim().startsWith("1"));
        if (hasOneLayer && !isRollPaperMachine(targetMachine)) {
          throw AppError.BadRequest(
            "Đơn 1 lớp chỉ được chạy ở Máy Quấn Cuồn",
            "INVALID_MACHINE_FOR_FLUTE",
          );
        }

        for (const planning of plannings) {
          planning.chooseMachine = targetMachine;
          planning.sortPlanning = null;

          await planning.save({ transaction });
        }

        //--------------------MEILISEARCH-----------------------
        const dataForMeili = plannings.map((p) => ({
          planningId: p.planningId,
          chooseMachine: targetMachine,
        }));

        await meiliService.syncOrUpdateMeiliData({
          indexKey: MEILI_INDEX.PLANNING_PAPERS,
          data: dataForMeili,
          transaction,
          isUpdate: true,
        });

        return { message: "Change machine complete", plannings };
      });
    } catch (error) {
      if (error instanceof AppError) throw error;
      console.error("❌ change machine failed:", error);
      throw AppError.ServerError(error);
    }
  },

  completePlanningPaper: async (planningId: number | number[], forceComplete: boolean = false) => {
    const result = await updateStatusPaper({
      planningId,
      targetStatus: "complete",
      extraValidator: (papers) => {
        for (const p of papers) {
          if (forceComplete) {
            const runningPlan = p.runningPlan ?? 0;
            if (runningPlan !== 0) {
              throw AppError.BadRequest(
                `Đơn ${p.orderId} còn số lượng chưa sản xuất`,
                "PLANNING_NOT_PRODUCED",
              );
            }
          } else {
            if (p.status !== "requested") {
              throw AppError.BadRequest(
                `Đơn ${p.orderId} chưa được yêu cầu hoàn thành`,
                "PLANNING_NOT_REQUESTED",
              );
            }

            if ((p.qtyProduced ?? 0) < p.runningPlan) {
              throw AppError.BadRequest(
                `Đơn ${p.orderId} sản xuất thiếu số lượng`,
                "LACK_QUANTITY",
              );
            }
          }
        }
      },
    });

    // Kiểm tra xem QC có tới tiếp nhận kiểm tra chưa:
    // Nếu có yêu cầu kiểm tra đang ở trạng thái "pending" (chưa tiếp nhận), đánh dấu result: false để ghi nhận lỗi cho QC
    const ids = Array.isArray(planningId) ? planningId : [planningId];
    const pendingInspections = await InspectionRequest.findAll({
      where: {
        planningId: { [Op.in]: ids },
        status: "pending",
      },
    });

    if (pendingInspections.length > 0) {
      const pendingIds = pendingInspections.map((ins) => ins.inspectionId);
      await InspectionRequest.update(
        { result: false },
        { where: { inspectionId: { [Op.in]: pendingIds } } },
      );

      for (const ins of pendingInspections) {
        await cancelInspectionTimers(ins.inspectionId).catch((err) =>
          console.error("Error cancelling inspection timer:", err),
        );
      }
    }

    return result;
  },

  pauseOrAcceptLackQtyPLanning: async ({
    planningIds,
    newStatus,
    username,
  }: {
    planningIds: number[];
    newStatus: string;
    username: string;
  }) => {
    try {
      return await runInTransaction(async (transaction) => {
        const plannings = await planningPaperRepository.getPapersById({ planningIds, transaction });
        if (plannings.length === 0) {
          throw AppError.NotFound("planning not found", "PLANNING_NOT_FOUND");
        }

        if (newStatus !== "complete") {
          for (const planning of plannings) {
            if (planning.orderId) {
              const order = await CrudHelper.findOne({
                model: Order,
                where: { orderId: planning.orderId },
                options: { transaction },
              });

              if (order) {
                //case: cancel planning -> status:reject order
                //if qtyProduced = 0 -> status:reject order -> delete planning paper&box -> minus debt of customer
                if (newStatus === "reject") {
                  if ((planning.qtyProduced ?? 0) > 0) {
                    throw AppError.Conflict(
                      `Không thể dừng đơn hàng đã có số lượng`,
                      "CANNOT_REJECT_PRODUCED_PLANNING",
                    );
                  }

                  // Trả order về reject
                  await Promise.all([
                    CrudHelper.updateData({
                      model: order,
                      data: { status: newStatus },
                      options: { transaction },
                    }),
                    CrudHelper.createData({
                      model: OrderApproved,
                      data: {
                        approvedBy: username,
                        action: "RETURNED",
                        orderId: order.orderId,
                      },
                      transaction,
                    }),
                  ]);

                  // Trừ công nợ khách hàng
                  // const customer = await planningRepository.findOne(
                  //   Customer,
                  //   { customerId: order.customerId },
                  //   { attributes: ["customerId", "debtCurrent"] }
                  // );

                  // if (customer) {
                  //   let debtAfter = (customer.debtCurrent || 0) - order.totalPrice;
                  //   if (debtAfter < 0) debtAfter = 0; //tránh âm tiền

                  //   await planningRepository.updateData(customer, { debtCurrent: debtAfter });
                  // }

                  // Xoá dữ liệu phụ thuộc
                  const dependents = await planningPaperRepository.getBoxByPlanningId(
                    planning.planningId,
                    transaction,
                  );

                  for (const box of dependents) {
                    await CrudHelper.deleteData({
                      model: PlanningBoxTime,
                      where: { planningBoxId: box.planningBoxId },
                      transaction,
                    });

                    await box.destroy({ transaction });
                  }

                  //xóa planning paper
                  const deletedId = planning.planningId;
                  await planning.destroy({ transaction });

                  //--------------------MEILISEARCH-----------------------
                  await meiliService.deleteMeiliData({
                    indexKey: MEILI_INDEX.PLANNING_PAPERS,
                    idOrIds: deletedId,
                    transaction,
                  });
                  await meiliService.syncOrUpdateMeiliData({
                    indexKey: MEILI_INDEX.ORDERS,
                    data: { orderSortValue: order.orderSortValue, status: newStatus },
                    isUpdate: true,
                    transaction,
                  });
                }
                //case pause planning -> status:accept or stop order
                //if qtyProduced = 0 -> delete planning paper&box -> status:accept order
                //if qtyProduced > 0 -> status:stop order -> status:stop planning paper&box
                else if (newStatus === "stop") {
                  const hasOutbound = await planningPaperRepository.countObDetailByPlanningId(
                    planning.planningId,
                    transaction,
                  );

                  if (hasOutbound > 0) {
                    throw AppError.Conflict(
                      `Không thể hủy đơn ${planning.orderId} vì đã được xuất kho`,
                      "PLANNING_HAS_OUTBOUND_DETAILS",
                    );
                  }

                  const dependents = await planningPaperRepository.getBoxByPlanningId(
                    planning.planningId,
                    transaction,
                  );

                  if ((planning.qtyProduced ?? 0) > 0) {
                    await CrudHelper.updateData({
                      model: order,
                      data: { status: newStatus },
                      options: { transaction },
                    });

                    await CrudHelper.updateData({
                      model: planning,
                      data: { status: newStatus },
                      options: { transaction },
                    });

                    for (const box of dependents) {
                      await CrudHelper.updateData({
                        model: PlanningBoxTime,
                        data: { status: newStatus },
                        options: { where: { planningBoxId: box.planningBoxId }, transaction },
                      });
                    }

                    //--------------------MEILISEARCH-----------------------
                    await meiliService.syncOrUpdateMeiliData({
                      indexKey: MEILI_INDEX.PLANNING_PAPERS,
                      data: { planningId: planning.planningId, status: newStatus },
                      transaction,
                      isUpdate: true,
                    });
                    await meiliService.syncOrUpdateMeiliData({
                      indexKey: MEILI_INDEX.ORDERS,
                      data: { orderSortValue: order.orderSortValue, status: newStatus },
                      transaction,
                      isUpdate: true,
                    });
                  } else {
                    await CrudHelper.updateData({
                      model: order,
                      data: { status: "accept" },
                      options: { transaction },
                    });

                    for (const box of dependents) {
                      await CrudHelper.deleteData({
                        model: PlanningBoxTime,
                        where: { planningBoxId: box.planningBoxId },
                        transaction,
                      });

                      await box.destroy({ transaction });
                    }

                    const deletedId = planning.planningId;
                    await planning.destroy({ transaction });
                    await CacheManager.clear("orderAccept");

                    //--------------------MEILISEARCH-----------------------
                    await meiliService.deleteMeiliData({
                      indexKey: MEILI_INDEX.PLANNING_PAPERS,
                      idOrIds: deletedId,
                      transaction,
                    });
                    await meiliService.syncOrUpdateMeiliData({
                      indexKey: MEILI_INDEX.ORDERS,
                      data: { orderSortValue: order.orderSortValue, status: "accept" },
                      transaction,
                      isUpdate: true,
                    });
                  }
                }
              }
            }
          }
        } else {
          // complete -> accept lack of qty
          for (const planning of plannings) {
            if (planning.sortPlanning === null) {
              throw AppError.BadRequest(
                "Không thể hoàn thành đơn hàng chưa được sắp xếp",
                "CANNOT_COMPLETE_WITHOUT_SORT",
              );
            }

            if (planning.status !== "requested") {
              throw AppError.BadRequest(
                `Đơn ${planning.orderId} chưa được yêu cầu hoàn thành`,
                "PLANNING_NOT_REQUESTED",
              );
            }

            planning.status = newStatus;
            await planning.save({ transaction });

            if (planning.hasOverFlow) {
              await CrudHelper.updateData({
                model: timeOverflowPlanning,
                data: { status: newStatus },
                options: { where: { planningId: planning.planningId }, transaction },
              });
            }

            const [planningBox, requirement] = await Promise.all([
              CrudHelper.findOne({
                model: PlanningBox,
                where: { planningId: planning.planningId },
                options: { transaction },
              }),
              CrudHelper.findOne({
                model: PaperRequirements,
                where: { planningId: planning.planningId },
                options: { transaction },
              }),
            ]);

            //update qty produced for planning box
            if (planningBox) {
              await CrudHelper.updateData({
                model: PlanningBoxTime,
                data: { runningPlan: planning.qtyProduced ?? 0 },
                options: { where: { planningBoxId: planningBox.planningBoxId }, transaction },
              });
            }

            //complete paper requirement
            if (requirement && requirement.status !== "COMPLETED") {
              await CrudHelper.updateData({
                model: requirement,
                data: { status: "COMPLETED" },
                options: { transaction },
              });
            }

            //--------------------MEILISEARCH-----------------------
            await meiliService.syncOrUpdateMeiliData({
              indexKey: MEILI_INDEX.PLANNING_PAPERS,
              data: { planningId: planning.planningId, status: newStatus },
              transaction,
              isUpdate: true,
            });
          }
        }

        return { message: "Update status planning successfully" };
      });
    } catch (error) {
      if (error instanceof AppError) throw error;
      console.error("error pause or accept planning", error);
      throw AppError.ServerError(error);
    }
  },

  updateIndex_TimeRunning: async ({
    updateIndex,
    machine,
    dayStart,
    timeStart,
    totalTimeWorking,
  }: {
    updateIndex: any[];
    machine: string;
    dayStart: string | Date;
    timeStart: string;
    totalTimeWorking: number;
  }) => {
    try {
      return await runInTransaction(async (transaction) => {
        // Cập nhật sortPlanning
        await updateSortPlanning(updateIndex, transaction);

        // Lấy lại danh sách đã update
        const plannings = await planningPaperRepository.getPapersByUpdateIndex(
          updateIndex,
          transaction,
        );

        // Lấy thông tin máy
        if (!machine?.trim()) {
          throw AppError.BadRequest("machine is required", "INVALID_MACHINE");
        }
        const machineInfo = await MachinePaper.findAll({
          where: { machineName: machine },
          transaction,
        });
        if (machineInfo.length === 0) {
          throw AppError.NotFound("Machine not found", "MACHINE_NOT_FOUND");
        }

        // console.log(`machineInfo: ${JSON.stringify(machineInfo)}`);

        const machineMap = {
          m2: machineInfo.find((m) => m.type === "M2"),
          kg: machineInfo.find((m) => m.type === "Kg"),
        };

        // console.log(`machine map: ${JSON.stringify(machineMap)}`);
        // console.log(`==========================================`);

        // Tính toán thời gian chạy
        const updatedPlannings = await calculateTimeRunning({
          plannings,
          machineMap,
          machine,
          dayStart,
          timeStart,
          totalTimeWorking,
          transaction,
        });

        return {
          message: "Cập nhật sortPlanning + tính thời gian thành công",
          data: updatedPlannings,
        };
      });
    } catch (error) {
      if (error instanceof AppError) throw error;
      console.error("Error in updateIndex_TimeRunning:", error);
      throw AppError.ServerError(error);
    }
  },

  addNoteToPlanning: async (planningId: number, note: string) => {
    try {
      const paper = await PlanningPaper.findByPk(planningId);
      if (!paper) {
        throw AppError.NotFound("Planning paper not found", "PLANNING_PAPER_NOT_FOUND");
      }

      await paper.update({ note });

      return { message: "Note updated successfully" };
    } catch (error) {
      if (error instanceof AppError) throw error;
      console.error("Error in addNoteToPlanning:", error);
      throw AppError.ServerError(error);
    }
  },

  //planningPaperUpdated or planningBoxUpdated
  notifyUpdatePlanning: async ({
    req,
    isPlan,
    machine,
    keyName,
    senderId,
  }: {
    req: Request;
    isPlan: boolean;
    machine: string;
    keyName: string;
    senderId?: number;
  }) => {
    try {
      const roomName = `machine_${machine.toLowerCase().replace(/\s+/g, "_")}`;

      let item: any = {};
      isPlan
        ? (item = {
            isPlan,
            from: "Kế hoạch",
            machine,
            message: `Kế hoạch cho ${machine} đã được cập nhật.`,
            senderId,
          })
        : (item = { isPlan, message: `Chỉ định sản xuất cho đơn hàng thành công`, senderId });

      req.io?.to(roomName).emit(keyName, item);

      return { message: "Đã gửi thông báo cập nhật kế hoạch" };
    } catch (error) {
      if (error instanceof AppError) throw error;
      console.error("❌Lỗi khi gửi socket:", error);
      throw AppError.ServerError(error);
    }
  },

  //export excel
  exportExcelPlanningOrder: async (res: Response, machine: string, isAll: boolean) => {
    try {
      let finalData;
      if (isAll) {
        finalData = await planningPaperService.getPlanningPaperSorted(machine);
      } else {
        const data = await planningPaperRepository.getPaperToExportFile(machine);
        finalData = planningPaperService.applyPlanningSortAndOverflow(data);
      }

      const safeMachineName = machine.replace(/\s+/g, "_");

      const showColumns = isAll
        ? planningPaperColumns
        : planningPaperColumns.filter((col) => !col.isFull);

      await exportExcelResponse(res, {
        data: finalData,
        sheetName: "Kế hoạch sản xuất",
        fileName: `KHSX_${isAll ? "all" : "partial"}_${normalizeVN(safeMachineName)}`,
        columns: showColumns,
        rows: mapPlanningPaperRow,
      });
    } catch (error) {
      if (error instanceof AppError) throw error;
      console.error("Error create inventory:", error);
      throw AppError.ServerError(error);
    }
  },
};
