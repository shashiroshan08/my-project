/**
 * IST-aware date-only helpers for recurring rent/utility bill cycles.
 */

export const BILL_LOOKAHEAD_MONTHS = 12;

export function getTodayDateIST(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

export function getCurrentBillingMonthIST(): string {
  return getTodayDateIST().slice(0, 7); // YYYY-MM
}

export function isValidBillingMonth(month: string): boolean {
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(month);
}

export function isValidDateYmd(dateStr: string): boolean {
  if (!/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(dateStr)) {
    return false;
  }
  const month = dateStr.slice(0, 7);
  const day = Number(dateStr.slice(8, 10));
  return day >= 1 && day <= getDaysInMonth(month);
}

/**
 * Returns the later (stricter) `YYYY-MM` start month between a room's billing start date
 * and a recurring bill template's effective start date.
 */
export function resolveEffectiveStartMonth(
  roomStartDateOrMonth: string | null | undefined,
  templateStartDateOrMonth: string | null | undefined
): string | null {
  const r = roomStartDateOrMonth ? roomStartDateOrMonth.slice(0, 7) : null;
  const t = templateStartDateOrMonth ? templateStartDateOrMonth.slice(0, 7) : null;
  if (r && t) return r >= t ? r : t;
  return r ?? t ?? null;
}

/**
 * Pure generation boundary check:
 * - Never auto-generate cycles for months before `max(roomStartMonth, templateStartMonth)`.
 * - Never auto-generate cycles arbitrarily far into the future (capped at `currentMonth + 1`).
 */
export function isMonthEligibleForAutoGeneration(params: {
  billingMonth: string;
  currentMonth?: string;
  roomStartDate?: string | null;
  templateStartDate?: string | null;
  maxFutureMonths?: number;
}): boolean {
  const {
    billingMonth,
    currentMonth = getCurrentBillingMonthIST(),
    roomStartDate,
    templateStartDate,
    maxFutureMonths = 1,
  } = params;

  if (!isValidBillingMonth(billingMonth)) return false;

  const effectiveStart = resolveEffectiveStartMonth(roomStartDate, templateStartDate);
  if (effectiveStart && billingMonth < effectiveStart) return false;

  const maxAllowedFuture = shiftBillingMonth(currentMonth, maxFutureMonths);
  if (billingMonth > maxAllowedFuture) return false;

  return true;
}

/**
 * Returns the exact number of calendar days in `billingMonth` (handles leap years).
 */
export function getDaysInMonth(billingMonth: string): number {
  const [yStr, mStr] = billingMonth.split("-");
  const year = Number(yStr);
  const monthIdx = Number(mStr) - 1;
  return new Date(Date.UTC(year, monthIdx + 1, 0)).getUTCDate();
}

export function shiftBillingMonth(billingMonth: string, deltaMonths: number): string {
  const [yStr, mStr] = billingMonth.split("-");
  const date = new Date(Date.UTC(Number(yStr), Number(mStr) - 1 + deltaMonths, 1));
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, "0");
  return `${y}-${m}`;
}

/** Half-open UTC bounds for the IST calendar month; safe at month/year boundaries. */
export function getBillingMonthBoundsIST(month: string): { start: Date; end: Date } {
  if (!isValidBillingMonth(month)) throw new Error("Invalid billing month");
  return {
    start: new Date(`${month}-01T00:00:00+05:30`),
    end: new Date(`${shiftBillingMonth(month, 1)}-01T00:00:00+05:30`),
  };
}

export function formatBillingMonthLabel(billingMonth: string): string {
  const [yStr, mStr] = billingMonth.split("-");
  const date = new Date(Date.UTC(Number(yStr), Number(mStr) - 1, 1));
  return new Intl.DateTimeFormat("en-IN", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(date);
}

export function formatOrdinalDay(day: number): string {
  const mod100 = day % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${day}th`;
  switch (day % 10) {
    case 1:
      return `${day}st`;
    case 2:
      return `${day}nd`;
    case 3:
      return `${day}rd`;
    default:
      return `${day}th`;
  }
}

/**
 * Returns YYYY-MM-DD clamped dynamically to the last calendar day of `billingMonth`.
 * Preserves the user's originally selected `dueDay` (1–31) in `recurring_bills`.
 */
export function buildDueDateString(billingMonth: string, dueDay: number): string {
  const [yStr, mStr] = billingMonth.split("-");
  const maxDay = getDaysInMonth(billingMonth);
  const clampedDay = Math.max(1, Math.min(maxDay, Math.trunc(dueDay)));
  return `${yStr}-${mStr}-${String(clampedDay).padStart(2, "0")}`;
}

export function dueDateStringToUtc(dateStr: string): Date {
  // Store noon IST (06:30 UTC) so the calendar date never shifts in IST or UTC
  return new Date(`${dateStr}T06:30:00.000Z`);
}

export function formatDateShortIST(dateOrIso: Date | string): string {
  const date = typeof dateOrIso === "string" ? new Date(dateOrIso) : dateOrIso;
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: "Asia/Kolkata",
  }).format(date);
}

export function dateToYmdIST(date: Date): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

/**
 * Strict date-only difference (`targetYmd - baseYmd`) in whole calendar days,
 * completely immune to local timezone and DST offsets.
 */
export function diffDaysYmd(targetYmd: string, baseYmd: string): number {
  const [ty, tm, td] = targetYmd.split("-").map(Number);
  const [by, bm, bd] = baseYmd.split("-").map(Number);
  const targetUtc = Date.UTC(ty, tm - 1, td);
  const baseUtc = Date.UTC(by, bm - 1, bd);
  return Math.trunc((targetUtc - baseUtc) / (24 * 60 * 60 * 1000));
}

export type DerivedBillStatus =
  | "PAID"
  | "OVERDUE"
  | "DUE_TODAY"
  | "DUE_SOON"
  | "UPCOMING";

/**
 * Derives live cycle status using IST calendar date-only comparisons:
 * - Paid -> PAID
 * - Due before today -> OVERDUE
 * - Due today -> DUE_TODAY
 * - Due in 1–3 days -> DUE_SOON
 * - Due in >3 days -> UPCOMING
 */
export function deriveBillCycleStatus(
  isPaid: boolean,
  dueYmd: string,
  todayYmd = getTodayDateIST()
): DerivedBillStatus {
  if (isPaid) return "PAID";
  const daysUntilDue = diffDaysYmd(dueYmd, todayYmd);
  if (daysUntilDue < 0) return "OVERDUE";
  if (daysUntilDue === 0) return "DUE_TODAY";
  if (daysUntilDue <= 3) return "DUE_SOON";
  return "UPCOMING";
}
