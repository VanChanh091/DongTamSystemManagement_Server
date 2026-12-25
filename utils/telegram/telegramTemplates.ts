const escapeHtml = (value: string): string =>
  value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");

const formatVnd = (amount: number): string =>
  `${amount.toLocaleString("vi-VN")} đ`;

const buildOrderInfoBlock = (
  orderId: string,
  requesterName: string,
  customerName: string,
  extraLine?: string,
): string => {
  const lines = [
    `📦 <b>Mã đơn:</b> <code>${escapeHtml(orderId)}</code>`,
    `👤 <b>Người xin:</b> ${escapeHtml(requesterName)}`,
    `🏢 <b>Khách hàng:</b> ${escapeHtml(customerName)}`,
  ];

  if (extraLine) {
    lines.push(extraLine);
  }

  return `<blockquote>${lines.join("\n")}</blockquote>`;
};

const buildOtpFooter = (otp: number): string =>
  [
    `🔑 <b>MÃ OTP:</b> <code>${otp}</code>`,
    `<i>(Hiệu lực 30 phút — chạm vào mã để copy)</i>`,
  ].join("\n");

/**
 * Template tin nhắn Telegram yêu cầu OTP duyệt đơn hàng có đơn giá 0đ
 */
export const orderZeroPriceOtpTemplate = ({
  orderId,
  requesterName,
  customerName,
  otp,
}: {
  orderId: string;
  requesterName: string;
  customerName: string;
  otp: number;
}): string => {
  return [
    `🚨 <b>DUYỆT ĐƠN HÀNG GIÁ 0Đ</b>`,
    ``,
    buildOrderInfoBlock(orderId, requesterName, customerName),
    `<blockquote>⚠️ Đơn hàng có đơn giá <b>0đ</b> cần được xác nhận đặc biệt.</blockquote>`,
    ``,
    buildOtpFooter(otp),
  ].join("\n");
};

/**
 * Template tin nhắn Telegram yêu cầu OTP duyệt đơn hàng vượt hạn mức công nợ
 */
export const orderOverDebtLimitOtpTemplate = ({
  orderId,
  requesterName,
  customerName,
  orderPrice,
  currentDebt,
  debtLimit,
  debtToCheck,
  exceededPercent,
  otp,
}: {
  orderId: string;
  requesterName: string;
  customerName: string;
  orderPrice: number;
  currentDebt: number;
  debtLimit: number;
  debtToCheck: number;
  exceededPercent: number;
  otp: number;
}): string => {
  const debtDetails = [
    `💰 <b>Giá trị đơn:</b> ${formatVnd(orderPrice)}`,
    `📊 <b>Nợ hiện tại:</b> ${formatVnd(currentDebt)}`,
    `🎯 <b>Hạn mức:</b> ${formatVnd(debtLimit)}`,
    `⚠️ <b>Sau duyệt:</b> <b>${formatVnd(debtToCheck)}</b> (Vượt ${exceededPercent}%)`,
  ].join("\n");

  return [
    `🚨 <b>DUYỆT ĐƠN VƯỢT HẠN MỨC</b>`,
    ``,
    buildOrderInfoBlock(orderId, requesterName, customerName),
    `<blockquote>${debtDetails}</blockquote>`,
    ``,
    buildOtpFooter(otp),
  ].join("\n");
};

/**
 * Template tin nhắn Telegram yêu cầu OTP duyệt đơn hàng kèm lý do chi tiết
 */
export const orderApprovalReasonOtpTemplate = ({
  orderId,
  requesterName,
  customerName,
  reasonSummary,
  orderPrice,
  currentDebt,
  pendingOutboundDebt = 0,
  debtLimit,
  paymentTermDays,
  approvedDeposit,
  appliedDeposit = 0,
  requiredDeposit = 0,
  minDepositRate = 0.3,
  hasCredit,
  otp,
}: {
  orderId: string;
  requesterName: string;
  customerName: string;
  reasonSummary: string;
  orderPrice: number;
  currentDebt: number;
  pendingOutboundDebt?: number;
  debtLimit: number;
  paymentTermDays: number;
  approvedDeposit: number;
  appliedDeposit?: number;
  requiredDeposit?: number;
  minDepositRate?: number;
  hasCredit: boolean;
  otp: number;
}): string => {
  const customerExtra = hasCredit
    ? undefined
    : `🆕 <b>Phân loại:</b> Khách mới (chưa cấu hình công nợ)`;

  const depositPercent = Math.round(minDepositRate * 100);
  const reasonDetails = hasCredit
    ? [
        `💰 <b>Đơn (VAT):</b> ${formatVnd(orderPrice)}`,
        ...(approvedDeposit > 0
          ? [
              appliedDeposit > 0
                ? `💵 <b>Cọc áp dụng:</b> ${formatVnd(appliedDeposit)} (tổng cọc nhóm: ${formatVnd(approvedDeposit)})`
                : `💵 <b>Cọc đã duyệt:</b> ${formatVnd(approvedDeposit)} / tối thiểu ${formatVnd(requiredDeposit)} (${depositPercent}%)`,
            ]
          : []),
        `📊 <b>Nợ hiện tại:</b> ${formatVnd(currentDebt)}`,
        ...(pendingOutboundDebt > 0
          ? [`📦 <b>Đã duyệt chưa xuất:</b> ${formatVnd(pendingOutboundDebt)}`]
          : []),
        `🎯 <b>Hạn mức:</b> ${formatVnd(debtLimit)} (${paymentTermDays} ngày)`,
        `⚠️ <b>Lý do:</b> ${escapeHtml(reasonSummary)}`,
      ].join("\n")
    : [
        `💰 <b>Đơn (VAT):</b> ${formatVnd(orderPrice)}`,
        `💵 <b>Cọc đã duyệt:</b> ${formatVnd(approvedDeposit)} / ${formatVnd(requiredDeposit)} (${depositPercent}%)`,
        `⚠️ <b>Lý do:</b> ${escapeHtml(reasonSummary)}`,
      ].join("\n");

  return [
    `🚨 <b>DUYỆT ĐƠN ĐẶC CÁCH</b>`,
    ``,
    buildOrderInfoBlock(orderId, requesterName, customerName, customerExtra),
    `<blockquote>${reasonDetails}</blockquote>`,
    ``,
    buildOtpFooter(otp),
  ].join("\n");
};
