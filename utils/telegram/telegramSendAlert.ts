import dotenv from "dotenv";
dotenv.config();

import axios from "axios";
import { Request } from "express";

const CHAT_ID = process.env.CHAT_ID;
const TELEGRAM_TOKEN = process.env.TELEGRAM_TOKEN;
const TELEGRAM_OTP_TOKEN = process.env.TELEGRAM_OTP_TOKEN;
const TELEGRAM_GROUP_CHAT_ID = process.env.TELEGRAM_GROUP_CHAT_ID;

const devEnvironment = process.env.NODE_ENV !== "production";

const SENSITIVE_KEYS = new Set([
  "password",
  "oldpassword",
  "newpassword",
  "confirmpassword",
  "token",
  "accesstoken",
  "refreshtoken",
  "otp",
  "secret",
  "authorization",
]);

const MAX_TELEGRAM_LENGTH = 3900;
const TELEGRAM_TIMEOUT_MS = 5000;
const TELEGRAM_RETRY_DELAY_MS = 400;
const TRANSIENT_NETWORK_CODES = new Set([
  "ENOTFOUND",
  "EAI_AGAIN",
  "ECONNRESET",
  "ECONNABORTED",
  "ETIMEDOUT",
  "ECONNREFUSED",
]);

const parseTopicId = (value: string | undefined): number | undefined => {
  if (!value) return undefined;
  const parsed = Number(value);
  // Telegram Bot API không chấp nhận message_thread_id = 1 (topic General); bỏ trống để gửi vào General
  if (!Number.isInteger(parsed) || parsed <= 1) return undefined;
  return parsed;
};

const TELEGRAM_OTP_ORDER_TOPIC_ID = parseTopicId(process.env.TELEGRAM_OTP_ORDER_TOPIC_ID);
const TELEGRAM_OTP_DEBT_TOPIC_ID = parseTopicId(process.env.TELEGRAM_OTP_DEBT_TOPIC_ID);

export type OtpTelegramTopic = "order_approval" | "debt_deduction";

const resolveOtpTopicId = (topic?: OtpTelegramTopic): number | undefined => {
  if (topic === "order_approval") return TELEGRAM_OTP_ORDER_TOPIC_ID;
  if (topic === "debt_deduction") return TELEGRAM_OTP_DEBT_TOPIC_ID;
  return undefined;
};

const escapeHtml = (value: unknown): string =>
  String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");

const truncate = (text: string, maxLen: number): string => {
  if (text.length <= maxLen) return text;
  return `${text.slice(0, maxLen)}\n... (truncated ${text.length - maxLen} chars)`;
};

const sanitizeData = (data: unknown, depth = 0): unknown => {
  if (data === null || data === undefined) return data;
  if (depth > 4) return "[Max Depth]";

  if (Array.isArray(data)) {
    const sliced = data.slice(0, 10).map((item) => sanitizeData(item, depth + 1));
    if (data.length > 10) sliced.push(`... (+${data.length - 10} items)`);
    return sliced;
  }

  if (typeof data === "object") {
    const result: Record<string, unknown> = {};
    const entries = Object.entries(data as Record<string, unknown>).slice(0, 25);
    for (const [key, val] of entries) {
      if (SENSITIVE_KEYS.has(key.toLowerCase())) {
        result[key] = "***";
      } else {
        result[key] = sanitizeData(val, depth + 1);
      }
    }
    return result;
  }

  if (typeof data === "string" && data.length > 300) {
    return `${data.slice(0, 300)}... (${data.length} chars)`;
  }

  return data;
};

const formatJsonBlock = (label: string, value: unknown, maxLen = 700): string | null => {
  if (!value || (typeof value === "object" && Object.keys(value).length === 0)) {
    return null;
  }
  try {
    const json = JSON.stringify(sanitizeData(value), null, 2);
    return `<b>${label}:</b>\n<pre><code>${escapeHtml(truncate(json, maxLen))}</code></pre>`;
  } catch {
    return `<b>${label}:</b> <code>[Unserializable]</code>`;
  }
};

export const cleanStackTrace = (
  stack: string | undefined,
  maxLines = 12,
  fallbackHeader?: string,
) => {
  if (!stack) return "No stack trace available";

  const escapedCwd = process.cwd().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const cwdRegex = new RegExp(escapedCwd, "gi");

  const rawLines = stack.split("\n").map((line) => line.replace(cwdRegex, "."));
  const firstIsFrame = rawLines[0]?.trim().startsWith("at ");
  const rawHeader = firstIsFrame ? undefined : rawLines[0];
  const rawFrames = firstIsFrame ? rawLines : rawLines.slice(1);

  const header =
    fallbackHeader && (!rawHeader || rawHeader.trim() === "Error") ? fallbackHeader : rawHeader;

  const appFrames = rawFrames.filter(
    (line) =>
      !line.includes("node_modules") &&
      !line.includes("node:internal") &&
      !line.includes("internal/modules"),
  );

  const framesToShow = appFrames.length > 0 ? appFrames : rawFrames;
  const resultLines = header ? [header, ...framesToShow] : framesToShow;

  return resultLines.slice(0, maxLines).join("\n");
};

const extractErrorDetails = (err: any) => {
  const root =
    err?.cause instanceof Error || (err?.cause && typeof err.cause === "object") ? err.cause : err;

  const name = root?.name || err?.name || "Error";
  const message = root?.message || err?.message || String(err);
  const code = err?.errorCode || root?.code || root?.original?.code || root?.parent?.code;
  const stack = root?.stack || err?.stack;

  // Sequelize / MySQL details
  const sqlMessage = root?.original?.sqlMessage || root?.parent?.sqlMessage;
  const sql = root?.original?.sql || root?.parent?.sql || root?.sql;
  const validationErrors = Array.isArray(root?.errors)
    ? root.errors.map((e: any) => `${e.path}: ${e.message}`).slice(0, 5)
    : undefined;

  // Axios external API details
  const axiosStatus = root?.response?.status;
  const axiosUrl = root?.config?.url;

  return {
    name,
    message,
    code,
    stack,
    sqlMessage,
    sql,
    validationErrors,
    axiosStatus,
    axiosUrl,
  };
};

const formatAlertStack = (
  details: { name: string; message: string; stack?: string },
  maxLines: number,
) => {
  const shortMsg =
    details.message.length > 180 ? `${details.message.slice(0, 180)}...` : details.message;
  return cleanStackTrace(details.stack, maxLines, `${details.name}: ${shortMsg}`);
};

export const buildServerErrorAlertMessage = (err: any, req: Request): string => {
  const envLabel = devEnvironment ? "DEV" : "PROD";
  const timeStr = new Date().toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" });
  const user = req.user as Partial<Request["user"]> | undefined;

  const userLine = user?.email
    ? `👤 <b>User:</b> <code>${escapeHtml(user.email)}</code>`
    : `👤 <b>User:</b> Anonymous`;

  const details = extractErrorDetails(err);

  const errorBlock = [
    `📝 <b>Message:</b> <code>${escapeHtml(truncate(details.message, 500))}</code>${details.code ? ` (<code>${escapeHtml(details.code)}</code>)` : ""}`,
  ];

  if (details.sqlMessage) {
    errorBlock.push(
      `🗄️ <b>SQL Error:</b> <code>${escapeHtml(truncate(details.sqlMessage, 400))}</code>`,
    );
  }
  if (details.sql) {
    errorBlock.push(`🧾 <b>SQL:</b> <code>${escapeHtml(truncate(details.sql, 300))}</code>`);
  }
  if (details.validationErrors?.length) {
    errorBlock.push(
      `⚠️ <b>Validation:</b>\n<code>${escapeHtml(details.validationErrors.join("\n"))}</code>`,
    );
  }
  if (details.axiosStatus || details.axiosUrl) {
    errorBlock.push(
      `🔗 <b>External API:</b> <code>${escapeHtml(details.axiosStatus ?? "ERR")}</code> ${escapeHtml(details.axiosUrl ?? "")}`,
    );
  }

  const requestParts = [
    formatJsonBlock("Params", req.params, 300),
    formatJsonBlock("Query", req.query, 400),
    formatJsonBlock("Body", req.body, 700),
  ].filter(Boolean) as string[];

  const cleanedStack = formatAlertStack(details, 12);

  const sections = [
    `🚨 <b>SERVER ERROR (500)</b> [<code>${envLabel}</code>]`,
    `🕒 <b>Time:</b> <code>${escapeHtml(timeStr)}</code>`,
    userLine,
    `📍 <b>Route:</b> <code>${escapeHtml(req.method)} ${escapeHtml(req.originalUrl)}</code>`,
    ``,
    `<blockquote>${errorBlock.join("\n")}</blockquote>`,
    ...requestParts,
    `🔍 <b>Stack Trace:</b>\n<pre><code>${escapeHtml(truncate(cleanedStack, 1400))}</code></pre>`,
  ];

  return truncate(sections.join("\n"), MAX_TELEGRAM_LENGTH);
};

export const buildProcessCrashAlertMessage = (source: string, error: unknown): string => {
  const envLabel = devEnvironment ? "DEV" : "PROD";
  const timeStr = new Date().toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" });
  const details = extractErrorDetails(error);
  const cleanedStack = formatAlertStack(details, 15);

  const sections = [
    `💀 <b>PROCESS CRASH (${escapeHtml(source)})</b> [<code>${envLabel}</code>]`,
    `🕒 <b>Time:</b> <code>${escapeHtml(timeStr)}</code>`,
    `📝 <b>Message:</b> <code>${escapeHtml(truncate(details.message, 500))}</code>${details.code ? ` (<code>${escapeHtml(details.code)}</code>)` : ""}`,
    details.sqlMessage
      ? `🗄️ <b>SQL Error:</b> <code>${escapeHtml(truncate(details.sqlMessage, 400))}</code>`
      : null,
    `🔍 <b>Stack Trace:</b>\n<pre><code>${escapeHtml(truncate(cleanedStack, 1800))}</code></pre>`,
  ].filter(Boolean);

  return truncate(sections.join("\n"), MAX_TELEGRAM_LENGTH);
};

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const formatTelegramError = (error: unknown) => {
  if (axios.isAxiosError(error)) {
    const data = error.response?.data as { description?: string; error_code?: number } | undefined;
    return {
      message: error.message,
      code: error.code,
      status: error.response?.status,
      telegramDescription: data?.description,
    };
  }
  if (error instanceof Error) {
    return { message: error.message, name: error.name };
  }
  return { message: String(error) };
};

const isTransientTelegramError = (error: unknown): boolean => {
  if (!axios.isAxiosError(error)) return false;
  if (error.code && TRANSIENT_NETWORK_CODES.has(error.code)) return true;
  const status = error.response?.status;
  return status === 429 || (status !== undefined && status >= 500);
};

const postTelegramWithRetry = async (
  url: string,
  payload: Record<string, unknown>,
  maxAttempts = 2,
) => {
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      await axios.post(url, payload, { timeout: TELEGRAM_TIMEOUT_MS });
      return;
    } catch (error) {
      if (attempt < maxAttempts && isTransientTelegramError(error)) {
        await delay(TELEGRAM_RETRY_DELAY_MS);
        continue;
      }
      throw error;
    }
  }
};

const sendTelegramMessage = async ({
  token,
  chatId,
  message,
  label,
  messageThreadId,
}: {
  token: string;
  chatId: string;
  message: string;
  label: string;
  messageThreadId?: number;
}) => {
  const url = `https://api.telegram.org/bot${token}/sendMessage`;
  const threadPayload = messageThreadId ? { message_thread_id: messageThreadId } : {};

  try {
    await postTelegramWithRetry(url, {
      chat_id: chatId,
      text: message,
      parse_mode: "HTML",
      ...threadPayload,
    });
  } catch (error) {
    const shouldFallbackPlainText = axios.isAxiosError(error) && error.response?.status === 400;

    if (!shouldFallbackPlainText) {
      console.error(`Lỗi khi gửi tin nhắn Telegram (${label}):`, formatTelegramError(error));
      return;
    }

    console.warn(
      `Lỗi format HTML khi gửi Telegram (${label}), thử gửi plain text:`,
      formatTelegramError(error),
    );

    try {
      await postTelegramWithRetry(url, {
        chat_id: chatId,
        text: message.replace(/<[^>]+>/g, "").slice(0, MAX_TELEGRAM_LENGTH),
        ...threadPayload,
      });
    } catch (fallbackError) {
      console.error(
        `Lỗi khi gửi tin nhắn Telegram fallback (${label}):`,
        formatTelegramError(fallbackError),
      );
    }
  }
};

export const sendTelegramAlertError = async (message: string) => {
  if (!TELEGRAM_TOKEN || !CHAT_ID) {
    console.error("Missing TELEGRAM_TOKEN or CHAT_ID in .env");
    return;
  }

  await sendTelegramMessage({
    token: TELEGRAM_TOKEN,
    chatId: CHAT_ID,
    message,
    label: "error",
  });
};

export const sendTelegramAlertOtp = async (message: string, topic?: OtpTelegramTopic) => {
  const chatId = devEnvironment ? CHAT_ID : TELEGRAM_GROUP_CHAT_ID;
  const messageThreadId = devEnvironment ? undefined : resolveOtpTopicId(topic);

  if (!TELEGRAM_OTP_TOKEN || !chatId) {
    console.error("Missing TELEGRAM_OTP_TOKEN or target chatId in .env");
    return;
  }

  await sendTelegramMessage({
    token: TELEGRAM_OTP_TOKEN,
    chatId,
    message,
    label: "otp",
    messageThreadId,
  });
};
