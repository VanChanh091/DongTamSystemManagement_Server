"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const authMiddleware_1 = __importDefault(require("../../middlewares/authMiddleware"));
const syncMeili_1 = require("../../assets/configs/meilisearch/sync/syncMeili");
const appError_1 = require("../../utils/appError");
const syncAllMeili_1 = require("../../assets/configs/meilisearch/sync/syncAllMeili");
const router = (0, express_1.Router)();
const parseExcludeQuery = (exclude) => {
    if (!exclude)
        return [];
    const rawItems = Array.isArray(exclude) ? exclude : [exclude];
    return rawItems
        .filter((item) => typeof item === "string")
        .flatMap((item) => item.split(","))
        .map((item) => item.trim())
        .filter(Boolean);
};
const parseSyncQuery = (query) => {
    const { isDeleteAll, isResync, mode, exclude } = query;
    return {
        isDeleteAll: isDeleteAll === "true" || mode === "delete",
        isResync: isResync === "true" || mode === "resync",
        exclude: parseExcludeQuery(exclude),
    };
};
router.get("/:entity", authMiddleware_1.default, async (req, res, next) => {
    try {
        const { entity } = req.params;
        const { isDeleteAll: shouldDeleteOnly, isResync: shouldResync } = parseSyncQuery(req.query);
        const syncFn = syncAllMeili_1.MEILI_SYNC_FUNCTIONS[entity];
        if (!syncFn) {
            throw appError_1.AppError.BadRequest(`Thực thể '${entity}' không được hỗ trợ đồng bộ`, "INVALID_SYNC_ENTITY");
        }
        // Thực hiện gọi hàm sync tương ứng
        await syncFn({
            isDeleteAll: shouldDeleteOnly,
            isResync: shouldResync,
        });
        const actionMessage = shouldDeleteOnly
            ? `Delete all data of ${entity} from Meilisearch successfully`
            : shouldResync
                ? `Reset and re-sync ${entity} to Meilisearch successfully`
                : `Sync ${entity} to Meilisearch successfully`;
        return res.status(200).json({ message: actionMessage });
    }
    catch (error) {
        next(error);
    }
});
router.delete("/", authMiddleware_1.default, async (req, res, next) => {
    try {
        const { indexName } = req.query;
        await (0, syncMeili_1.resetMeiliIndex)(indexName);
        return res.status(200).json({ message: `Delete ${indexName} from Meilisearch successfully` });
    }
    catch (error) {
        next(error);
    }
});
router.delete("/all", authMiddleware_1.default, async (req, res, next) => {
    try {
        const { isDeleteAll, isResync, exclude } = parseSyncQuery(req.query);
        const { synced, excluded } = await (0, syncAllMeili_1.syncOrDeleteAllDataToMeili)({
            isDeleteAll,
            isResync,
            exclude,
        });
        const baseMessage = isDeleteAll
            ? "Delete all data from Meilisearch successfully"
            : isResync
                ? "Reset and re-sync all data to Meilisearch successfully"
                : "Sync all data to Meilisearch successfully";
        const message = excluded.length > 0 ? `${baseMessage} (excluded: ${excluded.join(", ")})` : baseMessage;
        return res.status(200).json({ message, synced, excluded });
    }
    catch (error) {
        next(error);
    }
});
exports.default = router;
//# sourceMappingURL=meilisearchRoutes.js.map