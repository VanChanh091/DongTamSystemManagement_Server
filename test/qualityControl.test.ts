import { QcShift } from "../models/qualityControl/qcShift";
import { CriteriaPaperCheck } from "../models/admin/criteriaCheck/criteriaPaperCheck";
import { CriteriaBoxCheck } from "../models/admin/criteriaCheck/criteriaBoxCheck";
import { PlanningPaper } from "../models/planning/planningPaper";
import { PlanningBoxTime } from "../models/planning/planningBoxMachineTime";
import { QcInspectionPaper } from "../models/qualityControl/inspection/qcInspectionPaper";
import { QcInspectionBox } from "../models/qualityControl/inspection/qcInspectionBox";
import { User } from "../models/user/user";
import { qcRepository } from "../repository/production/qcRepository";
import { inboundService } from "../service/warehouse/inboundService";
import { qcShiftService } from "../service/qualityControl/qcShiftService";
import { qcSessionService } from "../service/qualityControl/qcSessionService";
import { qcSampleService } from "../service/qualityControl/qcSampleService";
import { qcSubmitService } from "../service/qualityControl/orchestratorService";
import { qcInspectionService } from "../service/qualityControl/qcInspectionCheckService";
import { exportExcelStreamResponse } from "../utils/helper/export/excelExporter";
import {
  getInspectionBoxColumns,
  mapInspectionBoxRow,
} from "../utils/mapping/report/inspectionBoxRowAndColumn";
import { mapInspectionPaperRow } from "../utils/mapping/report/inspectionPaperRowAndColumn";
import { jest, describe, it, expect, beforeEach } from "@jest/globals";

jest.mock("../assets/configs/connect/redis.connect", () => ({
  __esModule: true,
  default: {},
  safeRedis: { get: jest.fn(), set: jest.fn(), del: jest.fn() },
}));
jest.mock("../assets/configs/connect/meilisearch.connect", () => ({
  meiliClient: { index: jest.fn() },
}));
jest.mock("../utils/helper/transactionHelper", () => ({
  runInTransaction: jest.fn(async (cb: any) => cb({ LOCK: { UPDATE: "UPDATE" } })),
}));
jest.mock("../utils/helper/cache/cacheManager", () => ({
  CacheManager: { check: jest.fn(), clear: jest.fn() },
}));
jest.mock("../utils/helper/export/excelExporter", () => ({
  exportExcelStreamResponse: jest.fn(),
}));
jest.mock("../service/warehouse/inboundService", () => ({
  inboundService: { inboundQtyPaper: jest.fn(), inboundQtyBox: jest.fn() },
}));

jest.mock("../models/user/user", () => ({ User: { findOne: jest.fn() } }));
jest.mock("../models/qualityControl/qcShift", () => ({
  QcShift: { findOne: jest.fn(), create: jest.fn() },
}));
jest.mock("../models/qualityControl/qcSession", () => ({
  QcSession: { findOne: jest.fn(), create: jest.fn() },
}));
jest.mock("../models/qualityControl/qcSampleResult", () => ({
  QcSampleResult: { bulkCreate: jest.fn() },
}));
jest.mock("../models/admin/criteriaCheck/criteriaPaperCheck", () => ({
  CriteriaPaperCheck: { findAll: jest.fn() },
}));
jest.mock("../models/admin/criteriaCheck/criteriaBoxCheck", () => ({
  CriteriaBoxCheck: { findAll: jest.fn() },
}));
jest.mock("../models/planning/planningPaper", () => ({
  PlanningPaper: { findOne: jest.fn(), update: jest.fn() },
}));
jest.mock("../models/planning/planningBoxMachineTime", () => ({
  PlanningBoxTime: { findOne: jest.fn(), update: jest.fn() },
}));
jest.mock("../models/qualityControl/inspection/qcInspectionPaper", () => ({
  QcInspectionPaper: { findAndCountAll: jest.fn(), findAll: jest.fn(), create: jest.fn() },
}));
jest.mock("../models/qualityControl/inspection/qcInspectionBox", () => ({
  QcInspectionBox: { findAndCountAll: jest.fn(), create: jest.fn() },
}));
jest.mock("../models/qualityControl/inspection/inspection_request", () => ({
  InspectionRequest: { findOne: jest.fn() },
}));

jest.mock("../repository/production/qcRepository", () => ({
  qcRepository: {
    getAllQcSession: jest.fn(),
    getSessionByFk: jest.fn(),
    findByPk: jest.fn(),
    getAllQcResult: jest.fn(),
    getRequiredQcCriteria: jest.fn(),
    getQcSampleResult: jest.fn(),
    buildInspectionPaperOptions: jest.fn(() => ({})),
    buildInspectionBoxOptions: jest.fn(() => ({})),
  },
}));
jest.mock("../repository/helper/crud.helper.repository", () => ({
  CrudHelper: { findOne: jest.fn(), createData: jest.fn(), updateData: jest.fn() },
}));

describe("qcShiftService, qcSessionService & qcSampleService", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("qcShiftService: chặn ACTIVE_SHIFT_EXISTS và trả null khi kết thúc ca không tồn tại", async () => {
    jest.mocked(QcShift.findOne).mockResolvedValueOnce({ shiftId: 1 } as any);
    await expect(qcShiftService.startShift({ userId: 1, fullName: "QC" })).rejects.toMatchObject({
      statusCode: 400,
      errorCode: "ACTIVE_SHIFT_EXISTS",
    });

    jest.mocked(QcShift.findOne).mockResolvedValueOnce(null);
    expect((await qcShiftService.endShift(1)).data).toBeNull();
  });

  it("qcSessionService: kiểm tra processType, totalSample < 1 và USER_NOT_FOUND", async () => {
    await expect(
      qcSessionService.createNewSession({ processType: "paper", user: { userId: 1 } }),
    ).rejects.toMatchObject({ errorCode: "PLANNINGID_IS_REQUIRED" });
    await expect(
      qcSessionService.createNewSession({ processType: "box", user: { userId: 1 } }),
    ).rejects.toMatchObject({ errorCode: "PLANNINGBOXID_IS_REQUIRED" });
    await expect(
      qcSessionService.createNewSession({
        processType: "paper",
        planningId: 1,
        totalSample: 0,
        user: { userId: 1 },
      }),
    ).rejects.toMatchObject({
      errorCode: "TOTAL_SAMPLE_MUST_BE_GREATER_THAN_0",
    });

    jest.mocked(User.findOne).mockResolvedValueOnce(null);
    await expect(
      qcSessionService.createNewSession({
        processType: "paper",
        planningId: 1,
        totalSample: 3,
        user: { userId: 1 },
      }),
    ).rejects.toMatchObject({
      errorCode: "USER_NOT_FOUND",
    });
  });

  it("qcSampleService.createNewResult kiểm tra đủ điều kiện biên & pass/fail", async () => {
    jest
      .mocked(qcRepository.findByPk)
      .mockResolvedValueOnce({ qcSessionId: 1, status: "finalized", totalSample: 2 } as any);
    await expect(
      qcSampleService.createNewResult({ qcSessionId: 1, samples: [] }),
    ).rejects.toMatchObject({ errorCode: "QC_SESSION_FINALIZED" });

    jest
      .mocked(qcRepository.findByPk)
      .mockResolvedValue({
        qcSessionId: 1,
        status: "checking",
        processType: "paper",
        totalSample: 2,
        update: jest.fn(),
      } as any);
    await expect(
      qcSampleService.createNewResult({ qcSessionId: 1, samples: [] }),
    ).rejects.toMatchObject({ errorCode: "SAMPLES_EMPTY" });
    await expect(
      qcSampleService.createNewResult({
        qcSessionId: 1,
        samples: [{ sampleIndex: 1, checklist: {} as any }],
      }),
    ).rejects.toMatchObject({
      errorCode: "INVALID_SAMPLE_COUNT",
    });
    await expect(
      qcSampleService.createNewResult({
        qcSessionId: 1,
        samples: [
          { sampleIndex: 0, checklist: {} as any },
          { sampleIndex: 2, checklist: {} as any },
        ],
      }),
    ).rejects.toMatchObject({ errorCode: "INVALID_SAMPLE_INDEX" });
    await expect(
      qcSampleService.createNewResult({
        qcSessionId: 1,
        samples: [
          { sampleIndex: 1, checklist: {} as any },
          { sampleIndex: 1, checklist: {} as any },
        ],
      }),
    ).rejects.toMatchObject({ errorCode: "DUPLICATE_SAMPLE_INDEX" });

    jest
      .mocked(qcRepository.getRequiredQcCriteria)
      .mockResolvedValue([{ criteriaCode: "K1" }] as any);
    const failRes = await qcSampleService.createNewResult({
      qcSessionId: 1,
      samples: [
        { sampleIndex: 1, checklist: { K1: true } as any },
        { sampleIndex: 2, checklist: { K1: false } as any },
      ],
    });
    expect(failRes.sessionStatus).toBe("fail");
  });
});

describe("qcSubmitService & qcInspectionService", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("qcSubmitService chỉ nhập kho khi sessionStatus === 'pass'", async () => {
    jest
      .spyOn(qcSessionService, "createNewSession")
      .mockResolvedValue({ message: "ok", data: { qcSessionId: 10 } as any });
    jest
      .spyOn(qcSampleService, "createNewResult")
      .mockResolvedValueOnce({ sessionStatus: "fail" } as any);
    await qcSubmitService.submitQC({
      inboundQty: 100,
      processType: "paper",
      planningId: 5,
      samples: [],
      user: { userId: 1 },
    });
    expect(inboundService.inboundQtyPaper).not.toHaveBeenCalled();

    jest
      .spyOn(qcSampleService, "createNewResult")
      .mockResolvedValueOnce({ sessionStatus: "pass" } as any);
    await qcSubmitService.submitQC({
      inboundQty: 100,
      processType: "paper",
      planningId: 5,
      samples: [],
      user: { userId: 1 },
    });
    expect(inboundService.inboundQtyPaper).toHaveBeenCalled();
  });

  it("qcInspectionService: kiểm tra thiếu criteria (400), emit socket khi fail, và 404 PlanningBoxTime", async () => {
    jest.mocked(CriteriaPaperCheck.findAll).mockResolvedValue([{ criteriaPaperCode: "P1" }] as any);
    await expect(
      qcInspectionService.checkingInspectionPaper({
        req: { user: { userId: 1, fullName: "QC" } } as any,
        checking: {},
        errProgress: {} as any,
        otherData: { planningId: 1, machine: "Máy 1800" },
      }),
    ).rejects.toMatchObject({ statusCode: 400, errorCode: "MISSING_REQUIRED_CRITERIA" });

    const emitMock = jest.fn();
    jest.mocked(QcInspectionPaper.create).mockResolvedValueOnce({ qcInspectionPaperId: 9 } as any);
    await qcInspectionService.checkingInspectionPaper({
      req: {
        user: { userId: 1, fullName: "QC" },
        io: { to: jest.fn(() => ({ emit: emitMock })) },
      } as any,
      checking: {},
      errProgress: { P1: false } as any,
      otherData: { planningId: 1, machine: "Máy 1800" },
    });
    expect(PlanningPaper.update).toHaveBeenCalledWith(
      { statusCheck: "failed" },
      expect.any(Object),
    );
    expect(emitMock).toHaveBeenCalledWith(
      "qc-inspection-paper",
      expect.objectContaining({ planningId: 1 }),
    );

    jest.mocked(PlanningBoxTime.findOne).mockResolvedValueOnce(null);
    await expect(
      qcInspectionService.checkingInspectionBox({
        req: { user: { userId: 1, fullName: "QC" } } as any,
        errProgress: {} as any,
        otherData: { planningBoxId: 1, machine: "Máy In" },
      }),
    ).rejects.toMatchObject({ statusCode: 404, errorCode: "PLANNING_BOX_NOT_FOUND" });

    jest
      .mocked(PlanningBoxTime.findOne)
      .mockResolvedValueOnce({ boxTimeId: 11, planningBoxId: 1, machine: "Máy In" } as any);
    jest.mocked(CriteriaBoxCheck.findAll).mockResolvedValueOnce([{ criteriaBoxCode: "B1" }] as any);
    jest.mocked(QcInspectionBox.create).mockResolvedValueOnce({ qcInspectionBoxId: 3 } as any);
    await qcInspectionService.checkingInspectionBox({
      req: { user: { userId: 1, fullName: "QC" } } as any,
      errProgress: { B1: true } as any,
      otherData: { planningBoxId: 1, machine: "Máy In" },
    });
    expect(PlanningBoxTime.update).toHaveBeenCalledWith(
      { statusCheck: "passed" },
      expect.any(Object),
    );
  });

  it("qcInspectionService export Excel kiểm tra validate khoảng ngày, mapping và gọi stream", async () => {
    await expect(
      qcInspectionService.exportExcelInspectionPaper({
        res: {} as any,
        fromDate: "",
        toDate: "2026-12-10",
        userName: "Admin",
      }),
    ).rejects.toMatchObject({ statusCode: 400, errorCode: "MISSING_DATE_RANGE" });

    await expect(
      qcInspectionService.exportExcelInspectionBox({
        res: {} as any,
        fromDate: "2026-12-15",
        toDate: "2026-12-10",
        userName: "Admin",
      }),
    ).rejects.toMatchObject({ statusCode: 400, errorCode: "INVALID_DATE_RANGE" });

    await qcInspectionService.exportExcelInspectionPaper({
      res: {} as any,
      fromDate: "2026-12-01",
      toDate: "2026-12-10",
      userName: "Admin",
      machine: "Máy 1350",
    });
    expect(exportExcelStreamResponse).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        fileName: "inspection_paper_may-1350",
        model: QcInspectionPaper,
      }),
    );

    await qcInspectionService.exportExcelInspectionBox({
      res: {} as any,
      fromDate: "2026-12-01",
      toDate: "2026-12-10",
      userName: "Admin",
    });
    expect(exportExcelStreamResponse).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        fileName: "inspection_box_all_machines",
        model: QcInspectionBox,
      }),
    );

    expect(getInspectionBoxColumns("Máy In").some((c) => c.key === "colorCount")).toBe(true);
    expect(getInspectionBoxColumns("Máy In").some((c) => c.key === "stitchCount")).toBe(false);
    expect(getInspectionBoxColumns().some((c) => c.key === "stitchCount")).toBe(true);

    const paperRow = mapInspectionPaperRow(
      {
        timeInspection: new Date("2026-12-10T08:30:00Z"),
        checkedBy: "QC A",
        result: false,
        patValue: 1,
        checkList: JSON.stringify({ BLISHTER: false, WRONG_WIDTH: true }) as any,
        PlanningPaper: {
          orderId: "ORD01",
          chooseMachine: "Máy 1350",
          dayReplace: "1N",
          sizePaperPLaning: 120,
          lengthPaperPlanning: 200,
          runningPlan: 500,
          Order: { flute: "3E", isFSC: true, Customer: { customerName: "KH A" } },
        },
      } as any,
      0,
    );
    expect(paperRow.blishter).toBe("Lỗi");
    expect(paperRow.wrongWidth).toBe("");
    expect(paperRow.result).toBe("Không đạt");
    expect(paperRow.patValue).toBe("Đạt");
    expect(paperRow.isFSC).toBe("Có");

    const boxRow = mapInspectionBoxRow(
      {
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
      } as any,
      0,
    );
    expect(boxRow.boxDimension).toBe("Lỗi");
    expect(boxRow.colorCount).toBe("");
    expect(boxRow.result).toBe("Đạt");
    expect(boxRow.machine).toBe("Máy In");
  });
});
