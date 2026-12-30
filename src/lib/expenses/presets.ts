import { EXPENSE_CATEGORIES, SPLIT_TYPES, type ExpenseCategoryValue, type SplitTypeValue } from "./categories";

export interface ExpensePreset { category: ExpenseCategoryValue; splitType: SplitTypeValue }
export const QUICK_EXPENSES = [
  { category: "GROCERIES", title: "Groceries" },
  { category: "ELECTRICITY", title: "Electricity" },
  { category: "WATER", title: "Water" },
  { category: "WIFI", title: "Wi-Fi" },
  { category: "GAS", title: "Gas" },
] as const;
export function parseExpensePreset(raw: unknown): ExpensePreset | null {
  if (!raw || typeof raw !== "object" || !("category" in raw) || !("splitType" in raw)) return null;
  const { category, splitType } = raw;
  if (!EXPENSE_CATEGORIES.includes(category as ExpenseCategoryValue) || !SPLIT_TYPES.includes(splitType as SplitTypeValue)) return null;
  return { category: category as ExpenseCategoryValue, splitType: splitType as SplitTypeValue };
}

export function presetKey(userId: string | null | undefined, roomId: string | null | undefined): string | null {
  return userId && roomId ? `rf:expense-preset:v1:${encodeURIComponent(userId)}:${encodeURIComponent(roomId)}` : null;
}
export function loadExpensePreset(key: string | null): ExpensePreset | null {
  if (!key || typeof window === "undefined") return null;
  try { return parseExpensePreset(JSON.parse(window.localStorage.getItem(key) ?? "null")); } catch { return null; }
}
export function saveExpensePreset(key: string | null, preset: ExpensePreset): void {
  if (!key || typeof window === "undefined") return;
  try { window.localStorage.setItem(key, JSON.stringify(preset)); } catch { /* optional preference */ }
}
