import { describe, expect, it } from "vitest";
import {
  ACCOUNT_LINKING_POLICY,
  evaluateOAuthAccountLink,
} from "@/lib/auth/account-linking";

describe("Google OAuth account linking policy", () => {
  it("keeps allowDifferentEmails disabled and trustedProviders empty so provider verification is mandatory", () => {
    expect(ACCOUNT_LINKING_POLICY.enabled).toBe(true);
    expect(ACCOUNT_LINKING_POLICY.allowDifferentEmails).toBe(false);
    expect(ACCOUNT_LINKING_POLICY.requireLocalEmailVerified).toBe(false);
    expect(ACCOUNT_LINKING_POLICY.trustedProviders).toEqual([]);
  });

  it("allows linking when Google confirms a verified email matching the existing account", () => {
    expect(
      evaluateOAuthAccountLink({
        providerId: "google",
        localEmail: "arjun@example.in",
        providerEmail: "  Arjun@Example.IN ",
        providerEmailVerified: true,
      })
    ).toEqual({ allowed: true });
  });

  it("rejects linking when Google reports an unverified email", () => {
    expect(
      evaluateOAuthAccountLink({
        providerId: "google",
        localEmail: "arjun@example.in",
        providerEmail: "arjun@example.in",
        providerEmailVerified: false,
      })
    ).toEqual({ allowed: false, reason: "email_not_verified" });
  });

  it("rejects linking when Google returns a different email address", () => {
    expect(
      evaluateOAuthAccountLink({
        providerId: "google",
        localEmail: "arjun@example.in",
        providerEmail: "other@example.in",
        providerEmailVerified: true,
      })
    ).toEqual({ allowed: false, reason: "email_mismatch" });
  });

  it("rejects linking from unapproved providers or when linking is disabled", () => {
    expect(
      evaluateOAuthAccountLink({
        providerId: "unknown-oauth",
        localEmail: "arjun@example.in",
        providerEmail: "arjun@example.in",
        providerEmailVerified: true,
      })
    ).toEqual({ allowed: false, reason: "provider_not_allowed" });

    expect(
      evaluateOAuthAccountLink({
        providerId: "google",
        localEmail: "arjun@example.in",
        providerEmail: "arjun@example.in",
        providerEmailVerified: true,
        policy: { enabled: false, allowDifferentEmails: false },
      })
    ).toEqual({ allowed: false, reason: "linking_disabled" });
  });
});
