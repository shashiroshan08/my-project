export type AccountLinkRejectionReason =
  | "linking_disabled"
  | "provider_not_allowed"
  | "email_not_verified"
  | "email_mismatch";

export interface AccountLinkDecision {
  allowed: boolean;
  reason?: AccountLinkRejectionReason;
}

/**
 * Hardened Better Auth account-linking policy for RoomieFlow.
 *
 * Why `trustedProviders` is intentionally empty (`[]`):
 * In Better Auth 1.7.x, `link-account.mjs` checks:
 *   `(!isTrustedProvider && !userInfo.emailVerified) || (requireLocalEmailVerified && !dbUser.emailVerified)`
 *
 * Putting `"google"` in `trustedProviders` would skip checking Google's `email_verified` claim!
 * Leaving `trustedProviders: []` while setting `requireLocalEmailVerified: false` achieves the
 * exact secure behavior we want:
 *   - Existing email/password user (even if created before transactional email was configured)
 *     + Google confirms SAME email with `email_verified === true`  -> ALLOWED & linked (password preserved).
 *   - Google reports `email_verified === false` (or missing)       -> REJECTED.
 *   - Google email differs from existing account email             -> REJECTED (`allowDifferentEmails: false`).
 */
export const ACCOUNT_LINKING_POLICY = {
  enabled: true,
  trustedProviders: [] as string[],
  requireLocalEmailVerified: false,
  allowDifferentEmails: false,
} as const;

const ALLOWED_IMPLICIT_LINK_PROVIDERS = new Set(["google"]);

/**
 * Defense-in-depth validator used by Better Auth's `user.validateUserInfo` hook
 * and unit tests for OAuth account linking decisions.
 */
export function evaluateOAuthAccountLink(params: {
  providerId: string;
  localEmail: string;
  providerEmail: string;
  providerEmailVerified: boolean;
  policy?: {
    enabled: boolean;
    allowDifferentEmails: boolean;
  };
}): AccountLinkDecision {
  const policy = params.policy ?? ACCOUNT_LINKING_POLICY;

  if (!policy.enabled) {
    return { allowed: false, reason: "linking_disabled" };
  }

  if (!ALLOWED_IMPLICIT_LINK_PROVIDERS.has(params.providerId)) {
    return { allowed: false, reason: "provider_not_allowed" };
  }

  if (params.providerEmailVerified !== true) {
    return { allowed: false, reason: "email_not_verified" };
  }

  const localNorm = params.localEmail.trim().toLowerCase();
  const providerNorm = params.providerEmail.trim().toLowerCase();
  if (
    !policy.allowDifferentEmails &&
    (!localNorm || !providerNorm || localNorm !== providerNorm)
  ) {
    return { allowed: false, reason: "email_mismatch" };
  }

  return { allowed: true };
}
