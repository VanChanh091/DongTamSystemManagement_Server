import { Op, Transaction } from "sequelize";
import {
  SupplierPaperCodes,
  SupplierPaperCodesAttributes,
  SupplierPaperCodesCreationAttributes,
} from "../../models/admin/paperClassifications/supplierPaperCodes";
import { AppError } from "../../utils/appError";
import { runInTransaction } from "../../utils/helper/transactionHelper";
import {
  Suppliers,
  SuppliersCreationAttributes,
} from "../../models/admin/paperClassifications/suppliers";
import {
  PaperClassifications,
  PaperClassificationsAttributes,
  PaperClassificationsCreationAttributes,
} from "../../models/admin/paperClassifications/paperClassifications";
import { PaperTypes } from "../../models/admin/paperClassifications/paperTypes";
import { PaperBasisWeights } from "../../models/admin/paperClassifications/paperBasisWeights";
import {
  getClassificationDependencyMaps,
  getSupplierAndPaperTypeMaps,
} from "../../utils/helper/modelHelper/paperCodeHelper";
import { CrudHelper } from "../../repository/helper/crud.helper.repository";
import { adminRepository } from "../../repository/admin/adminRepository";
import { CacheManager } from "../../utils/helper/cache/cacheManager";

export const adminPaperCodeService = {
  //=============================== SUPPLIERS =================================
  updateSupplier: async ({
    supplierId,
    data,
  }: {
    supplierId: number;
    data: Partial<SuppliersCreationAttributes>;
  }) => {
    try {
      const result = await runInTransaction(async (transaction: Transaction) => {
        const existingSupplier = await Suppliers.findByPk(supplierId, { transaction });

        if (!existingSupplier) {
          throw AppError.NotFound("Supplier not found", "ITEM_NOT_FOUND");
        }

        const isTransferCodeChanged =
          data.transferCode !== undefined &&
          data.transferCode.trim().toUpperCase() !==
            existingSupplier.transferCode.trim().toUpperCase();

        // Cập nhật bảng Suppliers
        await existingSupplier.update(data, { transaction });

        // Nếu transferCode thay đổi
        if (isTransferCodeChanged) {
          const newTransferCode = data.transferCode!.trim().toUpperCase();

          const supplierPapers = await SupplierPaperCodes.findAll({
            where: { supplierId },
            include: [{ model: PaperTypes, attributes: ["paperCode"] }],
            transaction,
          });

          if (supplierPapers.length > 0) {
            const supplierPaperMap = new Map<number, string>(); // supplierPaperId -> newCompanyCode

            // Cập nhật companyCode trong SupplierPaperCodes
            const spcUpdatePromises = supplierPapers.map((spc) => {
              const paperCode = spc.PaperType?.paperCode || "";
              const newCompanyCode = `${paperCode}${newTransferCode}`.toUpperCase();
              supplierPaperMap.set(spc.supplierPaperId, newCompanyCode);

              return spc.update({ companyCode: newCompanyCode }, { transaction });
            });

            await Promise.all(spcUpdatePromises);

            const supplierPaperIds = supplierPapers.map((spc) => spc.supplierPaperId);

            // Lấy tất cả PaperClassifications liên kết với các supplierPaperIds kèm PaperBasisWeights
            const classifications = await PaperClassifications.findAll({
              where: { supplierPaperId: { [Op.in]: supplierPaperIds } },
              include: [
                { model: PaperBasisWeights, as: "basisWeight", attributes: ["basisWeight"] },
              ],
              transaction,
            });

            if (classifications.length > 0) {
              // Cập nhật paperCode trong PaperClassifications
              const classUpdatePromises = classifications.map((classification) => {
                const companyCode = supplierPaperMap.get(classification.supplierPaperId) || "";
                const basisWeight = classification.basisWeight?.basisWeight ?? 0;
                const formattedBasisWeight = String(basisWeight).padStart(3, "0");
                const newPaperCode = `${companyCode}${formattedBasisWeight}`.toUpperCase();

                return classification.update({ paperCode: newPaperCode }, { transaction });
              });

              await Promise.all(classUpdatePromises);
            }
          }
        }

        return {
          message: "Update supplier successfully",
          data: { supplierId, ...data },
        };
      });
      await CacheManager.clear("paperCodes");
      return result;
    } catch (error) {
      console.error("Update supplier failed:", error);
      if (error instanceof AppError) throw error;
      throw AppError.ServerError(error);
    }
  },

  toggleActiveSupplier: async ({ supplierId }: { supplierId: number }) => {
    try {
      const result = await runInTransaction(async (transaction: Transaction) => {
        const supplier = await Suppliers.findByPk(supplierId, { transaction });

        if (!supplier) {
          throw AppError.NotFound("Supplier not found", "ITEM_NOT_FOUND");
        }

        const nextActiveState = !supplier.isActive;

        await CrudHelper.updateData({
          model: Suppliers,
          data: { isActive: nextActiveState },
          options: { where: { supplierId }, transaction },
        });

        return { message: `Successfully toggled supplier status ` };
      });
      await CacheManager.clear("paperCodes");
      return result;
    } catch (error) {
      console.error("Toggle active supplier failed:", error);
      if (error instanceof AppError) throw error;
      throw AppError.ServerError(error);
    }
  },

  //=============================== SUPPLIER PAPER CODES =================================
  getAllSupplierPaperCodes: async () => {
    try {
      const supplierPaperCodes = await adminRepository.getAllSupplierPaperCode();
      return { message: "Successfully retrieved supplier paper codes", data: supplierPaperCodes };
    } catch (error) {
      console.error("get all supplier paper codes failed:", error);
      throw AppError.ServerError(error);
    }
  },

  createSupplierPaperCode: async (items: SupplierPaperCodesCreationAttributes[]) => {
    try {
      const result = await runInTransaction(async (transaction) => {
        const { supplierMap, paperTypeMap } = await getSupplierAndPaperTypeMaps({
          supplierIds: items.map((i) => i.supplierId),
          paperTypeIds: items.map((i) => i.paperTypeId),
          transaction,
        });

        const payload = items.map((item) => {
          if (!supplierMap.has(item.supplierId)) {
            throw AppError.NotFound(
              `Supplier ID ${item.supplierId} not found`,
              "SUPPLIER_NOT_FOUND",
            );
          }
          if (!paperTypeMap.has(item.paperTypeId)) {
            throw AppError.NotFound(
              `Paper Type ID ${item.paperTypeId} not found`,
              "PAPER_TYPE_NOT_FOUND",
            );
          }

          const paperCode = paperTypeMap.get(item.paperTypeId)!;
          const transferCode = supplierMap.get(item.supplierId)!;
          const generatedCompanyCode = `${paperCode}${transferCode}`.toUpperCase();

          return { ...item, companyCode: generatedCompanyCode };
        });

        const newSupplierPaperCodes = await SupplierPaperCodes.bulkCreate(payload, { transaction });

        return {
          message: "Supplier paper codes created successfully",
          data: newSupplierPaperCodes,
        };
      });
      await CacheManager.clear("paperCodes");
      return result;
    } catch (error) {
      console.error("create supplier paper codes failed:", error);
      if (error instanceof AppError) throw error;
      throw AppError.ServerError(error);
    }
  },

  updateSupplierPaperCode: async (items: SupplierPaperCodesAttributes[]) => {
    try {
      const result = await runInTransaction(async (transaction) => {
        const targetIds = items.map((i) => i.supplierPaperId);
        const existingRecords = await SupplierPaperCodes.findAll({
          where: { supplierPaperId: { [Op.in]: targetIds } },
          transaction,
        });

        if (existingRecords.length !== targetIds.length) {
          throw AppError.NotFound(
            "One or more Supplier Paper Codes not found",
            "SOME_RECORDS_NOT_FOUND",
          );
        }

        const existingRecordMap = new Map(existingRecords.map((r) => [r.supplierPaperId, r]));

        // Gom tất cả paperTypeId và paperTypeId cần dùng để query
        const neededSupplierIds: number[] = [];
        const neededPaperTypeIds: number[] = [];

        items.forEach((item) => {
          const current = existingRecordMap.get(item.supplierPaperId)!;
          neededSupplierIds.push(item.supplierId || current.supplierId);
          neededPaperTypeIds.push(item.paperTypeId || current.paperTypeId);
        });

        const { supplierMap, paperTypeMap } = await getSupplierAndPaperTypeMaps({
          supplierIds: neededSupplierIds,
          paperTypeIds: neededPaperTypeIds,
          transaction,
        });

        const updatePromises = items.map((item) => {
          const current = existingRecordMap.get(item.supplierPaperId)!;
          const targetSupplierId = item.supplierId || current.supplierId;
          const targetPaperTypeId = item.paperTypeId || current.paperTypeId;

          const transferCode = supplierMap.get(targetSupplierId);
          const paperCode = paperTypeMap.get(targetPaperTypeId);

          if (!transferCode) {
            throw AppError.NotFound(
              `Supplier ID ${targetSupplierId} not found`,
              "SUPPLIER_NOT_FOUND",
            );
          } else if (!paperCode) {
            throw AppError.NotFound(
              `Paper Type ID ${targetPaperTypeId} not found`,
              "PAPER_TYPE_NOT_FOUND",
            );
          }

          const updateData: Record<string, any> = { ...item };

          // Nếu có thay đổi paperTypeId hoặc companyCode -> Tạo lại companyCode
          if (item.supplierId !== undefined || item.paperTypeId !== undefined) {
            updateData.companyCode = `${paperCode}${transferCode}`.toUpperCase();
          }

          return SupplierPaperCodes.update(updateData, {
            where: { supplierPaperId: item.supplierPaperId },
            transaction,
          });
        });

        await Promise.all(updatePromises);

        return { message: `Successfully updated ${items.length} records` };
      });
      await CacheManager.clear("paperCodes");
      return result;
    } catch (error) {
      console.error("update supplier paper codes failed:", error);
      if (error instanceof AppError) throw error;
      throw AppError.ServerError(error);
    }
  },

  //=============================== PAPER CLASSIFICATIONS =================================
  getAllPaperClassifications: async ({ page, pageSize }: { page: number; pageSize: number }) => {
    try {
      const { rows, count } = await adminRepository.getPaperClassification({ page, pageSize });

      const responseData = {
        message: "Successfully retrieved paper classifications",
        data: rows,
        totalOrders: count,
        totalPages: Math.ceil(count / pageSize),
        currentPage: page,
      };

      return responseData;
    } catch (error) {
      console.error("get all paper classifications failed:", error);
      throw AppError.ServerError(error);
    }
  },

  createPaperClassification: async (items: PaperClassificationsCreationAttributes[]) => {
    try {
      const result = await runInTransaction(async (transaction) => {
        const { supplierPaperMap, basisWeightMap } = await getClassificationDependencyMaps({
          supplierPaperIds: items.map((i) => i.supplierPaperId),
          basisWeightIds: items.map((i) => i.basisWeightId),
          transaction,
        });

        const payload = items.map((item) => {
          const supplierPaper = supplierPaperMap.get(item.supplierPaperId);
          const basisWeight = basisWeightMap.get(item.basisWeightId);

          if (!supplierPaper) {
            throw AppError.NotFound(
              `Supplier Paper ID ${item.supplierPaperId} not found`,
              "SUPPLIER_PAPER_NOT_FOUND",
            );
          } else if (!basisWeight) {
            throw AppError.NotFound(
              `Basis Weight ID ${item.basisWeightId} not found`,
              "BASIS_WEIGHT_NOT_FOUND",
            );
          }

          const formattedBasisWeight = String(basisWeight).padStart(3, "0");

          const generatedPaperCode =
            `${supplierPaper.companyCode}${formattedBasisWeight}`.toUpperCase();
          const generatedWeightCategory =
            `${supplierPaper.paperTypeCode}${formattedBasisWeight}`.toUpperCase();

          return {
            ...item,
            paperCode: generatedPaperCode,
            weightCategory: generatedWeightCategory,
          };
        });

        const newClassifications = await PaperClassifications.bulkCreate(payload, { transaction });

        return { message: "Successfully created paper classifications", data: newClassifications };
      });
      await CacheManager.clear("paperCodes");
      return result;
    } catch (error) {
      console.error("create paper classification failed:", error);
      if (error instanceof AppError) throw error;
      throw AppError.ServerError(error);
    }
  },

  updatePaperClassification: async (items: PaperClassificationsAttributes[]) => {
    try {
      const result = await runInTransaction(async (transaction) => {
        const targetIds = items.map((i) => i.classificationId);
        const existingRecords = await PaperClassifications.findAll({
          where: { classificationId: { [Op.in]: targetIds } },
          transaction,
        });

        if (existingRecords.length !== targetIds.length) {
          throw AppError.NotFound(
            "One or more Paper Classifications not found",
            "SOME_RECORDS_NOT_FOUND",
          );
        }

        const existingRecordMap = new Map(existingRecords.map((r) => [r.classificationId, r]));

        // Gom tất cả supplierPaperId và basisWeightId cần dùng để query
        const neededSupplierPaperIds: number[] = [];
        const neededBasisWeightIds: number[] = [];

        items.forEach((item) => {
          const existingRecord = existingRecordMap.get(item.classificationId);
          if (existingRecord) {
            neededSupplierPaperIds.push(item.supplierPaperId);
            neededBasisWeightIds.push(item.basisWeightId);
          }
        });

        const { supplierPaperMap, basisWeightMap } = await getClassificationDependencyMaps({
          supplierPaperIds: neededSupplierPaperIds,
          basisWeightIds: neededBasisWeightIds,
          transaction,
        });

        const updatePromises = items.map((item) => {
          const current = existingRecordMap.get(item.classificationId)!;
          const targetSupplierPaperId = item.supplierPaperId || current.supplierPaperId;
          const targetBasisWeightId = item.basisWeightId || current.basisWeightId;

          const supplierPaper = supplierPaperMap.get(targetSupplierPaperId);
          const basisWeight = basisWeightMap.get(targetBasisWeightId);

          if (!supplierPaper) {
            throw AppError.NotFound(
              `Supplier Paper ID ${targetSupplierPaperId} not found`,
              "SUPPLIER_PAPER_NOT_FOUND",
            );
          } else if (!basisWeight) {
            throw AppError.NotFound(
              `Basis Weight ID ${targetBasisWeightId} not found`,
              "BASIS_WEIGHT_NOT_FOUND",
            );
          }

          const updateData: Record<string, any> = { ...item };

          // Nếu có thay đổi supplierPaperId hoặc basisWeightId
          // Tạo lại paperCode và weightCategory
          if (item.supplierPaperId !== undefined || item.basisWeightId !== undefined) {
            const formattedBasisWeight = String(basisWeight).padStart(3, "0");
            updateData.paperCode =
              `${supplierPaper.companyCode}${formattedBasisWeight}`.toUpperCase();
            updateData.weightCategory =
              `${supplierPaper.paperTypeCode}${formattedBasisWeight}`.toUpperCase();
          }

          return PaperClassifications.update(updateData, {
            where: { classificationId: item.classificationId },
            transaction,
          });
        });

        await Promise.all(updatePromises);

        return { message: `Successfully updated ${items.length} records` };
      });
      await CacheManager.clear("paperCodes");
      return result;
    } catch (error) {
      console.error("update paper classification failed:", error);
      if (error instanceof AppError) throw error;
      throw AppError.ServerError(error);
    }
  },
};
