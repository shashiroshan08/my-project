import "server-only";
import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { eq, lte, sql } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import {
  buildRateLimitKey,
  computeRetryAfterSeconds,
  computeWindowExpiry,
  type RateLimitRule,
} from "@/lib/security/rate-limit-core";

export {
  buildRateLimitKey,
  computeRetryAfterSeconds,
  RATE_LIMIT_POLICIES,
  type RateLimitRule,
} from "@/lib/security/rate-limit-core";

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
  unavailable?: boolean;
}

export class RateLimitUnavailableError extends Error {
  constructor(message = "Rate limit service is temporarily unavailable.") {
    super(message);
    this.name = "RateLimitUnavailableError";
  }
}

/**
 * Atomically checks and consumes 1 token from a PostgreSQL-backed rate-limit bucket.
 *
 * Uses a single `INSERT ... ON CONFLICT (key) DO UPDATE ... WHERE ... RETURNING`
 * statement so PostgreSQL's row lock serializes concurrent requests with zero race
 * conditions and zero write amplification once the bucket is exhausted.
 *
 * Fails CLOSED on DB errors (returns `allowed: false, unavailable: true` or throws
 * when `failMode: "throw"` is requested) so protection is never silently bypassed.
 */
export async function checkRateLimit(params: {
  namespace: string;
  identifier: string;
  rule: RateLimitRule;
  failMode?: "return" | "throw";
}): Promise<RateLimitResult> {
  const { namespace, identifier, rule, failMode = "return" } = params;
  const max = Math.max(1, Math.trunc(rule.max));
  const windowSeconds = Math.max(1, Math.trunc(rule.windowSeconds));
  const key = buildRateLimitKey(namespace, identifier);
  const nowMs = Date.now();
  const nowDate = new Date(nowMs);
  const nowIso = nowDate.toISOString();
  const newExpiresAt = computeWindowExpiry(nowMs, windowSeconds);
  const newExpiresAtIso = newExpiresAt.toISOString();

  try {
    const db = getDb();

    // Opportunistic lightweight pruning (~2% of calls) keeps the table bounded.
    if (Math.random() < 0.02) {
      void pruneExpiredRateLimits(nowDate).catch(() => {});
    }

    const updated = await db
      .insert(schema.rateLimit)
      .values({
        id: randomUUID(),
        key,
        count: 1,
        lastRequest: nowMs,
        expiresAt: newExpiresAt,
      })
      .onConflictDoUpdate({
        target: schema.rateLimit.key,
        set: {
          count: sql`CASE WHEN ${schema.rateLimit.expiresAt} <= ${nowIso}::timestamptz THEN 1 ELSE ${schema.rateLimit.count} + 1 END`,
          lastRequest: nowMs,
          expiresAt: sql`CASE WHEN ${schema.rateLimit.expiresAt} <= ${nowIso}::timestamptz THEN ${newExpiresAtIso}::timestamptz ELSE ${schema.rateLimit.expiresAt} END`,
        },
        setWhere: sql`${schema.rateLimit.expiresAt} <= ${nowIso}::timestamptz OR ${schema.rateLimit.count} < ${max}`,
      })
      .returning({
        count: schema.rateLimit.count,
        expiresAt: schema.rateLimit.expiresAt,
      });

    const row = updated[0];
    if (row) {
      return {
        allowed: true,
        remaining: Math.max(0, max - row.count),
        retryAfterSeconds: computeRetryAfterSeconds(row.expiresAt.getTime(), nowMs),
      };
    }

    // Row exists, is still within its window, and has already hit `max`.
    const existing = await db
      .select({ expiresAt: schema.rateLimit.expiresAt })
      .from(schema.rateLimit)
      .where(eq(schema.rateLimit.key, key))
      .limit(1);

    const retryAfterSeconds = existing[0]
      ? computeRetryAfterSeconds(existing[0].expiresAt.getTime(), nowMs)
      : windowSeconds;

    return {
      allowed: false,
      remaining: 0,
      retryAfterSeconds,
    };
  } catch {
    if (failMode === "throw") {
      throw new RateLimitUnavailableError();
    }
    return {
      allowed: false,
      remaining: 0,
      retryAfterSeconds: 30,
      unavailable: true,
    };
  }
}

/**
 * Deletes expired rate-limit buckets. Called opportunistically and by `/api/cron/reminders`.
 */
export async function pruneExpiredRateLimits(beforeDate = new Date()): Promise<number> {
  const db = getDb();
  const deleted = await db
    .delete(schema.rateLimit)
    .where(lte(schema.rateLimit.expiresAt, beforeDate))
    .returning({ id: schema.rateLimit.id });
  return deleted.length;
}

/**
 * Builds a standard HTTP 429 (or 503 if the limiter backend is unavailable) JSON response
 * with `Retry-After` and `Cache-Control: no-store`.
 */
export function buildRateLimitErrorResponse(
  result: RateLimitResult,
  message = "Too many requests. Please wait and try again."
): NextResponse {
  if (result.unavailable) {
    return NextResponse.json(
      { error: "Service temporarily unavailable. Please try again shortly." },
      {
        status: 503,
        headers: {
          "Retry-After": String(Math.max(1, result.retryAfterSeconds)),
          "Cache-Control": "no-store",
        },
      }
    );
  }

  return NextResponse.json(
    { error: message },
    {
      status: 429,
      headers: {
        "Retry-After": String(Math.max(1, result.retryAfterSeconds)),
        "Cache-Control": "no-store",
      },
    }
  );
}
