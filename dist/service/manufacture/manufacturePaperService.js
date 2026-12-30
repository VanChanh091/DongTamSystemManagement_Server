"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.manuPaperService = void 0;
const dotenv_1 = __importDefault(require("dotenv"));
dotenv_1.default.config();
const sequelize_1 = require("sequelize");
const appError_1 = require("../../utils/appError");
const order_1 = require("../../models/order/order");
const meiliService_1 = require("../system/meiliService");
const labelFields_1 = require("../../assets/labelFields");
const requestType_1 = require("../notification/requestType");
const planningBox_1 = require("../../models/planning/planningBox");
const planningPaper_1 = require("../../models/planning/planningPaper");
const planningPaperService_1 = require("../planning/planningPaperService");
const transactionHelper_1 = require("../../utils/helper/transactionHelper");
const manufactureRepository_1 = require("../../repository/production/manufactureRepository");
const notification_1 = require("../../models/notification/notification");
const reportPlanningPaper_1 = require("../../models/report/reportPlanningPaper");
const userNotifications_1 = require("../../models/notification/userNotifications");
const timeOverflowPlanning_1 = require("../../models/planning/timeOverflowPlanning");
const reportHelper_1 = require("../../utils/helper/modelHelper/reportHelper");
const meiliTransformer_1 = require("../../assets/configs/meilisearch/meiliTransformer");
const inspection_queue_1 = require("../../assets/configs/queue/inspection.queue");
const planning_timeRunning_helper_1 = require("../../utils/helper/modelHelper/planning.timeRunning.helper");
const inspection_request_1 = require("../../models/qualityControl/inspection/inspection_request");
const manufactureHelper_1 = require("../../utils/helper/modelHelper/manufactureHelper");
const crud_helper_repository_1 = require("../../repository/helper/crud.helper.repository");
const inventory_wip_sheets_1 = require("../../models/warehouse/inventory/inventory_wip_sheets");
const inventoryTransfers_1 = require("../../models/warehouse/inventory/inventoryTransfers");
const reportRepository_1 = require("../../repository/production/reportRepository");
exports.manuPaperService = {
    getPlanningPaper: async ({ machine, filterType = "all", }) => {
        try {
            const planning = await manufactureRepository_1.manufactureRepo.getManufacturePaper(machine, filterType);
            const allPlannings = [];
            const overflowRemoveFields = ["runningPlan", "quantityManufacture"];
            planning.forEach((planning) => {
                const original = {
                    ...planning.toJSON(),
                    timeRunning: planning.timeRunning,
                    dayStart: planning.dayStart,
                };
                allPlannings.push(original);
                if (planning.timeOverFlow) {
                    const overflow = { ...planning.toJSON() };
                    overflow.isOverflow = true;
                    overflow.dayStart = planning.timeOverFlow.overflowDayStart;
                    overflow.timeRunning = planning.timeOverFlow.overflowTimeRunning;
                    overflow.dayCompleted = planning.timeOverFlow.overflowDayCompleted;
                    overflowRemoveFields.forEach((f) => delete overflow[f]);
                    if (overflow.Order) {
                        ["quantityManufacture", "totalPrice", "totalPriceVAT"].forEach((item) => delete overflow.Order[item]);
                    }
                    allPlannings.push(overflow);
                }
            });
            return {
                message: `get planning paper by machine: ${machine}`,
                data: allPlannings,
            };
        }
        catch (error) {
            if (error instanceof appError_1.AppError)
                throw error;
            console.error("Failed to get planning paper", error);
            throw appError_1.AppError.ServerError(error);
        }
    },
    getPaperByDateAndShift: async ({ machine, dayCompleted, shiftProduction, }) => {
        try {
            if (!machine || !dayCompleted || !shiftProduction) {
                throw appError_1.AppError.BadRequest("Missing required parameters", "MISSING_PARAMETERS");
            }
            const plannings = await manufactureRepository_1.manufactureRepo.getPlanningByDateAndShift({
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
        }
        catch (error) {
            if (error instanceof appError_1.AppError)
                throw error;
            console.error("Error get paper by date:", error);
            throw appError_1.AppError.ServerError(error);
        }
    },
    addReportPaper: async ({ planningId, data, user, }) => {
        const { role, department, permissions: userPermissions = [] } = user;
        const { qtyProduced, dayCompleted, reportedBy, isPlanningReport, ...otherData } = data;
        try {
            const inspectionIdsToCancel = [];
            const result = await (0, transactionHelper_1.runInTransaction)(async (transaction) => {
                if (!planningId || !qtyProduced || !dayCompleted) {
                    throw appError_1.AppError.BadRequest("Missing required fields", "MISSING_PARAMETERS");
                }
                const employee = await manufactureRepository_1.manufactureRepo.getEmployeeByCode(reportedBy, transaction);
                if (!employee) {
                    throw appError_1.AppError.NotFound("employee not found", "EMPLOYEE_NOT_FOUND");
                }
                // Kiểm tra user Kế hoạch (Operation)
                const isOperationPlanning = Boolean(isPlanningReport) &&
                    (role === "admin" ||
                        department?.toLowerCase() === "operation" ||
                        userPermissions.includes("plan"));
                // Tìm kế hoạch hiện tại
                const planning = await manufactureRepository_1.manufactureRepo.getPapersById(planningId, transaction);
                if (!planning) {
                    throw appError_1.AppError.NotFound("planning not found", "PLANNING_NOT_FOUND");
                }
                //check permission for machine (bỏ qua nếu là kế hoạch báo cáo)
                await (0, manufactureHelper_1.assertPaperMachinePermission)({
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
                const isOverflowReport = planning.hasOverFlow &&
                    planning.timeOverFlow &&
                    new Date(dayCompleted) >= new Date(planning.timeOverFlow?.overflowDayStart ?? "");
                let overflow, dayReportValue;
                if (planning.hasOverFlow) {
                    overflow = await crud_helper_repository_1.CrudHelper.findOne({
                        model: timeOverflowPlanning_1.timeOverflowPlanning,
                        where: { planningId },
                        options: { transaction, lock: transaction?.LOCK.UPDATE },
                    });
                    if (!overflow) {
                        throw appError_1.AppError.NotFound("Overflow plan not found", "OVERFLOW_PLAN_NOT_FOUND");
                    }
                }
                dayReportValue = new Date(dayCompleted);
                if (isOverflowReport) {
                    await overflow?.update({ overflowDayCompleted: dayReportValue }, { transaction });
                }
                // Merge shift fields
                let updatedShiftProduction = (0, planning_timeRunning_helper_1.mergeShiftField)(planning.shiftProduction || "", otherData.shiftProduction);
                // Kế hoạch báo cáo: lấy trực tiếp tên nhân viên kế hoạch gán vào shiftManagement
                const shiftManagementToApply = isOperationPlanning
                    ? employee.fullName
                    : otherData.shiftManagement;
                let updatedShiftManagement = (0, planning_timeRunning_helper_1.mergeShiftField)(planning.shiftManagement || "", shiftManagementToApply);
                await crud_helper_repository_1.CrudHelper.updateData({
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
                    const planningBox = await crud_helper_repository_1.CrudHelper.findOne({
                        model: planningBox_1.PlanningBox,
                        where: { orderId: planning.orderId, planningId: planning.planningId },
                        options: { transaction, lock: transaction?.LOCK.UPDATE },
                    });
                    if (!planningBox) {
                        throw appError_1.AppError.NotFound("PlanningBox not found", "PLANNING_BOX_NOT_FOUND");
                    }
                    await planningBox.update({ qtyPaper: newQtyProduced }, { transaction });
                }
                //check qty to change status order
                const [allPlans, totalTransferredRaw] = await Promise.all([
                    manufactureRepository_1.manufactureRepo.getPapersByOrderId(planning.orderId, transaction),
                    inventoryTransfers_1.InventoryTransfers.sum("qtyTransfers", {
                        where: { targetId: planning.orderId },
                        transaction,
                    }),
                ]);
                const totalQtyProduced = allPlans.reduce((sum, p) => sum + Number(p.qtyProduced || 0), 0);
                const totalTransferred = Number(totalTransferredRaw || 0);
                const quantityManufacture = planning.Order?.quantityManufacture || 0;
                //update status if enough qty
                if (totalQtyProduced + totalTransferred >= quantityManufacture) {
                    await crud_helper_repository_1.CrudHelper.updateData({
                        model: order_1.Order,
                        data: { status: "planning" },
                        options: { where: { orderId: planning.orderId }, transaction },
                    });
                }
                // tạo report theo số lần báo cáo
                if (isOperationPlanning) {
                    otherData.shiftManagement = employee.fullName;
                }
                const reportCreated = await (0, reportHelper_1.createReportPlanning)({
                    planning: planning.toJSON(),
                    model: reportPlanningPaper_1.ReportPlanningPaper,
                    qtyProduced,
                    dayReportValue,
                    reportedBy: employee.fullName,
                    totalPrice: Number(qtyProduced) * planning.Order.pricePaper,
                    otherData,
                    transaction,
                });
                // Kiểm tra nếu có InspectionRequest nào đang pending -> chuyển sang missing và result: false
                const pendingRequests = await inspection_request_1.InspectionRequest.findAll({
                    where: { planningId, status: "pending" },
                    transaction,
                });
                if (pendingRequests.length > 0) {
                    const pendingIds = pendingRequests.map((r) => r.inspectionId);
                    inspectionIdsToCancel.push(...pendingIds);
                    await inspection_request_1.InspectionRequest.update({ status: "missing", result: false }, { where: { planningId, status: "pending" }, transaction });
                    // Dọn dẹp toàn bộ thông báo của các yêu cầu này thành isRead: true cho tất cả QC
                    try {
                        const relatedNotifs = await notification_1.NotificationModel.findAll({
                            where: {
                                type: { [sequelize_1.Op.in]: [requestType_1.RequestType.INSPECTION_REQUEST, requestType_1.RequestType.INSPECTION_REMIND] },
                                payload: { inspectionId: { [sequelize_1.Op.in]: pendingIds } },
                            },
                            attributes: ["notificationId"],
                            transaction,
                        });
                        if (relatedNotifs.length > 0) {
                            const notifIds = relatedNotifs.map((n) => n.notificationId);
                            await userNotifications_1.UserNotifications.update({ isRead: true }, { where: { notificationId: { [sequelize_1.Op.in]: notifIds } }, transaction });
                        }
                    }
                    catch (notifErr) {
                        console.error("Lỗi cập nhật isRead thông báo khi báo cáo số lượng:", notifErr);
                    }
                }
                //chuyển sang trang chờ kiểm
                await planning.update({ statusRequest: "requested" }, { transaction });
                //update inventory wip sheet
                const unitPrice = Number(planning.Order?.pricePaper || 0);
                const producedThisTurn = Number(qtyProduced || 0);
                const invWipSheet = await manufactureRepository_1.manufactureRepo.getInvWipSheetByPlanningId(planning.planningId, transaction);
                if (invWipSheet) {
                    //TH: QC chưa nhập kho -> Cộng dồn số lượng
                    const updatedProduced = Number(invWipSheet.qtyProduced || 0) + producedThisTurn;
                    const updatedRemaining = Number(invWipSheet.qtyRemaining || 0) + producedThisTurn;
                    await invWipSheet.update({
                        qtyProduced: updatedProduced,
                        qtyRemaining: updatedRemaining,
                        totalPrice: updatedProduced * unitPrice,
                    }, { transaction });
                }
                else {
                    //TH: QC đã nhập kho -> Tạo bản ghi mới để giữ nguyên lịch sử
                    await inventory_wip_sheets_1.InventoryWipSheets.create({
                        planningId: planning.planningId,
                        orderId: planning.orderId,
                        qtyProduced: producedThisTurn,
                        qtyRemaining: producedThisTurn,
                        unitPrice,
                        totalPrice: producedThisTurn * unitPrice,
                    }, { transaction });
                }
                //--------------------MEILISEARCH-----------------------
                const reportId = reportCreated.report.reportPaperId;
                await exports.manuPaperService.syncPaperForMeili({ reportId, planningData: planning, transaction });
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
                await Promise.allSettled(inspectionIdsToCancel.map((inspectionId) => (0, inspection_queue_1.cancelInspectionTimers)(inspectionId)));
            }
            return result;
        }
        catch (error) {
            if (error instanceof appError_1.AppError)
                throw error;
            console.error("Error add Report paper:", error);
            throw appError_1.AppError.ServerError(error);
        }
    },
    updateReportPaper: async ({ planningId, updateData, user, }) => {
        const { role, department, permissions: userPermissions = [] } = user;
        const { qtyProduced: newQty, reportedBy, isPlanningReport, ...otherData } = updateData;
        try {
            return await (0, transactionHelper_1.runInTransaction)(async (transaction) => {
                if (!reportedBy) {
                    throw appError_1.AppError.BadRequest("Missing employee code", "MISSING_EMPLOYEE_CODE");
                }
                const employee = await manufactureRepository_1.manufactureRepo.getEmployeeByCode(reportedBy, transaction);
                if (!employee) {
                    throw appError_1.AppError.NotFound("employee not found", "EMPLOYEE_NOT_FOUND");
                }
                const isOperationPlanning = Boolean(isPlanningReport) &&
                    (role === "admin" ||
                        department?.toLowerCase() === "operation" ||
                        userPermissions.includes("plan"));
                //check report existed
                const oldReport = await manufactureRepository_1.manufactureRepo.getReportPaperByPlanningId(planningId, transaction);
                if (!oldReport) {
                    throw appError_1.AppError.NotFound("Report not found", "REPORT_NOT_FOUND");
                }
                const oldQty = Number(oldReport.qtyProduced || 0);
                const deltaQty = Number(newQty) - oldQty;
                const planning = await manufactureRepository_1.manufactureRepo.getOldPlanningPaper(planningId, transaction);
                if (!planning) {
                    throw appError_1.AppError.NotFound("Planning not found", "PLANNING_NOT_FOUND");
                }
                //check permission for machine (bỏ qua nếu là kế hoạch báo cáo)
                await (0, manufactureHelper_1.assertPaperMachinePermission)({
                    machine: planning.chooseMachine,
                    role,
                    userPermissions,
                    skipPermissionCheck: isOperationPlanning,
                    denyMode: "unauthorized",
                    denyMessage: "Access denied for this machine",
                    transaction,
                });
                const otherReportsSum = (await reportPlanningPaper_1.ReportPlanningPaper.sum("qtyProduced", {
                    where: {
                        planningId: planning.planningId,
                        reportPaperId: { [sequelize_1.Op.ne]: oldReport.reportPaperId },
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
                const newSpeed = durationMinutes > 0 ? Math.round((parseTotalLength / durationMinutes) * 100) / 100 : 0;
                //update report paper
                if (isOperationPlanning) {
                    otherData.shiftManagement = employee.fullName;
                }
                const reportUpdated = await oldReport.update({
                    qtyProduced: newQty,
                    lackOfQty: newLackOfQty,
                    reportedBy: employee.fullName,
                    totalPrice: Number(newQty) * planning.Order.pricePaper,
                    totalLength: parseTotalLength,
                    averageSpeed: newSpeed,
                    ...otherData,
                }, { transaction });
                // Lấy tất cả các lần báo cáo của planning này để gom lại
                const allReports = await reportPlanningPaper_1.ReportPlanningPaper.findAll({
                    where: { planningId: planning.planningId },
                    transaction,
                });
                // Gom chuỗi shiftProduction và shiftManagement
                const { combinedShiftProduction, combinedShiftManagement } = (0, manufactureHelper_1.aggregateReportFields)(allReports);
                const planningUpdated = await planning.update({
                    qtyProduced: totalQtyProduced,
                    status: totalQtyProduced >= planning.runningPlan ? planning.status : "lackQty",
                    shiftProduction: combinedShiftProduction,
                    shiftManagement: combinedShiftManagement,
                }, { transaction });
                //update planning box nếu có
                if (planning.hasBox) {
                    const planningBox = await planningBox_1.PlanningBox.findOne({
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
                    const invWipSheet = await manufactureRepository_1.manufactureRepo.getInvWipSheetByPlanningId(planning.planningId, transaction);
                    if (invWipSheet) {
                        const qtyAlreadyInbounded = Number(invWipSheet.qtyProduced || 0) - Number(invWipSheet.qtyRemaining || 0);
                        const targetProduced = totalQtyProduced;
                        const updatedRemaining = targetProduced - qtyAlreadyInbounded;
                        if (updatedRemaining < 0) {
                            throw appError_1.AppError.BadRequest(`Không thể giảm số lượng, số lượng tồn không đủ`, "INSUFFICIENT_INVENTORY");
                        }
                        const updatedProduced = Number(invWipSheet.qtyProduced || 0) + deltaQty;
                        await invWipSheet.update({
                            qtyProduced: updatedProduced,
                            qtyRemaining: updatedRemaining,
                            totalPrice: updatedProduced * invWipSheet.unitPrice,
                        }, { transaction });
                    }
                    else {
                        if (deltaQty > 0) {
                            const unitPrice = Number(planning.Order?.pricePaper || 0);
                            await inventory_wip_sheets_1.InventoryWipSheets.create({
                                planningId: planning.planningId,
                                orderId: planning.orderId,
                                qtyProduced: deltaQty,
                                qtyRemaining: deltaQty,
                                unitPrice,
                                totalPrice: deltaQty * unitPrice,
                            }, { transaction });
                        }
                        else {
                            throw appError_1.AppError.BadRequest("Không thể giảm sản lượng! Tất cả các đợt BTP của kế hoạch này đã được QC nghiệm thu nhập kho thành phẩm.", "WIP_ALREADY_COMPLETED");
                        }
                    }
                }
                //check qty to change status order
                const [allPlans, totalTransferredRaw] = await Promise.all([
                    manufactureRepository_1.manufactureRepo.getPapersByOrderId(planning.orderId, transaction),
                    inventoryTransfers_1.InventoryTransfers.sum("qtyTransfers", {
                        where: { targetId: planning.orderId },
                        transaction,
                    }),
                ]);
                const totalOrderQty = allPlans.reduce((sum, p) => sum + Number(p.qtyProduced || 0), 0);
                const totalTransferred = Number(totalTransferredRaw || 0);
                const quantityManufacture = planning.Order?.quantityManufacture || 0;
                if (totalOrderQty + totalTransferred >= quantityManufacture) {
                    await crud_helper_repository_1.CrudHelper.updateData({
                        model: order_1.Order,
                        data: { status: "planning" },
                        options: { where: { orderId: planning.orderId }, transaction },
                    });
                }
                //--------------------MEILISEARCH-----------------------
                const reportId = reportUpdated.reportPaperId;
                await exports.manuPaperService.syncPaperForMeili({
                    reportId,
                    planningData: planningUpdated,
                    transaction,
                });
                return { message: "Update Report successfully", data: oldReport };
            });
        }
        catch (error) {
            if (error instanceof appError_1.AppError)
                throw error;
            console.error("Error update Report paper:", error);
            throw appError_1.AppError.ServerError(error);
        }
    },
    syncPaperForMeili: async ({ reportId, planningData, transaction, }) => {
        try {
            await meiliService_1.meiliService.syncOrUpdateMeiliData({
                indexKey: labelFields_1.MEILI_INDEX.PLANNING_PAPERS,
                data: {
                    planningId: planningData.planningId,
                    status: planningData.status,
                },
                transaction,
                isUpdate: true,
            });
            const addReportData = await reportRepository_1.reportRepository.syncReportPaperForMeili(reportId, transaction);
            if (addReportData) {
                const flattenedReport = meiliTransformer_1.meiliTransformer.reportPaper(addReportData);
                await meiliService_1.meiliService.syncOrUpdateMeiliData({
                    indexKey: labelFields_1.MEILI_INDEX.REPORT_PAPERS,
                    data: flattenedReport,
                    transaction,
                });
            }
        }
        catch (error) {
            if (error instanceof appError_1.AppError)
                throw error;
            console.error("Error update meilisearch paper box:", error);
            throw appError_1.AppError.ServerError(error);
        }
    },
    confirmProducingPaper: async ({ req, planningId, user, }) => {
        const { role, permissions: userPermissions } = user;
        try {
            const result = await (0, transactionHelper_1.runInTransaction)(async (transaction) => {
                const planning = await planningPaper_1.PlanningPaper.findOne({
                    where: { planningId },
                    transaction,
                    lock: transaction?.LOCK.UPDATE, // lock để tránh race condition
                });
                if (!planning) {
                    throw appError_1.AppError.NotFound("Planning not found", "PLANNING_NOT_FOUND");
                }
                // check permission
                const machine = planning.chooseMachine;
                await (0, manufactureHelper_1.assertPaperMachinePermission)({
                    machine,
                    role,
                    userPermissions,
                    denyMode: "forbidden",
                    denyMessage: `Access denied: You don't have permission to report for machine ${machine}`,
                    transaction,
                });
                // Check if the planning is already completed
                if (planning.status === "complete") {
                    throw appError_1.AppError.Conflict("Planning already completed", "PLANNING_HAS_COMPLETED");
                }
                // Check if there's another planning in 'producing' status for the same machine
                const existingProducing = await crud_helper_repository_1.CrudHelper.findOne({
                    model: planningPaper_1.PlanningPaper,
                    where: { chooseMachine: machine, status: "producing" },
                    options: { transaction, lock: transaction?.LOCK.UPDATE },
                });
                if (existingProducing && existingProducing.planningId !== planningId) {
                    await crud_helper_repository_1.CrudHelper.updateData({
                        model: existingProducing,
                        data: { status: "planning" },
                        options: { transaction },
                    });
                }
                await crud_helper_repository_1.CrudHelper.updateData({
                    model: planning,
                    data: { status: "producing" },
                    options: { transaction },
                });
                //--------------------MEILISEARCH-----------------------
                await meiliService_1.meiliService.syncOrUpdateMeiliData({
                    indexKey: labelFields_1.MEILI_INDEX.PLANNING_PAPERS,
                    data: { planningId: planning.planningId, status: "producing" },
                    transaction,
                    isUpdate: true,
                });
                return { message: "Confirm producing paper successfully", data: planning };
            });
            // --- GỬI SOCKET SAU KHI TRANSACTION THÀNH CÔNG ---
            if (result.data) {
                await planningPaperService_1.planningPaperService.notifyUpdatePlanning({
                    req,
                    isPlan: false,
                    machine: result.data.chooseMachine,
                    keyName: "planningPaperUpdated",
                    senderId: user?.userId,
                });
            }
            return result;
        }
        catch (error) {
            if (error instanceof appError_1.AppError)
                throw error;
            console.error("Error confirming producing paper:", error);
            throw appError_1.AppError.ServerError(error);
        }
    },
    requestCompletePlanningPaper: async ({ planningId }) => {
        try {
            return await (0, manufactureHelper_1.updateStatusPaper)({
                planningId,
                targetStatus: "requested",
                extraValidator: (papers) => {
                    for (const p of papers) {
                        if (p.status === "requested") {
                            throw appError_1.AppError.BadRequest(`Đơn hàng ${p.orderId} đã được yêu cầu hoàn thành rồi`, "PLANNING_ALREADY_REQUESTED");
                        }
                        if ((p.qtyProduced ?? 0) === 0) {
                            throw appError_1.AppError.BadRequest(`Đơn hàng ${p.orderId} chưa có số lượng sản xuất`, "PLANNING_NO_PRODUCED_QUANTITY");
                        }
                    }
                },
            });
        }
        catch (error) {
            if (error instanceof appError_1.AppError)
                throw error;
            console.error(`error request complete planning paper`, error);
            throw appError_1.AppError.ServerError(error);
        }
    },
    //confirm fixed err from qc check
    confirmFixedErr: async ({ planningId }) => {
        try {
            return await (0, transactionHelper_1.runInTransaction)(async (transaction) => {
                const planning = await planningPaper_1.PlanningPaper.findOne({
                    where: { planningId },
                    transaction,
                    lock: transaction?.LOCK.UPDATE,
                });
                if (!planning) {
                    throw appError_1.AppError.NotFound("Planning not found", "PLANNING_NOT_FOUND");
                }
                if (planning.statusCheck !== "failed") {
                    throw appError_1.AppError.BadRequest(`Chỉ có thể xác nhận đơn hàng đang bị lỗi`, "PLANNING_NOT_FAILED");
                }
                await planning.update({ statusCheck: "fixed" }, { transaction });
                return { message: "Confirm fixed error successfully" };
            });
        }
        catch (error) {
            if (error instanceof appError_1.AppError)
                throw error;
            console.error(`error confirm fixed error`, error);
            throw appError_1.AppError.ServerError(error);
        }
    },
};
//# sourceMappingURL=manufacturePaperService.js.map