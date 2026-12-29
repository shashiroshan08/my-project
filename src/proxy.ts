import { NextResponse, type NextRequest } from "next/server";
import { getSessionCookie } from "better-auth/cookies";
import {
  buildContentSecurityPolicy,
  getCspHeaderName,
  type CspMode,
} from "@/lib/security/csp";
import { getSafeRedirectPath } from "@/lib/security/redirect";

const AUTH_COOKIE_PREFIX = "roomieflow";

const PROTECTED_PREFIXES = [
  "/dashboard",
  "/rooms",
  "/expenses",
  "/bills",
  "/chores",
  "/assistant",
  "/analytics",
  "/notifications",
  "/settings",
];

const AUTH_ROUTES = ["/login", "/signup"];

function isProtectedPath(pathname: string): boolean {
  return PROTECTED_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)
  );
}

function isAuthPath(pathname: string): boolean {
  return AUTH_ROUTES.some((route) => pathname === route || pathname.startsWith(`${route}/`));
}

function resolveCspMode(): CspMode {
  return process.env.CSP_MODE === "report-only" ? "report-only" : "enforce";
}

function applyCsp(response: NextResponse, cspHeaderValue: string, headerName: string) {
  response.headers.set(headerName, cspHeaderValue);
  return response;
}

/**
 * Next.js 16 Proxy (replaces deprecated middleware.ts).
 * - Attaches a fresh per-request cryptographic nonce CSP header.
 * - Performs fast optimistic cookie-based redirects on protected/auth routes.
 * Real session verification ALWAYS runs inside layouts, pages, DAL functions, and Server Actions.
 */
export function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  const nonce = Buffer.from(crypto.randomUUID()).toString("base64");
  const isDev = process.env.NODE_ENV === "development";
  const forwardedProto = request.headers.get("x-forwarded-proto");
  const isHttps = forwardedProto === "https" || request.nextUrl.protocol === "https:";
  const cspHeaderValue = buildContentSecurityPolicy({ nonce, isDev, isHttps });
  const cspHeaderName = getCspHeaderName(resolveCspMode());

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-nonce", nonce);
  // Always pass `Content-Security-Policy` on the request so Next.js SSR extracts the nonce
  // even when the response header is sent as `Content-Security-Policy-Report-Only`.
  requestHeaders.set("Content-Security-Policy", cspHeaderValue);

  const dbUrl = process.env.DATABASE_URL ?? "";
  const secret = process.env.BETTER_AUTH_SECRET ?? "";
  const authConfigured =
    (dbUrl.startsWith("postgres://") || dbUrl.startsWith("postgresql://")) &&
    secret.length >= 32;

  if (authConfigured) {
    const sessionCookie = getSessionCookie(request, {
      cookiePrefix: AUTH_COOKIE_PREFIX,
    });

    if (isProtectedPath(pathname) && !sessionCookie) {
      const loginUrl = new URL("/login", request.url);
      const safeNext = getSafeRedirectPath(`${pathname}${search}`, "");
      if (safeNext) {
        loginUrl.searchParams.set("next", safeNext);
      }
      return applyCsp(NextResponse.redirect(loginUrl), cspHeaderValue, cspHeaderName);
    }

    if (isAuthPath(pathname) && sessionCookie) {
      // Avoid redirect loops when requireSession() sends an expired/revoked cookie back to /login?session=expired
      if (request.nextUrl.searchParams.get("session") !== "expired") {
        return applyCsp(
          NextResponse.redirect(new URL("/dashboard", request.url)),
          cspHeaderValue,
          cspHeaderName
        );
      }
    }
  }

  return applyCsp(
    NextResponse.next({ request: { headers: requestHeaders } }),
    cspHeaderValue,
    cspHeaderName
  );
}

export const config = {
  matcher: [
    {
      source: "/((?!api|_next/static|_next/image|favicon\\.ico|icon\\.svg).*)",
      missing: [
        { type: "header", key: "next-router-prefetch" },
        { type: "header", key: "purpose", value: "prefetch" },
      ],
    },
  ],
};
