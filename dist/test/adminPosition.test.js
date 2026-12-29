"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
globals_1.jest.mock("../utils/helper/transactionHelper", () => ({
    runInTransaction: globals_1.jest.fn(async (cb) => cb({ id: "mock-tx" })),
}));
globals_1.jest.mock("../service/admin/masterDictionaryService", () => ({
    masterDictionaryService: {
        getItems: globals_1.jest.fn(),
        createSingleItem: globals_1.jest.fn(),
        updateSingleItem: globals_1.jest.fn(),
        deleteBatchItems: globals_1.jest.fn(),
    },
}));
const globals_1 = require("@jest/globals");
const masterDictionaryService_1 = require("../service/admin/masterDictionaryService");
const masterDictionaryRegistry_1 = require("../utils/config/masterDictionaryRegistry");
const adminPositionService_1 = require("../service/admin/adminPositionService");
(0, globals_1.describe)("adminPositionService", () => {
    (0, globals_1.beforeEach)(() => {
        globals_1.jest.clearAllMocks();
    });
    (0, globals_1.it)("buildPositionCode: bỏ dấu tiếng Việt, lowercase và thay ký tự đặc biệt bằng _", () => {
        (0, globals_1.expect)((0, adminPositionService_1.buildPositionCode)("  Trưởng Máy Sóng  ")).toBe("truong_may_song");
        (0, globals_1.expect)((0, adminPositionService_1.buildPositionCode)("Đội trưởng - Ca 1")).toBe("doi_truong_ca_1");
        (0, globals_1.expect)((0, adminPositionService_1.buildPositionCode)("!!!")).toBe("");
    });
    (0, globals_1.it)("getPositions: giữ thứ tự tạo (department xuất hiện trước đứng trước, cùng department giữ nguyên thứ tự)", async () => {
        globals_1.jest.mocked(masterDictionaryService_1.masterDictionaryService.getItems).mockResolvedValueOnce([
            {
                dictionaryId: 1,
                category: masterDictionaryRegistry_1.DICTIONARY_CATEGORIES.COMPANY_POSITION,
                itemCode: "giam_doc",
                itemName: "Giám Đốc",
                scope: "Giám Đốc",
                extraData: { isMachineLeader: false },
                sortOrder: 0,
                isActive: true,
            },
            {
                dictionaryId: 2,
                category: masterDictionaryRegistry_1.DICTIONARY_CATEGORIES.COMPANY_POSITION,
                itemCode: "tro_ly_giam_doc",
                itemName: "Trợ Lý Giám Đốc",
                scope: "Trợ Lý",
                extraData: null,
                sortOrder: 0,
                isActive: true,
            },
            {
                dictionaryId: 3,
                category: masterDictionaryRegistry_1.DICTIONARY_CATEGORIES.COMPANY_POSITION,
                itemCode: "truong_may_song",
                itemName: "Trưởng máy sóng",
                scope: "Sản Xuất",
                extraData: { isMachineLeader: true },
                sortOrder: 0,
                isActive: true,
            },
            {
                dictionaryId: 4,
                category: masterDictionaryRegistry_1.DICTIONARY_CATEGORIES.COMPANY_POSITION,
                itemCode: "giam_doc_nha_may",
                itemName: "Giám Đốc Nhà Máy",
                scope: "Giám Đốc",
                extraData: { isMachineLeader: false },
                sortOrder: 0,
                isActive: true,
            },
        ]);
        const res = await adminPositionService_1.adminPositionService.getPositions();
        (0, globals_1.expect)(masterDictionaryService_1.masterDictionaryService.getItems).toHaveBeenCalledWith({
            category: masterDictionaryRegistry_1.DICTIONARY_CATEGORIES.COMPANY_POSITION,
        });
        (0, globals_1.expect)(res.data.map((p) => p.positionId)).toEqual([1, 4, 2, 3]);
        (0, globals_1.expect)(res.data).toEqual([
            {
                positionId: 1,
                positionName: "Giám Đốc",
                department: "Giám Đốc",
                isMachineLeader: false,
                isActive: true,
            },
            {
                positionId: 4,
                positionName: "Giám Đốc Nhà Máy",
                department: "Giám Đốc",
                isMachineLeader: false,
                isActive: true,
            },
            {
                positionId: 2,
                positionName: "Trợ Lý Giám Đốc",
                department: "Trợ Lý",
                isMachineLeader: false,
                isActive: true,
            },
            {
                positionId: 3,
                positionName: "Trưởng máy sóng",
                department: "Sản Xuất",
                isMachineLeader: true,
                isActive: true,
            },
        ]);
    });
    (0, globals_1.it)("createPosition: chặn rỗng, chặn tên toàn ký tự đặc biệt, tạo đúng itemCode và extraData", async () => {
        await (0, globals_1.expect)(adminPositionService_1.adminPositionService.createPosition({
            positionName: "   ",
            department: "Sản xuất",
        })).rejects.toMatchObject({ statusCode: 400, errorCode: "INVALID_POSITION_INPUT" });
        await (0, globals_1.expect)(adminPositionService_1.adminPositionService.createPosition({
            positionName: "Trưởng máy",
            department: "   ",
        })).rejects.toMatchObject({ statusCode: 400, errorCode: "INVALID_POSITION_INPUT" });
        await (0, globals_1.expect)(adminPositionService_1.adminPositionService.createPosition({
            positionName: "---",
            department: "Sản xuất",
        })).rejects.toMatchObject({ statusCode: 400, errorCode: "INVALID_POSITION_NAME" });
        globals_1.jest.mocked(masterDictionaryService_1.masterDictionaryService.createSingleItem).mockResolvedValueOnce({
            dictionaryId: 10,
            category: masterDictionaryRegistry_1.DICTIONARY_CATEGORIES.COMPANY_POSITION,
            itemCode: "truong_may_song",
            itemName: "Trưởng máy sóng",
            scope: "Sản xuất",
            extraData: { isMachineLeader: true },
            sortOrder: 0,
            isActive: true,
        });
        const res = await adminPositionService_1.adminPositionService.createPosition({
            positionName: "  Trưởng máy sóng ",
            department: "  Sản xuất ",
            isMachineLeader: true,
            updatedBy: 9,
        });
        (0, globals_1.expect)(masterDictionaryService_1.masterDictionaryService.createSingleItem).toHaveBeenCalledWith({
            category: masterDictionaryRegistry_1.DICTIONARY_CATEGORIES.COMPANY_POSITION,
            itemCode: "truong_may_song",
            itemName: "Trưởng máy sóng",
            scope: "Sản xuất",
            extraData: { isMachineLeader: true },
            updatedBy: 9,
        });
        (0, globals_1.expect)(res.data).toEqual({
            positionId: 10,
            positionName: "Trưởng máy sóng",
            department: "Sản xuất",
            isMachineLeader: true,
            isActive: true,
        });
    });
    (0, globals_1.it)("updatePosition: validate positionId, field rỗng, tính lại itemCode và truyền expectedCategory", async () => {
        await (0, globals_1.expect)(adminPositionService_1.adminPositionService.updatePosition({ positionId: 0, positionName: "A" })).rejects.toMatchObject({ statusCode: 400, errorCode: "INVALID_POSITION_ID" });
        await (0, globals_1.expect)(adminPositionService_1.adminPositionService.updatePosition({ positionId: 1, department: "   " })).rejects.toMatchObject({ statusCode: 400, errorCode: "INVALID_POSITION_INPUT" });
        await (0, globals_1.expect)(adminPositionService_1.adminPositionService.updatePosition({ positionId: 1, positionName: "   " })).rejects.toMatchObject({ statusCode: 400, errorCode: "INVALID_POSITION_INPUT" });
        globals_1.jest.mocked(masterDictionaryService_1.masterDictionaryService.updateSingleItem).mockResolvedValueOnce({
            dictionaryId: 1,
            category: masterDictionaryRegistry_1.DICTIONARY_CATEGORIES.COMPANY_POSITION,
            itemCode: "to_truong_in",
            itemName: "Tổ trưởng in",
            scope: "Sản xuất",
            extraData: { isMachineLeader: true },
            sortOrder: 0,
            isActive: true,
        });
        const res = await adminPositionService_1.adminPositionService.updatePosition({
            positionId: 1,
            positionName: " Tổ trưởng in ",
            department: " Sản xuất ",
            isMachineLeader: true,
            updatedBy: 5,
        });
        (0, globals_1.expect)(masterDictionaryService_1.masterDictionaryService.updateSingleItem).toHaveBeenCalledWith({
            dictionaryId: 1,
            itemCode: "to_truong_in",
            itemName: "Tổ trưởng in",
            scope: "Sản xuất",
            extraData: { isMachineLeader: true },
            isActive: undefined,
            updatedBy: 5,
            expectedCategory: masterDictionaryRegistry_1.DICTIONARY_CATEGORIES.COMPANY_POSITION,
        });
        (0, globals_1.expect)(res.data.positionId).toBe(1);
        (0, globals_1.expect)(res.data.isMachineLeader).toBe(true);
    });
    (0, globals_1.it)("deletePositions: hỗ trợ positionId đơn và positionIds batch, lọc ID sai và truyền expectedCategory", async () => {
        await (0, globals_1.expect)(adminPositionService_1.adminPositionService.deletePositions({})).rejects.toMatchObject({
            statusCode: 400,
            errorCode: "INVALID_POSITION_IDS",
        });
        await (0, globals_1.expect)(adminPositionService_1.adminPositionService.deletePositions({ positionIds: [0, -1, NaN] })).rejects.toMatchObject({
            statusCode: 400,
            errorCode: "INVALID_POSITION_IDS",
        });
        globals_1.jest
            .mocked(masterDictionaryService_1.masterDictionaryService.deleteBatchItems)
            .mockResolvedValueOnce({ message: "Đã xóa 1 mục danh mục thành công" });
        await adminPositionService_1.adminPositionService.deletePositions({ positionId: 7 });
        (0, globals_1.expect)(masterDictionaryService_1.masterDictionaryService.deleteBatchItems).toHaveBeenCalledWith([7], masterDictionaryRegistry_1.DICTIONARY_CATEGORIES.COMPANY_POSITION);
        globals_1.jest
            .mocked(masterDictionaryService_1.masterDictionaryService.deleteBatchItems)
            .mockResolvedValueOnce({ message: "Đã xóa 2 mục danh mục thành công" });
        await adminPositionService_1.adminPositionService.deletePositions({ positionIds: [3, 4, 3, -5] });
        (0, globals_1.expect)(masterDictionaryService_1.masterDictionaryService.deleteBatchItems).toHaveBeenCalledWith([3, 4], masterDictionaryRegistry_1.DICTIONARY_CATEGORIES.COMPANY_POSITION);
    });
});
//# sourceMappingURL=adminPosition.test.js.map