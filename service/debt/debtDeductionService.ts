import { Op, Transaction } from "sequelize";
import { User } from "../../models/user/user";
import { Order } from "../../models/order/order";
import { AppError } from "../../utils/appError";
import { getIO } from "../../utils/socket/socket";
import { Customer } from "../../models/customer/customer";
import { debtRepository } from "../../repository/debt/debtRepository";
import redisCache from "../../assets/configs/connect/redis.connect";
import { runInTransaction } from "../../utils/helper/transactionHelper";
import { NotificationModel } from "../../models/notification/notification";
import { CrudHelper } from "../../repository/helper/crud.helper.repository";
import { sendTelegramAlertOtp } from "../../utils/telegram/telegramSendAlert";
import {
  DebtDeductionRequest,
  DebtRequestType,
} from "../../models/debt/debtDeductionRequest";
import { PaymentAllocation } from "../../models/warehouse/payment/paymentAllocation";
import { UserNotifications } from "../../models/notification/userNotifications";
import { debtDeductionRepository } from "../../repository/debt/debtDeductionRepository";
import { REQUEST_CONFIG, RequestAction, RequestType } from "../notification/requestType";
import { exportExcelStreamResponse } from "../../utils/helper/excelExporter";
import {
  mapReportDebtDeductionRow,
  reportDebtDeductionColumns,
} from "../../utils/mapping/report/reportDebtRowAndColumn";
import { Response } from "express";
import { dayjsUtc, VN_TZ } from "../../assets/configs/dayjs/dayjs.config";
import { coreCustomerPayment } from "../../utils/helper/core_debt_helper";
import { CacheKey } from "../../utils/helper/cache/cacheKey";
import { CacheManager } from "../../utils/helper/cache/cacheManager";

const devEnvironment = process.env.NODE_ENV !== "production";
const { debtDeduction } = CacheKey.debt;

export const debtDeductionService = {
  getDebtDeductionRequests: async ({
    page,
    pageSize,
    status,
    currentUser,
    targetUserId,
    customerId,
    requestType,
    orderId,
  }: {
    page: number;
    pageSize: number;
    status: string[];
    currentUser: any;
    targetUserId?: number;
    customerId?: string;
    requestType?: string;
    orderId?: string;
  }) => {
    try {
      const dept = (currentUser.department ?? "").toLowerCase();
      const isAuthorizedManager =
        currentUser.role === "admin" ||
        (currentUser.role === "manager" && ["accountant", "sale"].includes(dept));

      const filterUserId = isAuthorizedManager ? targetUserId : currentUser.userId;

      const queryOptions = debtDeductionRepository.buildDebtDeductionOptions({
        page,
        pageSize,
        status,
        filterUserId,
        customerId,
        requestType,
        orderId,
      });
      const { rows, count } = await DebtDeductionRequest.findAndCountAll(queryOptions);
      const totalPages = Math.ceil(count / pageSize);

      if (rows.length === 0) {
        return {
          message: "No debt deduction requests found",
          data: [],
          totalPapers: count,
          totalPages,
          currentPage: page,
        };
      }

      // Lấy danh sách customerId duy nhất trong trang hiện tại
      const customerIds = [...new Set(rows.map((r) => r.customerId))];

      const debtMap = new Map<string, number>();
      if (customerIds.length > 0) {
        const unpaidOutbounds = await debtRepository.findOutboundUnpaid({
          customerId: customerIds,
          includeCustomer: false,
        });

        unpaidOutbounds.forEach((ob: any) => {
          const current = debtMap.get(ob.customerId) || 0;
          debtMap.set(ob.customerId, current + (Number(ob.remainingAmount) || 0));
        });
      }

      const dataWithDebt = rows.map((item) => {
        const plainItem = item.get ? item.get({ plain: true }) : item;
        return {
          ...plainItem,
          currentDebt: Math.round(debtMap.get(item.customerId) || 0),
        };
      });

      const responseData = {
        message: "Lấy danh sách yêu cầu cấn trừ nợ thành công",
        data: dataWithDebt,
        totalDebt: count,
        totalPages,
        currentPage: page,
      };

      // await redisCache.set(cacheKey, JSON.stringify(responseData), "EX", 3600);

      return responseData;
    } catch (error) {
      console.error("Error in getRequests:", error);
      if (error instanceof AppError) throw error;
      throw AppError.ServerError();
    }
  },

  createRequest: async ({
    currentUser,
    customerId,
    amountRequested,
    paymentMethod,
    requestType = "DEBT_DEDUCTION",
    orderId,
    note,
  }: {
    currentUser: { userId: number; fullName: string; department: string };
    customerId: string;
    amountRequested: number;
    paymentMethod: string;
    requestType?: DebtRequestType;
    orderId?: string;
    note?: string;
  }) => {
    try {
      if (!amountRequested || amountRequested <= 0) {
        throw AppError.BadRequest("Số tiền yêu cầu phải lớn hơn 0", "INVALID_AMOUNT");
      }

      const validTypes: DebtRequestType[] = ["DEBT_DEDUCTION", "ORDER_DEPOSIT"];
      if (!validTypes.includes(requestType)) {
        throw AppError.BadRequest("Loại yêu cầu không hợp lệ", "INVALID_REQUEST_TYPE");
      }

      if (requestType === "ORDER_DEPOSIT" && (!orderId || !orderId.trim())) {
        throw AppError.BadRequest(
          "Phiếu cọc tiền bắt buộc phải gắn mã đơn hàng",
          "MISSING_ORDER_ID",
        );
      }

      let customerName = "";

      const newRequest = await runInTransaction(async (transaction: Transaction) => {
        const customer = await Customer.findByPk(customerId, {
          attributes: ["customerId", "customerName"],
          transaction,
        });

        if (!customer) {
          throw AppError.NotFound("Không tìm thấy thông tin khách hàng", "CUSTOMER_NOT_FOUND");
        }

        if (requestType === "ORDER_DEPOSIT") {
          const order = await Order.findByPk(orderId, {
            attributes: ["orderId", "customerId", "status"],
            transaction,
          });
          if (!order) {
            throw AppError.NotFound("Không tìm thấy đơn hàng", "ORDER_NOT_FOUND");
          }
          if (order.customerId !== customerId) {
            throw AppError.BadRequest(
              "Đơn hàng không thuộc khách hàng được chọn",
              "ORDER_CUSTOMER_MISMATCH",
            );
          }
          if (order.status !== "pending") {
            throw AppError.BadRequest(
              "Chỉ có thể tạo phiếu cọc cho đơn hàng đang chờ duyệt",
              "ORDER_NOT_PENDING",
            );
          }
        }

        customerName = customer.customerName;

        return await CrudHelper.createData({
          model: DebtDeductionRequest,
          data: {
            requestType,
            customerId,
            orderId: requestType === "ORDER_DEPOSIT" ? orderId!.trim() : null,
            amountRequested,
            paymentMethod: paymentMethod || "MANUAL",
            note: note?.trim() || null,
            userId: currentUser.userId,
            requestedBy: currentUser.fullName,
          },
          transaction,
        });
      });

      // Tạo thông báo đến Quản lý Kế toán
      sendNotificationToManagers({
        sender: currentUser,
        customerName,
        amountRequested,
        typeConfig:
          requestType === "ORDER_DEPOSIT"
            ? RequestType.ORDER_DEPOSIT_REQUEST
            : RequestType.DEBT_DEDUCTION_REQUEST,
        titleArg: requestType === "ORDER_DEPOSIT" ? orderId : undefined,
        extraPayload: requestType === "ORDER_DEPOSIT" ? { orderId } : undefined,
      });

      return {
        message:
          requestType === "ORDER_DEPOSIT"
            ? "Tạo yêu cầu xác nhận cọc đơn hàng thành công, đang chờ Kế toán duyệt"
            : "Tạo yêu cầu cấn trừ công nợ thành công, đang chờ quản lý duyệt",
        data: newRequest,
      };
    } catch (error) {
      console.error("Error in createRequest:", error);
      if (error instanceof AppError) throw error;
      throw AppError.ServerError();
    }
  },

  updateRequest: async ({
    currentUser,
    requestId,
    amountRequested,
    paymentMethod,
    note,
  }: {
    currentUser: { userId: number; role: string; fullName: string; department: string };
    requestId: number;
    amountRequested?: number;
    paymentMethod?: string;
    note?: string;
  }) => {
    try {
      if (amountRequested !== undefined && amountRequested <= 0) {
        throw AppError.BadRequest("Số tiền phải lớn hơn 0", "INVALID_AMOUNT");
      }

      let wasRejected = false;
      let customerName = "";
      let finalAmount = 0;

      const updatedRequest = await runInTransaction(async (transaction: Transaction) => {
        const request = await debtDeductionRepository.getDebtDeductionById({
          requestId,
          options: {
            includeCustomer: true,
            transaction,
            lock: transaction.LOCK.UPDATE,
          },
        });
        if (!request) {
          throw AppError.NotFound("Không tìm thấy yêu cầu", "REQUEST_NOT_FOUND");
        }

        // Chặn sửa khi yêu cầu đã được duyệt hoặc đã hủy
        if (request.status === "approved" || request.status === "cancelled") {
          throw AppError.BadRequest(
            "Không thể sửa yêu cầu đã được duyệt hoặc đã hủy",
            "CANNOT_UPDATE_PROCESSED_REQUEST",
          );
        }

        const isAdminOrManager = ["admin", "manager"].includes(currentUser.role);
        if (!isAdminOrManager && request.userId !== currentUser.userId) {
          throw AppError.Forbidden(
            "Bạn không có quyền sửa yêu cầu của người khác",
            "CANNOT_UPDATE_OTHERS_REQUEST",
          );
        }

        if (amountRequested !== undefined) {
          request.amountRequested = amountRequested;
        }
        if (paymentMethod) {
          request.paymentMethod = paymentMethod;
        }
        if (note !== undefined) {
          request.note = note.trim() || null;
        }

        // Nếu yêu cầu bị từ chối trước đó -> tự động chuyển về pending để Quản lý duyệt lại
        wasRejected = request.status === "rejected";
        if (wasRejected) {
          request.status = "pending";
          request.rejectReason = null;
          request.approvedBy = null;
          request.isUrgent = false;
        }

        await request.save({ transaction });

        customerName = (request as any).Customer?.customerName || "";
        finalAmount = request.amountRequested;

        return request;
      });

      // Nếu vừa cập nhật lại từ trạng thái rejected -> Gửi lại thông báo cho Quản lý
      if (wasRejected) {
        sendNotificationToManagers({
          sender: currentUser,
          customerName,
          amountRequested: finalAmount,
          typeConfig: RequestType.DEBT_DEDUCTION_RESUBMITTED,
        });
      }

      return {
        message: wasRejected
          ? "Đã cập nhật lại yêu cầu và chuyển về trạng thái chờ duyệt"
          : "Cập nhật yêu cầu cấn trừ công nợ thành công",
        data: updatedRequest,
      };
    } catch (error) {
      console.error("Error in updateRequest:", error);
      if (error instanceof AppError) throw error;
      throw AppError.ServerError();
    }
  },

  deleteRequest: async ({ currentUser, requestId }: { currentUser: any; requestId: number }) => {
    try {
      return await runInTransaction(async (transaction: Transaction) => {
        const request = await debtDeductionRepository.getDebtDeductionById({
          requestId,
          options: { transaction, lock: transaction.LOCK.UPDATE },
        });
        if (!request) {
          throw AppError.NotFound("Không tìm thấy yêu cầu", "REQUEST_NOT_FOUND");
        }

        // Chỉ chặn xóa khi yêu cầu đã được duyệt thành công
        if (request.status === "approved") {
          throw AppError.BadRequest(
            "Không thể xóa yêu cầu đã được duyệt thành công",
            "CANNOT_DELETE_PROCESSED_REQUEST",
          );
        }

        const isAdminOrManager = ["admin", "manager"].includes(currentUser.role);
        if (!isAdminOrManager && request.userId !== currentUser.userId) {
          throw AppError.Forbidden(
            "Bạn không có quyền xóa yêu cầu của người khác",
            "CANNOT_DELETE_OTHERS_REQUEST",
          );
        }

        await request.destroy({ transaction });

        return { message: "Xóa yêu cầu cấn trừ công nợ thành công" };
      });
    } catch (error) {
      console.error("Error in deleteRequest:", error);
      if (error instanceof AppError) throw error;
      throw AppError.ServerError();
    }
  },

  // approved or reject debt deduction request (for admin/manager)
  updateRequestStatus: async ({
    currentUser,
    requestId,
    newStatus,
    rejectReason,
  }: {
    currentUser: { userId: number; role: string; fullName: string; department?: string };
    requestId: number;
    newStatus: "approved" | "rejected";
    rejectReason?: string;
  }) => {
    try {
      const isAdminOrManager = ["admin", "manager"].includes(currentUser.role);
      if (!isAdminOrManager) {
        throw AppError.Forbidden(
          "Bạn không có quyền duyệt hoặc từ chối yêu cầu này",
          "FORBIDDEN_ACTION",
        );
      }

      if (!["approved", "rejected"].includes(newStatus)) {
        throw AppError.BadRequest("Trạng thái mới không hợp lệ", "INVALID_STATUS");
      }

      const config = REQUEST_CONFIG[RequestType.DEBT_DEDUCTION_REQUEST];
      if (!config) {
        throw AppError.BadRequest("Invalid request type", "INVALID_REQUEST_TYPE");
      }

      const { responseData, notificationPayload, notifySaleManagers } = await runInTransaction(
        async (transaction: Transaction) => {
          const request = await debtDeductionRepository.getDebtDeductionById({
            requestId,
            options: { includeCustomer: true, transaction, lock: transaction.LOCK.UPDATE },
          });
          if (!request) {
            throw AppError.NotFound("Không tìm thấy yêu cầu", "REQUEST_NOT_FOUND");
          }

          if (request.status !== "pending") {
            throw AppError.BadRequest(
              "Yêu cầu này không ở trạng thái chờ duyệt",
              "REQUEST_ALREADY_PROCESSED",
            );
          }

          const isDeposit = request.requestType === "ORDER_DEPOSIT";
          const activeConfig = isDeposit
            ? REQUEST_CONFIG[RequestType.ORDER_DEPOSIT_REQUEST]
            : config;

          // ================= CASE TỪ CHỐI =================
          if (newStatus === "rejected") {
            if (!rejectReason || !rejectReason.trim()) {
              throw AppError.BadRequest("Vui lòng nhập lý do từ chối", "REJECT_REASON_REQUIRED");
            }

            request.status = "rejected";
            request.rejectReason = rejectReason;
            request.approvedBy = currentUser.fullName;
            await request.save({ transaction });

            return {
              notifySaleManagers: null,
              notificationPayload: {
                receiverId: request.userId,
                title: activeConfig.titleRejected,
                type: isDeposit
                  ? RequestType.ORDER_DEPOSIT_REJECTED
                  : RequestType.DEBT_DEDUCTION_REJECTED,
                payload: {
                  requestId: request.requestId,
                  orderId: request.orderId,
                  customerName: request?.Customer?.customerName || "",
                  rejectReason: request.rejectReason,
                  action: RequestAction.RESPONSE,
                },
              },
              responseData: {
                message: `Đã từ chối yêu cầu #${requestId}`,
                data: request,
              },
            };
          }

          // ================= CASE DUYỆT (APPROVED) =================
          if (isDeposit) {
            if (!request.orderId) {
              throw AppError.BadRequest("Phiếu cọc thiếu mã đơn hàng", "MISSING_ORDER_ID");
            }

            const order = await Order.findByPk(request.orderId, {
              attributes: ["orderId", "status"],
              transaction,
            });
            if (!order || order.status === "reject" || order.status === "stop") {
              throw AppError.BadRequest(
                "Đơn hàng không tồn tại hoặc đã bị từ chối/hủy, không thể duyệt phiếu cọc!",
                "ORDER_REJECTED_OR_INVALID",
              );
            }

            request.status = "approved";
            request.approvedBy = currentUser.fullName;
            await request.save({ transaction });

            return {
              notifySaleManagers: {
                orderId: request.orderId,
                customerName: request?.Customer?.customerName || "",
                amountRequested: request.amountRequested,
              },
              notificationPayload: {
                receiverId: request.userId,
                title: activeConfig.titleApproved,
                type: RequestType.ORDER_DEPOSIT_APPROVED,
                payload: {
                  requestId: request.requestId,
                  customerId: request.customerId,
                  orderId: request.orderId,
                  amountRequested: request.amountRequested,
                  action: RequestAction.RESPONSE,
                },
              },
              responseData: {
                message: `Duyệt phiếu cọc đơn hàng #${request.orderId} thành công`,
                requestId,
                orderId: request.orderId,
                amountRequested: request.amountRequested,
              },
            };
          }

          const { allocatedTotal, excessAmount } = await processDebtDeductionApproval({
            request,
            transaction,
          });

          request.status = "approved";
          request.approvedBy = currentUser.fullName;
          await request.save({ transaction });

          return {
            notifySaleManagers: null,
            notificationPayload: {
              receiverId: request.userId,
              title: activeConfig.titleApproved,
              type: RequestType.DEBT_DEDUCTION_APPROVED,
              payload: {
                requestId: request.requestId,
                customerId: request.customerId,
                amountRequested: request.amountRequested,
                allocatedAmount: allocatedTotal,
                excessAmount,
                action: RequestAction.RESPONSE,
              },
            },
            responseData: {
              message: `Duyệt yêu cầu cấn trừ nợ #${requestId} thành công`,
              requestId,
              allocatedTotal,
              excessAmount,
            },
          };
        },
      );

      // Gửi thông báo đến Sale tạo yêu cầu
      if (notificationPayload) {
        sendApprovalNotification({
          receiverId: notificationPayload.receiverId,
          title: notificationPayload.title,
          type: notificationPayload.type,
          payload: notificationPayload.payload,
          sender: currentUser,
        });
      }

      if (notifySaleManagers) {
        notifySaleManagersDepositApproved({
          sender: currentUser,
          ...notifySaleManagers,
        });
      }

      return responseData;
    } catch (error) {
      console.error("Error in updateRequestStatus:", error);
      if (error instanceof AppError) throw error;
      throw AppError.ServerError();
    }
  },

  requestUrgentOtp: async ({ requestId }: { requestId: number }) => {
    try {
      const { responseMessage, telegramMessage } = await runInTransaction(
        async (transaction: Transaction) => {
          const request = await debtDeductionRepository.getDebtDeductionById({
            requestId,
            options: { transaction, includeCustomer: true },
          });

          if (!request) {
            throw AppError.NotFound("Không tìm thấy yêu cầu cấn trừ nợ", "REQUEST_NOT_FOUND");
          }

          if (request.status !== "pending") {
            throw AppError.BadRequest(
              "Chỉ có thể yêu cầu OTP cho phiếu đang chờ duyệt",
              "REQUEST_NOT_PENDING",
            );
          }

          const currentDebt = await debtRepository.getCustomerCurrentDebt(
            request.customerId,
            transaction,
          );
          const roundedCurrentDebt = Math.round(currentDebt);

          // generate OTP code
          const otp = Math.floor(1000 + Math.random() * 9000);

          // save OTP code into Redis with 30 minutes expiration
          const redisKey = `debt_request_otp:${requestId}`;
          await redisCache.set(redisKey, otp, "EX", 1800);

          request.isUrgent = true;
          await request.save({ transaction });

          const customerName = request.Customer?.customerName;
          const amountRequested = request.amountRequested;

          const message = `
            🚨 <b>YÊU CẦU OTP CẤN TRỪ CÔNG NỢ</b>

            👤 <b>Người yêu cầu:</b> ${request.requestedBy}
            🏢 <b>Khách hàng:</b> ${customerName}
            💵 <b>Số tiền cấn trừ:</b> ${amountRequested.toLocaleString()} đ
            📊 <b>Công nợ hiện tại:</b> ${roundedCurrentDebt.toLocaleString()} đ

            ───────────────────────
            🔑 <b>MÃ OTP XÁC NHẬN:</b> <code>${otp}</code>
            <i>(Mã có hiệu lực trong 30 phút. Chạm vào số để copy)</i>
            `.trim();

          return {
            responseMessage: {
              message: "Đã gửi thông báo khẩn cấp và mã OTP về Telegram của Quản lý!",
            },
            telegramMessage: message,
          };
        },
      );

      if (telegramMessage) {
        sendTelegramAlertOtp(telegramMessage).catch((err) => {
          console.error("Lỗi gửi Telegram ngầm:", err);
        });
      }
      return responseMessage;
    } catch (error) {
      console.error("Error in requestUrgentOtp:", error);
      if (error instanceof AppError) throw error;
      throw AppError.ServerError();
    }
  },

  verifyUrgentOtp: async ({
    username,
    requestId,
    otp,
  }: {
    username: string;
    requestId: number;
    otp: number;
  }) => {
    try {
      const redisKey = `debt_request_otp:${requestId}`;
      const savedOtp = await redisCache.get(redisKey);

      if (!savedOtp || Number(savedOtp) !== Number(otp)) {
        throw AppError.BadRequest("Mã OTP không hợp lệ hoặc đã hết hạn", "INVALID_OTP");
      }

      await redisCache.del(redisKey);

      return await runInTransaction(async (transaction: Transaction) => {
        const request = await debtDeductionRepository.getDebtDeductionById({
          requestId,
          options: { transaction, lock: transaction.LOCK.UPDATE },
        });

        if (!request || request.status !== "pending") {
          throw AppError.BadRequest(
            "Yêu cầu không hợp lệ hoặc đã được xử lý",
            "REQUEST_NOT_INVALID",
          );
        }

        if (request.requestType === "ORDER_DEPOSIT") {
          if (!request.orderId) {
            throw AppError.BadRequest("Phiếu cọc thiếu mã đơn hàng", "MISSING_ORDER_ID");
          }

          const order = await Order.findByPk(request.orderId, {
            attributes: ["orderId", "status"],
            transaction,
          });
          if (!order || order.status === "reject" || order.status === "stop") {
            throw AppError.BadRequest(
              "Đơn hàng không tồn tại hoặc đã bị từ chối/hủy, không thể duyệt phiếu cọc!",
              "ORDER_REJECTED_OR_INVALID",
            );
          }

          request.status = "approved";
          request.approvedBy = username;
          await request.save({ transaction });

          return {
            message: `Xác thực OTP thành công. Đã duyệt cọc cho đơn hàng ${request.orderId}!`,
            requestId,
            orderId: request.orderId,
            amountRequested: request.amountRequested,
          };
        }

        const { allocatedTotal, excessAmount } = await processDebtDeductionApproval({
          request,
          transaction,
        });

        request.status = "approved";
        request.approvedBy = username;
        await request.save({ transaction });

        return {
          message: "Xác thực OTP thành công. Đã cấn trừ công nợ cho khách hàng!",
          requestId,
          allocatedTotal,
          excessAmount,
        };
      });
    } catch (error) {
      console.error("Error in verifyUrgentOtpAndApprove:", error);
      if (error instanceof AppError) throw error;
      throw AppError.ServerError();
    }
  },

  cancelDepositRequest: async ({
    currentUser,
    requestId,
    reason,
  }: {
    currentUser: { userId: number; role: string; fullName: string; department?: string };
    requestId: number;
    reason?: string;
  }) => {
    try {
      const dept = (currentUser.department ?? "").toLowerCase();
      const isAdminOrAccountant = currentUser.role === "admin" || dept === "accountant";
      const isManagerSale = currentUser.role === "manager" && dept === "sale";

      return await runInTransaction(async (transaction: Transaction) => {
        const request = await debtDeductionRepository.getDebtDeductionById({
          requestId,
          options: { transaction, lock: transaction.LOCK.UPDATE },
        });
        if (!request) {
          throw AppError.NotFound("Không tìm thấy yêu cầu", "REQUEST_NOT_FOUND");
        }
        if (request.requestType !== "ORDER_DEPOSIT") {
          throw AppError.BadRequest(
            "Chỉ hỗ trợ hủy thủ công đối với phiếu cọc tiền đơn hàng",
            "INVALID_REQUEST_TYPE",
          );
        }
        if (request.status === "rejected" || request.status === "cancelled") {
          throw AppError.BadRequest(
            "Phiếu cọc đã bị từ chối hoặc đã hủy trước đó",
            "INVALID_REQUEST_STATUS",
          );
        }

        if (request.status === "pending") {
          const isOwner = request.userId === currentUser.userId;
          if (!isAdminOrAccountant && !isManagerSale && !isOwner) {
            throw AppError.Forbidden(
              "Bạn không có quyền hủy phiếu cọc này",
              "FORBIDDEN_ACTION",
            );
          }
        } else if (request.status === "approved") {
          if (!isAdminOrAccountant) {
            throw AppError.Forbidden(
              "Phiếu cọc đã được duyệt, chỉ Kế toán hoặc Admin mới có quyền hủy!",
              "FORBIDDEN_ACTION",
            );
          }

          const allocatedCount = await PaymentAllocation.count({
            where: { requestId: request.requestId },
            transaction,
          });
          if (allocatedCount > 0) {
            throw AppError.BadRequest(
              "Khoản cọc này đã được cấn trừ vào phiếu xuất kho, không thể hủy!",
              "DEPOSIT_ALREADY_ALLOCATED",
            );
          }
        }

        request.status = "cancelled";
        if (reason?.trim()) {
          request.rejectReason = reason.trim();
        }
        await request.save({ transaction });

        return {
          message: `Đã hủy phiếu cọc #${requestId} thành công`,
          data: request,
        };
      });
    } catch (error) {
      console.error("Error in cancelDepositRequest:", error);
      if (error instanceof AppError) throw error;
      throw AppError.ServerError();
    }
  },

  exportExcelReportDebt: async ({
    res,
    fromDate,
    toDate,
    username,
  }: {
    res: Response;
    fromDate: string | Date;
    toDate: string | Date;
    username: string;
  }) => {
    try {
      const baseQuery = debtDeductionRepository.buildDebtDeductionOptions({
        isExport: true,
        status: ["approved"],
      });

      if (fromDate && toDate) {
        const startTimestamp = dayjsUtc.tz(fromDate, VN_TZ).startOf("day").toDate();
        const endTimestamp = dayjsUtc.tz(toDate, VN_TZ).endOf("day").toDate();

        console.log(`start: ${fromDate} - end: ${toDate}`);
        console.log(`startTimestamp: ${startTimestamp} - endTimestamp: ${endTimestamp}`);

        baseQuery.where = {
          ...baseQuery.where,
          createdAt: { [Op.between]: [startTimestamp, endTimestamp] },
        };
      }

      await exportExcelStreamResponse(res, {
        baseQuery: baseQuery,
        model: DebtDeductionRequest,
        sheetName: "Lịch sử yêu cầu cấn trừ công nợ",
        fileName: "debt_deduction_report",
        columns: reportDebtDeductionColumns,
        rows: mapReportDebtDeductionRow,
        userName: username,
      });
    } catch (error) {
      console.error("Export Excel error:", error);
      if (error instanceof AppError) throw error;
      throw AppError.ServerError();
    }
  },
};

//helpers
const sendNotificationToManagers = async ({
  sender,
  customerName,
  amountRequested,
  typeConfig,
  titleArg,
  extraPayload,
}: {
  sender: { userId: number; fullName: string; department: string };
  customerName: string;
  amountRequested: number;
  typeConfig: string;
  titleArg?: string;
  extraPayload?: Record<string, any>;
}) => {
  try {
    const managers = await User.findAll({
      where: { role: ["manager"], department: "Accountant" },
      attributes: ["userId", "department"],
    });
    if (managers.length === 0) return;

    const config = REQUEST_CONFIG[typeConfig];
    if (!config) {
      throw AppError.BadRequest("Invalid request type", "INVALID_REQUEST_TYPE");
    }

    const notif = await NotificationModel.create({
      title: config.titleCreate(titleArg),
      type: typeConfig,
      targetType: "user",
      senderId: sender.userId,
      senderName: sender.fullName,
      senderDept: sender.department,
      payload: {
        customerName,
        amountRequested,
        ...extraPayload,
        action: RequestAction.REQUEST,
      },
    });

    await UserNotifications.bulkCreate(
      managers.map((m) => ({
        notificationId: notif.notificationId,
        receiverId: m.userId,
        receiverDept: m.department || null,
      })),
    );

    const io = getIO();
    managers.forEach((m) => {
      io.to(`user-${m.userId}`).emit("new-notification", notif);
    });
  } catch (error) {
    console.error("Error in send Notification To Managers:", error);
    if (error instanceof AppError) throw error;
  }
};

const notifySaleManagersDepositApproved = async ({
  sender,
  orderId,
  customerName,
  amountRequested,
}: {
  sender: { userId: number; fullName: string; department?: string };
  orderId: string;
  customerName: string;
  amountRequested: number;
}) => {
  try {
    const saleManagers = await User.findAll({
      where: { role: "manager", department: "Sale" },
      attributes: ["userId", "department"],
    });
    if (saleManagers.length === 0) return;

    const notif = await NotificationModel.create({
      title: `Đơn hàng ${orderId} đã được Kế toán xác nhận cọc ${amountRequested.toLocaleString()}đ`,
      type: RequestType.ORDER_DEPOSIT_APPROVED,
      targetType: "user",
      senderId: sender.userId,
      senderName: sender.fullName,
      senderDept: sender.department || "Accountant",
      payload: {
        orderId,
        customerName,
        amountRequested,
        action: RequestAction.RESPONSE,
      },
    });

    await UserNotifications.bulkCreate(
      saleManagers.map((m) => ({
        notificationId: notif.notificationId,
        receiverId: m.userId,
        receiverDept: m.department || null,
      })),
    );

    const io = getIO();
    saleManagers.forEach((m) => {
      io.to(`user-${m.userId}`).emit("new-notification", notif);
    });
  } catch (error) {
    console.error("Error notifying sale managers for deposit approval:", error);
  }
};

const sendApprovalNotification = async ({
  receiverId,
  sender,
  title,
  type,
  payload,
}: {
  receiverId: number;
  sender: { userId: number; fullName: string; department?: string };
  title: string;
  type: string;
  payload: Record<string, any>;
}) => {
  try {
    const notif = await NotificationModel.create({
      title,
      type,
      targetType: "user",
      senderId: sender.userId,
      senderName: sender.fullName,
      senderDept: sender.department || "Manager",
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
    console.error("Không thể gửi thông báo duyệt/từ chối:", error);
  }
};

const processDebtDeductionApproval = async ({
  request,
  transaction,
}: {
  request: DebtDeductionRequest;
  transaction: Transaction;
}) => {
  const customerOutbounds = await debtRepository.findOutboundUnpaid({
    customerId: request.customerId,
    transaction,
    lock: transaction.LOCK.UPDATE,
    includeCustomer: false,
  });

  if (customerOutbounds.length === 0) {
    throw AppError.BadRequest("Khách hàng không còn PXK nào cần thanh toán", "NO_OUTBOUND_TO_PAY");
  }

  const updatedOutboundMap = new Map();
  const allocationsToCreate: any[] = [];

  // Tái sử dụng engine cấn trừ FIFO
  const excessAmount = coreCustomerPayment({
    amount: request.amountRequested,
    paymentMethod: request.paymentMethod as any,
    customerOutbounds,
    updatedOutboundMap,
    allocationsToCreate,
  });

  // Gán requestId để lưu vết lịch sử
  allocationsToCreate.forEach((alloc) => {
    alloc.requestId = request.requestId;
  });

  // Bulk update trạng thái các Phiếu xuất kho
  if (updatedOutboundMap.size > 0) {
    const bulkUpdateData = Array.from(updatedOutboundMap.values()).map(
      ({ outbound, paidAmount, remainingAmount }) => ({
        ...outbound,
        paidAmount,
        remainingAmount,
        status: remainingAmount === 0 ? "paid" : "partial",
      }),
    );
    await debtRepository.bulkUpdateOutboundStatus(bulkUpdateData, transaction);
  }

  // Bulk create chi tiết phân bổ tiền
  if (allocationsToCreate.length > 0) {
    await debtRepository.bulkCreatePaymentAllocation(allocationsToCreate, transaction);
  }

  const allocatedTotal = request.amountRequested - excessAmount;
  return { allocatedTotal, excessAmount };
};
