import { Op, Transaction, UniqueConstraintError } from "sequelize";
import { Customer } from "../../models/customer/customer";
import { CustomerPayment } from "../../models/customer/customerPayment";
import { CustomerCreditImage } from "../../models/debt/customerCreditImage";
import { CustomerCreditRequest } from "../../models/debt/customerCreditRequest";
import { NotificationModel } from "../../models/notification/notification";
import { UserNotifications } from "../../models/notification/userNotifications";
import { User } from "../../models/user/user";
import { notificationRepository } from "../../repository/notificationRepository";
import { customerCreditRepository } from "../../repository/debt/customerCreditRepository";
import { AppError } from "../../utils/appError";
import { CacheManager } from "../../utils/helper/cache/cacheManager";
import {
  getManagerCreditLimitThreshold,
  getManagerMaxPaymentTermDays,
  validateAndNormalizePaymentConfig,
} from "../../utils/helper/paymentConfigValidator";
import { runInTransaction } from "../../utils/helper/transactionHelper";
import { deleteCloudinaryResourcesInBatches } from "../../utils/image/converToWebp";
import { getIO } from "../../utils/socket/socket";
import { customerService } from "../customerService";
import { REQUEST_CONFIG, RequestAction, RequestType } from "../notification/requestType";

interface CreditActorUser {
  userId: number;
  role: string;
  fullName: string;
  department?: string;
}

interface CreditRequestImageInput {
  imageUrl: string;
  publicId: string;
}

const isSaleManagerUser = (user: CreditActorUser): boolean =>
  user.role === "manager" && (user.department ?? "").toLowerCase() === "sale";

const normalizeCreditRequestImages = (images: unknown): CreditRequestImageInput[] => {
  if (images === undefined || images === null) return [];
  if (!Array.isArray(images)) {
    throw AppError.BadRequest("Danh sách hình ảnh không hợp lệ", "INVALID_IMAGES");
  }

  return images.map((item) => {
    const imageUrl = typeof item?.imageUrl === "string" ? item.imageUrl.trim() : "";
    const publicId = typeof item?.publicId === "string" ? item.publicId.trim() : "";

    if (!imageUrl || !publicId) {
      throw AppError.BadRequest(
        "Mỗi hình ảnh phải có đầy đủ imageUrl và publicId",
        "INVALID_IMAGES",
      );
    }

    return { imageUrl, publicId };
  });
};

const normalizeDeleteImageIds = (deleteImageIds: unknown): number[] => {
  if (deleteImageIds === undefined || deleteImageIds === null) return [];
  if (!Array.isArray(deleteImageIds)) {
    throw AppError.BadRequest("Danh sách mã ảnh cần xóa không hợp lệ", "INVALID_IMAGES");
  }

  const normalized = deleteImageIds.map((id) => Number(id));
  if (normalized.some((id) => !Number.isInteger(id) || id <= 0)) {
    throw AppError.BadRequest("Mã ảnh cần xóa phải là số nguyên dương", "INVALID_IMAGES");
  }

  return [...new Set(normalized)];
};

const deleteCloudinaryResources = async (publicIds: string[]): Promise<void> => {
  try {
    await deleteCloudinaryResourcesInBatches(publicIds);
  } catch (error) {
    console.error("Failed to delete credit request images from Cloudinary:", error);
  }
};

export const customerCreditService = {
  getCreditRequests: async ({
    page,
    pageSize,
    status,
    currentUser,
    targetUserId,
    customerId,
  }: {
    page: number;
    pageSize: number;
    status: string[];
    currentUser: CreditActorUser;
    targetUserId?: number;
    customerId?: string;
  }) => {
    try {
      const canViewAll =
        currentUser.role === "admin" ||
        currentUser.role === "auditor" ||
        isSaleManagerUser(currentUser);
      const filterUserId = canViewAll ? targetUserId : currentUser.userId;

      const queryOptions = customerCreditRepository.buildCreditRequestOptions({
        page,
        pageSize,
        status,
        filterUserId,
        customerId,
      });

      const { rows, count } = await CustomerCreditRequest.findAndCountAll({
        ...queryOptions,
        distinct: true,
      });
      const totalPages = Math.ceil(count / pageSize) || 1;

      return {
        message: "Lấy danh sách yêu cầu duyệt công nợ thành công",
        data: rows,
        totalRequests: count,
        totalPages,
        currentPage: page,
        managerLimitThreshold: getManagerCreditLimitThreshold(),
        managerMaxPaymentTermDays: getManagerMaxPaymentTermDays(),
      };
    } catch (error) {
      console.error("Error in getCreditRequests:", error);
      if (error instanceof AppError) throw error;
      throw AppError.ServerError(error);
    }
  },

  createCreditRequest: async ({
    currentUser,
    customerId,
    debtLimit,
    paymentType,
    closingDays,
    paymentTermDays,
    reason,
    images,
  }: {
    currentUser: CreditActorUser;
    customerId: string;
    debtLimit: number;
    paymentType: string;
    closingDays?: number[];
    paymentTermDays: number;
    reason: string;
    images?: CreditRequestImageInput[];
  }) => {
    try {
      if (!customerId || !customerId.trim()) {
        throw AppError.BadRequest("Thiếu mã khách hàng", "MISSING_CUSTOMER_ID");
      }
      if (!reason || !reason.trim()) {
        throw AppError.BadRequest(
          "Vui lòng nhập lý do xin cấp / điều chỉnh công nợ",
          "REASON_REQUIRED",
        );
      }

      const normalizedImages = normalizeCreditRequestImages(images);

      const normalized = validateAndNormalizePaymentConfig({
        debtLimit,
        paymentType,
        closingDays,
        paymentTermDays,
      });

      let customerName = "";

      const createdRequest = await runInTransaction(async (transaction: Transaction) => {
        const customer = await Customer.findByPk(customerId, {
          attributes: ["customerId", "customerName"],
          include: [{ model: CustomerPayment, as: "payment" }],
          transaction,
        });
        if (!customer) {
          throw AppError.NotFound("Không tìm thấy thông tin khách hàng", "CUSTOMER_NOT_FOUND");
        }

        customerName = customer.customerName;

        const existingPending = await CustomerCreditRequest.findOne({
          where: { customerId, status: { [Op.in]: ["pending", "pending_admin"] } },
          transaction,
        });
        if (existingPending) {
          throw AppError.Conflict(
            "Khách hàng này đang có một yêu cầu công nợ chờ duyệt",
            "CREDIT_REQUEST_ALREADY_PENDING",
          );
        }

        const oldPayment = customer.payment;

        const request = await CustomerCreditRequest.create(
          {
            customerId,
            userId: currentUser.userId,
            requestedBy: currentUser.fullName,
            oldDebtLimit: Number(oldPayment?.debtLimit || 0),
            oldPaymentType: oldPayment?.paymentType || "daily",
            oldClosingDays: oldPayment?.closingDays || [],
            oldPaymentTermDays: Number(oldPayment?.paymentTermDays || 0),
            oldHasCredit: Boolean(oldPayment?.hasCredit),
            proposedDebtLimit: normalized.debtLimit,
            proposedPaymentType: normalized.paymentType,
            proposedClosingDays: normalized.closingDays,
            proposedPaymentTermDays: normalized.paymentTermDays,
            reason: reason.trim(),
          },
          { transaction },
        );

        if (normalizedImages.length > 0) {
          const createdImages = await CustomerCreditImage.bulkCreate(
            normalizedImages.map((img) => ({
              requestId: request.requestId,
              imageUrl: img.imageUrl,
              publicId: img.publicId,
            })),
            { transaction },
          );
          request.setDataValue?.("images" as any, createdImages);
        }

        return request;
      });

      const isSaleManager = isSaleManagerUser(currentUser);

      if (!isSaleManager) {
        notifyCreditApprovers({
          target: "sale_manager",
          sender: currentUser,
          customerId,
          customerName,
          requestId: createdRequest.requestId,
          type: RequestType.CREDIT_LIMIT_REQUEST,
        });
      }

      return {
        message: isSaleManager
          ? "Tạo yêu cầu duyệt công nợ thành công"
          : "Đã gửi yêu cầu duyệt công nợ tới Quản lý Kinh doanh",
        data: createdRequest,
      };
    } catch (error) {
      if (error instanceof UniqueConstraintError) {
        throw AppError.Conflict(
          "Khách hàng này đang có một yêu cầu công nợ chờ duyệt",
          "CREDIT_REQUEST_ALREADY_PENDING",
        );
      }
      console.error("Error in createCreditRequest:", error);
      if (error instanceof AppError) throw error;
      throw AppError.ServerError(error);
    }
  },

  updateCreditRequest: async ({
    currentUser,
    requestId,
    debtLimit,
    paymentType,
    closingDays,
    paymentTermDays,
    reason,
    images,
    deleteImageIds,
  }: {
    currentUser: CreditActorUser;
    requestId: number;
    debtLimit?: number;
    paymentType?: string;
    closingDays?: number[];
    paymentTermDays?: number;
    reason?: string;
    images?: CreditRequestImageInput[];
    deleteImageIds?: number[];
  }) => {
    try {
      const normalizedImages = normalizeCreditRequestImages(images);
      const normalizedDeleteIds = normalizeDeleteImageIds(deleteImageIds);

      let wasRejected = false;
      let customerName = "";
      let publicIdsToDelete: string[] = [];

      const updatedRequest = await runInTransaction(async (transaction: Transaction) => {
        const request = await customerCreditRepository.findCreditRequestById({
          requestId,
          includeCustomer: true,
          transaction,
          lock: transaction.LOCK.UPDATE,
        });
        if (!request) {
          throw AppError.NotFound("Không tìm thấy yêu cầu duyệt công nợ", "REQUEST_NOT_FOUND");
        }
        if (request.status === "approved" || request.status === "pending_admin") {
          throw AppError.BadRequest(
            request.status === "approved"
              ? "Không thể sửa yêu cầu công nợ đã được duyệt"
              : "Yêu cầu đã chuyển tiếp lên Admin, không thể chỉnh sửa",
            "CANNOT_UPDATE_PROCESSED_REQUEST",
          );
        }

        const isAdmin = currentUser.role === "admin";
        if (!isAdmin && request.userId !== currentUser.userId) {
          throw AppError.Forbidden(
            "Bạn không có quyền sửa yêu cầu của người khác",
            "CANNOT_UPDATE_OTHERS_REQUEST",
          );
        }

        const nextReason = reason !== undefined ? reason.trim() : request.reason;
        if (!nextReason) {
          throw AppError.BadRequest(
            "Vui lòng nhập lý do xin cấp / điều chỉnh công nợ",
            "REASON_REQUIRED",
          );
        }

        const normalized = validateAndNormalizePaymentConfig({
          debtLimit: debtLimit ?? request.proposedDebtLimit,
          paymentType: paymentType ?? request.proposedPaymentType,
          closingDays: closingDays ?? request.proposedClosingDays,
          paymentTermDays: paymentTermDays ?? request.proposedPaymentTermDays,
        });

        wasRejected = request.status === "rejected";
        if (wasRejected) {
          const existingPending = await CustomerCreditRequest.findOne({
            where: {
              customerId: request.customerId,
              status: { [Op.in]: ["pending", "pending_admin"] },
            },
            transaction,
          });
          if (existingPending) {
            throw AppError.Conflict(
              "Khách hàng này đang có một yêu cầu công nợ khác chờ duyệt",
              "CREDIT_REQUEST_ALREADY_PENDING",
            );
          }

          request.status = "pending";
          request.managerBy = null;
          request.rejectReason = null;
          request.approverId = null;
          request.approvedBy = null;
          request.approvedAt = null;
        }

        request.proposedDebtLimit = normalized.debtLimit;
        request.proposedPaymentType = normalized.paymentType;
        request.proposedClosingDays = normalized.closingDays;
        request.proposedPaymentTermDays = normalized.paymentTermDays;
        request.reason = nextReason;

        await request.save({ transaction });

        if (normalizedDeleteIds.length > 0) {
          const imagesToRemove = await CustomerCreditImage.findAll({
            where: {
              requestId,
              imageId: { [Op.in]: normalizedDeleteIds },
            },
            attributes: ["imageId", "publicId"],
            transaction,
          });

          if (imagesToRemove.length > 0) {
            publicIdsToDelete = imagesToRemove.map((img) => img.publicId);
            await CustomerCreditImage.destroy({
              where: {
                requestId,
                imageId: { [Op.in]: imagesToRemove.map((img) => img.imageId) },
              },
              transaction,
            });
          }
        }

        if (normalizedImages.length > 0) {
          await CustomerCreditImage.bulkCreate(
            normalizedImages.map((img) => ({
              requestId,
              imageUrl: img.imageUrl,
              publicId: img.publicId,
            })),
            { transaction },
          );
        }

        customerName = request.Customer?.customerName || "";

        return request;
      });

      await deleteCloudinaryResources(publicIdsToDelete);

      if (wasRejected) {
        notifyCreditApprovers({
          target: "sale_manager",
          sender: currentUser,
          customerId: updatedRequest.customerId,
          customerName,
          requestId: updatedRequest.requestId,
          type: RequestType.CREDIT_LIMIT_RESUBMITTED,
        });
      }

      return {
        message: wasRejected
          ? "Đã cập nhật và gửi lại yêu cầu duyệt công nợ"
          : "Cập nhật yêu cầu duyệt công nợ thành công",
        data: updatedRequest,
      };
    } catch (error) {
      if (error instanceof UniqueConstraintError) {
        throw AppError.Conflict(
          "Khách hàng này đang có một yêu cầu công nợ khác chờ duyệt",
          "CREDIT_REQUEST_ALREADY_PENDING",
        );
      }
      console.error("Error in updateCreditRequest:", error);
      if (error instanceof AppError) throw error;
      throw AppError.ServerError(error);
    }
  },

  deleteCreditRequest: async ({
    currentUser,
    requestId,
  }: {
    currentUser: CreditActorUser;
    requestId: number;
  }) => {
    try {
      let publicIdsToDelete: string[] = [];

      const result = await runInTransaction(async (transaction: Transaction) => {
        const request = await customerCreditRepository.findCreditRequestById({
          requestId,
          transaction,
          lock: transaction.LOCK.UPDATE,
        });
        if (!request) {
          throw AppError.NotFound("Không tìm thấy yêu cầu duyệt công nợ", "REQUEST_NOT_FOUND");
        }
        if (request.status === "approved" || request.status === "pending_admin") {
          throw AppError.BadRequest(
            request.status === "approved"
              ? "Không thể xóa yêu cầu đã được duyệt"
              : "Yêu cầu đã chuyển tiếp lên Admin, không thể xóa",
            "CANNOT_DELETE_PROCESSED_REQUEST",
          );
        }

        const isAdmin = currentUser.role === "admin";
        if (!isAdmin && request.userId !== currentUser.userId) {
          throw AppError.Forbidden(
            "Bạn không có quyền xóa yêu cầu của người khác",
            "CANNOT_DELETE_OTHERS_REQUEST",
          );
        }

        const images = await CustomerCreditImage.findAll({
          where: { requestId },
          attributes: ["publicId"],
          transaction,
        });
        publicIdsToDelete = images.map((img) => img.publicId);

        await request.destroy({ transaction });
        return { message: "Xóa yêu cầu duyệt công nợ thành công" };
      });

      await deleteCloudinaryResources(publicIdsToDelete);

      return result;
    } catch (error) {
      console.error("Error in deleteCreditRequest:", error);
      if (error instanceof AppError) throw error;
      throw AppError.ServerError(error);
    }
  },

  updateCreditRequestStatus: async ({
    currentUser,
    requestId,
    newStatus,
    rejectReason,
  }: {
    currentUser: CreditActorUser;
    requestId: number;
    newStatus: "approved" | "rejected";
    rejectReason?: string;
  }) => {
    try {
      const isAdmin = currentUser.role === "admin";
      const isSaleManager = isSaleManagerUser(currentUser);

      if (!isAdmin && !isSaleManager) {
        throw AppError.Forbidden(
          "Chỉ Quản lý phòng Kinh doanh hoặc Admin mới có quyền duyệt yêu cầu công nợ",
          "FORBIDDEN_ACTION",
        );
      }

      if (!["approved", "rejected"].includes(newStatus)) {
        throw AppError.BadRequest("Trạng thái duyệt không hợp lệ", "INVALID_STATUS");
      }

      const managerThreshold = getManagerCreditLimitThreshold();
      const managerMaxTermDays = getManagerMaxPaymentTermDays();

      const config = REQUEST_CONFIG[RequestType.CREDIT_LIMIT_REQUEST];

      const { responseData, notificationPayload, escalatePayload, appliedToCustomer } =
        await runInTransaction(async (transaction: Transaction) => {
          const request = await customerCreditRepository.findCreditRequestById({
            requestId,
            includeCustomer: true,
            transaction,
            lock: transaction.LOCK.UPDATE,
          });
          if (!request) {
            throw AppError.NotFound("Không tìm thấy yêu cầu duyệt công nợ", "REQUEST_NOT_FOUND");
          }

          if (request.status === "pending_admin" && !isAdmin) {
            throw AppError.Forbidden(
              "Yêu cầu vượt hạn mức đã được chuyển tiếp, chỉ Admin mới có quyền phê duyệt cuối cùng",
              "ADMIN_APPROVAL_REQUIRED",
            );
          }

          if (!["pending", "pending_admin"].includes(request.status)) {
            throw AppError.BadRequest(
              "Yêu cầu này không ở trạng thái chờ duyệt",
              "REQUEST_ALREADY_PROCESSED",
            );
          }

          if (newStatus === "rejected") {
            if (!rejectReason || !rejectReason.trim()) {
              throw AppError.BadRequest("Vui lòng nhập lý do từ chối", "REJECT_REASON_REQUIRED");
            }

            await request.update(
              {
                status: "rejected",
                rejectReason: rejectReason.trim(),
                approverId: currentUser.userId,
                approvedBy: currentUser.fullName,
                approvedAt: new Date(),
              },
              { transaction },
            );

            return {
              appliedToCustomer: false,
              escalatePayload: null,
              responseData: {
                message: `Đã từ chối yêu cầu duyệt công nợ #${requestId}`,
                data: request,
              },
              notificationPayload: {
                receiverId: request.userId,
                title: config.titleRejected,
                type: RequestType.CREDIT_LIMIT_REJECTED,
                payload: {
                  requestId: request.requestId,
                  customerId: request.customerId,
                  customerName: request.Customer?.customerName || "",
                  rejectReason: request.rejectReason,
                  action: RequestAction.RESPONSE,
                },
              },
            };
          }

          // APPROVED bước 1 của Quản lý Kinh doanh khi vượt hạn mức hoặc vượt số ngày công nợ -> chuyển tiếp Admin
          const exceedsManagerAuthority =
            Number(request.proposedDebtLimit) > managerThreshold ||
            Number(request.proposedPaymentTermDays) > managerMaxTermDays;

          if (!isAdmin && exceedsManagerAuthority) {
            await request.update(
              {
                status: "pending_admin",
                managerBy: currentUser.fullName,
              },
              { transaction },
            );

            const customerName = request.Customer?.customerName || "";

            return {
              appliedToCustomer: false,
              escalatePayload: {
                customerId: request.customerId,
                customerName,
                requestId: request.requestId,
                proposedDebtLimit: request.proposedDebtLimit,
                proposedPaymentTermDays: request.proposedPaymentTermDays,
              },
              responseData: {
                message: `Đã duyệt bước 1 và chuyển tiếp yêu cầu #${requestId} lên Admin`,
                data: request,
              },
              notificationPayload: null,
            };
          }

          // APPROVED chính thức (Admin duyệt hoặc Quản lý Kinh doanh duyệt <= ngưỡng): áp dụng vào CustomerPayment
          await request.update(
            {
              status: "approved",
              approverId: currentUser.userId,
              approvedBy: currentUser.fullName,
              approvedAt: new Date(),
            },
            { transaction },
          );

          const [payment, created] = await CustomerPayment.findOrCreate({
            where: { customerId: request.customerId },
            defaults: {
              customerId: request.customerId,
              debtLimit: request.proposedDebtLimit,
              paymentType: request.proposedPaymentType,
              closingDays: request.proposedClosingDays,
              paymentTermDays: request.proposedPaymentTermDays,
              hasCredit: true,
            },
            transaction,
          });

          if (!created) {
            await payment.update(
              {
                debtLimit: request.proposedDebtLimit,
                paymentType: request.proposedPaymentType,
                closingDays: request.proposedClosingDays,
                paymentTermDays: request.proposedPaymentTermDays,
                hasCredit: true,
              },
              { transaction },
            );
          }

          await customerService.syncCustomerForMeili(request.customerId, transaction);

          return {
            appliedToCustomer: true,
            escalatePayload: null,
            responseData: {
              message: `Duyệt yêu cầu công nợ #${requestId} thành công`,
              data: request,
            },
            notificationPayload: {
              receiverId: request.userId,
              title: config.titleApproved,
              type: RequestType.CREDIT_LIMIT_APPROVED,
              payload: {
                requestId: request.requestId,
                customerId: request.customerId,
                customerName: request.Customer?.customerName || "",
                proposedDebtLimit: request.proposedDebtLimit,
                proposedPaymentTermDays: request.proposedPaymentTermDays,
                action: RequestAction.RESPONSE,
              },
            },
          };
        });

      if (appliedToCustomer) {
        await CacheManager.clear("customer");
      }

      if (escalatePayload) {
        notifyCreditApprovers({
          target: "admin",
          sender: currentUser,
          customerId: escalatePayload.customerId,
          customerName: escalatePayload.customerName,
          requestId: escalatePayload.requestId,
          type: RequestType.CREDIT_LIMIT_ESCALATED,
          extraPayload: {
            proposedDebtLimit: escalatePayload.proposedDebtLimit,
            proposedPaymentTermDays: escalatePayload.proposedPaymentTermDays,
          },
        });
      }

      if (notificationPayload) {
        sendCreditResultNotification({
          receiverId: notificationPayload.receiverId,
          sender: currentUser,
          title: notificationPayload.title,
          type: notificationPayload.type,
          payload: notificationPayload.payload,
        });
      }

      return responseData;
    } catch (error) {
      console.error("Error in updateCreditRequestStatus:", error);
      if (error instanceof AppError) throw error;
      throw AppError.ServerError(error);
    }
  },
};

const notifyCreditApprovers = async ({
  target,
  sender,
  customerId,
  customerName,
  requestId,
  type,
  extraPayload = {},
}: {
  target: "sale_manager" | "admin";
  sender: CreditActorUser;
  customerId: string;
  customerName: string;
  requestId: number;
  type: RequestType;
  extraPayload?: Record<string, any>;
}) => {
  try {
    let receivers =
      target === "sale_manager"
        ? await User.findAll({
            where: { role: "manager", department: "Sale" },
            attributes: ["userId", "department"],
          })
        : await notificationRepository.findAdminReceivers();

    // Fallback nếu chưa có Sale Manager trong hệ thống thì gửi thẳng Admin
    if (target === "sale_manager" && receivers.length === 0) {
      receivers = await notificationRepository.findAdminReceivers();
    }

    if (receivers.length === 0) return;

    const config = REQUEST_CONFIG[type];
    if (!config) return;

    const notif = await NotificationModel.create({
      title: config.titleCreate(customerName),
      type,
      targetType: "user",
      senderId: sender.userId,
      senderName: sender.fullName,
      senderDept: sender.department || "Sale",
      payload: {
        requestId,
        customerId,
        customerName,
        ...extraPayload,
        action: RequestAction.REQUEST,
      },
    });

    await UserNotifications.bulkCreate(
      receivers.map((r) => ({
        notificationId: notif.notificationId,
        receiverId: r.userId,
        receiverDept: r.department || null,
      })),
    );

    const io = getIO();
    receivers.forEach((r) => {
      io.to(`user-${r.userId}`).emit("new-notification", notif);
    });
  } catch (error) {
    console.error("Error notifying approvers for credit request:", error);
  }
};

const sendCreditResultNotification = async ({
  receiverId,
  sender,
  title,
  type,
  payload,
}: {
  receiverId: number;
  sender: CreditActorUser;
  title: string;
  type: string;
  payload: Record<string, any>;
}) => {
  // Tránh tự bắn thông báo kết quả về chính người thao tác (vd: Sale Manager tự duyệt yêu cầu của bản thân)
  if (receiverId === sender.userId) return;

  try {
    const notif = await NotificationModel.create({
      title,
      type,
      targetType: "user",
      senderId: sender.userId,
      senderName: sender.fullName,
      senderDept: sender.department || "Admin",
      payload,
    });

    await UserNotifications.create({
      notificationId: notif.notificationId,
      receiverId,
      receiverDept: null,
      isRead: false,
    });

    const io = getIO();
    io.to(`user-${receiverId}`).emit("new-notification", notif);
  } catch (error) {
    console.error("Error sending credit result notification:", error);
  }
};
