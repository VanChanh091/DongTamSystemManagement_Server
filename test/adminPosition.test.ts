jest.mock("../utils/helper/transactionHelper", () => ({
  runInTransaction: jest.fn(async (cb: (tx: any) => Promise<any>) => cb({ id: "mock-tx" })),
}));

jest.mock("../service/admin/masterDictionaryService", () => ({
  masterDictionaryService: {
    getItems: jest.fn(),
    createSingleItem: jest.fn(),
    updateSingleItem: jest.fn(),
    deleteBatchItems: jest.fn(),
  },
}));

import { jest, describe, it, expect, beforeEach } from "@jest/globals";
import { masterDictionaryService } from "../service/admin/masterDictionaryService";
import { DICTIONARY_CATEGORIES } from "../utils/config/masterDictionaryRegistry";
import {
  adminPositionService,
  buildPositionCode,
} from "../service/admin/adminPositionService";

describe("adminPositionService", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("buildPositionCode: bỏ dấu tiếng Việt, lowercase và thay ký tự đặc biệt bằng _", () => {
    expect(buildPositionCode("  Trưởng Máy Sóng  ")).toBe("truong_may_song");
    expect(buildPositionCode("Đội trưởng - Ca 1")).toBe("doi_truong_ca_1");
    expect(buildPositionCode("!!!")).toBe("");
  });

  it("getPositions: giữ thứ tự tạo (department xuất hiện trước đứng trước, cùng department giữ nguyên thứ tự)", async () => {
    jest.mocked(masterDictionaryService.getItems).mockResolvedValueOnce([
      {
        dictionaryId: 1,
        category: DICTIONARY_CATEGORIES.COMPANY_POSITION,
        itemCode: "giam_doc",
        itemName: "Giám Đốc",
        scope: "Giám Đốc",
        extraData: { isMachineLeader: false },
        sortOrder: 0,
        isActive: true,
      },
      {
        dictionaryId: 2,
        category: DICTIONARY_CATEGORIES.COMPANY_POSITION,
        itemCode: "tro_ly_giam_doc",
        itemName: "Trợ Lý Giám Đốc",
        scope: "Trợ Lý",
        extraData: null,
        sortOrder: 0,
        isActive: true,
      },
      {
        dictionaryId: 3,
        category: DICTIONARY_CATEGORIES.COMPANY_POSITION,
        itemCode: "truong_may_song",
        itemName: "Trưởng máy sóng",
        scope: "Sản Xuất",
        extraData: { isMachineLeader: true },
        sortOrder: 0,
        isActive: true,
      },
      {
        dictionaryId: 4,
        category: DICTIONARY_CATEGORIES.COMPANY_POSITION,
        itemCode: "giam_doc_nha_may",
        itemName: "Giám Đốc Nhà Máy",
        scope: "Giám Đốc",
        extraData: { isMachineLeader: false },
        sortOrder: 0,
        isActive: true,
      },
    ] as any);

    const res = await adminPositionService.getPositions();
    expect(masterDictionaryService.getItems).toHaveBeenCalledWith({
      category: DICTIONARY_CATEGORIES.COMPANY_POSITION,
    });
    expect(res.data.map((p) => p.positionId)).toEqual([1, 4, 2, 3]);
    expect(res.data).toEqual([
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

  it("createPosition: chặn rỗng, chặn tên toàn ký tự đặc biệt, tạo đúng itemCode và extraData", async () => {
    await expect(
      adminPositionService.createPosition({
        positionName: "   ",
        department: "Sản xuất",
      }),
    ).rejects.toMatchObject({ statusCode: 400, errorCode: "INVALID_POSITION_INPUT" });

    await expect(
      adminPositionService.createPosition({
        positionName: "Trưởng máy",
        department: "   ",
      }),
    ).rejects.toMatchObject({ statusCode: 400, errorCode: "INVALID_POSITION_INPUT" });

    await expect(
      adminPositionService.createPosition({
        positionName: "---",
        department: "Sản xuất",
      }),
    ).rejects.toMatchObject({ statusCode: 400, errorCode: "INVALID_POSITION_NAME" });

    jest.mocked(masterDictionaryService.createSingleItem).mockResolvedValueOnce({
      dictionaryId: 10,
      category: DICTIONARY_CATEGORIES.COMPANY_POSITION,
      itemCode: "truong_may_song",
      itemName: "Trưởng máy sóng",
      scope: "Sản xuất",
      extraData: { isMachineLeader: true },
      sortOrder: 0,
      isActive: true,
    } as any);

    const res = await adminPositionService.createPosition({
      positionName: "  Trưởng máy sóng ",
      department: "  Sản xuất ",
      isMachineLeader: true,
      updatedBy: 9,
    });

    expect(masterDictionaryService.createSingleItem).toHaveBeenCalledWith({
      category: DICTIONARY_CATEGORIES.COMPANY_POSITION,
      itemCode: "truong_may_song",
      itemName: "Trưởng máy sóng",
      scope: "Sản xuất",
      extraData: { isMachineLeader: true },
      updatedBy: 9,
    });
    expect(res.data).toEqual({
      positionId: 10,
      positionName: "Trưởng máy sóng",
      department: "Sản xuất",
      isMachineLeader: true,
      isActive: true,
    });
  });

  it("updatePosition: validate positionId, field rỗng, tính lại itemCode và truyền expectedCategory", async () => {
    await expect(
      adminPositionService.updatePosition({ positionId: 0, positionName: "A" }),
    ).rejects.toMatchObject({ statusCode: 400, errorCode: "INVALID_POSITION_ID" });

    await expect(
      adminPositionService.updatePosition({ positionId: 1, department: "   " }),
    ).rejects.toMatchObject({ statusCode: 400, errorCode: "INVALID_POSITION_INPUT" });

    await expect(
      adminPositionService.updatePosition({ positionId: 1, positionName: "   " }),
    ).rejects.toMatchObject({ statusCode: 400, errorCode: "INVALID_POSITION_INPUT" });

    jest.mocked(masterDictionaryService.updateSingleItem).mockResolvedValueOnce({
      dictionaryId: 1,
      category: DICTIONARY_CATEGORIES.COMPANY_POSITION,
      itemCode: "to_truong_in",
      itemName: "Tổ trưởng in",
      scope: "Sản xuất",
      extraData: { isMachineLeader: true },
      sortOrder: 0,
      isActive: true,
    } as any);

    const res = await adminPositionService.updatePosition({
      positionId: 1,
      positionName: " Tổ trưởng in ",
      department: " Sản xuất ",
      isMachineLeader: true,
      updatedBy: 5,
    });

    expect(masterDictionaryService.updateSingleItem).toHaveBeenCalledWith({
      dictionaryId: 1,
      itemCode: "to_truong_in",
      itemName: "Tổ trưởng in",
      scope: "Sản xuất",
      extraData: { isMachineLeader: true },
      isActive: undefined,
      updatedBy: 5,
      expectedCategory: DICTIONARY_CATEGORIES.COMPANY_POSITION,
    });
    expect(res.data.positionId).toBe(1);
    expect(res.data.isMachineLeader).toBe(true);
  });

  it("deletePositions: hỗ trợ positionId đơn và positionIds batch, lọc ID sai và truyền expectedCategory", async () => {
    await expect(adminPositionService.deletePositions({})).rejects.toMatchObject({
      statusCode: 400,
      errorCode: "INVALID_POSITION_IDS",
    });

    await expect(
      adminPositionService.deletePositions({ positionIds: [0, -1, NaN] }),
    ).rejects.toMatchObject({
      statusCode: 400,
      errorCode: "INVALID_POSITION_IDS",
    });

    jest
      .mocked(masterDictionaryService.deleteBatchItems)
      .mockResolvedValueOnce({ message: "Đã xóa 1 mục danh mục thành công" });

    await adminPositionService.deletePositions({ positionId: 7 });
    expect(masterDictionaryService.deleteBatchItems).toHaveBeenCalledWith(
      [7],
      DICTIONARY_CATEGORIES.COMPANY_POSITION,
    );

    jest
      .mocked(masterDictionaryService.deleteBatchItems)
      .mockResolvedValueOnce({ message: "Đã xóa 2 mục danh mục thành công" });

    await adminPositionService.deletePositions({ positionIds: [3, 4, 3, -5] });
    expect(masterDictionaryService.deleteBatchItems).toHaveBeenCalledWith(
      [3, 4],
      DICTIONARY_CATEGORIES.COMPANY_POSITION,
    );
  });
});
