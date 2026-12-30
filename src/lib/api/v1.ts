import "server-only";
import { NextResponse } from "next/server";
import { isTransientDbConnection } from "@/lib/api/transient-db";
import type { AuthSession } from "@/lib/auth";
import { getVerifiedSessionForAction } from "@/lib/dal/auth";
import { requireRoomMember } from "@/lib/dal/rooms";
import { isAuthConfigured } from "@/lib/env";
import {
  buildRateLimitErrorResponse,
  checkRateLimit,
  type RateLimitRule,
} from "@/lib/security/rate-limit";
import type { RoomRoleValue } from "@/features/rooms/schemas";
import {
  mapActionFailureStatus,
  validateResourceId,
} from "@/lib/api/v1-core";

export const NO_STORE_HEADERS = {
  "Cache-Control": "no-store, max-age=0",
} as const;

export function jsonOk<T>(data: T, status = 200): NextResponse {
  return NextResponse.json(data, { status, headers: NO_STORE_HEADERS });
}

export function jsonError(
  message: string,
  status: number,
  extra?: Record<string, unknown>
): NextResponse {
  return NextResponse.json(
    {
      ok: false,
      error: message,
      message,
      ...(extra ?? {}),
    },
    { status, headers: NO_STORE_HEADERS }
  );
}

/**
 * Strict DB-backed session check for `/api/v1/*` routes.
 * Uses `disableCookieCache: true` so revoked/logged-out sessions fail immediately with 401.
 */
export async function requireApiSession(): Promise<
  { session: AuthSession; response?: never } | { session?: never; response: NextResponse }
> {
  if (!isAuthConfigured()) {
    return {
      response: jsonError("Service is not configured.", 503),
    };
  }

  let session: AuthSession | null;
  try {
    session = await getVerifiedSessionForAction();
  } catch (error) {
    if (!isTransientDbConnection(error)) throw error;
    const response = jsonError("Connection temporarily unavailable. Please try again.", 503, { code: "SESSION_TEMPORARILY_UNAVAILABLE" });
    response.headers.set("Retry-After", "1");
    return { response };
  }
  if (!session) {
    return {
      response: jsonError("Unauthorized", 401),
    };
  }

  return { session };
}

/**
 * Verifies active room membership (and optional role allow-list).
 * Never leaks room existence to non-members.
 */
export async function requireApiRoomMembership(
  userId: string,
  rawRoomId: string,
  allowedRoles?: RoomRoleValue[]
): Promise<
  | { membership: { roomId: string; role: RoomRoleValue; roomName: string }; response?: never }
  | { membership?: never; response: NextResponse }
> {
  const roomId = validateResourceId(rawRoomId);
  if (!roomId) {
    return { response: jsonError("Invalid roomId.", 400) };
  }

  const membership = await requireRoomMember(userId, roomId, allowedRoles);
  if (!membership) {
    return { response: jsonError("Forbidden", 403) };
  }

  return { membership };
}

/**
 * Enforces distributed PostgreSQL rate limiting for an API endpoint.
 */
export async function enforceApiRateLimit(params: {
  namespace: string;
  identifier: string;
  rule: RateLimitRule;
  message?: string;
}): Promise<NextResponse | null> {
  const result = await checkRateLimit({
    namespace: params.namespace,
    identifier: params.identifier,
    rule: params.rule,
  });
  if (!result.allowed) {
    return buildRateLimitErrorResponse(result, params.message);
  }
  return null;
}

/**
 * Safely parses a JSON object request body, rejecting malformed JSON or non-objects.
 */
export async function parseJsonObject(
  request: Request
): Promise<
  { body: Record<string, unknown>; response?: never } | { body?: never; response: NextResponse }
> {
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return { response: jsonError("Invalid JSON request body.", 400) };
  }

  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { response: jsonError("Request body must be a JSON object.", 400) };
  }

  return { body: raw as Record<string, unknown> };
}

/**
 * Converts an existing Server Action result object into a consistent JSON HTTP response.
 */
export function toActionResponse<
  T extends { ok: boolean; message: string; fieldErrors?: Record<string, string>; data?: unknown }
>(result: T, successStatus = 200): NextResponse {
  if (!result.ok) {
    const status = mapActionFailureStatus(result);
    return jsonError(
      result.message,
      status,
      result.fieldErrors ? { fieldErrors: result.fieldErrors } : undefined
    );
  }

  return jsonOk(result, successStatus);
}
