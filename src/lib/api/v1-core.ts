/**
 * Pure helpers for `/api/v1/*` mobile REST endpoints.
 * Kept free of `server-only`, Next.js, and DB imports so Vitest can test directly.
 */

export type AnalyticsPeriodValue = "6m" | "12m" | "yearly";

export interface ActionLikeResult {
  ok: boolean;
  message: string;
  fieldErrors?: Record<string, string>;
}

/**
 * Validates a route/query resource identifier (UUID or slug ID).
 * Rejects empty, whitespace-only, control-char, or oversized values.
 */
export function validateResourceId(raw: string | null | undefined): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 100) return null;
  if (/[\u0000-\u001F\u007F]/.test(trimmed)) return null;
  return trimmed;
}

/**
 * Strict allow-list parser for analytics period query parameter.
 */
export function parseAnalyticsPeriod(
  raw: string | null | undefined
): AnalyticsPeriodValue {
  if (raw === "12m" || raw === "yearly") return raw;
  return "6m";
}

/**
 * Validates an optional `YYYY-MM` billing month query parameter.
 * Returns `undefined` when omitted, or `null` when malformed.
 */
export function parseOptionalBillingMonth(
  raw: string | null | undefined
): string | undefined | null {
  if (raw === null || raw === undefined) return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(trimmed)) return null;
  return trimmed;
}

/**
 * Safely clamps pagination offset/limit parameters from URL search params.
 */
export function parsePaginationParams(
  offsetRaw: string | null | undefined,
  limitRaw: string | null | undefined,
  defaultLimit = 50
): { offset: number; limit: number } {
  const parsedOffset = offsetRaw ? Number.parseInt(offsetRaw, 10) : 0;
  const parsedLimit = limitRaw ? Number.parseInt(limitRaw, 10) : defaultLimit;

  const offset =
    Number.isFinite(parsedOffset) && parsedOffset >= 0
      ? Math.min(parsedOffset, 10_000)
      : 0;
  const limit =
    Number.isFinite(parsedLimit) && parsedLimit >= 1
      ? Math.min(parsedLimit, 100)
      : defaultLimit;

  return { offset, limit };
}

/**
 * Maps an existing Server Action failure result to an appropriate HTTP status code
 * without leaking internal errors or altering web action contracts.
 */
export function mapActionFailureStatus(result: ActionLikeResult): number {
  if (result.fieldErrors && Object.keys(result.fieldErrors).length > 0) {
    return 400;
  }

  const msg = result.message.toLowerCase();

  if (
    msg.includes("not configured") ||
    msg.includes("temporarily unavailable")
  ) {
    return 503;
  }
  // Existing server actions use this exact catch-all wording for internal
  // write failures. Do not mislabel them as client validation failures: a
  // native client must reconcile whether a write committed before retrying.
  if (/^could not (save expense|update expense|delete expense|create household task|update household task|complete task|update task status|reassign task|archive household task|create recurring bill|update recurring bill|archive bill|reactivate bill|record settlement|confirm settlement|update settlement)\. please try again\.$/.test(msg)) {
    return 500;
  }
  if (msg.includes("session has expired") || msg.includes("please sign in")) {
    return 401;
  }
  if (msg.includes("too many")) {
    return 429;
  }
  if (
    msg.includes("permission") ||
    msg.includes("do not have access") ||
    msg.includes("only owner") ||
    msg.includes("only the") ||
    msg.includes("only payee") ||
    msg.includes("not a member") ||
    msg.includes("forbidden") ||
    msg.includes("cannot ")
  ) {
    return 403;
  }
  if (msg.includes("not found") || msg.includes("does not exist")) {
    return 404;
  }
  if (
    msg.includes("already ") ||
    msg.includes("pending settlement") ||
    msg.includes("sole owner") ||
    msg.includes("unsettled") ||
    msg.includes("expired") ||
    msg.includes("revoked")
  ) {
    return 409;
  }

  return 400;
}

/**
 * Extracts a best-effort client IP string for unauthenticated endpoint rate limiting.
 * Raw IPs are always SHA-256 hashed inside `checkRateLimit`.
 */
export function extractClientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }
  const realIp = request.headers.get("x-real-ip")?.trim();
  if (realIp) return realIp;
  return "unknown";
}
