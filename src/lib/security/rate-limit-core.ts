import { createHash } from "node:crypto";

export interface RateLimitRule {
  windowSeconds: number;
  max: number;
}

/**
 * Centralized distributed rate-limit policies for RoomieFlow.
 * Kept pure (no `server-only` or DB imports) so unit tests can import directly.
 */
export const RATE_LIMIT_POLICIES = {
  authDefault: { windowSeconds: 60, max: 30 },
  authSignIn: { windowSeconds: 60, max: 10 },
  authSignUp: { windowSeconds: 60, max: 5 },
  authPasswordReset: { windowSeconds: 900, max: 5 },
  authEmailVerification: { windowSeconds: 900, max: 5 },
  assistantPrompt: { windowSeconds: 60, max: 15 },
  expenseExport: { windowSeconds: 60, max: 10 },
  inviteCreate: { windowSeconds: 3600, max: 10 },
  inviteJoin: { windowSeconds: 900, max: 10 },
  accountDelete: { windowSeconds: 3600, max: 5 },
  mobileApiRead: { windowSeconds: 60, max: 120 },
  mobileApiWrite: { windowSeconds: 60, max: 60 },
} as const satisfies Record<string, RateLimitRule>;

/**
 * Produces a fixed-length, namespaced SHA-256 key so raw IPs, emails, or tokens
 * are never stored in PostgreSQL rate-limit tables or error logs.
 */
export function buildRateLimitKey(namespace: string, identifier: string): string {
  const safeNs = namespace.trim().toLowerCase().replace(/[^a-z0-9:_-]+/g, "-");
  const digest = createHash("sha256")
    .update(`${safeNs}\u0000${identifier.trim().toLowerCase()}`)
    .digest("hex");
  return `rl:${safeNs}:${digest}`;
}

/**
 * Computes integer Retry-After seconds (always >= 1) until the active window resets.
 */
export function computeRetryAfterSeconds(expiresAtMs: number, nowMs = Date.now()): number {
  const remainingMs = expiresAtMs - nowMs;
  if (!Number.isFinite(remainingMs) || remainingMs <= 0) return 1;
  return Math.max(1, Math.ceil(remainingMs / 1000));
}

/**
 * Computes the next window expiration timestamp in milliseconds.
 */
export function computeWindowExpiry(nowMs: number, windowSeconds: number): Date {
  const safeWindow = Math.max(1, Math.trunc(windowSeconds));
  return new Date(nowMs + safeWindow * 1000);
}
