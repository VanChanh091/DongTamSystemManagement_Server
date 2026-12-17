"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.deleteCloudinaryResourcesInBatches = exports.getCloudinaryPublicId = exports.uploadImageToCloudinary = exports.convertToWebp = void 0;
const sharp_1 = __importDefault(require("sharp"));
const streamifier_1 = __importDefault(require("streamifier"));
const cloudinary_connect_1 = __importDefault(require("../../assets/configs/connect/cloudinary.connect"));
const appError_1 = require("../appError");
const convertToWebp = async (buffer, quality = 80) => {
    try {
        const webpBuffer = await (0, sharp_1.default)(buffer).webp({ quality }).toBuffer();
        return webpBuffer;
    }
    catch (error) {
        throw new appError_1.AppError("Lỗi khi chuyển ảnh sang WebP: ", 400);
    }
};
exports.convertToWebp = convertToWebp;
const uploadImageToCloudinary = ({ buffer, folder, publicId, }) => new Promise((resolve, reject) => {
    const uploadStream = cloudinary_connect_1.default.uploader.upload_stream({
        folder,
        public_id: publicId,
        resource_type: "image",
    }, (error, result) => {
        if (result) {
            resolve({
                secure_url: result.secure_url,
                public_id: result.public_id,
            });
        }
        else
            reject(error);
    });
    streamifier_1.default.createReadStream(buffer).pipe(uploadStream);
});
exports.uploadImageToCloudinary = uploadImageToCloudinary;
const getCloudinaryPublicId = (url) => {
    try {
        const parts = url.split("/");
        const filename = parts.pop();
        const folder = parts.pop();
        if (!filename || !folder)
            return null;
        const publicId = `${folder}/${filename.split(".")[0]}`;
        return publicId;
    }
    catch {
        return null;
    }
};
exports.getCloudinaryPublicId = getCloudinaryPublicId;
const CLOUDINARY_DELETE_BATCH_SIZE = 100;
const deleteCloudinaryResourcesInBatches = async (publicIds) => {
    const uniqueIds = [...new Set(publicIds.filter((id) => Boolean(id && id.trim())))];
    if (uniqueIds.length === 0)
        return 0;
    for (let i = 0; i < uniqueIds.length; i += CLOUDINARY_DELETE_BATCH_SIZE) {
        const batch = uniqueIds.slice(i, i + CLOUDINARY_DELETE_BATCH_SIZE);
        await cloudinary_connect_1.default.api.delete_resources(batch);
    }
    return uniqueIds.length;
};
exports.deleteCloudinaryResourcesInBatches = deleteCloudinaryResourcesInBatches;
//# sourceMappingURL=converToWebp.js.map