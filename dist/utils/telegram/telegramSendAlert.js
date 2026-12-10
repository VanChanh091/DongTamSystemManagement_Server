"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.sendTelegramAlertOtp = exports.sendTelegramAlertError = exports.buildProcessCrashAlertMessage = exports.buildServerErrorAlertMessage = exports.cleanStackTrace = void 0;
const dotenv_1 = __importDefault(require("dotenv"));
dotenv_1.default.config();
const axios_1 = __importDefault(require("axios"));
const appError_1 = require("../appError");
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
const escapeHtml = (value) => String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
const truncate = (text, maxLen) => {
    if (text.length <= maxLen)
        return text;
    return `${text.slice(0, maxLen)}\n... (truncated ${text.length - maxLen} chars)`;
};
const sanitizeData = (data, depth = 0) => {
    if (data === null || data === undefined)
        return data;
    if (depth > 4)
        return "[Max Depth]";
    if (Array.isArray(data)) {
        const sliced = data.slice(0, 10).map((item) => sanitizeData(item, depth + 1));
        if (data.length > 10)
            sliced.push(`... (+${data.length - 10} items)`);
        return sliced;
    }
    if (typeof data === "object") {
        const result = {};
        const entries = Object.entries(data).slice(0, 25);
        for (const [key, val] of entries) {
            if (SENSITIVE_KEYS.has(key.toLowerCase())) {
                result[key] = "***";
            }
            else {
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
const formatJsonBlock = (label, value, maxLen = 700) => {
    if (!value || (typeof value === "object" && Object.keys(value).length === 0)) {
        return null;
    }
    try {
        const json = JSON.stringify(sanitizeData(value), null, 2);
        return `<b>${label}:</b>\n<pre><code>${escapeHtml(truncate(json, maxLen))}</code></pre>`;
    }
    catch {
        return `<b>${label}:</b> <code>[Unserializable]</code>`;
    }
};
const cleanStackTrace = (stack, maxLines = 12, fallbackHeader) => {
    if (!stack)
        return "No stack trace available";
    const escapedCwd = process.cwd().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const cwdRegex = new RegExp(escapedCwd, "gi");
    const rawLines = stack.split("\n").map((line) => line.replace(cwdRegex, "."));
    const firstIsFrame = rawLines[0]?.trim().startsWith("at ");
    const rawHeader = firstIsFrame ? undefined : rawLines[0];
    const rawFrames = firstIsFrame ? rawLines : rawLines.slice(1);
    const header = fallbackHeader && (!rawHeader || rawHeader.trim() === "Error")
        ? fallbackHeader
        : rawHeader;
    const appFrames = rawFrames.filter((line) => !line.includes("node_modules") &&
        !line.includes("node:internal") &&
        !line.includes("internal/modules"));
    const framesToShow = appFrames.length > 0 ? appFrames : rawFrames;
    const resultLines = header ? [header, ...framesToShow] : framesToShow;
    return resultLines.slice(0, maxLines).join("\n");
};
exports.cleanStackTrace = cleanStackTrace;
const extractErrorDetails = (err) => {
    const root = err?.cause instanceof Error || (err?.cause && typeof err.cause === "object")
        ? err.cause
        : err;
    const name = root?.name || err?.name || "Error";
    const message = root?.message || err?.message || String(err);
    const code = err?.errorCode || root?.code || root?.original?.code || root?.parent?.code;
    const stack = root?.stack || err?.stack;
    // Sequelize / MySQL details
    const sqlMessage = root?.original?.sqlMessage || root?.parent?.sqlMessage;
    const sql = root?.original?.sql || root?.parent?.sql || root?.sql;
    const validationErrors = Array.isArray(root?.errors)
        ? root.errors.map((e) => `${e.path}: ${e.message}`).slice(0, 5)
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
const formatAlertStack = (details, maxLines) => {
    const shortMsg = details.message.length > 180 ? `${details.message.slice(0, 180)}...` : details.message;
    return (0, exports.cleanStackTrace)(details.stack, maxLines, `${details.name}: ${shortMsg}`);
};
const buildServerErrorAlertMessage = (err, req) => {
    const envLabel = devEnvironment ? "DEV" : "PROD";
    const timeStr = new Date().toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" });
    const user = req.user;
    const userLine = user?.email
        ? `👤 <b>User:</b> <code>${escapeHtml(user.email)}</code>`
        : `👤 <b>User:</b> Anonymous`;
    const details = extractErrorDetails(err);
    const errorBlock = [
        `📝 <b>Message:</b> <code>${escapeHtml(truncate(details.message, 500))}</code>${details.code ? ` (<code>${escapeHtml(details.code)}</code>)` : ""}`,
    ];
    if (details.sqlMessage) {
        errorBlock.push(`🗄️ <b>SQL Error:</b> <code>${escapeHtml(truncate(details.sqlMessage, 400))}</code>`);
    }
    if (details.sql) {
        errorBlock.push(`🧾 <b>SQL:</b> <code>${escapeHtml(truncate(details.sql, 300))}</code>`);
    }
    if (details.validationErrors?.length) {
        errorBlock.push(`⚠️ <b>Validation:</b>\n<code>${escapeHtml(details.validationErrors.join("\n"))}</code>`);
    }
    if (details.axiosStatus || details.axiosUrl) {
        errorBlock.push(`🔗 <b>External API:</b> <code>${escapeHtml(details.axiosStatus ?? "ERR")}</code> ${escapeHtml(details.axiosUrl ?? "")}`);
    }
    const requestParts = [
        formatJsonBlock("Params", req.params, 300),
        formatJsonBlock("Query", req.query, 400),
        formatJsonBlock("Body", req.body, 700),
    ].filter(Boolean);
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
exports.buildServerErrorAlertMessage = buildServerErrorAlertMessage;
const buildProcessCrashAlertMessage = (source, error) => {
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
exports.buildProcessCrashAlertMessage = buildProcessCrashAlertMessage;
const sendTelegramAlertError = async (message) => {
    if (!TELEGRAM_TOKEN || !CHAT_ID) {
        console.error("Missing TELEGRAM_TOKEN or CHAT_ID in .env");
        return;
    }
    const url = `https://api.telegram.org/bot${TELEGRAM_TOKEN}/sendMessage`;
    try {
        await axios_1.default.post(url, {
            chat_id: CHAT_ID,
            text: message,
            parse_mode: "HTML",
        });
    }
    catch (error) {
        console.error("Lỗi khi gửi tin nhắn Telegram (HTML), thử gửi plain text:", error);
        try {
            await axios_1.default.post(url, {
                chat_id: CHAT_ID,
                text: message.replace(/<[^>]+>/g, "").slice(0, MAX_TELEGRAM_LENGTH),
            });
        }
        catch (fallbackError) {
            console.error("Lỗi khi gửi tin nhắn Telegram fallback:", fallbackError);
        }
    }
};
exports.sendTelegramAlertError = sendTelegramAlertError;
const sendTelegramAlertOtp = async (message) => {
    try {
        if (!TELEGRAM_OTP_TOKEN || !TELEGRAM_GROUP_CHAT_ID) {
            throw appError_1.AppError.BadRequest("Missing TELEGRAM_OTP_TOKEN or TELEGRAM_GROUP_CHAT_ID in .env");
        }
        let chatId;
        if (devEnvironment) {
            chatId = CHAT_ID; // Gửi đến cá nhân trong môi trường dev
        }
        else {
            chatId = TELEGRAM_GROUP_CHAT_ID; // Gửi đến nhóm trong môi trường production
        }
        const url = `https://api.telegram.org/bot${TELEGRAM_OTP_TOKEN}/sendMessage`;
        await axios_1.default.post(url, {
            chat_id: chatId,
            text: message,
            parse_mode: "HTML", // Để tin nhắn trông đẹp hơn
        });
    }
    catch (error) {
        console.error("Lỗi khi gửi tin nhắn Telegram:", error);
    }
};
exports.sendTelegramAlertOtp = sendTelegramAlertOtp;
//# sourceMappingURL=telegramSendAlert.js.map