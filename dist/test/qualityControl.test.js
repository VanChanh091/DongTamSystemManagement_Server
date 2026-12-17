"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const qcShift_1 = require("../models/qualityControl/qcShift");
const criteriaPaperCheck_1 = require("../models/admin/criteriaCheck/criteriaPaperCheck");
const criteriaBoxCheck_1 = require("../models/admin/criteriaCheck/criteriaBoxCheck");
const planningPaper_1 = require("../models/planning/planningPaper");
const planningBoxMachineTime_1 = require("../models/planning/planningBoxMachineTime");
const qcInspectionPaper_1 = require("../models/qualityControl/inspection/qcInspectionPaper");
const qcInspectionBox_1 = require("../models/qualityControl/inspection/qcInspectionBox");
const user_1 = require("../models/user/user");
const qcRepository_1 = require("../repository/production/qcRepository");
const inboundService_1 = require("../service/warehouse/inboundService");
const qcShiftService_1 = require("../service/qualityControl/qcShiftService");
const qcSessionService_1 = require("../service/qualityControl/qcSessionService");
const qcSampleService_1 = require("../service/qualityControl/qcSampleService");
const orchestratorService_1 = require("../service/qualityControl/orchestratorService");
const qcInspectionCheckService_1 = require("../service/qualityControl/qcInspectionCheckService");
const excelExporter_1 = require("../utils/helper/export/excelExporter");
const inspectionBoxRowAndColumn_1 = require("../utils/mapping/report/inspectionBoxRowAndColumn");
const inspectionPaperRowAndColumn_1 = require("../utils/mapping/report/inspectionPaperRowAndColumn");
const globals_1 = require("@jest/globals");
globals_1.jest.mock("../assets/configs/connect/redis.connect", () => ({
    __esModule: true,
    default: {},
    safeRedis: { get: globals_1.jest.fn(), set: globals_1.jest.fn(), del: globals_1.jest.fn() },
}));
globals_1.jest.mock("../assets/configs/connect/meilisearch.connect", () => ({
    meiliClient: { index: globals_1.jest.fn() },
}));
globals_1.jest.mock("../utils/helper/transactionHelper", () => ({
    runInTransaction: globals_1.jest.fn(async (cb) => cb({ LOCK: { UPDATE: "UPDATE" } })),
}));
globals_1.jest.mock("../utils/helper/cache/cacheManager", () => ({
    CacheManager: { check: globals_1.jest.fn(), clear: globals_1.jest.fn() },
}));
globals_1.jest.mock("../utils/helper/export/excelExporter", () => ({
    exportExcelStreamResponse: globals_1.jest.fn(),
}));
globals_1.jest.mock("../service/warehouse/inboundService", () => ({
    inboundService: { inboundQtyPaper: globals_1.jest.fn(), inboundQtyBox: globals_1.jest.fn() },
}));
globals_1.jest.mock("../models/user/user", () => ({ User: { findOne: globals_1.jest.fn() } }));
globals_1.jest.mock("../models/qualityControl/qcShift", () => ({
    QcShift: { findOne: globals_1.jest.fn(), create: globals_1.jest.fn() },
}));
globals_1.jest.mock("../models/qualityControl/qcSession", () => ({
    QcSession: { findOne: globals_1.jest.fn(), create: globals_1.jest.fn() },
}));
globals_1.jest.mock("../models/qualityControl/qcSampleResult", () => ({
    QcSampleResult: { bulkCreate: globals_1.jest.fn() },
}));
globals_1.jest.mock("../models/admin/criteriaCheck/criteriaPaperCheck", () => ({
    CriteriaPaperCheck: { findAll: globals_1.jest.fn() },
}));
globals_1.jest.mock("../models/admin/criteriaCheck/criteriaBoxCheck", () => ({
    CriteriaBoxCheck: { findAll: globals_1.jest.fn() },
}));
globals_1.jest.mock("../models/planning/planningPaper", () => ({
    PlanningPaper: { findOne: globals_1.jest.fn(), update: globals_1.jest.fn() },
}));
globals_1.jest.mock("../models/planning/planningBoxMachineTime", () => ({
    PlanningBoxTime: { findOne: globals_1.jest.fn(), update: globals_1.jest.fn() },
}));
globals_1.jest.mock("../models/qualityControl/inspection/qcInspectionPaper", () => ({
    QcInspectionPaper: { findAndCountAll: globals_1.jest.fn(), findAll: globals_1.jest.fn(), create: globals_1.jest.fn() },
}));
globals_1.jest.mock("../models/qualityControl/inspection/qcInspectionBox", () => ({
    QcInspectionBox: { findAndCountAll: globals_1.jest.fn(), create: globals_1.jest.fn() },
}));
globals_1.jest.mock("../models/qualityControl/inspection/inspection_request", () => ({
    InspectionRequest: { findOne: globals_1.jest.fn() },
}));
globals_1.jest.mock("../repository/production/qcRepository", () => ({
    qcRepository: {
        getAllQcSession: globals_1.jest.fn(),
        getSessionByFk: globals_1.jest.fn(),
        findByPk: globals_1.jest.fn(),
        getAllQcResult: globals_1.jest.fn(),
        getRequiredQcCriteria: globals_1.jest.fn(),
        getQcSampleResult: globals_1.jest.fn(),
        buildInspectionPaperOptions: globals_1.jest.fn(() => ({})),
        buildInspectionBoxOptions: globals_1.jest.fn(() => ({})),
    },
}));
globals_1.jest.mock("../repository/helper/crud.helper.repository", () => ({
    CrudHelper: { findOne: globals_1.jest.fn(), createData: globals_1.jest.fn(), updateData: globals_1.jest.fn() },
}));
(0, globals_1.describe)("qcShiftService, qcSessionService & qcSampleService", () => {
    (0, globals_1.beforeEach)(() => {
        globals_1.jest.clearAllMocks();
    });
    (0, globals_1.it)("qcShiftService: chặn ACTIVE_SHIFT_EXISTS và trả null khi kết thúc ca không tồn tại", async () => {
        globals_1.jest.mocked(qcShift_1.QcShift.findOne).mockResolvedValueOnce({ shiftId: 1 });
        await (0, globals_1.expect)(qcShiftService_1.qcShiftService.startShift({ userId: 1, fullName: "QC" })).rejects.toMatchObject({
            statusCode: 400,
            errorCode: "ACTIVE_SHIFT_EXISTS",
        });
        globals_1.jest.mocked(qcShift_1.QcShift.findOne).mockResolvedValueOnce(null);
        (0, globals_1.expect)((await qcShiftService_1.qcShiftService.endShift(1)).data).toBeNull();
    });
    (0, globals_1.it)("qcSessionService: kiểm tra processType, totalSample < 1 và USER_NOT_FOUND", async () => {
        await (0, globals_1.expect)(qcSessionService_1.qcSessionService.createNewSession({ processType: "paper", user: { userId: 1 } })).rejects.toMatchObject({ errorCode: "PLANNINGID_IS_REQUIRED" });
        await (0, globals_1.expect)(qcSessionService_1.qcSessionService.createNewSession({ processType: "box", user: { userId: 1 } })).rejects.toMatchObject({ errorCode: "PLANNINGBOXID_IS_REQUIRED" });
        await (0, globals_1.expect)(qcSessionService_1.qcSessionService.createNewSession({
            processType: "paper",
            planningId: 1,
            totalSample: 0,
            user: { userId: 1 },
        })).rejects.toMatchObject({
            errorCode: "TOTAL_SAMPLE_MUST_BE_GREATER_THAN_0",
        });
        globals_1.jest.mocked(user_1.User.findOne).mockResolvedValueOnce(null);
        await (0, globals_1.expect)(qcSessionService_1.qcSessionService.createNewSession({
            processType: "paper",
            planningId: 1,
            totalSample: 3,
            user: { userId: 1 },
        })).rejects.toMatchObject({
            errorCode: "USER_NOT_FOUND",
        });
    });
    (0, globals_1.it)("qcSampleService.createNewResult kiểm tra đủ điều kiện biên & pass/fail", async () => {
        globals_1.jest
            .mocked(qcRepository_1.qcRepository.findByPk)
            .mockResolvedValueOnce({ qcSessionId: 1, status: "finalized", totalSample: 2 });
        await (0, globals_1.expect)(qcSampleService_1.qcSampleService.createNewResult({ qcSessionId: 1, samples: [] })).rejects.toMatchObject({ errorCode: "QC_SESSION_FINALIZED" });
        globals_1.jest
            .mocked(qcRepository_1.qcRepository.findByPk)
            .mockResolvedValue({
            qcSessionId: 1,
            status: "checking",
            processType: "paper",
            totalSample: 2,
            update: globals_1.jest.fn(),
        });
        await (0, globals_1.expect)(qcSampleService_1.qcSampleService.createNewResult({ qcSessionId: 1, samples: [] })).rejects.toMatchObject({ errorCode: "SAMPLES_EMPTY" });
        await (0, globals_1.expect)(qcSampleService_1.qcSampleService.createNewResult({
            qcSessionId: 1,
            samples: [{ sampleIndex: 1, checklist: {} }],
        })).rejects.toMatchObject({
            errorCode: "INVALID_SAMPLE_COUNT",
        });
        await (0, globals_1.expect)(qcSampleService_1.qcSampleService.createNewResult({
            qcSessionId: 1,
            samples: [
                { sampleIndex: 0, checklist: {} },
                { sampleIndex: 2, checklist: {} },
            ],
        })).rejects.toMatchObject({ errorCode: "INVALID_SAMPLE_INDEX" });
        await (0, globals_1.expect)(qcSampleService_1.qcSampleService.createNewResult({
            qcSessionId: 1,
            samples: [
                { sampleIndex: 1, checklist: {} },
                { sampleIndex: 1, checklist: {} },
            ],
        })).rejects.toMatchObject({ errorCode: "DUPLICATE_SAMPLE_INDEX" });
        globals_1.jest
            .mocked(qcRepository_1.qcRepository.getRequiredQcCriteria)
            .mockResolvedValue([{ criteriaCode: "K1" }]);
        const failRes = await qcSampleService_1.qcSampleService.createNewResult({
            qcSessionId: 1,
            samples: [
                { sampleIndex: 1, checklist: { K1: true } },
                { sampleIndex: 2, checklist: { K1: false } },
            ],
        });
        (0, globals_1.expect)(failRes.sessionStatus).toBe("fail");
    });
});
(0, globals_1.describe)("qcSubmitService & qcInspectionService", () => {
    (0, globals_1.beforeEach)(() => {
        globals_1.jest.clearAllMocks();
    });
    (0, globals_1.it)("qcSubmitService chỉ nhập kho khi sessionStatus === 'pass'", async () => {
        globals_1.jest
            .spyOn(qcSessionService_1.qcSessionService, "createNewSession")
            .mockResolvedValue({ message: "ok", data: { qcSessionId: 10 } });
        globals_1.jest
            .spyOn(qcSampleService_1.qcSampleService, "createNewResult")
            .mockResolvedValueOnce({ sessionStatus: "fail" });
        await orchestratorService_1.qcSubmitService.submitQC({
            inboundQty: 100,
            processType: "paper",
            planningId: 5,
            samples: [],
            user: { userId: 1 },
        });
        (0, globals_1.expect)(inboundService_1.inboundService.inboundQtyPaper).not.toHaveBeenCalled();
        globals_1.jest
            .spyOn(qcSampleService_1.qcSampleService, "createNewResult")
            .mockResolvedValueOnce({ sessionStatus: "pass" });
        await orchestratorService_1.qcSubmitService.submitQC({
            inboundQty: 100,
            processType: "paper",
            planningId: 5,
            samples: [],
            user: { userId: 1 },
        });
        (0, globals_1.expect)(inboundService_1.inboundService.inboundQtyPaper).toHaveBeenCalled();
    });
    (0, globals_1.it)("qcInspectionService: kiểm tra thiếu criteria (400), emit socket khi fail, và 404 PlanningBoxTime", async () => {
        globals_1.jest.mocked(criteriaPaperCheck_1.CriteriaPaperCheck.findAll).mockResolvedValue([{ criteriaPaperCode: "P1" }]);
        await (0, globals_1.expect)(qcInspectionCheckService_1.qcInspectionService.checkingInspectionPaper({
            req: { user: { userId: 1, fullName: "QC" } },
            checking: {},
            errProgress: {},
            otherData: { planningId: 1, machine: "Máy 1800" },
        })).rejects.toMatchObject({ statusCode: 400, errorCode: "MISSING_REQUIRED_CRITERIA" });
        const emitMock = globals_1.jest.fn();
        globals_1.jest.mocked(qcInspectionPaper_1.QcInspectionPaper.create).mockResolvedValueOnce({ qcInspectionPaperId: 9 });
        await qcInspectionCheckService_1.qcInspectionService.checkingInspectionPaper({
            req: {
                user: { userId: 1, fullName: "QC" },
                io: { to: globals_1.jest.fn(() => ({ emit: emitMock })) },
            },
            checking: {},
            errProgress: { P1: false },
            otherData: { planningId: 1, machine: "Máy 1800" },
        });
        (0, globals_1.expect)(planningPaper_1.PlanningPaper.update).toHaveBeenCalledWith({ statusCheck: "failed" }, globals_1.expect.any(Object));
        (0, globals_1.expect)(emitMock).toHaveBeenCalledWith("qc-inspection-paper", globals_1.expect.objectContaining({ planningId: 1 }));
        globals_1.jest.mocked(planningBoxMachineTime_1.PlanningBoxTime.findOne).mockResolvedValueOnce(null);
        await (0, globals_1.expect)(qcInspectionCheckService_1.qcInspectionService.checkingInspectionBox({
            req: { user: { userId: 1, fullName: "QC" } },
            errProgress: {},
            otherData: { planningBoxId: 1, machine: "Máy In" },
        })).rejects.toMatchObject({ statusCode: 404, errorCode: "PLANNING_BOX_NOT_FOUND" });
        globals_1.jest
            .mocked(planningBoxMachineTime_1.PlanningBoxTime.findOne)
            .mockResolvedValueOnce({ boxTimeId: 11, planningBoxId: 1, machine: "Máy In" });
        globals_1.jest.mocked(criteriaBoxCheck_1.CriteriaBoxCheck.findAll).mockResolvedValueOnce([{ criteriaBoxCode: "B1" }]);
        globals_1.jest.mocked(qcInspectionBox_1.QcInspectionBox.create).mockResolvedValueOnce({ qcInspectionBoxId: 3 });
        await qcInspectionCheckService_1.qcInspectionService.checkingInspectionBox({
            req: { user: { userId: 1, fullName: "QC" } },
            errProgress: { B1: true },
            otherData: { planningBoxId: 1, machine: "Máy In" },
        });
        (0, globals_1.expect)(planningBoxMachineTime_1.PlanningBoxTime.update).toHaveBeenCalledWith({ statusCheck: "passed" }, globals_1.expect.any(Object));
    });
    (0, globals_1.it)("qcInspectionService export Excel kiểm tra validate khoảng ngày, mapping và gọi stream", async () => {
        await (0, globals_1.expect)(qcInspectionCheckService_1.qcInspectionService.exportExcelInspectionPaper({
            res: {},
            fromDate: "",
            toDate: "2026-12-10",
            userName: "Admin",
        })).rejects.toMatchObject({ statusCode: 400, errorCode: "MISSING_DATE_RANGE" });
        await (0, globals_1.expect)(qcInspectionCheckService_1.qcInspectionService.exportExcelInspectionBox({
            res: {},
            fromDate: "2026-12-15",
            toDate: "2026-12-10",
            userName: "Admin",
        })).rejects.toMatchObject({ statusCode: 400, errorCode: "INVALID_DATE_RANGE" });
        await qcInspectionCheckService_1.qcInspectionService.exportExcelInspectionPaper({
            res: {},
            fromDate: "2026-12-01",
            toDate: "2026-12-10",
            userName: "Admin",
            machine: "Máy 1350",
        });
        (0, globals_1.expect)(excelExporter_1.exportExcelStreamResponse).toHaveBeenCalledWith(globals_1.expect.anything(), globals_1.expect.objectContaining({
            fileName: "inspection_paper_may-1350",
            model: qcInspectionPaper_1.QcInspectionPaper,
        }));
        await qcInspectionCheckService_1.qcInspectionService.exportExcelInspectionBox({
            res: {},
            fromDate: "2026-12-01",
            toDate: "2026-12-10",
            userName: "Admin",
        });
        (0, globals_1.expect)(excelExporter_1.exportExcelStreamResponse).toHaveBeenCalledWith(globals_1.expect.anything(), globals_1.expect.objectContaining({
            fileName: "inspection_box_all_machines",
            model: qcInspectionBox_1.QcInspectionBox,
        }));
        (0, globals_1.expect)((0, inspectionBoxRowAndColumn_1.getInspectionBoxColumns)("Máy In").some((c) => c.key === "colorCount")).toBe(true);
        (0, globals_1.expect)((0, inspectionBoxRowAndColumn_1.getInspectionBoxColumns)("Máy In").some((c) => c.key === "stitchCount")).toBe(false);
        (0, globals_1.expect)((0, inspectionBoxRowAndColumn_1.getInspectionBoxColumns)().some((c) => c.key === "stitchCount")).toBe(true);
        const paperRow = (0, inspectionPaperRowAndColumn_1.mapInspectionPaperRow)({
            timeInspection: new Date("2026-12-10T08:30:00Z"),
            checkedBy: "QC A",
            result: false,
            patValue: 1,
            checkList: JSON.stringify({ BLISHTER: false, WRONG_WIDTH: true }),
            PlanningPaper: {
                orderId: "ORD01",
                chooseMachine: "Máy 1350",
                dayReplace: "1N",
                sizePaperPLaning: 120,
                lengthPaperPlanning: 200,
                runningPlan: 500,
                Order: { flute: "3E", isFSC: true, Customer: { customerName: "KH A" } },
            },
        }, 0);
        (0, globals_1.expect)(paperRow.blishter).toBe("Lỗi");
        (0, globals_1.expect)(paperRow.wrongWidth).toBe("");
        (0, globals_1.expect)(paperRow.result).toBe("Không đạt");
        (0, globals_1.expect)(paperRow.patValue).toBe("Đạt");
        (0, globals_1.expect)(paperRow.isFSC).toBe("Có");
        const boxRow = (0, inspectionBoxRowAndColumn_1.mapInspectionBoxRow)({
            timeInspection: new Date("2026-12-10T08:30:00Z"),
            checkedBy: "QC B",
            result: true,
            checkList: { BOX_DIMENSIONS: false, COLOR_COUNT: true },
            PlanningBoxTime: {
                machine: "Máy In",
                runningPlan: 300,
                PlanningBox: {
                    orderId: "ORD02",
                    day: "1N",
                    size: 50,
                    length: 80,
                    Order: { QC_box: "30x40", Customer: { customerName: "KH B" } },
                },
            },
        }, 0);
        (0, globals_1.expect)(boxRow.boxDimension).toBe("Lỗi");
        (0, globals_1.expect)(boxRow.colorCount).toBe("");
        (0, globals_1.expect)(boxRow.result).toBe("Đạt");
        (0, globals_1.expect)(boxRow.machine).toBe("Máy In");
    });
});
//# sourceMappingURL=qualityControl.test.js.map