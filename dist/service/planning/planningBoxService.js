"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.planningBoxService = void 0;
const dotenv_1 = __importDefault(require("dotenv"));
dotenv_1.default.config();
const sequelize_1 = require("sequelize");
const appError_1 = require("../../utils/appError");
const meiliService_1 = require("../system/meiliService");
const labelFields_1 = require("../../assets/labelFields");
const cacheKey_1 = require("../../utils/helper/cache/cacheKey");
const planningBox_1 = require("../../models/planning/planningBox");
const machineBox_1 = require("../../models/admin/machine/machineBox");
const timeRunningBox_1 = require("./helper/timeRunningBox");
const cacheManager_1 = require("../../utils/helper/cache/cacheManager");
const redis_connect_1 = require("../../assets/configs/connect/redis.connect");
const transactionHelper_1 = require("../../utils/helper/transactionHelper");
const crud_helper_repository_1 = require("../../repository/helper/crud.helper.repository");
const order_1 = require("../../models/order/order");
const customer_1 = require("../../models/customer/customer");
const meiliSearchHelper_1 = require("../../utils/helper/meiliSearchHelper");
const timeOverflowPlanning_1 = require("../../models/planning/timeOverflowPlanning");
const meiliTransformer_1 = require("../../assets/configs/meilisearch/meiliTransformer");
const planningBoxRepository_1 = require("../../repository/planning/planningBoxRepository");
const planningBoxMachineTime_1 = require("../../models/planning/planningBoxMachineTime");
const devEnvironment = process.env.NODE_ENV !== "production";
const { box } = cacheKey_1.CacheKey.planning;
const filterStatus = ["planning", "lackOfQty", "producing", "requested"];
exports.planningBoxService = {
    getPlanningBox: async (machine) => {
        try {
            const cacheKey = box.machine(machine);
            const { isChanged } = await cacheManager_1.CacheManager.check([
                { model: planningBox_1.PlanningBox },
                { model: planningBoxMachineTime_1.PlanningBoxTime },
                { model: timeOverflowPlanning_1.timeOverflowPlanning, where: { planningBoxId: { [sequelize_1.Op.ne]: null } } },
            ], "planningBox");
            if (isChanged) {
                await cacheManager_1.CacheManager.clear("planningBox");
            }
            else {
                const cachedData = await redis_connect_1.safeRedis.get(cacheKey);
                if (cachedData) {
                    if (devEnvironment)
                        console.log("✅ Data PlanningBox from Redis");
                    return {
                        message: `get filtered cached planning:box:machine:${machine}`,
                        data: JSON.parse(cachedData),
                    };
                }
            }
            const planning = await exports.planningBoxService.getPlanningBoxSorted(machine);
            await redis_connect_1.safeRedis.set(cacheKey, JSON.stringify(planning), "EX", 1800);
            return { message: `get planning by machine: ${machine}`, data: planning };
        }
        catch (error) {
            console.error("❌ get planning box failed:", error);
            if (error instanceof appError_1.AppError)
                throw error;
            throw appError_1.AppError.ServerError(error);
        }
    },
    //sort planning
    getPlanningBoxSorted: async (machine) => {
        try {
            const data = await planningBoxRepository_1.planningBoxRepository.getAllPlanningBox({ machine });
            // Phân loại withSort và noSort
            const withSort = data.filter((item) => item.boxTimes?.some((bt) => bt.sortPlanning !== null));
            const noSort = data.filter((item) => !item.boxTimes?.some((bt) => bt.sortPlanning !== null));
            // Sắp xếp withSort theo sortPlanning (dùng sortPlanning đầu tiên trong boxTimes)
            withSort.sort((a, b) => {
                const sortA = a.boxTimes?.find((bt) => bt.sortPlanning !== null)?.sortPlanning ?? 0;
                const sortB = b.boxTimes?.find((bt) => bt.sortPlanning !== null)?.sortPlanning ?? 0;
                return sortA - sortB;
            });
            // Sắp xếp noSort theo flute (ưu tiên sóng)
            noSort.sort((a, b) => {
                const wavePriorityMap = {
                    C: 3,
                    B: 2,
                    E: 1,
                };
                const getWavePriorityList = (flute) => {
                    if (!flute || flute.length < 2)
                        return [];
                    const waves = flute.trim().slice(1).toUpperCase().split("");
                    return waves.map((w) => wavePriorityMap[w] || 0);
                };
                const waveA = getWavePriorityList(a.Order?.flute ?? "");
                const waveB = getWavePriorityList(b.Order?.flute ?? "");
                const maxLength = Math.max(waveA.length, waveB.length);
                for (let i = 0; i < maxLength; i++) {
                    const priA = waveA[i] ?? 0;
                    const priB = waveB[i] ?? 0;
                    if (priB !== priA)
                        return priB - priA;
                }
                return 0;
            });
            const sortedPlannings = [...withSort, ...noSort];
            // 4. Gộp đơn overflow nếu có
            const allPlannings = [];
            sortedPlannings.forEach((planning) => {
                const original = {
                    ...planning.toJSON(),
                    // dayStart: planning.boxTimes?.[0].dayStart ?? null,
                };
                allPlannings.push(original);
                if (planning.timeOverFlow && planning.timeOverFlow.length > 0) {
                    planning.timeOverFlow.forEach((of) => {
                        const overflowPlanning = {
                            ...original,
                            isOverflow: true,
                            qtyPaper: 0,
                            ...(original.Order
                                ? {
                                    Order: {
                                        ...original.Order,
                                        totalPrice: 0,
                                    },
                                }
                                : {}),
                            boxTimes: (planning.boxTimes || []).map((bt) => ({
                                ...(typeof bt.toJSON === "function" ? bt.toJSON() : bt.dataValues),
                                runningPlan: 0,
                                dayStart: of.overflowDayStart,
                                dayCompleted: of.overflowDayCompleted,
                                timeRunning: of.overflowTimeRunning,
                            })),
                        };
                        allPlannings.push(overflowPlanning);
                    });
                }
            });
            return allPlannings;
        }
        catch (error) {
            console.error("Error fetching planning by machine:", error.message);
            throw error;
        }
    },
    getPlanningBoxByField: async (machine, field, keyword) => {
        try {
            const validFields = ["orderId", "customerName", "QC_box"];
            if (!validFields.includes(field)) {
                throw appError_1.AppError.BadRequest(`Field '${field}' is not supported for search`, "INVALID_FIELD");
            }
            let planningBoxIdsArr = [];
            let isDegraded = false;
            try {
                const searchResult = await (0, meiliSearchHelper_1.safeMeiliSearch)("planningBoxes", keyword, {
                    attributesToSearchOn: [field],
                    attributesToRetrieve: ["planningBoxId"],
                    filter: `boxTimes.machine = "${machine}" AND boxTimes.status IN ${JSON.stringify(filterStatus)}`,
                    limit: 100,
                });
                planningBoxIdsArr = searchResult.hits.map((hit) => hit.planningBoxId);
            }
            catch (err) {
                // Fallback sang MySQL (Sequelize ORM, giới hạn 100 bản ghi) khi Meilisearch lỗi
                if (!(0, meiliSearchHelper_1.isMeiliUnavailableError)(err))
                    throw err;
                isDegraded = true;
                const trimmed = (keyword || "").trim();
                const escaped = (0, meiliSearchHelper_1.escapeLike)(trimmed);
                const whereCondition = {};
                const include = [
                    {
                        model: planningBoxMachineTime_1.PlanningBoxTime,
                        as: "boxTimes",
                        attributes: [],
                        where: {
                            machine,
                            status: { [sequelize_1.Op.in]: filterStatus },
                        },
                        required: true,
                    },
                ];
                if (field === "orderId") {
                    whereCondition.orderId = { [sequelize_1.Op.like]: `${escaped}%` };
                }
                else if (field === "QC_box") {
                    include.push({
                        model: order_1.Order,
                        attributes: [],
                        where: { QC_box: { [sequelize_1.Op.like]: `%${escaped}%` } },
                        required: true,
                    });
                }
                else if (field === "customerName") {
                    include.push({
                        model: order_1.Order,
                        attributes: [],
                        required: true,
                        include: [
                            {
                                model: customer_1.Customer,
                                attributes: [],
                                where: { customerName: { [sequelize_1.Op.like]: `%${escaped}%` } },
                                required: true,
                            },
                        ],
                    });
                }
                const matched = await planningBox_1.PlanningBox.findAll({
                    attributes: ["planningBoxId"],
                    where: whereCondition,
                    include,
                    group: ["PlanningBox.planningBoxId"],
                    order: [["planningBoxId", "DESC"]],
                    limit: 100,
                    subQuery: false,
                });
                planningBoxIdsArr = matched.map((m) => m.planningBoxId);
            }
            if (!planningBoxIdsArr || planningBoxIdsArr.length === 0) {
                return {
                    message: "No planning boxes found",
                    data: [],
                    ...(isDegraded ? { isDegraded: true } : {}),
                };
            }
            //query db
            const fullData = await planningBoxRepository_1.planningBoxRepository.getAllPlanningBox({
                whereCondition: { planningBoxId: { [sequelize_1.Op.in]: planningBoxIdsArr } },
                machine,
            });
            // Sắp xếp lại thứ tự của SQL theo đúng thứ tự của Meilisearch
            const finalData = planningBoxIdsArr
                .map((id) => fullData.find((p) => p.planningBoxId === id))
                .filter(Boolean);
            return {
                message: isDegraded
                    ? `Search by ${field} from MySQL fallback`
                    : `Search by ${field} from Meilisearch & DB`,
                data: finalData,
                ...(isDegraded ? { isDegraded: true } : {}),
            };
        }
        catch (error) {
            console.error(`Failed to get customers by ${field}`, error);
            if (error instanceof appError_1.AppError)
                throw error;
            throw appError_1.AppError.ServerError(error);
        }
    },
    completePlanningBox: async (planningBoxId, machine) => {
        return await exports.planningBoxService._updateStatusBox(planningBoxId, machine, "complete", (boxTimes) => {
            // Kiểm tra sl từng đơn
            for (const box of boxTimes) {
                const { qtyProduced, runningPlan } = box;
                if ((qtyProduced ?? 0) < (runningPlan ?? 0)) {
                    throw appError_1.AppError.BadRequest("Thiếu số lượng sản xuất", "LACK_QUANTITY");
                }
                if (box.status !== "requested") {
                    throw appError_1.AppError.BadRequest(`Đơn ${box.PlanningBox.orderId} chưa được yêu cầu hoàn thành`, "PLANNING_NOT_REQUESTED");
                }
            }
        });
    },
    _updateStatusBox: async (planningBoxId, machine, targetStatus, extraValidator) => {
        return await (0, transactionHelper_1.runInTransaction)(async (transaction) => {
            const ids = Array.isArray(planningBoxId) ? planningBoxId : [planningBoxId];
            const boxTimes = await planningBoxRepository_1.planningBoxRepository.getBoxsById({
                planningBoxIds: ids,
                machine,
                options: {
                    attributes: ["runningPlan", "qtyProduced", "status", "machine"],
                    include: [
                        {
                            model: planningBox_1.PlanningBox,
                            attributes: ["planningBoxId", "hasOverFlow", "orderId"],
                        },
                    ],
                    transaction,
                },
            });
            if (boxTimes.length !== ids.length) {
                throw appError_1.AppError.BadRequest("planning not found", "PLANNING_NOT_FOUND");
            }
            // Thực thi validator riêng
            extraValidator(boxTimes);
            //cập nhật status planning
            await crud_helper_repository_1.CrudHelper.updateData({
                model: planningBoxMachineTime_1.PlanningBoxTime,
                data: { status: targetStatus },
                options: { where: { planningBoxId: ids, machine }, transaction },
            });
            const overflowRows = await timeOverflowPlanning_1.timeOverflowPlanning.findAll({
                where: { planningBoxId: ids, machine },
                transaction,
            });
            if (overflowRows.length > 0) {
                await crud_helper_repository_1.CrudHelper.updateData({
                    model: timeOverflowPlanning_1.timeOverflowPlanning,
                    data: { status: targetStatus },
                    options: { where: { planningBoxId: ids, machine }, transaction },
                });
            }
            //--------------------MEILISEARCH-----------------------
            const fullBox = await planningBoxRepository_1.planningBoxRepository.syncPlanningBoxToMeili({
                whereCondition: { planningBoxId: { [sequelize_1.Op.in]: ids } },
            });
            if (fullBox.length > 0) {
                const flattenData = fullBox.map(meiliTransformer_1.meiliTransformer.planningBox);
                await meiliService_1.meiliService.syncOrUpdateMeiliData({
                    indexKey: labelFields_1.MEILI_INDEX.PLANNING_BOXES,
                    data: flattenData,
                    transaction,
                });
            }
            return { message: `Planning status updated to ${targetStatus}`, ids };
        });
    },
    acceptLackQtyBox: async (planningBoxIds, newStatus, machine) => {
        try {
            return await (0, transactionHelper_1.runInTransaction)(async (transaction) => {
                const plannings = await planningBoxRepository_1.planningBoxRepository.getBoxsById({
                    planningBoxIds,
                    machine,
                    options: { transaction },
                });
                if (plannings.length === 0) {
                    throw appError_1.AppError.NotFound("planning not found", "PLANNING_NOT_FOUND");
                }
                for (const planning of plannings) {
                    if (planning.sortPlanning === null) {
                        throw appError_1.AppError.Conflict("Không thể hoàn thành đơn hàng chưa được sắp xếp", "CANNOT_PAUSE_NO_SORT");
                    }
                    if (planning.status !== "requested") {
                        throw appError_1.AppError.BadRequest(`Có đơn hàng chưa được yêu cầu hoàn thành`, "PLANNING_NOT_REQUESTED");
                    }
                    planning.status = newStatus;
                    await planning.save({ transaction });
                    await crud_helper_repository_1.CrudHelper.updateData({
                        model: timeOverflowPlanning_1.timeOverflowPlanning,
                        data: { status: newStatus },
                        options: { where: { planningBoxId: planning.planningBoxId, machine }, transaction },
                    });
                }
                //--------------------MEILISEARCH-----------------------
                const fullBox = await planningBoxRepository_1.planningBoxRepository.syncPlanningBoxToMeili({
                    whereCondition: { planningBoxId: { [sequelize_1.Op.in]: planningBoxIds } },
                    transaction,
                });
                if (fullBox.length > 0) {
                    const flattenData = fullBox.map(meiliTransformer_1.meiliTransformer.planningBox);
                    await meiliService_1.meiliService.syncOrUpdateMeiliData({
                        indexKey: labelFields_1.MEILI_INDEX.PLANNING_BOXES,
                        data: flattenData,
                        transaction,
                    });
                }
                return { message: `Update status:${newStatus} successfully.` };
            });
        }
        catch (error) {
            console.error("❌ accept lack qty failed:", error);
            if (error instanceof appError_1.AppError)
                throw error;
            throw appError_1.AppError.ServerError(error);
        }
    },
    updateIndex_TimeRunningBox: async ({ machine, updateIndex, dayStart, timeStart, totalTimeWorking, isNewDay, }) => {
        try {
            return await (0, transactionHelper_1.runInTransaction)(async (transaction) => {
                // 1. Cập nhật sortPlanning
                for (const item of updateIndex) {
                    if (!item.sortPlanning)
                        continue;
                    const boxTime = await crud_helper_repository_1.CrudHelper.findOne({
                        model: planningBoxMachineTime_1.PlanningBoxTime,
                        where: {
                            planningBoxId: item.planningBoxId,
                            machine,
                            status: { [sequelize_1.Op.ne]: "complete" }, //lọc bỏ đơn đã complete
                        },
                        options: { transaction },
                    });
                    if (boxTime) {
                        await crud_helper_repository_1.CrudHelper.updateData({
                            model: boxTime,
                            data: { sortPlanning: item.sortPlanning },
                            options: { transaction },
                        });
                    }
                }
                // 2. Lấy lại danh sách planning đã được update
                const sortedPlannings = await planningBoxRepository_1.planningBoxRepository.getBoxesByUpdateIndex(updateIndex, machine, transaction);
                // console.log(
                //   sortedPlannings.map((p) => ({ id: p.planningBoxId, sort: p.boxTimes?.[0]?.sortPlanning }))
                // );
                // 3. Tính toán thời gian chạy cho từng planning
                const machineInfo = await crud_helper_repository_1.CrudHelper.findOne({
                    model: machineBox_1.MachineBox,
                    where: { machineName: machine },
                    options: { transaction },
                });
                if (!machineInfo)
                    throw appError_1.AppError.NotFound(`machine not found`, "MACHINE_NOT_FOUND");
                // 4. Tính toán thời gian chạy
                const updatedPlannings = await (0, timeRunningBox_1.calTimeRunningPlanningBox)({
                    plannings: sortedPlannings,
                    machineInfo: machineInfo,
                    machine,
                    dayStart,
                    timeStart,
                    totalTimeWorking,
                    isNewDay,
                    transaction,
                });
                return {
                    message: "✅ Cập nhật sortPlanning + tính thời gian thành công",
                    data: updatedPlannings,
                };
            });
        }
        catch (error) {
            console.error("❌ update index & time running failed:", error);
            if (error instanceof appError_1.AppError)
                throw error;
            throw appError_1.AppError.ServerError(error);
        }
    },
};
//# sourceMappingURL=planningBoxService.js.map