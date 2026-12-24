"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.deleteWasteBox = exports.updateWasteBox = exports.createWasteBox = exports.getWasteBoxes = exports.deleteWastePaper = exports.updateWastePaper = exports.createWastePaper = exports.getWastePapers = void 0;
const systemConfigService_1 = require("../../service/admin/systemConfigService");
const systemConfigRegistry_1 = require("../../utils/config/systemConfigRegistry");
//===============================WASTE PAPER=====================================
const getWastePapers = async (req, res, next) => {
    const { wasteNormId } = req.query;
    try {
        if (wasteNormId) {
            const data = await systemConfigService_1.systemConfigService.getTableItemById(systemConfigRegistry_1.SYSTEM_CONFIG_KEYS.PAPER_WASTE_NORMS, "wasteNormId", Number(wasteNormId));
            return res.status(200).json({ message: "Get item successfully", data });
        }
        const data = await systemConfigService_1.systemConfigService.getTableItems(systemConfigRegistry_1.SYSTEM_CONFIG_KEYS.PAPER_WASTE_NORMS, "wasteNormId");
        return res.status(200).json({ message: "Get all items successfully", data });
    }
    catch (error) {
        next(error);
    }
};
exports.getWastePapers = getWastePapers;
//add waste norm paper
const createWastePaper = async (req, res, next) => {
    try {
        const created = await systemConfigService_1.systemConfigService.createTableItem(systemConfigRegistry_1.SYSTEM_CONFIG_KEYS.PAPER_WASTE_NORMS, "wasteNormId", req.body, req.user?.userId);
        return res.status(200).json({ message: "Create item successfully", data: created });
    }
    catch (error) {
        next(error);
    }
};
exports.createWastePaper = createWastePaper;
//update waste norm
const updateWastePaper = async (req, res, next) => {
    const { wasteNormId } = req.query;
    try {
        const updated = await systemConfigService_1.systemConfigService.updateTableItem(systemConfigRegistry_1.SYSTEM_CONFIG_KEYS.PAPER_WASTE_NORMS, "wasteNormId", Number(wasteNormId), req.body, req.user?.userId);
        return res.status(200).json({ message: "Update item successfully", data: updated });
    }
    catch (error) {
        next(error);
    }
};
exports.updateWastePaper = updateWastePaper;
//delete waste norm
const deleteWastePaper = async (req, res, next) => {
    const { wasteNormId } = req.query;
    try {
        await systemConfigService_1.systemConfigService.deleteTableItem(systemConfigRegistry_1.SYSTEM_CONFIG_KEYS.PAPER_WASTE_NORMS, "wasteNormId", Number(wasteNormId), req.user?.userId);
        return res.status(200).json({ message: "Delete item successfully" });
    }
    catch (error) {
        next(error);
    }
};
exports.deleteWastePaper = deleteWastePaper;
//===============================WASTE BOX=====================================
const getWasteBoxes = async (req, res, next) => {
    const { wasteNormId } = req.query;
    try {
        if (wasteNormId) {
            const data = await systemConfigService_1.systemConfigService.getTableItemById(systemConfigRegistry_1.SYSTEM_CONFIG_KEYS.BOX_WASTE_NORMS, "wasteBoxId", Number(wasteNormId));
            return res.status(200).json({ message: "Get item successfully", data });
        }
        const data = await systemConfigService_1.systemConfigService.getTableItems(systemConfigRegistry_1.SYSTEM_CONFIG_KEYS.BOX_WASTE_NORMS, "wasteBoxId");
        return res.status(200).json({ message: "Get all items successfully", data });
    }
    catch (error) {
        next(error);
    }
};
exports.getWasteBoxes = getWasteBoxes;
//add waste box
const createWasteBox = async (req, res, next) => {
    try {
        const created = await systemConfigService_1.systemConfigService.createTableItem(systemConfigRegistry_1.SYSTEM_CONFIG_KEYS.BOX_WASTE_NORMS, "wasteBoxId", req.body, req.user?.userId);
        return res.status(200).json({ message: "Create item successfully", data: created });
    }
    catch (error) {
        next(error);
    }
};
exports.createWasteBox = createWasteBox;
//update waste box
const updateWasteBox = async (req, res, next) => {
    const { wasteNormId } = req.query;
    try {
        const updated = await systemConfigService_1.systemConfigService.updateTableItem(systemConfigRegistry_1.SYSTEM_CONFIG_KEYS.BOX_WASTE_NORMS, "wasteBoxId", Number(wasteNormId), req.body, req.user?.userId);
        return res.status(200).json({ message: "Update item successfully", data: updated });
    }
    catch (error) {
        next(error);
    }
};
exports.updateWasteBox = updateWasteBox;
//delete waste box
const deleteWasteBox = async (req, res, next) => {
    const { wasteNormId } = req.query;
    try {
        await systemConfigService_1.systemConfigService.deleteTableItem(systemConfigRegistry_1.SYSTEM_CONFIG_KEYS.BOX_WASTE_NORMS, "wasteBoxId", Number(wasteNormId), req.user?.userId);
        return res.status(200).json({ message: "Delete item successfully" });
    }
    catch (error) {
        next(error);
    }
};
exports.deleteWasteBox = deleteWasteBox;
//# sourceMappingURL=adminWasteNormController.js.map