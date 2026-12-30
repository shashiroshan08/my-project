import "server-only";
import { cache } from "react";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getAuth, type AuthSession } from "@/lib/auth";
import { isAuthConfigured } from "@/lib/env";
import { hasRequestSession, readRequestSession } from "@/lib/api/request-session";
import { retrySessionRead } from "@/lib/api/transient-db";

/**
 * Verifies the active session against PostgreSQL (cached per request).
 * Returns null if auth is not configured or the user is signed out.
 */
export const getCurrentSession = cache(async (): Promise<AuthSession | null> => {
  if (!isAuthConfigured()) {
    return null;
  }

  if (hasRequestSession()) return getVerifiedSessionForAction();
  const requestHeaders = await headers();
  const session = await getAuth().api.getSession({
    headers: requestHeaders,
  });

  return session ?? null;
});

/**
 * Strict guard for protected Server Components.
 * Redirects to /login when no valid database session exists.
 */
export async function requireSession(): Promise<AuthSession> {
  const session = await getCurrentSession();
  if (!session) {
    redirect("/login?session=expired");
  }
  return session;
}

/**
 * Strict DB-verified session check for sensitive Server Actions.
 * Bypasses Better Auth's 5-minute cookie cache so revoked sessions are rejected immediately.
 */
export async function getVerifiedSessionForAction(): Promise<AuthSession | null> {
  if (!isAuthConfigured()) {
    return null;
  }

  return readRequestSession(async () => {
    const requestHeaders = await headers();
    const session = await retrySessionRead(() => getAuth().api.getSession({
      headers: requestHeaders,
      query: { disableCookieCache: true },
    }));
    return session ?? null;
  });
}
