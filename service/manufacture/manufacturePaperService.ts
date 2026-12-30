import dotenv from "dotenv";
dotenv.config();

import { Request } from "express";
import { Op, Transaction } from "sequelize";
import { AppError } from "../../utils/appError";
import { Order } from "../../models/order/order";
import { meiliService } from "../system/meiliService";
import { MEILI_INDEX } from "../../assets/labelFields";
import { RequestType } from "../notification/requestType";
import { PlanningBox } from "../../models/planning/planningBox";
import { PlanningPaper } from "../../models/planning/planningPaper";
import { planningPaperService } from "../planning/planningPaperService";
import { runInTransaction } from "../../utils/helper/transactionHelper";
import { manufactureRepo } from "../../repository/production/manufactureRepository";
import { NotificationModel } from "../../models/notification/notification";
import { ReportPlanningPaper } from "../../models/report/reportPlanningPaper";
import { UserNotifications } from "../../models/notification/userNotifications";
import { timeOverflowPlanning } from "../../models/planning/timeOverflowPlanning";
import { createReportPlanning } from "../../utils/helper/modelHelper/reportHelper";
import { meiliTransformer } from "../../assets/configs/meilisearch/meiliTransformer";
import { cancelInspectionTimers } from "../../assets/configs/queue/inspection.queue";
import { mergeShiftField } from "../../utils/helper/modelHelper/planning.timeRunning.helper";
import { InspectionRequest } from "../../models/qualityControl/inspection/inspection_request";
import {
  aggregateReportFields,
  assertPaperMachinePermission,
  updateStatusPaper,
} from "../../utils/helper/modelHelper/manufactureHelper";
import { CrudHelper } from "../../repository/helper/crud.helper.repository";
import { InventoryWipSheets } from "../../models/warehouse/inventory/inventory_wip_sheets";
import { InventoryTransfers } from "../../models/warehouse/inventory/inventoryTransfers";
import { reportRepository } from "../../repository/production/reportRepository";

export const manuPaperService = {
  getPlanningPaper: async ({
    machine,
    filterType = "all",
  }: {
    machine: string;
    filterType: string;
  }) => {
    try {
      const planning = await manufactureRepo.getManufacturePaper(machine, filterType);

      const allPlannings: any[] = [];
      const overflowRemoveFields = ["runningPlan", "quantityManufacture"];

      planning.forEach((planning) => {
        const original = {
          ...planning.toJSON(),
          timeRunning: planning.timeRunning,
          dayStart: planning.dayStart,
        };
        allPlannings.push(original);

        if (planning.timeOverFlow) {
          const overflow: any = { ...planning.toJSON() };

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

      return {
        message: `get planning paper by machine: ${machine}`,
        data: allPlannings,
      };
    } catch (error) {
      if (error instanceof AppError) throw error;
      console.error("Failed to get planning paper", error);
      throw AppError.ServerError(error);
    }
  },

  getPaperByDateAndShift: async ({
    machine,
    dayCompleted,
    shiftProduction,
  }: {
    machine: string;
    dayCompleted: Date;
    shiftProduction: "Ca 1" | "Ca 2" | "Ca 3";
  }) => {
    try {
      if (!machine || !dayCompleted || !shiftProduction) {
        throw AppError.BadRequest("Missing required parameters", "MISSING_PARAMETERS");
      }

      const plannings = await manufactureRepo.getPlanningByDateAndShift({
        machine,
        dayCompleted,
        shiftProduction,
      });

      // console.log(`length: ${plannings.length}`);
      // console.log(`plannings: ${JSON.stringify(plannings)}`);

      if (plannings.length === 0) {
        return { message: "No planning papers found", data: [] };
      }

      return { message: "Get planning papers by date and shift successfully", data: plannings };
    } catch (error) {
      if (error instanceof AppError) throw error;
      console.error("Error get paper by date:", error);
      throw AppError.ServerError(error);
    }
  },

  addReportPaper: async ({
    planningId,
    data,
    user,
  }: {
    planningId: number;
    data: any;
    user: any;
  }) => {
    const { role, department, permissions: userPermissions = [] } = user;
    const { qtyProduced, dayCompleted, reportedBy, isPlanningReport, ...otherData } = data;

    try {
      const inspectionIdsToCancel: number[] = [];

      const result = await runInTransaction(async (transaction) => {
        if (!planningId || !qtyProduced || !dayCompleted) {
          throw AppError.BadRequest("Missing required fields", "MISSING_PARAMETERS");
        }

        const employee = await manufactureRepo.getEmployeeByCode(reportedBy, transaction);
        if (!employee) {
          throw AppError.NotFound("employee not found", "EMPLOYEE_NOT_FOUND");
        }

        // Kiểm tra user Kế hoạch (Operation)
        const isOperationPlanning =
          Boolean(isPlanningReport) &&
          (role === "admin" ||
            department?.toLowerCase() === "operation" ||
            userPermissions.includes("plan"));

        // Tìm kế hoạch hiện tại
        const planning = await manufactureRepo.getPapersById(planningId, transaction);
        if (!planning) {
          throw AppError.NotFound("planning not found", "PLANNING_NOT_FOUND");
        }

        //check permission for machine (bỏ qua nếu là kế hoạch báo cáo)
        await assertPaperMachinePermission({
          machine: planning.chooseMachine,
          role,
          userPermissions,
          skipPermissionCheck: isOperationPlanning,
          denyMode: "unauthorized",
          denyMessage: `Access denied: You don't have permission to report for machine ${planning.chooseMachine}`,
          transaction,
        });

        // Cộng dồn số lượng mới vào số đã có
        const newQtyProduced = Number(planning.qtyProduced || 0) + Number(qtyProduced || 0);
        const isCompleted = newQtyProduced >= planning.runningPlan;

        // Logic Overflow
        const isOverflowReport =
          planning.hasOverFlow &&
          planning.timeOverFlow &&
          new Date(dayCompleted) >= new Date(planning.timeOverFlow?.overflowDayStart ?? "");

        let overflow, dayReportValue;

        if (planning.hasOverFlow) {
          overflow = await CrudHelper.findOne({
            model: timeOverflowPlanning,
            where: { planningId },
            options: { transaction, lock: transaction?.LOCK.UPDATE },
          });

          if (!overflow) {
            throw AppError.NotFound("Overflow plan not found", "OVERFLOW_PLAN_NOT_FOUND");
          }
        }

        dayReportValue = new Date(dayCompleted);
        if (isOverflowReport) {
          await overflow?.update({ overflowDayCompleted: dayReportValue }, { transaction });
        }

        // Merge shift fields
        let updatedShiftProduction = mergeShiftField(
          planning.shiftProduction || "",
          otherData.shiftProduction,
        );

        // Kế hoạch báo cáo: lấy trực tiếp tên nhân viên kế hoạch gán vào shiftManagement
        const shiftManagementToApply = isOperationPlanning
          ? employee.fullName
          : otherData.shiftManagement;

        let updatedShiftManagement = mergeShiftField(
          planning.shiftManagement || "",
          shiftManagementToApply,
        );

        await CrudHelper.updateData({
          model: planning,
          data: {
            qtyProduced: newQtyProduced,
            status: isCompleted ? planning.status : "lackQty",
            dayCompleted: isOverflowReport ? planning.dayCompleted : dayReportValue,
            shiftProduction: updatedShiftProduction,
            shiftManagement: updatedShiftManagement,
          },
          options: { transaction },
        });

        //update qty for planning box
        if (planning.hasBox) {
          const planningBox = await CrudHelper.findOne({
            model: PlanningBox,
            where: { orderId: planning.orderId, planningId: planning.planningId },
            options: { transaction, lock: transaction?.LOCK.UPDATE },
          });
          if (!planningBox) {
            throw AppError.NotFound("PlanningBox not found", "PLANNING_BOX_NOT_FOUND");
          }

          await planningBox.update({ qtyPaper: newQtyProduced }, { transaction });
        }

        //check qty to change status order
        const [allPlans, totalTransferredRaw] = await Promise.all([
          manufactureRepo.getPapersByOrderId(planning.orderId, transaction),
          InventoryTransfers.sum("qtyTransfers", {
            where: { targetId: planning.orderId },
            transaction,
          }),
        ]);

        const totalQtyProduced = allPlans.reduce((sum, p) => sum + Number(p.qtyProduced || 0), 0);
        const totalTransferred = Number(totalTransferredRaw || 0);
        const quantityManufacture = planning.Order?.quantityManufacture || 0;

        //update status if enough qty
        if (totalQtyProduced + totalTransferred >= quantityManufacture) {
          await CrudHelper.updateData({
            model: Order,
            data: { status: "planning" },
            options: { where: { orderId: planning.orderId }, transaction },
          });
        }

        // tạo report theo số lần báo cáo
        if (isOperationPlanning) {
          otherData.shiftManagement = employee.fullName;
        }

        const reportCreated = await createReportPlanning({
          planning: planning.toJSON(),
          model: ReportPlanningPaper,
          qtyProduced,
          dayReportValue,
          reportedBy: employee.fullName,
          totalPrice: Number(qtyProduced) * planning.Order.pricePaper,
          otherData,
          transaction,
        });

        // Kiểm tra nếu có InspectionRequest nào đang pending -> chuyển sang missing và result: false
        const pendingRequests = await InspectionRequest.findAll({
          where: { planningId, status: "pending" },
          transaction,
        });

        if (pendingRequests.length > 0) {
          const pendingIds = pendingRequests.map((r) => r.inspectionId);
          inspectionIdsToCancel.push(...pendingIds);
          await InspectionRequest.update(
            { status: "missing", result: false },
            { where: { planningId, status: "pending" }, transaction },
          );

          // Dọn dẹp toàn bộ thông báo của các yêu cầu này thành isRead: true cho tất cả QC
          try {
            const relatedNotifs = await NotificationModel.findAll({
              where: {
                type: { [Op.in]: [RequestType.INSPECTION_REQUEST, RequestType.INSPECTION_REMIND] },
                payload: { inspectionId: { [Op.in]: pendingIds } },
              },
              attributes: ["notificationId"],
              transaction,
            });
            if (relatedNotifs.length > 0) {
              const notifIds = relatedNotifs.map((n) => n.notificationId);
              await UserNotifications.update(
                { isRead: true },
                { where: { notificationId: { [Op.in]: notifIds } }, transaction },
              );
            }
          } catch (notifErr) {
            console.error("Lỗi cập nhật isRead thông báo khi báo cáo số lượng:", notifErr);
          }
        }

        //chuyển sang trang chờ kiểm
        await planning.update({ statusRequest: "requested" }, { transaction });

        //update inventory wip sheet
        const unitPrice = Number(planning.Order?.pricePaper || 0);
        const producedThisTurn = Number(qtyProduced || 0);

        const invWipSheet = await manufactureRepo.getInvWipSheetByPlanningId(
          planning.planningId,
          transaction,
        );

        if (invWipSheet) {
          //TH: QC chưa nhập kho -> Cộng dồn số lượng
          const updatedProduced = Number(invWipSheet.qtyProduced || 0) + producedThisTurn;
          const updatedRemaining = Number(invWipSheet.qtyRemaining || 0) + producedThisTurn;

          await invWipSheet.update(
            {
              qtyProduced: updatedProduced,
              qtyRemaining: updatedRemaining,
              totalPrice: updatedProduced * unitPrice,
            },
            { transaction },
          );
        } else {
          //TH: QC đã nhập kho -> Tạo bản ghi mới để giữ nguyên lịch sử
          await InventoryWipSheets.create(
            {
              planningId: planning.planningId,
              orderId: planning.orderId,
              qtyProduced: producedThisTurn,
              qtyRemaining: producedThisTurn,
              unitPrice,
              totalPrice: producedThisTurn * unitPrice,
            },
            { transaction },
          );
        }

        //--------------------MEILISEARCH-----------------------
        const reportId = reportCreated.report.reportPaperId;
        await manuPaperService.syncPaperForMeili({ reportId, planningData: planning, transaction });

        return {
          message: "Add Report Production successfully",
          data: {
            planningId,
            qtyProduced: newQtyProduced,
            dayCompleted,
            ...otherData,
          },
        };
      });

      // Hủy BullMQ timer ngoài transaction MySQL (chạy song song để tránh cộng dồn độ trễ khi LAN chập chờn)
      if (inspectionIdsToCancel.length > 0) {
        await Promise.allSettled(
          inspectionIdsToCancel.map((inspectionId) => cancelInspectionTimers(inspectionId)),
        );
      }

      return result;
    } catch (error) {
      if (error instanceof AppError) throw error;
      console.error("Error add Report paper:", error);
      throw AppError.ServerError(error);
    }
  },

  updateReportPaper: async ({
    planningId,
    updateData,
    user,
  }: {
    planningId: number;
    updateData: any;
    user: any;
  }) => {
    const { role, department, permissions: userPermissions = [] } = user;
    const { qtyProduced: newQty, reportedBy, isPlanningReport, ...otherData } = updateData;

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
          (role === "admin" ||
            department?.toLowerCase() === "operation" ||
            userPermissions.includes("plan"));

        //check report existed
        const oldReport = await manufactureRepo.getReportPaperByPlanningId(planningId, transaction);
        if (!oldReport) {
          throw AppError.NotFound("Report not found", "REPORT_NOT_FOUND");
        }

        const oldQty = Number(oldReport.qtyProduced || 0);
        const deltaQty = Number(newQty) - oldQty;

        const planning = await manufactureRepo.getOldPlanningPaper(planningId, transaction);
        if (!planning) {
          throw AppError.NotFound("Planning not found", "PLANNING_NOT_FOUND");
        }

        //check permission for machine (bỏ qua nếu là kế hoạch báo cáo)
        await assertPaperMachinePermission({
          machine: planning.chooseMachine,
          role,
          userPermissions,
          skipPermissionCheck: isOperationPlanning,
          denyMode: "unauthorized",
          denyMessage: "Access denied for this machine",
          transaction,
        });

        const otherReportsSum =
          (await ReportPlanningPaper.sum("qtyProduced", {
            where: {
              planningId: planning.planningId,
              reportPaperId: { [Op.ne]: oldReport.reportPaperId },
            },
            transaction,
          })) || 0;

        // Tính lại lackOfQty cho bản báo cáo này
        const totalQtyProduced = Number(otherReportsSum) + Number(newQty);
        const newLackOfQty = planning.runningPlan - totalQtyProduced;

        let newTotalLength = 0;
        const length = (planning.lengthPaperPlanning || 0) / 100;
        const child = planning.numberChild || 1;

        // Tính lại tổng chiều dài dựa theo sản lượng mới
        planning?.Order?.dvt === "Kg"
          ? (newTotalLength = Number(newQty || 0))
          : (newTotalLength = (Number(newQty || 0) * length) / child);

        //Lấy lại số phút chạy cũ đã tính từ lúc tạo report
        const durationMinutes = oldReport.durations || 0;
        const parseTotalLength = Math.round(newTotalLength * 100) / 100;

        // Tính lại tốc độ bình quân mới cho lượt báo cáo này
        const newSpeed =
          durationMinutes > 0 ? Math.round((parseTotalLength / durationMinutes) * 100) / 100 : 0;

        //update report paper
        if (isOperationPlanning) {
          otherData.shiftManagement = employee.fullName;
        }

        const reportUpdated = await oldReport.update(
          {
            qtyProduced: newQty,
            lackOfQty: newLackOfQty,
            reportedBy: employee.fullName,
            totalPrice: Number(newQty) * planning.Order.pricePaper,
            totalLength: parseTotalLength,
            averageSpeed: newSpeed,
            ...otherData,
          },
          { transaction },
        );

        // Lấy tất cả các lần báo cáo của planning này để gom lại
        const allReports = await ReportPlanningPaper.findAll({
          where: { planningId: planning.planningId },
          transaction,
        });

        // Gom chuỗi shiftProduction và shiftManagement
        const { combinedShiftProduction, combinedShiftManagement } =
          aggregateReportFields(allReports);

        const planningUpdated = await planning.update(
          {
            qtyProduced: totalQtyProduced,
            status: totalQtyProduced >= planning.runningPlan ? planning.status : "lackQty",
            shiftProduction: combinedShiftProduction,
            shiftManagement: combinedShiftManagement,
          },
          { transaction },
        );

        //update planning box nếu có
        if (planning.hasBox) {
          const planningBox = await PlanningBox.findOne({
            where: { orderId: planning.orderId, planningId: planning.planningId },
            transaction,
            lock: transaction?.LOCK.UPDATE,
          });

          if (planningBox) {
            await planningBox.update({ qtyPaper: totalQtyProduced }, { transaction });
          }
        }

        // update inventory wip sheet

        if (deltaQty !== 0) {
          const invWipSheet = await manufactureRepo.getInvWipSheetByPlanningId(
            planning.planningId,
            transaction,
          );

          if (invWipSheet) {
            const qtyAlreadyInbounded =
              Number(invWipSheet.qtyProduced || 0) - Number(invWipSheet.qtyRemaining || 0);
            const targetProduced = totalQtyProduced;
            const updatedRemaining = targetProduced - qtyAlreadyInbounded;

            if (updatedRemaining < 0) {
              throw AppError.BadRequest(
                `Không thể giảm số lượng, số lượng tồn không đủ`,
                "INSUFFICIENT_INVENTORY",
              );
            }

            const updatedProduced = Number(invWipSheet.qtyProduced || 0) + deltaQty;

            await invWipSheet.update(
              {
                qtyProduced: updatedProduced,
                qtyRemaining: updatedRemaining,
                totalPrice: updatedProduced * invWipSheet.unitPrice,
              },
              { transaction },
            );
          } else {
            if (deltaQty > 0) {
              const unitPrice = Number(planning.Order?.pricePaper || 0);

              await InventoryWipSheets.create(
                {
                  planningId: planning.planningId,
                  orderId: planning.orderId,
                  qtyProduced: deltaQty,
                  qtyRemaining: deltaQty,
                  unitPrice,
                  totalPrice: deltaQty * unitPrice,
                },
                { transaction },
              );
            } else {
              throw AppError.BadRequest(
                "Không thể giảm sản lượng! Tất cả các đợt BTP của kế hoạch này đã được QC nghiệm thu nhập kho thành phẩm.",
                "WIP_ALREADY_COMPLETED",
              );
            }
          }
        }

        //check qty to change status order
        const [allPlans, totalTransferredRaw] = await Promise.all([
          manufactureRepo.getPapersByOrderId(planning.orderId, transaction),
          InventoryTransfers.sum("qtyTransfers", {
            where: { targetId: planning.orderId },
            transaction,
          }),
        ]);

        const totalOrderQty = allPlans.reduce((sum, p) => sum + Number(p.qtyProduced || 0), 0);
        const totalTransferred = Number(totalTransferredRaw || 0);
        const quantityManufacture = planning.Order?.quantityManufacture || 0;

        if (totalOrderQty + totalTransferred >= quantityManufacture) {
          await CrudHelper.updateData({
            model: Order,
            data: { status: "planning" },
            options: { where: { orderId: planning.orderId }, transaction },
          });
        }

        //--------------------MEILISEARCH-----------------------
        const reportId = reportUpdated.reportPaperId;
        await manuPaperService.syncPaperForMeili({
          reportId,
          planningData: planningUpdated,
          transaction,
        });

        return { message: "Update Report successfully", data: oldReport };
      });
    } catch (error) {
      if (error instanceof AppError) throw error;
      console.error("Error update Report paper:", error);
      throw AppError.ServerError(error);
    }
  },

  syncPaperForMeili: async ({
    reportId,
    planningData,
    transaction,
  }: {
    reportId: number;
    planningData: any;
    transaction: Transaction;
  }) => {
    try {
      await meiliService.syncOrUpdateMeiliData({
        indexKey: MEILI_INDEX.PLANNING_PAPERS,
        data: {
          planningId: planningData.planningId,
          status: planningData.status,
        },
        transaction,
        isUpdate: true,
      });

      const addReportData = await reportRepository.syncReportPaperForMeili(reportId, transaction);

      if (addReportData) {
        const flattenedReport = meiliTransformer.reportPaper(addReportData);
        await meiliService.syncOrUpdateMeiliData({
          indexKey: MEILI_INDEX.REPORT_PAPERS,
          data: flattenedReport,
          transaction,
        });
      }
    } catch (error) {
      if (error instanceof AppError) throw error;
      console.error("Error update meilisearch paper box:", error);
      throw AppError.ServerError(error);
    }
  },

  confirmProducingPaper: async ({
    req,
    planningId,
    user,
  }: {
    req: Request;
    planningId: number;
    user: any;
  }) => {
    const { role, permissions: userPermissions } = user;

    try {
      const result = await runInTransaction(async (transaction) => {
        const planning = await PlanningPaper.findOne({
          where: { planningId },
          transaction,
          lock: transaction?.LOCK.UPDATE, // lock để tránh race condition
        });

        if (!planning) {
          throw AppError.NotFound("Planning not found", "PLANNING_NOT_FOUND");
        }

        // check permission
        const machine = planning.chooseMachine;
        await assertPaperMachinePermission({
          machine,
          role,
          userPermissions,
          denyMode: "forbidden",
          denyMessage: `Access denied: You don't have permission to report for machine ${machine}`,
          transaction,
        });

        // Check if the planning is already completed
        if (planning.status === "complete") {
          throw AppError.Conflict("Planning already completed", "PLANNING_HAS_COMPLETED");
        }

        // Check if there's another planning in 'producing' status for the same machine
        const existingProducing = await CrudHelper.findOne({
          model: PlanningPaper,
          where: { chooseMachine: machine, status: "producing" },
          options: { transaction, lock: transaction?.LOCK.UPDATE },
        });

        if (existingProducing && existingProducing.planningId !== planningId) {
          await CrudHelper.updateData({
            model: existingProducing,
            data: { status: "planning" },
            options: { transaction },
          });
        }

        await CrudHelper.updateData({
          model: planning,
          data: { status: "producing" },
          options: { transaction },
        });

        //--------------------MEILISEARCH-----------------------
        await meiliService.syncOrUpdateMeiliData({
          indexKey: MEILI_INDEX.PLANNING_PAPERS,
          data: { planningId: planning.planningId, status: "producing" },
          transaction,
          isUpdate: true,
        });

        return { message: "Confirm producing paper successfully", data: planning };
      });

      // --- GỬI SOCKET SAU KHI TRANSACTION THÀNH CÔNG ---
      if (result.data) {
        await planningPaperService.notifyUpdatePlanning({
          req,
          isPlan: false,
          machine: result.data.chooseMachine,
          keyName: "planningPaperUpdated",
          senderId: user?.userId,
        });
      }

      return result;
    } catch (error) {
      if (error instanceof AppError) throw error;
      console.error("Error confirming producing paper:", error);
      throw AppError.ServerError(error);
    }
  },

  requestCompletePlanningPaper: async ({ planningId }: { planningId: number | number[] }) => {
    try {
      return await updateStatusPaper({
        planningId,
        targetStatus: "requested",
        extraValidator: (papers) => {
          for (const p of papers) {
            if (p.status === "requested") {
              throw AppError.BadRequest(
                `Đơn hàng ${p.orderId} đã được yêu cầu hoàn thành rồi`,
                "PLANNING_ALREADY_REQUESTED",
              );
            }

            if ((p.qtyProduced ?? 0) === 0) {
              throw AppError.BadRequest(
                `Đơn hàng ${p.orderId} chưa có số lượng sản xuất`,
                "PLANNING_NO_PRODUCED_QUANTITY",
              );
            }
          }
        },
      });
    } catch (error) {
      if (error instanceof AppError) throw error;
      console.error(`error request complete planning paper`, error);
      throw AppError.ServerError(error);
    }
  },

  //confirm fixed err from qc check
  confirmFixedErr: async ({ planningId }: { planningId: number }) => {
    try {
      return await runInTransaction(async (transaction) => {
        const planning = await PlanningPaper.findOne({
          where: { planningId },
          transaction,
          lock: transaction?.LOCK.UPDATE,
        });
        if (!planning) {
          throw AppError.NotFound("Planning not found", "PLANNING_NOT_FOUND");
        }

        if (planning.statusCheck !== "failed") {
          throw AppError.BadRequest(
            `Chỉ có thể xác nhận đơn hàng đang bị lỗi`,
            "PLANNING_NOT_FAILED",
          );
        }

        await planning.update({ statusCheck: "fixed" }, { transaction });

        return { message: "Confirm fixed error successfully" };
      });
    } catch (error) {
      if (error instanceof AppError) throw error;
      console.error(`error confirm fixed error`, error);
      throw AppError.ServerError(error);
    }
  },
};
