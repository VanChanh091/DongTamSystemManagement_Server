jest.mock("../utils/helper/transactionHelper", () => ({
  runInTransaction: jest.fn(async (cb: (tx: any) => Promise<any>) => cb({ id: "mock-tx" })),
}));

jest.mock("../models/admin/systemConfig", () => ({
  SystemConfig: {
    findByPk: jest.fn(),
    upsert: jest.fn(),
  },
}));

jest.mock("../models/admin/masterDictionary", () => ({
  MasterDictionary: {
    findAll: jest.fn(),
    findOne: jest.fn(),
    findByPk: jest.fn(),
    create: jest.fn(),
    destroy: jest.fn(),
  },
}));

import { SystemConfig } from "../models/admin/systemConfig";
import { MasterDictionary } from "../models/admin/masterDictionary";
import { systemConfigService } from "../service/admin/systemConfigService";
import { masterDictionaryService } from "../service/admin/masterDictionaryService";
import {
  DeliveryLeadTimeRule,
  SYSTEM_CONFIG_KEYS,
} from "../utils/config/systemConfigRegistry";
import { DICTIONARY_CATEGORIES } from "../utils/config/masterDictionaryRegistry";
import { evaluateOrderDeliveryLeadTime } from "../utils/helper/modelHelper/order/deliveryLeadTimeHelper";
import { orderRepository } from "../repository/orderRepository";

describe("systemConfigService & masterDictionaryService", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("systemConfigService.getValue: đọc từ admin_system_configs và trả defaultValue khi không có hoặc inactive", async () => {
    jest.mocked(SystemConfig.findByPk).mockResolvedValueOnce({
      configKey: SYSTEM_CONFIG_KEYS.PAPER_FLUTE_RATIOS,
      isActive: true,
      configValue: [{ fluteRatioId: 1, fluteName: "5BC", ratio: 1.8 }],
    } as any);
    const fromDb = await systemConfigService.getValue(SYSTEM_CONFIG_KEYS.PAPER_FLUTE_RATIOS);
    expect(fromDb).toEqual([{ fluteRatioId: 1, fluteName: "5BC", ratio: 1.8 }]);

    jest.mocked(SystemConfig.findByPk).mockResolvedValueOnce(null);
    const defaultVal = await systemConfigService.getValue(SYSTEM_CONFIG_KEYS.PAPER_FLUTE_RATIOS);
    expect(defaultVal).toEqual([]);
  });

  it("systemConfigService.saveConfig: validate schema, chặn trùng và ép kiểu số", async () => {
    await expect(
      systemConfigService.saveConfig({
        configKey: SYSTEM_CONFIG_KEYS.ORDER_DELIVERY_LEAD_TIMES,
        configValue: [
          { category: "PAPER", layerCount: 3, minDays: 2 },
          { category: "PAPER", layerCount: 3, minDays: 4 },
        ],
      }),
    ).rejects.toMatchObject({ statusCode: 409, errorCode: "LEAD_TIME_DUPLICATE" });

    jest.mocked(SystemConfig.upsert).mockResolvedValueOnce([{} as any, true]);
    jest.mocked(SystemConfig.findByPk).mockResolvedValueOnce({
      configKey: SYSTEM_CONFIG_KEYS.ORDER_DELIVERY_LEAD_TIMES,
    } as any);

    await systemConfigService.saveConfig({
      configKey: SYSTEM_CONFIG_KEYS.ORDER_DELIVERY_LEAD_TIMES,
      configValue: [
        { leadTimeId: 1, category: "PAPER", layerCount: "3", minDays: "2", isActive: true },
        { leadTimeId: 2, category: "ROLL_PAPER", layerCount: null, minDays: "1", isActive: true },
      ],
      updatedBy: 99,
    });

    expect(SystemConfig.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        configKey: SYSTEM_CONFIG_KEYS.ORDER_DELIVERY_LEAD_TIMES,
        configValue: [
          { leadTimeId: 1, category: "PAPER", layerCount: 3, minDays: 2, isActive: true },
          { leadTimeId: 2, category: "ROLL_PAPER", layerCount: 2, minDays: 1, isActive: true },
        ],
        updatedBy: 99,
      }),
      expect.any(Object),
    );
  });

  it("orderRepository.findOneFluteRatio & evaluateOrderDeliveryLeadTime: so khớp không phân biệt hoa/thường và tính đúng", async () => {
    jest.mocked(SystemConfig.findByPk).mockResolvedValueOnce({
      configKey: SYSTEM_CONFIG_KEYS.PAPER_FLUTE_RATIOS,
      isActive: true,
      configValue: [{ fluteName: "3E", ratio: 1.42 }],
    } as any);
    const ratio = await orderRepository.findOneFluteRatio("  3e ");
    expect(ratio).toEqual({ ratio: 1.42 });

    const rules: DeliveryLeadTimeRule[] = [
      { category: "PAPER", layerCount: 3, minDays: 2, isActive: true },
      { category: "BOX", layerCount: null, minDays: 1, isActive: true },
    ];
    jest.mocked(SystemConfig.findByPk).mockResolvedValueOnce({
      configKey: SYSTEM_CONFIG_KEYS.ORDER_DELIVERY_LEAD_TIMES,
      isActive: true,
      configValue: rules,
    } as any);

    const evalRes = await evaluateOrderDeliveryLeadTime({
      orderFields: { day: "N120", songE: "X110", matE: "M120" },
      isBox: true,
      typeProduct: "Thùng",
      baseDate: new Date("2026-12-21T01:00:00Z"),
      shippingDate: new Date("2026-12-23T01:00:00Z"),
    });
    expect(evalRes.minRequiredDays).toBe(3);
    expect(evalRes.requiresPlanConfirm).toBe(true);
  });

  it("masterDictionaryService: lọc scope không phân biệt hoa/thường, createSingleItem, updateSingleItem & deleteBatchItems", async () => {
    jest.mocked(MasterDictionary.findAll).mockResolvedValueOnce([
      {
        toJSON: () => ({
          dictionaryId: 1,
          category: DICTIONARY_CATEGORIES.CRITERIA_BOX_CHECK,
          itemCode: "B1",
          itemName: "Màu in",
          scope: "Máy In 1",
          extraData: { variance: 0.5 },
          sortOrder: 0,
          isActive: true,
        }),
      },
      {
        toJSON: () => ({
          dictionaryId: 2,
          category: DICTIONARY_CATEGORIES.CRITERIA_BOX_CHECK,
          itemCode: "B2",
          itemName: "Tiêu chí cũ",
          scope: "Máy In 1",
          extraData: { variance: 0.2 },
          sortOrder: 1,
          isActive: false,
        }),
      },
    ] as any);

    const activeBox = await masterDictionaryService.getItems({
      category: DICTIONARY_CATEGORIES.CRITERIA_BOX_CHECK,
      scope: " máy in 1 ",
    });
    expect(activeBox).toHaveLength(1);
    expect(activeBox[0].itemCode).toBe("B1");

    jest.mocked(MasterDictionary.findOne).mockResolvedValueOnce(null);
    jest.mocked(MasterDictionary.create).mockResolvedValueOnce({
      toJSON: () => ({
        dictionaryId: 5,
        category: DICTIONARY_CATEGORIES.CRITERIA_PAPER_CHECK,
        itemCode: "P2",
        itemName: "Độ dính sóng",
        scope: "",
        extraData: { isRequired: true, variance: 0.75 },
      }),
    } as any);

    const created = await masterDictionaryService.createSingleItem({
      category: DICTIONARY_CATEGORIES.CRITERIA_PAPER_CHECK,
      itemCode: "P2",
      itemName: "Độ dính sóng",
      extraData: { isRequired: true, variance: 0.75 },
      updatedBy: 7,
    });
    expect(created.dictionaryId).toBe(5);

    const updateMock = jest.fn();
    jest.mocked(MasterDictionary.findByPk).mockResolvedValueOnce({
      dictionaryId: 5,
      category: DICTIONARY_CATEGORIES.CRITERIA_PAPER_CHECK,
      itemCode: "P2",
      itemName: "Độ dính sóng",
      scope: "",
      extraData: { isRequired: true, variance: 0.75 },
      isActive: true,
      update: updateMock,
      toJSON: () => ({ dictionaryId: 5, itemCode: "P2", itemName: "Độ dính sóng mới" }),
    } as any);
    jest.mocked(MasterDictionary.findOne).mockResolvedValueOnce(null);

    await masterDictionaryService.updateSingleItem({
      dictionaryId: 5,
      itemName: "Độ dính sóng mới",
    });
    expect(updateMock).toHaveBeenCalled();

    jest.mocked(MasterDictionary.destroy).mockResolvedValueOnce(2);
    const delRes = await masterDictionaryService.deleteBatchItems([1, 2]);
    expect(delRes.message).toContain("2");

    // expectedCategory isolation check on updateSingleItem
    jest.mocked(MasterDictionary.findByPk).mockResolvedValueOnce({
      dictionaryId: 9,
      category: DICTIONARY_CATEGORIES.QC_CRITERIA_PAPER,
      itemCode: "QC1",
      itemName: "Độ dày",
      scope: "",
    } as any);
    await expect(
      masterDictionaryService.updateSingleItem({
        dictionaryId: 9,
        itemName: "Đổi nhầm",
        expectedCategory: DICTIONARY_CATEGORIES.CRITERIA_PAPER_CHECK,
      }),
    ).rejects.toMatchObject({ statusCode: 404, errorCode: "DICTIONARY_NOT_FOUND" });

    // expectedCategory filter on deleteBatchItems
    jest.mocked(MasterDictionary.destroy).mockResolvedValueOnce(1);
    await masterDictionaryService.deleteBatchItems(
      [9],
      DICTIONARY_CATEGORIES.CRITERIA_PAPER_CHECK,
    );
    expect(MasterDictionary.destroy).toHaveBeenLastCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          category: DICTIONARY_CATEGORIES.CRITERIA_PAPER_CHECK,
        }),
      }),
    );
  });
});
