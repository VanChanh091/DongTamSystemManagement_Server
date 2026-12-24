"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const cacheManager_1 = require("../utils/helper/cache/cacheManager");
const inspection_queue_1 = require("../assets/configs/queue/inspection.queue");
const order_1 = require("../models/order/order");
const inventory_1 = require("../models/warehouse/inventory/inventory");
const machinePaper_1 = require("../models/admin/machine/machinePaper");
const planningPaper_1 = require("../models/planning/planningPaper");
const timeOverflowPlanning_1 = require("../models/planning/timeOverflowPlanning");
const paper_requirement_layers_1 = require("../models/planning/requirement/paper_requirement_layers");
const inspection_request_1 = require("../models/qualityControl/inspection/inspection_request");
const planningPaperRepository_1 = require("../repository/planning/planningPaperRepository");
const planningBoxRepository_1 = require("../repository/planning/planningBoxRepository");
const planningStatusRepository_1 = require("../repository/planning/planningStatusRepository");
const systemConfigService_1 = require("../service/admin/systemConfigService");
const crud_helper_repository_1 = require("../repository/helper/crud.helper.repository");
const planningPaperService_1 = require("../service/planning/planningPaperService");
const planningBoxService_1 = require("../service/planning/planningBoxService");
const planningStatusService_1 = require("../service/planning/planningStatusService");
const paperRequirementService_1 = require("../service/planning/paperRequirementService");
const timeRunningPaper_1 = require("../service/planning/helper/timeRunningPaper");
const planning_timeRunning_helper_1 = require("../utils/helper/modelHelper/planning.timeRunning.helper");
const globals_1 = require("@jest/globals");
globals_1.jest.mock("../assets/configs/connect/redis.connect", () => ({
    __esModule: true,
    default: {},
    safeRedis: { get: globals_1.jest.fn(), set: globals_1.jest.fn(), del: globals_1.jest.fn() },
}));
globals_1.jest.mock("../assets/configs/connect/meilisearch.connect", () => ({
    meiliClient: { index: globals_1.jest.fn() },
}));
globals_1.jest.mock("../assets/configs/queue/inspection.queue", () => ({
    cancelInspectionTimers: globals_1.jest.fn(async () => undefined),
    scheduleInspectionTimers: globals_1.jest.fn(async () => undefined),
}));
globals_1.jest.mock("../utils/helper/transactionHelper", () => ({
    runInTransaction: globals_1.jest.fn(async (cb) => cb({ LOCK: { UPDATE: "UPDATE" } })),
}));
globals_1.jest.mock("../utils/helper/cache/cacheManager", () => ({
    CacheManager: { check: globals_1.jest.fn(), clear: globals_1.jest.fn() },
}));
globals_1.jest.mock("../service/system/meiliService", () => ({
    meiliService: { syncOrUpdateMeiliData: globals_1.jest.fn(), deleteMeiliData: globals_1.jest.fn() },
}));
globals_1.jest.mock("../models/order/order", () => ({
    Order: { findOne: globals_1.jest.fn(), update: globals_1.jest.fn(), count: globals_1.jest.fn() },
}));
globals_1.jest.mock("../models/order/orderApproved", () => ({ OrderApproved: {} }));
globals_1.jest.mock("../models/user/user", () => ({ User: {} }));
globals_1.jest.mock("../models/warehouse/inventory/inventory", () => ({ Inventory: { findOne: globals_1.jest.fn() } }));
globals_1.jest.mock("../models/planning/planningPaper", () => ({
    PlanningPaper: { findAll: globals_1.jest.fn(), findByPk: globals_1.jest.fn(), update: globals_1.jest.fn(), destroy: globals_1.jest.fn() },
}));
globals_1.jest.mock("../models/planning/planningBox", () => ({ PlanningBox: { destroy: globals_1.jest.fn() } }));
globals_1.jest.mock("../models/planning/planningBoxMachineTime", () => ({
    PlanningBoxTime: { findAll: globals_1.jest.fn(), update: globals_1.jest.fn(), destroy: globals_1.jest.fn() },
}));
globals_1.jest.mock("../models/planning/timeOverflowPlanning", () => ({
    timeOverflowPlanning: { findAll: globals_1.jest.fn(), create: globals_1.jest.fn(), destroy: globals_1.jest.fn() },
}));
globals_1.jest.mock("../models/planning/requirement/paperRequirements", () => ({
    PaperRequirements: { findAll: globals_1.jest.fn(), findOne: globals_1.jest.fn(), update: globals_1.jest.fn() },
}));
globals_1.jest.mock("../models/planning/requirement/paper_requirement_layers", () => ({
    PaperRequirementLayers: { bulkCreate: globals_1.jest.fn() },
}));
globals_1.jest.mock("../models/admin/machine/machinePaper", () => ({
    MachinePaper: { findOne: globals_1.jest.fn(), findAll: globals_1.jest.fn() },
}));
globals_1.jest.mock("../models/admin/machine/machineBox", () => ({ MachineBox: { findOne: globals_1.jest.fn() } }));
globals_1.jest.mock("../service/admin/systemConfigService", () => ({
    systemConfigService: {
        getValue: globals_1.jest.fn(),
    },
}));
globals_1.jest.mock("../models/qualityControl/inspection/inspection_request", () => ({
    InspectionRequest: { findAll: globals_1.jest.fn(), update: globals_1.jest.fn() },
}));
globals_1.jest.mock("../repository/planning/planningPaperRepository", () => ({
    planningPaperRepository: {
        getPlanningPaper: globals_1.jest.fn(),
        planningPaperTotals: globals_1.jest.fn(),
        getPapersById: globals_1.jest.fn(),
        getPapersByUpdateIndex: globals_1.jest.fn(),
        syncAllPaperToMeili: globals_1.jest.fn(),
        syncPaperFromOrderToMeili: globals_1.jest.fn(),
        countObDetailByPlanningId: globals_1.jest.fn(),
    },
}));
globals_1.jest.mock("../repository/planning/planningBoxRepository", () => ({
    planningBoxRepository: {
        getPlanningBox: globals_1.jest.fn(),
        getAllPlanningBox: globals_1.jest.fn(),
        getBoxsById: globals_1.jest.fn(),
        getBoxTimeByIds: globals_1.jest.fn(),
        getBoxByPlanningBoxIds: globals_1.jest.fn(),
        getBoxTimeToUpdateIndex: globals_1.jest.fn(),
        syncAllBoxToMeili: globals_1.jest.fn(),
        getLastPlanning: globals_1.jest.fn(),
    },
}));
globals_1.jest.mock("../repository/planning/planningStatusRepository", () => ({
    planningStatusRepository: {
        getOrderAccept: globals_1.jest.fn(),
        findOrderById: globals_1.jest.fn(),
        getStopByIds: globals_1.jest.fn(),
    },
}));
globals_1.jest.mock("../repository/planning/paperRequirementRepository", () => ({
    paperRequirementRepo: {
        getAllPaperRequirements: globals_1.jest.fn(),
        getLayersByRequirementId: globals_1.jest.fn(),
        sumTotalRequiredRequirement: globals_1.jest.fn(),
    },
}));
globals_1.jest.mock("../repository/helper/crud.helper.repository", () => ({
    CrudHelper: {
        findOne: globals_1.jest.fn(),
        createData: globals_1.jest.fn(),
        bulkCreate: globals_1.jest.fn(),
        updateData: globals_1.jest.fn(),
        destroyData: globals_1.jest.fn(),
    },
}));
(0, globals_1.describe)("planningPaperService", () => {
    (0, globals_1.beforeEach)(() => {
        globals_1.jest.clearAllMocks();
        globals_1.jest.mocked(cacheManager_1.CacheManager.check).mockResolvedValue({ isChanged: false });
    });
    (0, globals_1.it)("applyPlanningSortAndOverflow tách sorted/unsorted, nhân bản overflow và ẩn trường nhạy cảm", () => {
        const raw = [
            {
                planningId: 1,
                sortPlanning: null,
                ghepKho: 120,
                runningPlan: 500,
                quantityManufacture: 500,
                Order: { quantityManufacture: 500, totalPrice: 1e6, totalPriceVAT: 1.1e6 },
                timeOverFlow: null,
                toJSON() {
                    return { ...this };
                },
            },
            {
                planningId: 2,
                sortPlanning: 1,
                ghepKho: 100,
                runningPlan: 200,
                quantityManufacture: 200,
                Order: { quantityManufacture: 200, totalPrice: 5e5, totalPriceVAT: 5.5e5 },
                timeOverFlow: {
                    overflowDayStart: "2026-12-02",
                    overflowTimeRunning: "08:00",
                    overflowDayCompleted: null,
                },
                toJSON() {
                    return { ...this };
                },
            },
        ];
        const result = planningPaperService_1.planningPaperService.applyPlanningSortAndOverflow(raw);
        (0, globals_1.expect)(result).toHaveLength(3);
        (0, globals_1.expect)(result[0].planningId).toBe(2);
        (0, globals_1.expect)(result[1].isOverflow).toBe(true);
        (0, globals_1.expect)(result[1]).not.toHaveProperty("runningPlan");
        (0, globals_1.expect)(result[2].planningId).toBe(1);
    });
    (0, globals_1.it)("changeMachinePlanning chặn thiếu máy, máy sai và đơn 1 lớp chạy máy tấm", async () => {
        await (0, globals_1.expect)(planningPaperService_1.planningPaperService.changeMachinePlanning([1], "  ")).rejects.toMatchObject({
            statusCode: 400,
            errorCode: "INVALID_MACHINE",
        });
        globals_1.jest.mocked(machinePaper_1.MachinePaper.findOne).mockResolvedValueOnce(null);
        await (0, globals_1.expect)(planningPaperService_1.planningPaperService.changeMachinePlanning([1], "Máy Ảo")).rejects.toMatchObject({
            statusCode: 400,
            errorCode: "INVALID_MACHINE",
        });
        globals_1.jest.mocked(machinePaper_1.MachinePaper.findOne).mockResolvedValueOnce({ machineName: "Máy 1800" });
        globals_1.jest
            .mocked(planningPaperRepository_1.planningPaperRepository.getPapersById)
            .mockResolvedValueOnce([{ planningId: 1, Order: { flute: "1E" } }]);
        await (0, globals_1.expect)(planningPaperService_1.planningPaperService.changeMachinePlanning([1], "Máy 1800")).rejects.toMatchObject({
            statusCode: 400,
            errorCode: "INVALID_MACHINE_FOR_FLUTE",
        });
    });
    (0, globals_1.it)("completePlanningPaper kiểm tra biên qtyProduced == runningPlan, LACK_QUANTITY và hủy timer QC", async () => {
        globals_1.jest
            .mocked(planningPaperRepository_1.planningPaperRepository.getPapersById)
            .mockResolvedValueOnce([
            {
                planningId: 1,
                orderId: "DH1",
                status: "requested",
                runningPlan: 100,
                qtyProduced: 99,
                Order: { quantityManufacture: 1 },
            },
        ]);
        await (0, globals_1.expect)(planningPaperService_1.planningPaperService.completePlanningPaper(1, false)).rejects.toMatchObject({
            statusCode: 400,
            errorCode: "LACK_QUANTITY",
        });
        globals_1.jest
            .mocked(planningPaperRepository_1.planningPaperRepository.getPapersById)
            .mockResolvedValueOnce([
            {
                planningId: 1,
                orderId: "DH1",
                status: "requested",
                runningPlan: 100,
                qtyProduced: 100,
                Order: { quantityManufacture: 0 },
            },
        ]);
        globals_1.jest.mocked(timeOverflowPlanning_1.timeOverflowPlanning.findAll).mockResolvedValueOnce([]);
        globals_1.jest.mocked(inspection_request_1.InspectionRequest.findAll).mockResolvedValueOnce([{ inspectionId: 77 }]);
        await planningPaperService_1.planningPaperService.completePlanningPaper(1, false);
        (0, globals_1.expect)(inspection_queue_1.cancelInspectionTimers).toHaveBeenCalledWith(77);
        globals_1.jest
            .mocked(planningPaperRepository_1.planningPaperRepository.getPapersById)
            .mockResolvedValueOnce([
            {
                planningId: 2,
                orderId: "DH2",
                status: "planning",
                runningPlan: 50,
                qtyProduced: 0,
                Order: { quantityManufacture: 0 },
            },
        ]);
        await (0, globals_1.expect)(planningPaperService_1.planningPaperService.completePlanningPaper(2, true)).rejects.toMatchObject({
            statusCode: 400,
            errorCode: "PLANNING_NOT_PRODUCED",
        });
        globals_1.jest
            .mocked(planningPaperRepository_1.planningPaperRepository.getPapersById)
            .mockResolvedValueOnce([
            {
                planningId: 2,
                orderId: "DH2",
                status: "planning",
                runningPlan: 0,
                qtyProduced: 0,
                Order: { quantityManufacture: 50 },
            },
        ]);
        globals_1.jest.mocked(timeOverflowPlanning_1.timeOverflowPlanning.findAll).mockResolvedValueOnce([]);
        globals_1.jest.mocked(inspection_request_1.InspectionRequest.findAll).mockResolvedValueOnce([]);
        await planningPaperService_1.planningPaperService.completePlanningPaper(2, true);
    });
    (0, globals_1.it)("pauseOrAcceptLackQtyPLanning chặn reject có sản lượng (409) và stop đã xuất kho (409)", async () => {
        globals_1.jest
            .mocked(planningPaperRepository_1.planningPaperRepository.getPapersById)
            .mockResolvedValueOnce([{ planningId: 1, orderId: "DH1", qtyProduced: 10 }]);
        globals_1.jest.mocked(crud_helper_repository_1.CrudHelper.findOne).mockResolvedValueOnce({ orderId: "DH1" });
        await (0, globals_1.expect)(planningPaperService_1.planningPaperService.pauseOrAcceptLackQtyPLanning({
            planningIds: [1],
            newStatus: "reject",
            username: "a",
        })).rejects.toMatchObject({ statusCode: 409, errorCode: "CANNOT_REJECT_PRODUCED_PLANNING" });
        globals_1.jest
            .mocked(planningPaperRepository_1.planningPaperRepository.getPapersById)
            .mockResolvedValueOnce([{ planningId: 1, orderId: "DH1", qtyProduced: 0 }]);
        globals_1.jest.mocked(crud_helper_repository_1.CrudHelper.findOne).mockResolvedValueOnce({ orderId: "DH1" });
        globals_1.jest.mocked(planningPaperRepository_1.planningPaperRepository.countObDetailByPlanningId).mockResolvedValueOnce(1);
        await (0, globals_1.expect)(planningPaperService_1.planningPaperService.pauseOrAcceptLackQtyPLanning({
            planningIds: [1],
            newStatus: "stop",
            username: "a",
        })).rejects.toMatchObject({ statusCode: 409, errorCode: "PLANNING_HAS_OUTBOUND_DETAILS" });
    });
});
(0, globals_1.describe)("planningBoxService, planningStatusService, paperRequirementService & timeRunning", () => {
    (0, globals_1.beforeEach)(() => {
        globals_1.jest.clearAllMocks();
    });
    (0, globals_1.it)("planningBoxService: completePlanningBox & acceptLackQtyBox kiểm tra thiếu SL và chưa sắp xếp", async () => {
        globals_1.jest
            .mocked(planningBoxRepository_1.planningBoxRepository.getBoxsById)
            .mockResolvedValueOnce([
            {
                planningBoxId: 1,
                qtyProduced: 50,
                runningPlan: 100,
                status: "requested",
                PlanningBox: { orderId: "DH1" },
            },
        ]);
        await (0, globals_1.expect)(planningBoxService_1.planningBoxService.completePlanningBox(1, "Máy In")).rejects.toMatchObject({
            statusCode: 400,
            errorCode: "LACK_QUANTITY",
        });
        globals_1.jest
            .mocked(planningBoxRepository_1.planningBoxRepository.getBoxsById)
            .mockResolvedValueOnce([
            { planningBoxId: 1, sortPlanning: null, status: "requested" },
        ]);
        await (0, globals_1.expect)(planningBoxService_1.planningBoxService.acceptLackQtyBox([1], "lackOfQty", "Máy In")).rejects.toMatchObject({
            statusCode: 409,
            errorCode: "CANNOT_PAUSE_NO_SORT",
        });
    });
    (0, globals_1.it)("planningBoxService.getPlanningBoxSorted: đặt qtyPaper, runningPlan và totalPrice bằng 0 cho phần tràn giờ", async () => {
        const bt = {
            boxTimeId: 10,
            machine: "Máy Dán",
            sortPlanning: 1,
            runningPlan: 35200,
            qtyProduced: 0,
            dayStart: "2026-12-21",
            dayCompleted: null,
            timeRunning: "22:00:00",
            toJSON() {
                return { ...this };
            },
        };
        const planningRecord = {
            planningBoxId: 1,
            orderId: "176/12/26/D001",
            qtyPaper: 35200,
            Order: { flute: "3B", totalPrice: 5000000 },
            boxTimes: [bt],
            timeOverFlow: [
                {
                    overflowDayStart: "2026-12-22",
                    overflowDayCompleted: null,
                    overflowTimeRunning: "10:30:00",
                },
            ],
            toJSON() {
                return {
                    planningBoxId: this.planningBoxId,
                    orderId: this.orderId,
                    qtyPaper: this.qtyPaper,
                    Order: { ...this.Order },
                    boxTimes: [bt.toJSON()],
                    timeOverFlow: this.timeOverFlow,
                };
            },
        };
        globals_1.jest.mocked(planningBoxRepository_1.planningBoxRepository.getAllPlanningBox).mockResolvedValueOnce([planningRecord]);
        const result = await planningBoxService_1.planningBoxService.getPlanningBoxSorted("Máy Dán");
        (0, globals_1.expect)(result).toHaveLength(2);
        (0, globals_1.expect)(result[0].qtyPaper).toBe(35200);
        (0, globals_1.expect)(result[0].boxTimes[0].runningPlan).toBe(35200);
        (0, globals_1.expect)(result[0].Order.totalPrice).toBe(5000000);
        (0, globals_1.expect)(result[1].isOverflow).toBe(true);
        (0, globals_1.expect)(result[1].qtyPaper).toBe(0);
        (0, globals_1.expect)(result[1].boxTimes[0].runningPlan).toBe(0);
        (0, globals_1.expect)(result[1].Order.totalPrice).toBe(0);
    });
    (0, globals_1.it)("planningStatusService: planningOrder tính định mức giấy và backOrderToReject chặn tồn kho != 0", async () => {
        globals_1.jest
            .mocked(planningStatusRepository_1.planningStatusRepository.findOrderById)
            .mockResolvedValueOnce({ orderId: "DH1", flute: "1E" });
        await (0, globals_1.expect)(planningStatusService_1.planningStatusService.planningOrder("DH1", {
            chooseMachine: "Máy 1800",
            runningPlan: 100,
            ghepKho: 100,
        })).rejects.toMatchObject({ statusCode: 400, errorCode: "INVALID_MACHINE_FOR_FLUTE" });
        globals_1.jest.mocked(planningStatusRepository_1.planningStatusRepository.findOrderById).mockResolvedValueOnce({
            orderId: "DH2",
            flute: "3E",
            numberChild: 1,
            pricePaper: 2000,
            isBox: false,
        });
        globals_1.jest.mocked(machinePaper_1.MachinePaper.findOne).mockResolvedValueOnce({ machineId: 1 });
        globals_1.jest
            .mocked(systemConfigService_1.systemConfigService.getValue)
            .mockResolvedValueOnce([
            {
                machineName: "Máy 1800",
                waveCrest: 1,
                waveCrestSoft: 1,
                lossInProcess: 2,
                lossInSheetingAndSlitting: 1,
            },
        ])
            .mockResolvedValueOnce([
            {
                machineName: "Máy 1800",
                fluteE_1: 1.4,
                fluteE_2: 1.4,
                fluteB: 1.3,
                fluteC: 1.45,
                fluteA: 1.5,
            },
        ]);
        globals_1.jest
            .mocked(crud_helper_repository_1.CrudHelper.createData)
            .mockResolvedValueOnce({
            planningId: 10,
            chooseMachine: "Máy 1800",
            lengthPaperPlanning: 100,
            sizePaperPLaning: 50,
            runningPlan: 100,
        })
            .mockResolvedValueOnce({ requirementId: 20 });
        globals_1.jest
            .mocked(planningPaperRepository_1.planningPaperRepository.syncPaperFromOrderToMeili)
            .mockResolvedValueOnce(null);
        await planningStatusService_1.planningStatusService.planningOrder("DH2", {
            chooseMachine: "Máy 1800",
            runningPlan: 100,
            ghepKho: 50,
            lengthPaperPlanning: 100,
            sizePaperPLaning: 50,
            day: "N120",
            songE: "X110",
            matE: "M120",
        });
        (0, globals_1.expect)(crud_helper_repository_1.CrudHelper.bulkCreate).toHaveBeenCalled();
        globals_1.jest.mocked(planningStatusRepository_1.planningStatusRepository.findOrderById).mockResolvedValueOnce({
            orderId: "DH_2E",
            flute: "2E",
            numberChild: 1,
            pricePaper: 2000,
            isBox: false,
        });
        globals_1.jest.mocked(machinePaper_1.MachinePaper.findOne).mockResolvedValueOnce({ machineId: 2 });
        globals_1.jest
            .mocked(systemConfigService_1.systemConfigService.getValue)
            .mockResolvedValueOnce([
            {
                machineName: "Máy 2 Lớp",
                lossInProcess: 2,
                lossInSheetingAndSlitting: 1,
                waveCrest: 1,
                waveCrestSoft: 1,
            },
        ])
            .mockResolvedValueOnce([
            {
                machineName: "Máy 2 Lớp",
                fluteE_1: 1.3,
                fluteE_2: 1.3,
                fluteB: 1.35,
                fluteC: 1.45,
                fluteA: 1.5,
            },
        ]);
        globals_1.jest
            .mocked(crud_helper_repository_1.CrudHelper.createData)
            .mockResolvedValueOnce({
            planningId: 11,
            chooseMachine: "Máy 2 Lớp",
            lengthPaperPlanning: 100,
            sizePaperPLaning: 50,
            runningPlan: 100,
        })
            .mockResolvedValueOnce({ requirementId: 21 });
        globals_1.jest
            .mocked(planningPaperRepository_1.planningPaperRepository.syncPaperFromOrderToMeili)
            .mockResolvedValueOnce(null);
        await planningStatusService_1.planningStatusService.planningOrder("DH_2E", {
            chooseMachine: "Máy 2 Lớp",
            runningPlan: 100,
            ghepKho: 150,
            lengthPaperPlanning: 100,
            sizePaperPLaning: 50,
            dayReplace: "",
            songEReplace: "EMDP100",
            matEReplace: "MDP100",
        });
        (0, globals_1.expect)(crud_helper_repository_1.CrudHelper.bulkCreate).toHaveBeenLastCalledWith(globals_1.expect.objectContaining({
            model: paper_requirement_layers_1.PaperRequirementLayers,
            data: [
                globals_1.expect.objectContaining({
                    layerIndex: 1,
                    layerRole: "FLUTE_1",
                    paperCode: "MDP100",
                    weightGsm: 100,
                    fluteType: "E",
                }),
                globals_1.expect.objectContaining({
                    layerIndex: 2,
                    layerRole: "TOP",
                    paperCode: "MDP100",
                    weightGsm: 100,
                    fluteType: null,
                }),
            ],
        }));
        globals_1.jest.mocked(order_1.Order.findOne).mockResolvedValueOnce({ orderId: "DH1", userId: 1 });
        globals_1.jest.mocked(planningPaper_1.PlanningPaper.findAll).mockResolvedValueOnce([{ qtyProduced: 0 }]);
        globals_1.jest.mocked(inventory_1.Inventory.findOne).mockResolvedValueOnce({ valueInventory: 50000 });
        await (0, globals_1.expect)(planningStatusService_1.planningStatusService.backOrderToReject({ user: {} }, "DH1")).rejects.toMatchObject({
            statusCode: 400,
            errorCode: "INVENTORY_VALUE_NOT_ZERO",
        });
    });
    (0, globals_1.it)("paperRequirementService & addMinutes / calculateTimeRunning", async () => {
        (0, globals_1.expect)((await paperRequirementService_1.paperRequirementService.getPaperRequirementByField({
            machine: "M1",
            field: "orderId",
            keyword: "   ",
        })).data).toEqual([]);
        const summary = (0, paperRequirementService_1.calculateRequirementsSummary)([
            { totalRequiredQty: 10.125, totalPrice: 100.4, ghepKho: 120 },
            { totalRequiredQty: 5.125, totalPrice: 200.6, ghepKho: 120 },
        ]);
        (0, globals_1.expect)(summary.totalRequiredQty).toBe(15.25);
        const end = (0, planning_timeRunning_helper_1.addMinutes)(new Date(2026, 11, 1, 11, 20, 0), 20);
        (0, globals_1.expect)(end.getHours()).toBe(12);
        (0, globals_1.expect)(end.getMinutes()).toBe(10);
        await (0, globals_1.expect)((0, timeRunningPaper_1.calculateTimeRunning)({
            plannings: [
                {
                    planningId: 1,
                    status: "planning",
                    ghepKho: 100,
                    runningPlan: 100,
                    lengthPaperPlanning: 100,
                    Order: { dvt: "Tấm", flute: "3E" },
                },
            ],
            machineMap: {
                m2: { speed3Layer: 0, machinePerformance: 100, timeChangeSize: 5, timeChangeSameSize: 2 },
            },
            machine: "Máy 1800",
            dayStart: "2026-12-01",
            timeStart: "08:00",
            totalTimeWorking: 8,
            transaction: {},
        })).rejects.toMatchObject({ statusCode: 400, errorCode: "INVALID_MACHINE_CONFIG" });
    });
});
//# sourceMappingURL=planning.test.js.map