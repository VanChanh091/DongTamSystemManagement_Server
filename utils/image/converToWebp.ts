import sharp from "sharp";
import streamifier from "streamifier";
import cloudinary from "../../assets/configs/connect/cloudinary.connect";
import { AppError } from "../appError";

export const convertToWebp = async (buffer: Buffer, quality: number = 80) => {
  try {
    const webpBuffer = await sharp(buffer).webp({ quality }).toBuffer();
    return webpBuffer;
  } catch (error: any) {
    throw new AppError("Lỗi khi chuyển ảnh sang WebP: ", 400);
  }
};

export const uploadImageToCloudinary = ({
  buffer,
  folder,
  publicId,
}: {
  buffer: Buffer;
  folder: string;
  publicId: string;
}): Promise<{ secure_url: string; public_id: string }> =>
  new Promise((resolve, reject) => {
    const uploadStream = cloudinary.uploader.upload_stream(
      {
        folder,
        public_id: publicId,
        resource_type: "image",
      },
      (error, result) => {
        if (result) {
          resolve({
            secure_url: result.secure_url,
            public_id: result.public_id,
          });
        } else reject(error);
      },
    );

    streamifier.createReadStream(buffer).pipe(uploadStream);
  });

export const getCloudinaryPublicId = (url: string) => {
  try {
    const parts = url.split("/");
    const filename = parts.pop();
    const folder = parts.pop();

    if (!filename || !folder) return null;

    const publicId = `${folder}/${filename.split(".")[0]}`;
    return publicId;
  } catch {
    return null;
  }
};

const CLOUDINARY_DELETE_BATCH_SIZE = 100;

export const deleteCloudinaryResourcesInBatches = async (
  publicIds: string[],
): Promise<number> => {
  const uniqueIds = [...new Set(publicIds.filter((id) => Boolean(id && id.trim())))];
  if (uniqueIds.length === 0) return 0;

  for (let i = 0; i < uniqueIds.length; i += CLOUDINARY_DELETE_BATCH_SIZE) {
    const batch = uniqueIds.slice(i, i + CLOUDINARY_DELETE_BATCH_SIZE);
    await cloudinary.api.delete_resources(batch);
  }

  return uniqueIds.length;
};
