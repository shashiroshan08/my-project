import { describe, expect, it } from "vitest";
import {
  buildAccountDeletedEmail,
  buildPasswordResetEmail,
  buildVerificationEmail,
  escapeHtml,
} from "@/lib/email/templates";
import {
  buildAnonymizedEmail,
  stripUserFromBillSplitConfig,
  stripUserFromRotationOrder,
} from "@/lib/profile/deletion-helpers";
import { buildContentSecurityPolicy, getCspHeaderName } from "@/lib/security/csp";
import {
  buildRateLimitKey,
  computeRetryAfterSeconds,
  computeWindowExpiry,
  RATE_LIMIT_POLICIES,
} from "@/lib/security/rate-limit-core";
import { getSafeRedirectPath } from "@/lib/security/redirect";

describe("security helpers", () => {
  it("blocks open redirects", () => {
    expect(getSafeRedirectPath("https://evil.example", "/dashboard")).toBe("/dashboard");
    expect(getSafeRedirectPath("//evil.example", "/dashboard")).toBe("/dashboard");
    expect(getSafeRedirectPath("/expenses/balances", "/dashboard")).toBe("/expenses/balances");
  });

  it("hashes rate-limit keys without leaking raw identifiers", () => {
    const key = buildRateLimitKey("auth:signin", "203.0.113.10");
    expect(key).toMatch(/^rl:auth:signin:[a-f0-9]{64}$/);
    expect(key).not.toContain("203.0.113.10");
    expect(computeRetryAfterSeconds(11_200, 10_000)).toBe(2);
    expect(computeWindowExpiry(10_000, 60).getTime()).toBe(70_000);
    expect(RATE_LIMIT_POLICIES.authSignUp.max).toBeLessThan(
      RATE_LIMIT_POLICIES.authSignIn.max
    );
  });

  it("generates strict nonce-based CSP without unsafe-inline scripts in production", () => {
    const prodHttps = buildContentSecurityPolicy({
      nonce: "abc123",
      isDev: false,
      isHttps: true,
    });
    expect(prodHttps).toContain("script-src 'self' 'nonce-abc123' 'strict-dynamic'");
    expect(prodHttps).not.toContain("'unsafe-eval'");
    expect(prodHttps).not.toContain("script-src 'self' 'unsafe-inline'");
    expect(prodHttps).toContain("https://lh3.googleusercontent.com");
    expect(prodHttps).toContain("upgrade-insecure-requests");

    const localHttp = buildContentSecurityPolicy({
      nonce: "xyz",
      isDev: false,
      isHttps: false,
    });
    expect(localHttp).not.toContain("upgrade-insecure-requests");
    expect(getCspHeaderName("report-only")).toBe("Content-Security-Policy-Report-Only");
    expect(getCspHeaderName("enforce")).toBe("Content-Security-Policy");
  });

  it("escapes HTML in email templates", () => {
    expect(escapeHtml(`<script>alert("x")</script>`)).toBe(
      "&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;"
    );
    const v = buildVerificationEmail({
      name: "<img src=x onerror=alert(1)>",
      url: "https://roomieflow.in/verify?t=1",
    });
    expect(v.html).not.toContain("<img");
    expect(buildPasswordResetEmail({ name: "Asha", url: "https://roomieflow.in/reset" }).subject).toContain(
      "Reset"
    );
    expect(buildAccountDeletedEmail({ name: "Asha" }).html).toContain("Deleted Member");
  });

  it("anonymizes deleted accounts and scrubs JSON references cleanly", () => {
    expect(buildAnonymizedEmail("usr_123")).toBe("deleted+usr_123@deleted.roomieflow.local");
    expect(stripUserFromRotationOrder(["a", "b", "c"], 2, "b")).toEqual({
      rotationOrder: ["a", "c"],
      nextRotationIndex: 0,
    });
    expect(stripUserFromRotationOrder(["a"], 0, "a")).toEqual({
      rotationOrder: [],
      nextRotationIndex: 0,
    });
    expect(
      stripUserFromBillSplitConfig(
        {
          participantIds: ["a", "b"],
          exactShares: [
            { userId: "a", sharePaise: 500 },
            { userId: "b", sharePaise: 500 },
          ],
          percentageShares: [
            { userId: "a", percentageBps: 5000 },
            { userId: "b", percentageBps: 5000 },
          ],
        },
        "a"
      )
    ).toEqual({
      participantIds: ["b"],
      exactShares: [{ userId: "b", sharePaise: 500 }],
      percentageShares: [{ userId: "b", percentageBps: 5000 }],
    });
  });
});
