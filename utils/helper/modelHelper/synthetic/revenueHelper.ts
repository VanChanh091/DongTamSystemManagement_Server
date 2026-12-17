import { dayjsUtc, VN_TZ } from "../../../../assets/configs/dayjs/dayjs.config";
import { YearSalesData } from "../../../../interface/synthetic/revenue.type";

const VN_TIMEZONE_OFFSET_MS = 25_200_000; // 7 tiếng

export const roundInt = (val: number | string | undefined | null): number =>
  Math.round(Number(val) || 0);

export const aggregateDailyAmounts = <T>({
  records,
  getDateFn,
  getAmountFn,
}: {
  records: T[];
  getDateFn: (item: T) => Date | string | undefined | null;
  getAmountFn: (item: T) => number | string | undefined | null;
}): Map<string, number> => {
  const map = new Map<string, number>();

  for (const item of records) {
    const rawDate = getDateFn(item);
    if (!rawDate) continue;

    // 1. Lấy epoch time (tránh khởi tạo Date mới nếu Sequelize đã trả về sẵn Date object)
    const timestamp = rawDate instanceof Date ? rawDate.getTime() : new Date(rawDate).getTime();
    if (Number.isNaN(timestamp)) continue;

    // 2. Dịch sang UTC+7 và cắt chuỗi 'YYYY-MM-DD'
    const dateKey = new Date(timestamp + VN_TIMEZONE_OFFSET_MS).toISOString().slice(0, 10);

    // 3. Gom dồn số tiền thô (round sau khi cộng xong)
    const amount = Number(getAmountFn(item)) || 0;
    map.set(dateKey, (map.get(dateKey) || 0) + amount);
  }

  return map;
};

export const toVNDate = (
  rawDate: Date | string | undefined | null,
  timezone: number,
): Date | null => {
  if (!rawDate) return null;
  const timestamp = rawDate instanceof Date ? rawDate.getTime() : new Date(rawDate).getTime();
  if (Number.isNaN(timestamp)) return null;
  return new Date(timestamp + timezone);
};

// Helper tạo khung 12 tháng trắng
export const createEmptyYear = (): YearSalesData => {
  const months: Record<number, number> = {};
  for (let m = 1; m <= 12; m++) months[m] = 0;
  return { months, yearTotal: 0 };
};

// helper phân quyền
export const reportEffectiveUserId = (
  currentUser: {
    userId: number;
    role: string;
    department?: string;
    permissions?: string[];
  },
  targetUserId?: number | null,
  all?: boolean,
): number | null => {
  const role = currentUser.role?.toLowerCase();

  const dept = (currentUser.department ?? "").toLowerCase();
  const isSaleManager =
    role === "admin" || role === "auditor" || (role === "manager" && dept === "sale");
  const isSales = currentUser.permissions?.includes("sale") ?? false;

  if (isSaleManager) {
    // Nếu admin/manager chọn 1 user cụ thể thì lấy theo user đó
    // Nếu không chọn (hoặc chọn 'Tất cả') thì trả về null để lấy toàn bộ
    return targetUserId ? Number(targetUserId) : null;
  } else if (role === "manager") {
    // Manager phòng ban khác xem chéo: xem tổng thể công ty, không cho soi từng nhân viên
    return null;
  } else if (isSales || dept === "sale") {
    return currentUser.userId;
  }

  // chỉ xem tổng quát
  return null;
};

// Helper lấy ngày ca giấy
export const getPaperShiftDate = (date: string | Date): string =>
  dayjsUtc.tz(date, VN_TZ).subtract(6, "hour").format("YYYY-MM-DD");
