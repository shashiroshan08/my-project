import type { ExpenseCategory } from "@/types/domain";

export const EXPENSE_CATEGORIES = [
  "RENT",
  "ELECTRICITY",
  "WIFI",
  "MAID_COOK",
  "GROCERIES",
  "WATER",
  "GAS",
  "MAINTENANCE",
  "OTHER",
] as const;

export const SPLIT_TYPES = ["EQUAL", "EXACT", "PERCENTAGE"] as const;

export type ExpenseCategoryValue = (typeof EXPENSE_CATEGORIES)[number];
export type SplitTypeValue = (typeof SPLIT_TYPES)[number];

export const EXPENSE_CATEGORY_META: Record<
  ExpenseCategory,
  { label: string; shortLabel: string; badgeClass: string; barClass: string }
> = {
  RENT: {
    label: "Rent",
    shortLabel: "Rent",
    badgeClass: "bg-navy-900/10 text-navy-900 border-navy-900/15",
    barClass: "bg-navy-900",
  },
  ELECTRICITY: {
    label: "Electricity",
    shortLabel: "Power",
    badgeClass: "bg-warning-50 text-warning-600 border-warning-100",
    barClass: "bg-amber-500",
  },
  WIFI: {
    label: "Wi-Fi & Fiber",
    shortLabel: "Wi-Fi",
    badgeClass: "bg-sky-soft-50 text-royal-700 border-sky-soft-200",
    barClass: "bg-royal-600",
  },
  MAID_COOK: {
    label: "Maid & Cook",
    shortLabel: "Help",
    badgeClass: "bg-indigo-50 text-indigo-700 border-indigo-200",
    barClass: "bg-indigo-600",
  },
  GROCERIES: {
    label: "Groceries",
    shortLabel: "Groceries",
    badgeClass: "bg-success-50 text-success-600 border-success-100",
    barClass: "bg-emerald-600",
  },
  WATER: {
    label: "Water",
    shortLabel: "Water",
    badgeClass: "bg-sky-50 text-sky-700 border-sky-200",
    barClass: "bg-sky-500",
  },
  GAS: {
    label: "Gas / LPG",
    shortLabel: "Gas",
    badgeClass: "bg-orange-50 text-orange-700 border-orange-200",
    barClass: "bg-orange-500",
  },
  MAINTENANCE: {
    label: "Maintenance",
    shortLabel: "Society",
    badgeClass: "bg-slate-100 text-slate-700 border-slate-200",
    barClass: "bg-slate-500",
  },
  OTHER: {
    label: "Other",
    shortLabel: "Other",
    badgeClass: "bg-slate-100 text-slate-600 border-slate-200",
    barClass: "bg-slate-400",
  },
};
