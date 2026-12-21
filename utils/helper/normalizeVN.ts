import { normalizeVietnamese } from "./unicodeHelper";

export const normalizeVN = (str: string = ""): string => {
  return normalizeVietnamese(str);
};

export function formatHHmm(date: Date): string {
  const h = String(date.getHours()).padStart(2, "0");
  const m = String(date.getMinutes()).padStart(2, "0");
  return `${h}:${m}`;
}
