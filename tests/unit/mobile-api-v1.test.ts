import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { expo } from "@better-auth/expo";
import { ACCOUNT_LINKING_POLICY } from "@/lib/auth/account-linking";
import {
  extractClientIp,
  mapActionFailureStatus,
  parseAnalyticsPeriod,
  parseOptionalBillingMonth,
  parsePaginationParams,
  validateResourceId,
} from "@/lib/api/v1-core";
import { RATE_LIMIT_POLICIES } from "@/lib/security/rate-limit-core";

function collectRouteFiles(dir: string): string[] {
  const results: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      results.push(...collectRouteFiles(full));
    } else if (entry === "route.ts") {
      results.push(full);
    }
  }
  return results;
}

describe("/api/v1 pure helpers", () => {
  it("validates resource IDs and rejects control chars or oversized strings", () => {
    expect(validateResourceId("  room_abc-123  ")).toBe("room_abc-123");
    expect(validateResourceId("")).toBeNull();
    expect(validateResourceId("   ")).toBeNull();
    expect(validateResourceId("bad\nid")).toBeNull();
    expect(validateResourceId("a".repeat(101))).toBeNull();
    expect(validateResourceId(null)).toBeNull();
  });

  it("parses analytics period strictly via allow-list", () => {
    expect(parseAnalyticsPeriod("6m")).toBe("6m");
    expect(parseAnalyticsPeriod("12m")).toBe("12m");
    expect(parseAnalyticsPeriod("yearly")).toBe("yearly");
    expect(parseAnalyticsPeriod("all-time")).toBe("6m");
    expect(parseAnalyticsPeriod(null)).toBe("6m");
  });

  it("validates optional billing month query params", () => {
    expect(parseOptionalBillingMonth(undefined)).toBeUndefined();
    expect(parseOptionalBillingMonth("")).toBeUndefined();
    expect(parseOptionalBillingMonth("2026-12")).toBe("2026-12");
    expect(parseOptionalBillingMonth("2026-00")).toBeNull();
    expect(parseOptionalBillingMonth("2026-13")).toBeNull();
    expect(parseOptionalBillingMonth("26-12")).toBeNull();
  });

  it("clamps pagination params safely", () => {
    expect(parsePaginationParams("0", "25")).toEqual({ offset: 0, limit: 25 });
    expect(parsePaginationParams("-5", "999")).toEqual({ offset: 0, limit: 100 });
    expect(parsePaginationParams("99999", "0")).toEqual({ offset: 10_000, limit: 50 });
    expect(parsePaginationParams("abc", "xyz")).toEqual({ offset: 0, limit: 50 });
  });

  it("maps action failure results to accurate HTTP statuses", () => {
    expect(
      mapActionFailureStatus({
        ok: false,
        message: "Please fix errors",
        fieldErrors: { title: "Required" },
      })
    ).toBe(400);
    expect(
      mapActionFailureStatus({ ok: false, message: "Database is not configured." })
    ).toBe(503);
    expect(
      mapActionFailureStatus({
        ok: false,
        message: "Your session has expired. Please sign in again.",
      })
    ).toBe(401);
    expect(
      mapActionFailureStatus({
        ok: false,
        message: "Too many attempts. Please wait.",
      })
    ).toBe(429);
    expect(
      mapActionFailureStatus({
        ok: false,
        message: "Only owner can archive this room.",
      })
    ).toBe(403);
    expect(
      mapActionFailureStatus({ ok: false, message: "Expense not found." })
    ).toBe(404);
    expect(
      mapActionFailureStatus({
        ok: false,
        message: "Member already belongs to this room.",
      })
    ).toBe(409);
  });

  it("extracts client IP safely from forwarding headers", () => {
    const req1 = new Request("https://example.com", {
      headers: { "x-forwarded-for": "203.0.113.1, 10.0.0.1" },
    });
    expect(extractClientIp(req1)).toBe("203.0.113.1");

    const req2 = new Request("https://example.com", {
      headers: { "x-real-ip": "198.51.100.7" },
    });
    expect(extractClientIp(req2)).toBe("198.51.100.7");

    const req3 = new Request("https://example.com");
    expect(extractClientIp(req3)).toBe("unknown");
  });
});

describe("/api/v1 security invariants & auth compatibility", () => {
  it("keeps mobile API rate-limit policies bounded and @better-auth/expo loadable", () => {
    expect(RATE_LIMIT_POLICIES.mobileApiRead.max).toBeGreaterThan(0);
    expect(RATE_LIMIT_POLICIES.mobileApiWrite.max).toBeGreaterThan(0);
    expect(RATE_LIMIT_POLICIES.mobileApiWrite.max).toBeLessThan(
      RATE_LIMIT_POLICIES.mobileApiRead.max
    );

    const plugin = expo();
    expect(plugin.id).toBe("expo");
    expect(plugin.version).toBe("1.7.32");

    // Existing account-linking security policy must remain strictly hardened
    expect(ACCOUNT_LINKING_POLICY.trustedProviders).toEqual([]);
    expect(ACCOUNT_LINKING_POLICY.allowDifferentEmails).toBe(false);
  });

  it("wires expo() and roomieflow:// trusted origin without touching cookie settings", () => {
    const authSource = readFileSync(
      join(process.cwd(), "src", "lib", "auth", "index.ts"),
      "utf8"
    );
    expect(authSource).toContain('import { expo } from "@better-auth/expo";');
    expect(authSource).toContain("MOBILE_APP_SCHEME");
    expect(authSource).toContain("buildTrustedOrigins({");
    expect(authSource).toContain("vercelEnv: process.env.VERCEL_ENV");
    expect(authSource).toMatch(/plugins:\s*\[[\s\S]*passwordRecoveryPlugin\([\s\S]*expo\(\),\s*nextCookies\(\),?\s*\]/);
    expect(authSource).toContain("httpOnly: true");
    expect(authSource).toContain('sameSite: "lax"');
  });

  it("enforces runtime, dynamic, rate limiting, and session checks on every /api/v1 route", () => {
    const apiV1Dir = join(process.cwd(), "src", "app", "api", "v1");
    const routeFiles = collectRouteFiles(apiV1Dir);
    expect(routeFiles.length).toBe(37);

    for (const file of routeFiles) {
      const content = readFileSync(file, "utf8");
      const normalized = file.replace(/\\/g, "/");
      expect(content, normalized).toContain('export const runtime = "nodejs";');
      expect(content, normalized).toContain('export const dynamic = "force-dynamic";');
      expect(content, normalized).toContain("enforceApiRateLimit(");

      const isPublicInvitePreview = normalized.endsWith("/api/v1/invites/[code]/route.ts");
      if (isPublicInvitePreview) {
        expect(content, normalized).toContain("extractClientIp(");
      } else {
        expect(content, normalized).toContain("requireApiSession()");
      }

      // Every room-scoped route (except GET/POST /rooms collection) must enforce membership
      if (normalized.includes("/rooms/[roomId]/")) {
        expect(content, normalized).toContain("requireApiRoomMembership(");
      }
    }
  });
});
