"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.getPaperShiftDate = exports.reportEffectiveUserId = exports.createEmptyYear = exports.toVNDate = exports.aggregateDailyAmounts = exports.roundInt = void 0;
const dayjs_config_1 = require("../../../../assets/configs/dayjs/dayjs.config");
const VN_TIMEZONE_OFFSET_MS = 25_200_000; // 7 tiếng
const roundInt = (val) => Math.round(Number(val) || 0);
exports.roundInt = roundInt;
const aggregateDailyAmounts = ({ records, getDateFn, getAmountFn, }) => {
    const map = new Map();
    for (const item of records) {
        const rawDate = getDateFn(item);
        if (!rawDate)
            continue;
        // 1. Lấy epoch time (tránh khởi tạo Date mới nếu Sequelize đã trả về sẵn Date object)
        const timestamp = rawDate instanceof Date ? rawDate.getTime() : new Date(rawDate).getTime();
        if (Number.isNaN(timestamp))
            continue;
        // 2. Dịch sang UTC+7 và cắt chuỗi 'YYYY-MM-DD'
        const dateKey = new Date(timestamp + VN_TIMEZONE_OFFSET_MS).toISOString().slice(0, 10);
        // 3. Gom dồn số tiền thô (round sau khi cộng xong)
        const amount = Number(getAmountFn(item)) || 0;
        map.set(dateKey, (map.get(dateKey) || 0) + amount);
    }
    return map;
};
exports.aggregateDailyAmounts = aggregateDailyAmounts;
const toVNDate = (rawDate, timezone) => {
    if (!rawDate)
        return null;
    const timestamp = rawDate instanceof Date ? rawDate.getTime() : new Date(rawDate).getTime();
    if (Number.isNaN(timestamp))
        return null;
    return new Date(timestamp + timezone);
};
exports.toVNDate = toVNDate;
// Helper tạo khung 12 tháng trắng
const createEmptyYear = () => {
    const months = {};
    for (let m = 1; m <= 12; m++)
        months[m] = 0;
    return { months, yearTotal: 0 };
};
exports.createEmptyYear = createEmptyYear;
// helper phân quyền
const reportEffectiveUserId = (currentUser, targetUserId, all) => {
    const role = currentUser.role?.toLowerCase();
    const dept = (currentUser.department ?? "").toLowerCase();
    const isSaleManager = role === "admin" || role === "auditor" || (role === "manager" && dept === "sale");
    const isSales = currentUser.permissions?.includes("sale") ?? false;
    if (isSaleManager) {
        // Nếu admin/manager chọn 1 user cụ thể thì lấy theo user đó
        // Nếu không chọn (hoặc chọn 'Tất cả') thì trả về null để lấy toàn bộ
        return targetUserId ? Number(targetUserId) : null;
    }
    else if (role === "manager") {
        // Manager phòng ban khác xem chéo: xem tổng thể công ty, không cho soi từng nhân viên
        return null;
    }
    else if (isSales || dept === "sale") {
        return currentUser.userId;
    }
    // chỉ xem tổng quát
    return null;
};
exports.reportEffectiveUserId = reportEffectiveUserId;
// Helper lấy ngày ca giấy
const getPaperShiftDate = (date) => dayjs_config_1.dayjsUtc.tz(date, dayjs_config_1.VN_TZ).subtract(6, "hour").format("YYYY-MM-DD");
exports.getPaperShiftDate = getPaperShiftDate;
//# sourceMappingURL=revenueHelper.js.map