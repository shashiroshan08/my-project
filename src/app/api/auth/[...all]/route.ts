import { NextResponse } from "next/server";
import { toNextJsHandler } from "better-auth/next-js";
import { getAuth } from "@/lib/auth";
import { isAuthConfigured } from "@/lib/env";
import { RateLimitUnavailableError } from "@/lib/security/rate-limit";

export const runtime = "nodejs";

type AuthRouteHandlers = ReturnType<typeof toNextJsHandler>;

declare global {
  var __roomieflowAuthHandlers: AuthRouteHandlers | undefined;
}

function getHandlers(): AuthRouteHandlers {
  if (globalThis.__roomieflowAuthHandlers) return globalThis.__roomieflowAuthHandlers;
  const handlers = toNextJsHandler(getAuth());
  globalThis.__roomieflowAuthHandlers = handlers;
  return handlers;
}

function notConfiguredResponse() {
  return NextResponse.json(
    {
      error: "AUTH_NOT_CONFIGURED",
      message:
        "Authentication requires DATABASE_URL and BETTER_AUTH_SECRET in .env.local.",
    },
    { status: 503, headers: { "Cache-Control": "no-store" } }
  );
}

/**
 * Ensures Better Auth's 429 responses always include the standard `Retry-After`
 * header and `Cache-Control: no-store`.
 */
function normalizeRateLimitHeaders(response: Response): Response {
  if (response.status !== 429) return response;
  const headers = new Headers(response.headers);
  const retryAfter = headers.get("Retry-After") ?? headers.get("X-Retry-After") ?? "60";
  headers.set("Retry-After", retryAfter);
  headers.set("Cache-Control", "no-store");
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

async function handleAuthRequest(method: "GET" | "POST", request: Request): Promise<Response> {
  if (!isAuthConfigured()) return notConfiguredResponse();
  try {
    const path = new URL(request.url).pathname.replace(/\/+$/, "");
    const requestingOtp = path === "/api/auth/email-otp/request-password-reset";
    const resettingOtp = path === "/api/auth/email-otp/reset-password";
    const response = await getHandlers()[method](request);
    const normalized = normalizeRateLimitHeaders(response);
    if (requestingOtp || resettingOtp) {
      const headers = new Headers(normalized.headers);
      headers.set("Cache-Control", "no-store");
      return new Response(normalized.body, { status: normalized.status, statusText: normalized.statusText, headers });
    }
    return normalized;
  } catch (error) {
    if (error instanceof RateLimitUnavailableError) {
      return NextResponse.json(
        { error: "Service temporarily unavailable. Please try again shortly." },
        {
          status: 503,
          headers: {
            "Retry-After": "30",
            "Cache-Control": "no-store",
          },
        }
      );
    }
    return NextResponse.json(
      { error: "Authentication request failed. Please try again." },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}

export async function GET(request: Request) {
  return handleAuthRequest("GET", request);
}

export async function POST(request: Request) {
  return handleAuthRequest("POST", request);
}
