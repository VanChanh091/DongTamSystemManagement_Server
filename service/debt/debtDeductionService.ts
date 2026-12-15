import { Op, Transaction } from "sequelize";
import { Order } from "../../models/order/order";
import { AppError } from "../../utils/appError";
import { Customer } from "../../models/customer/customer";
import { debtRepository } from "../../repository/debt/debtRepository";
import redisCache, { execRedisOtp, safeRedis } from "../../assets/configs/connect/redis.connect";
import { runInTransaction } from "../../utils/helper/transactionHelper";
import { CrudHelper } from "../../repository/helper/crud.helper.repository";
import { sendTelegramAlertOtp } from "../../utils/telegram/telegramSendAlert";
import { DebtDeductionRequest, DebtRequestType } from "../../models/debt/debtDeductionRequest";
import { PaymentAllocation } from "../../models/warehouse/payment/paymentAllocation";
import { debtDeductionRepository } from "../../repository/debt/debtDeductionRepository";
import { REQUEST_CONFIG, RequestAction, RequestType } from "../notification/requestType";
import { exportExcelStreamResponse } from "../../utils/helper/export/excelExporter";
import {
  mapReportDebtDeductionRow,
  reportDebtDeductionColumns,
} from "../../utils/mapping/report/reportDebtRowAndColumn";
import { Response } from "express";
import { dayjsUtc, VN_TZ } from "../../assets/configs/dayjs/dayjs.config";
import { round2 } from "../../utils/helper/core_debt_helper";
import { CacheKey } from "../../utils/helper/cache/cacheKey";
import { extractOrderGroupPrefix } from "../../utils/helper/modelHelper/order/orderHelpers";
import { getMinDepositRate } from "../../utils/helper/paymentConfigValidator";
import { customerSurplusRepo } from "../../repository/debt/customerSurplusRepository";
import { CustomerSurplus } from "../../models/customer/customerSurplus";
import { releaseOrderDepositSurplusForGroups } from "../../utils/helper/modelHelper/surplusHelper";
import {
  processDebtDeductionApproval,
  sendApprovalNotification,
  sendNotificationToManagers,
  validateOrderGroupActiveForDeposit,
} from "../../utils/helper/modelHelper/debtDeductionHelper";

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
    orderGroupCode,
  }: {
    page: number;
    pageSize: number;
    status: string[];
    currentUser: any;
    targetUserId?: number;
    customerId?: string;
    requestType?: string;
    orderGroupCode?: string;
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
        orderGroupCode,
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

      // Batch lookup: công nợ hiện tại + tổng đơn theo orderGroupCode
      const customerIds = [...new Set(rows.map((r) => r.customerId))];
      const depositGroupCodes = [
        ...new Set(
          rows
            .filter((r) => r.requestType === "ORDER_DEPOSIT" && r.orderGroupCode)
            .map((r) => r.orderGroupCode as string),
        ),
      ];

      const [unpaidOutbounds, groupTotalsMap, surplusMap] = await Promise.all([
        customerIds.length > 0
          ? debtRepository.findOutboundUnpaid({
              customerId: customerIds,
              includeCustomer: false,
            })
          : Promise.resolve([]),
        depositGroupCodes.length > 0
          ? debtRepository.getGroupTotalsByOrderGroups(depositGroupCodes)
          : Promise.resolve(new Map<string, { totalPriceVAT: number; itemCount: number }>()),
        customerIds.length > 0
          ? customerSurplusRepo.getSurplusBalancesByCustomers({ customerIds })
          : Promise.resolve(new Map<string, number>()),
      ]);

      const debtMap = new Map<string, number>();
      unpaidOutbounds.forEach((ob: any) => {
        const current = debtMap.get(ob.customerId) || 0;
        debtMap.set(ob.customerId, current + (Number(ob.remainingAmount) || 0));
      });

      const minDepositRate = getMinDepositRate();
      const dataWithDebt = rows.map((item) => {
        const plainItem = item.get ? item.get({ plain: true }) : item;
        const groupInfo = item.orderGroupCode ? groupTotalsMap.get(item.orderGroupCode) : undefined;
        return {
          ...plainItem,
          currentDebt: Math.round(debtMap.get(item.customerId) || 0),
          surplusBalance: Math.round(surplusMap.get(item.customerId) || 0),
          groupTotalPriceVAT: groupInfo?.totalPriceVAT ?? null,
          itemCount: groupInfo?.itemCount ?? null,
          minDepositRate,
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
      throw AppError.ServerError(error);
    }
  },

  createRequest: async ({
    currentUser,
    customerId,
    amountRequested,
    paymentMethod,
    requestType = "DEBT_DEDUCTION",
    orderGroupCode,
    note,
  }: {
    currentUser: { userId: number; fullName: string; department: string };
    customerId: string;
    amountRequested: number;
    paymentMethod: string;
    requestType?: DebtRequestType;
    orderGroupCode?: string;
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

      const normalizedGroupCode =
        requestType === "ORDER_DEPOSIT" ? extractOrderGroupPrefix(orderGroupCode || "") : "";

      if (requestType === "ORDER_DEPOSIT" && !normalizedGroupCode) {
        throw AppError.BadRequest(
          "Phiếu cọc tiền bắt buộc phải gắn mã đơn hàng tổng",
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
          const rawGroupOrders = await Order.findAll({
            where: { orderId: { [Op.like]: `${normalizedGroupCode}%` } },
            attributes: ["orderId", "customerId", "status"],
            raw: true,
            transaction,
          });
          const matchedOrders = rawGroupOrders.filter(
            (o) => extractOrderGroupPrefix(o.orderId) === normalizedGroupCode,
          );

          if (matchedOrders.length === 0) {
            throw AppError.NotFound("Không tìm thấy đơn hàng", "ORDER_NOT_FOUND");
          }
          if (matchedOrders.some((o) => o.customerId !== customerId)) {
            throw AppError.BadRequest(
              "Đơn hàng không thuộc khách hàng được chọn",
              "ORDER_CUSTOMER_MISMATCH",
            );
          }
          if (!matchedOrders.some((o) => o.status === "pending")) {
            throw AppError.BadRequest(
              "Chỉ có thể tạo phiếu cọc cho đơn hàng đang có mã chờ duyệt",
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
            orderGroupCode: requestType === "ORDER_DEPOSIT" ? normalizedGroupCode : null,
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
        titleArg: requestType === "ORDER_DEPOSIT" ? normalizedGroupCode : undefined,
        extraPayload:
          requestType === "ORDER_DEPOSIT" ? { orderId: normalizedGroupCode } : undefined,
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
      throw AppError.ServerError(error);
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
      throw AppError.ServerError(error);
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
      throw AppError.ServerError(error);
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

      const { responseData, notificationPayload } = await runInTransaction(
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
              notificationPayload: {
                receiverId: request.userId,
                title: activeConfig.titleRejected,
                type: isDeposit
                  ? RequestType.ORDER_DEPOSIT_REJECTED
                  : RequestType.DEBT_DEDUCTION_REJECTED,
                payload: {
                  requestId: request.requestId,
                  orderId: request.orderGroupCode,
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
            const groupCode = await validateOrderGroupActiveForDeposit(
              request.orderGroupCode,
              transaction,
            );

            request.status = "approved";
            request.approvedBy = currentUser.fullName;
            await request.save({ transaction });

            return {
              notificationPayload: {
                receiverId: request.userId,
                title: activeConfig.titleApproved,
                type: RequestType.ORDER_DEPOSIT_APPROVED,
                payload: {
                  requestId: request.requestId,
                  customerId: request.customerId,
                  orderId: groupCode,
                  amountRequested: request.amountRequested,
                  action: RequestAction.RESPONSE,
                },
              },
              responseData: {
                message: `Duyệt phiếu cọc đơn hàng #${groupCode} thành công`,
                requestId,
                orderGroupCode: groupCode,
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

      return responseData;
    } catch (error) {
      console.error("Error in updateRequestStatus:", error);
      if (error instanceof AppError) throw error;
      throw AppError.ServerError(error);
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
          await execRedisOtp(() => redisCache.set(redisKey, otp, "EX", 1800));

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
      throw AppError.ServerError(error);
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
      const savedOtp = await execRedisOtp(() => redisCache.get(redisKey));

      if (!savedOtp || Number(savedOtp) !== Number(otp)) {
        throw AppError.BadRequest("Mã OTP không hợp lệ hoặc đã hết hạn", "INVALID_OTP");
      }

      const txResult = await runInTransaction(async (transaction: Transaction) => {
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
          const groupCode = await validateOrderGroupActiveForDeposit(
            request.orderGroupCode,
            transaction,
          );

          request.status = "approved";
          request.approvedBy = username;
          await request.save({ transaction });

          return {
            message: `Xác thực OTP thành công. Đã duyệt cọc cho đơn hàng ${groupCode}!`,
            requestId,
            orderGroupCode: groupCode,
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

      await safeRedis.del(redisKey);
      return txResult;
    } catch (error) {
      console.error("Error in verifyUrgentOtpAndApprove:", error);
      if (error instanceof AppError) throw error;
      throw AppError.ServerError(error);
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
            throw AppError.Forbidden("Bạn không có quyền hủy phiếu cọc này", "FORBIDDEN_ACTION");
          }
        } else if (request.status === "approved") {
          if (!isAdminOrAccountant) {
            throw AppError.Forbidden(
              "Phiếu cọc đã được duyệt, chỉ Kế toán hoặc Admin mới có quyền hủy!",
              "FORBIDDEN_ACTION",
            );
          }

          const [allocatedCount, releasedSurplusCount] = await Promise.all([
            PaymentAllocation.count({
              where: { requestId: request.requestId },
              transaction,
            }),
            CustomerSurplus.count({
              where: { requestId: request.requestId, sourceType: "ORDER_DEPOSIT" },
              transaction,
            }),
          ]);
          if (allocatedCount > 0 || releasedSurplusCount > 0) {
            throw AppError.BadRequest(
              "Khoản cọc này đã được cấn trừ hoặc chuyển thành tiền dư khách hàng, không thể hủy!",
              "DEPOSIT_ALREADY_ALLOCATED",
            );
          }
        }

        request.status = "cancelled";

        if (reason?.trim()) request.rejectReason = reason.trim();
        await request.save({ transaction });

        return {
          message: `Đã hủy phiếu cọc #${requestId} thành công`,
          data: request,
        };
      });
    } catch (error) {
      console.error("Error in cancelDepositRequest:", error);
      if (error instanceof AppError) throw error;
      throw AppError.ServerError(error);
    }
  },

  releaseDepositSurplus: async ({
    currentUser,
    requestId,
  }: {
    currentUser: { userId: number; role: string; fullName: string; department?: string };
    requestId: number;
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
            "Chỉ hỗ trợ giải phóng cọc dư cho phiếu cọc tiền đơn hàng",
            "INVALID_REQUEST_TYPE",
          );
        }
        if (request.status !== "approved") {
          throw AppError.BadRequest(
            "Chỉ có thể giải phóng cọc dư từ phiếu đã được duyệt",
            "INVALID_REQUEST_STATUS",
          );
        }

        const isOwner = request.userId === currentUser.userId;
        if (!isAdminOrAccountant && !isManagerSale && !isOwner) {
          throw AppError.Forbidden(
            "Bạn không có quyền giải phóng cọc dư cho phiếu này",
            "FORBIDDEN_ACTION",
          );
        }

        if (!request.orderGroupCode) {
          throw AppError.BadRequest("Phiếu cọc thiếu mã đơn hàng tổng", "MISSING_ORDER_ID");
        }

        const releasedSurpluses = await releaseOrderDepositSurplusForGroups({
          requestIds: [request.requestId],
          force: true,
          transaction,
        });

        if (releasedSurpluses.length === 0) {
          throw AppError.BadRequest(
            "Khoản cọc này đã được sử dụng hết hoặc đã được giải phóng trước đó",
            "NO_SURPLUS_TO_RELEASE",
          );
        }

        const releasedAmount = releasedSurpluses.reduce(
          (sum, item) => round2(sum + Number(item.initialAmount || 0)),
          0,
        );

        return {
          message: `Đã giải phóng ${releasedAmount.toLocaleString()}đ tiền cọc dư của phiếu #${requestId} sang số dư khách hàng`,
          requestId,
          releasedAmount,
          data: releasedSurpluses[0],
        };
      });
    } catch (error) {
      console.error("Error in releaseDepositSurplus:", error);
      if (error instanceof AppError) throw error;
      throw AppError.ServerError(error);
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

        // console.log(`start: ${fromDate} - end: ${toDate}`);
        // console.log(`startTimestamp: ${startTimestamp} - endTimestamp: ${endTimestamp}`);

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
      throw AppError.ServerError(error);
    }
  },
};
