import dotenv from "dotenv";
dotenv.config();

import { Request } from "express";
import { Op, Transaction } from "sequelize";
import { AppError } from "../../utils/appError";
import { meiliService } from "../system/meiliService";
import { MEILI_INDEX } from "../../assets/labelFields";
import { CacheKey } from "../../utils/helper/cache/cacheKey";
import { planningBoxService } from "../planning/planningBoxService";
import { runInTransaction } from "../../utils/helper/transactionHelper";
import { planningPaperService } from "../planning/planningPaperService";
import { manufactureRepo } from "../../repository/production/manufactureRepository";
import { ReportPlanningBox } from "../../models/report/reportPlanningBox";
import { CrudHelper } from "../../repository/helper/crud.helper.repository";
import { PlanningBoxTime } from "../../models/planning/planningBoxMachineTime";
import { timeOverflowPlanning } from "../../models/planning/timeOverflowPlanning";
import { createReportPlanning } from "../../utils/helper/modelHelper/reportHelper";
import { meiliTransformer } from "../../assets/configs/meilisearch/meiliTransformer";
import { planningBoxRepository } from "../../repository/planning/planningBoxRepository";
import { aggregateReportFields } from "../../utils/helper/modelHelper/manufactureHelper";
import { mergeShiftField } from "../../utils/helper/modelHelper/planning.timeRunning.helper";
import { reportRepository } from "../../repository/production/reportRepository";

const devEnvironment = process.env.NODE_ENV !== "production";
const { box } = CacheKey.manufacture;

export const manuBoxService = {
  getPlanningBox: async (machine: string) => {
    try {
      // const cacheKey = box.machine(machine);
      // const { isChanged } = await CacheManager.check(
      //   [
      //     { model: PlanningBox },
      //     { model: PlanningBoxTime },
      //     { model: timeOverflowPlanning, where: { planningBoxId: { [Op.ne]: null } } },
      //   ],
      //   "manufactureBox",
      // );

      // if (isChanged) {
      //   await CacheManager.clear("manufactureBox");
      // } else {
      //   const cachedData = await redisCache.get(cacheKey);
      //   if (cachedData) {
      //     if (devEnvironment) console.log("✅ Data manufacture box from Redis");
      //     return {
      //       message: `get filtered cached planning:box:machine:${machine}`,
      //       data: JSON.parse(cachedData),
      //     };
      //   }
      // }

      const planning = await manufactureRepo.buildQueryManuBoxes({
        machine,
        targetStatus: { [Op.notIn]: ["complete", "stop"] },
      });

      const allPlannings: any[] = [];

      planning.forEach((planning) => {
        const original = {
          ...planning.toJSON(),
          dayStart: planning.boxTimes?.[0]?.dayStart,
        };

        // Chỉ push nếu dayStart khác null
        if (original.dayStart !== null) {
          delete original.dayStart;
          allPlannings.push(original);
        }

        if (planning.timeOverFlow && planning.timeOverFlow.length > 0) {
          planning.timeOverFlow.forEach((of) => {
            const overflowPlanning = {
              ...original,
              boxTimes: (planning.boxTimes || []).map((bt) => ({
                ...bt.dataValues,
                dayStart: of.overflowDayStart,
                dayCompleted: of.overflowDayCompleted,
                timeRunning: of.overflowTimeRunning,
              })),
            };
            allPlannings.push(overflowPlanning);
          });
        }

        return allPlannings;
      });

      // await redisCache.set(cacheKey, JSON.stringify(allPlannings), "EX", 1800);

      return { message: `get planning by machine: ${machine}`, data: allPlannings };
    } catch (error) {
      console.error("Failed to get planning box", error);
      if (error instanceof AppError) throw error;
      throw AppError.ServerError(error);
    }
  },

  addReportBox: async (planningBoxId: number, machine: string, data: any, user?: any) => {
    const {
      qtyProduced,
      dayCompleted,
      rpWasteLoss,
      shiftManagement,
      reportedBy,
      isPlanningReport,
    } = data;

    try {
      return await runInTransaction(async (transaction) => {
        if (!planningBoxId || !qtyProduced || !dayCompleted || !rpWasteLoss || !reportedBy) {
          throw AppError.BadRequest("Missing required fields", "MISSING_PARAMETERS");
        }

        const employee = await manufactureRepo.getEmployeeByCode(reportedBy, transaction);
        if (!employee) {
          throw AppError.NotFound("employee not found", "EMPLOYEE_NOT_FOUND");
        }

        // Kiểm tra user Kế hoạch (Operation)
        const isOperationPlanning =
          Boolean(isPlanningReport) &&
          (user?.role === "admin" ||
            user?.department?.toLowerCase() === "operation" ||
            user?.permissions?.includes("plan"));

        // 1. Tìm kế hoạch hiện tại
        const planning = await manufactureRepo.getBoxById(planningBoxId, machine, transaction);
        if (!planning) {
          throw AppError.NotFound("Planning not found", "PLANNING_NOT_FOUND");
        }

        // 2. Cộng dồn số lượng mới vào số đã có
        const newQtyProduced = Number(planning.qtyProduced || 0) + Number(qtyProduced || 0);
        const newQtyWasteNorm = Number(planning.rpWasteLoss || 0) + Number(rpWasteLoss || 0);

        // Kế hoạch báo cáo: lấy trực tiếp tên nhân viên kế hoạch gán vào shiftManagement
        const shiftManagementToApply = isOperationPlanning ? employee.fullName : shiftManagement;
        const mergedShift = mergeShiftField(planning.shiftManagement ?? "", shiftManagementToApply);
        const isCompletedOrder = newQtyProduced >= (planning.runningPlan || 0);

        const overflow = await CrudHelper.findOne({
          model: timeOverflowPlanning,
          where: { planningBoxId, machine },
          options: { transaction, lock: transaction?.LOCK.UPDATE },
        });

        //condition
        const isOverflowReport =
          !!overflow &&
          overflow.overflowDayStart &&
          new Date(dayCompleted) >= new Date(overflow.overflowDayStart);

        let dayReportValue;

        if (isOverflowReport) {
          await overflow?.update({ overflowDayCompleted: new Date(dayCompleted) }, { transaction });

          await CrudHelper.updateData({
            model: planning,
            data: {
              qtyProduced: newQtyProduced,
              rpWasteLoss: newQtyWasteNorm,
              shiftManagement: mergedShift,
            },
            options: { transaction },
          });

          dayReportValue = overflow?.getDataValue("overflowDayCompleted");
        } else {
          //Cập nhật kế hoạch với số liệu mới
          await CrudHelper.updateData({
            model: planning,
            data: {
              dayCompleted: new Date(dayCompleted),
              qtyProduced: newQtyProduced,
              rpWasteLoss: newQtyWasteNorm,
              shiftManagement: mergedShift,
            },
            options: { transaction },
          });

          dayReportValue = planning.getDataValue("dayCompleted");
        }

        if (!isCompletedOrder) {
          await CrudHelper.updateData({
            model: planning,
            data: { status: "lackOfQty" },
            options: { transaction },
          });
        }

        // 3. tạo report theo số lần báo cáo
        const reportCreated = await createReportPlanning({
          planning: planning.toJSON(),
          model: ReportPlanningBox,
          qtyProduced: qtyProduced,
          qtyWasteNorm: rpWasteLoss,
          dayReportValue: new Date(dayReportValue ?? ""),
          shiftManagementBox: shiftManagementToApply,
          machine: planning.machine,
          reportedBy: employee.fullName,
          totalPrice: Number(qtyProduced) * planning.PlanningBox.Order.pricePaper,
          isBox: true,
          transaction,
        });

        // 4. check công đoạn cuối của đơn hàng
        const allStages = await PlanningBoxTime.findAll({
          where: { planningBoxId },
          attributes: ["boxTimeId", "qtyProduced", "machine"],
          transaction,
        });

        let isLastStage = true;

        for (const stage of allStages) {
          if (stage.machine === machine) {
            // Đối với công đoạn hiện tại đang báo cáo, ta check theo số lượng mới sau khi cộng dồn (newQtyProduced)
            if (!newQtyProduced || Number(newQtyProduced) <= 0) {
              isLastStage = false;
              break;
            }
          } else {
            // Đối với các công đoạn khác, nếu có bất kỳ công đoạn nào chưa có số lượng (null, undefined hoặc <= 0)
            if (!stage.qtyProduced || Number(stage.qtyProduced) <= 0) {
              isLastStage = false;
              break;
            }
          }
        }

        //--------------------MEILISEARCH-----------------------
        const boxId = planning.PlanningBox.planningBoxId;
        const reportId = reportCreated.report.reportBoxId;

        await manuBoxService.syncBoxForMeili(boxId, reportId, transaction);

        return {
          message: "Add Report Production successfully",
          data: {
            planningBoxId,
            machine,
            qtyProduced: newQtyProduced,
            dayCompleted,
            shiftManagement,
            status: isCompletedOrder ? planning.status : "lackQty",
            isLastStage,
          },
        };
      });
    } catch (error) {
      console.error("Error add Report Production:", error);
      if (error instanceof AppError) throw error;
      throw AppError.ServerError(error);
    }
  },

  updateReportBox: async (planningBoxId: number, machine: string, updateData: any, user?: any) => {
    const {
      qtyProduced: newQty,
      rpWasteLoss: newWaste,
      shiftManagement,
      reportedBy,
      isPlanningReport,
    } = updateData;

    try {
      return await runInTransaction(async (transaction) => {
        if (!reportedBy) {
          throw AppError.BadRequest("Missing employee code", "MISSING_EMPLOYEE_CODE");
        }

        const employee = await manufactureRepo.getEmployeeByCode(reportedBy, transaction);
        if (!employee) {
          throw AppError.NotFound("employee not found", "EMPLOYEE_NOT_FOUND");
        }

        const isOperationPlanning =
          Boolean(isPlanningReport) &&
          (user?.role === "admin" ||
            user?.department?.toLowerCase() === "operation" ||
            user?.permissions?.includes("plan"));

        const shiftManagementToApply = isOperationPlanning ? employee.fullName : shiftManagement;

        //check report existed
        const oldReport = await manufactureRepo.getReportBoxByPlanningBoxId(
          planningBoxId,
          machine,
          transaction,
        );
        if (!oldReport) {
          throw AppError.NotFound("Report not found", "REPORT_NOT_FOUND");
        }

        const planning = await manufactureRepo.getBoxById(planningBoxId, machine, transaction);
        if (!planning) {
          throw AppError.NotFound("Planning not found", "PLANNING_NOT_FOUND");
        }

        const otherReportsSum =
          (await ReportPlanningBox.sum("qtyProduced", {
            where: {
              planningBoxId: planningBoxId,
              machine: machine,
              reportBoxId: { [Op.ne]: oldReport.reportBoxId },
            },
            transaction,
          })) || 0;

        // Tính lại lackOfQty cho bản báo cáo này
        const totalQtyProduced = Number(otherReportsSum) + Number(newQty);
        const newLackOfQty = (planning.runningPlan || 0) - totalQtyProduced;

        //update report box
        const reportUpdated = await oldReport.update(
          {
            qtyProduced: newQty,
            wasteLoss: newWaste,
            lackOfQty: newLackOfQty,
            shiftManagement: shiftManagementToApply,
            reportedBy: employee.fullName,
          },
          { transaction },
        );

        // Lấy tất cả các lần báo cáo của planning này
        const allReports = await ReportPlanningBox.findAll({
          where: { planningBoxId: planningBoxId, machine: machine },
          transaction,
        });

        // Gom chuỗi shiftProduction và shiftManagement
        const { combinedShiftManagement } = aggregateReportFields(allReports);

        // Tính tổng phế liệu từ tất cả báo cáo
        const totalQtyWaste = allReports.reduce((sum, r) => sum + Number(r.wasteLoss || 0), 0);

        await planning.update(
          {
            qtyProduced: totalQtyProduced,
            rpWasteLoss: totalQtyWaste,
            status: totalQtyProduced >= (planning.runningPlan || 0) ? planning.status : "lackOfQty",
            shiftManagement: combinedShiftManagement,
          },
          { transaction },
        );

        //--------------------MEILISEARCH-----------------------
        const boxId = planning.PlanningBox.planningBoxId;
        const reportId = reportUpdated.reportBoxId;

        await manuBoxService.syncBoxForMeili(boxId, reportId, transaction);

        return { message: "Update Report successfully", data: oldReport };
      });
    } catch (error) {
      console.error("Error update Report box:", error);
      if (error instanceof AppError) throw error;
      throw AppError.ServerError(error);
    }
  },

  syncBoxForMeili: async (boxId: number, reportBoxId: number, transaction: Transaction) => {
    try {
      //update planningBox
      const fullBox = await planningBoxRepository.syncPlanningBoxToMeili({
        whereCondition: { planningBoxId: boxId },
        transaction,
      });

      if (fullBox && fullBox.length > 0) {
        const flattenData = fullBox.map(meiliTransformer.planningBox);
        await meiliService.syncOrUpdateMeiliData({
          indexKey: MEILI_INDEX.PLANNING_BOXES,
          data: flattenData,
          transaction,
        });
      }

      //update report
      const updateReportData = await reportRepository.syncReportBoxesForMeili(
        reportBoxId,
        transaction,
      );

      if (updateReportData) {
        const flattenedReport = meiliTransformer.reportBox(updateReportData);
        await meiliService.syncOrUpdateMeiliData({
          indexKey: MEILI_INDEX.REPORT_BOXES,
          data: flattenedReport,
          transaction,
        });
      }
    } catch (error) {
      console.error("Error update meilisearch for box:", error);
      if (error instanceof AppError) throw error;
      throw AppError.ServerError(error);
    }
  },

  confirmProducingBox: async (req: Request, planningBoxId: number, machine: string, user: any) => {
    // const { role, permissions: userPermissions } = user;

    try {
      const result = await runInTransaction(async (transaction) => {
        // Lấy planning cần update
        const planning = await CrudHelper.findOne({
          model: PlanningBoxTime,
          where: { planningBoxId, machine },
          options: { transaction, lock: transaction?.LOCK.UPDATE, skipLocked: true },
        });

        if (!planning) {
          throw AppError.NotFound("Planning not found", "PLANNING_NOT_FOUND");
        }

        // check permission
        // const machineLabel = machineLabels[machine as keyof typeof machineLabels] ?? null;
        // if (!machineLabel) {
        //   throw AppError.BadRequest(`Invalid machine: ${machine}`, "INVALID_MACHINE");
        // }

        // if (role !== "admin" && role !== "manager") {
        //   if (!userPermissions.includes(machineLabel)) {
        //     throw AppError.Forbidden(
        //       `Access denied: You don't have permission to report for machine ${machine}`,
        //       "ACCESS_DENIED"
        //     );
        //   }
        // }

        // Check if already complete
        if (planning.status === "complete") {
          throw AppError.BadRequest("Planning already completed", "PLANNING_HAS_COMPLETED");
        }

        // Reset những thằng đang "producing"
        await manufactureRepo.updatePlanningBoxTime(planningBoxId, machine, transaction);

        // Update sang producing
        await CrudHelper.updateData({
          model: planning,
          data: { status: "producing" },
          options: { transaction },
        });

        //--------------------MEILISEARCH-----------------------
        const fullBox = await planningBoxRepository.syncPlanningBoxToMeili({
          whereCondition: { planningBoxId: planning.planningBoxId },
          transaction,
        });

        if (fullBox && fullBox.length > 0) {
          const flattenData = fullBox.map(meiliTransformer.planningBox);
          await meiliService.syncOrUpdateMeiliData({
            indexKey: MEILI_INDEX.PLANNING_BOXES,
            data: flattenData,
            transaction,
          });
        }

        return { message: "Confirm producing box successfully", data: planning };
      });

      // --- GỬI SOCKET SAU KHI TRANSACTION THÀNH CÔNG ---
      if (result.data) {
        await planningPaperService.notifyUpdatePlanning({
          req,
          isPlan: false,
          machine: result.data.machine,
          keyName: "planningBoxUpdated",
          senderId: user?.userId,
        });
      }

      return result;
    } catch (error) {
      console.error("Error confirming producing box:", error);
      if (error instanceof AppError) throw error;
      throw AppError.ServerError(error);
    }
  },

  updateRequestStockCheck: async (planningBoxId: number, machine: string) => {
    try {
      return await runInTransaction(async (transaction) => {
        // Lấy planning cần update
        const planningBox = await manufactureRepo.getBoxByPK(planningBoxId, machine, transaction);
        if (!planningBox) {
          throw AppError.NotFound("Planning not found", "PLANNING_NOT_FOUND");
        }

        if (planningBox.statusRequest == "requested") {
          throw AppError.BadRequest(
            "Đơn này đã yêu cầu kiểm tra rồi",
            "PLANNING_ALREADY_REQUESTED",
          );
        }

        const steps = await manufactureRepo.getAllBoxTimeById(planningBoxId, transaction);

        //check qty produced
        const checkQtyProduced = steps.some(
          (step) => step.qtyProduced == null || step.qtyProduced <= 0,
        );

        if (checkQtyProduced) {
          throw AppError.BadRequest("has step quantiy equal zero", "STEP_QUANTITY_EQUAL_ZERO");
        }

        await planningBox.update({ statusRequest: "requested" }, { transaction });
        await planningBox.boxTimes?.[0].update({ isRequest: true }, { transaction });

        return { message: "Yêu cầu nhập kho đã được gửi" };
      });
    } catch (error) {
      console.error("Error confirming producing box:", error);
      if (error instanceof AppError) throw error;
      throw AppError.ServerError(error);
    }
  },

  requestCompletePlanningBox: async (planningBoxId: number | number[], machine: string) => {
    return await planningBoxService._updateStatusBox(
      planningBoxId,
      machine,
      "requested",
      (boxTimes) => {
        // Kiểm tra sl từng đơn
        for (const box of boxTimes) {
          const { qtyProduced, status } = box;

          if (status === "requested") {
            throw AppError.BadRequest(
              `Đơn hàng ${box.PlanningBox.orderId} đã được yêu cầu hoàn thành rồi`,
              "PLANNING_ALREADY_REQUESTED",
            );
          }

          if ((qtyProduced ?? 0) === 0) {
            throw AppError.BadRequest(
              `Đơn hàng ${box.PlanningBox.orderId} chưa có số lượng sản xuất`,
              "PLANNING_NO_PRODUCED_QUANTITY",
            );
          }
        }
      },
    );
  },

  //confirm fixed err from qc check
  confirmFixedErr: async (planningBoxId: number, machine: string) => {
    try {
      return await runInTransaction(async (transaction) => {
        const planningBoxTime = await PlanningBoxTime.findOne({
          where: { planningBoxId, machine },
          transaction,
        });
        if (!planningBoxTime) {
          throw AppError.NotFound("Planning Box Time not found", "PLANNING_BOX_TIME_NOT_FOUND");
        }

        if (planningBoxTime.statusCheck !== "failed") {
          throw AppError.BadRequest(
            "Chỉ có thể xác nhận cho công đoạn đang bị lỗi",
            "PLANNING_NOT_FAILED",
          );
        }

        await planningBoxTime.update({ statusCheck: "fixed" }, { transaction });

        return { message: "Confirm fixed error successfully" };
      });
    } catch (error) {
      console.error("Error confirming fixed error:", error);
      if (error instanceof AppError) throw error;
      throw AppError.ServerError(error);
    }
  },
};
