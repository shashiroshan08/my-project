import "server-only";
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { betterAuth } from "better-auth";
import { expo } from "@better-auth/expo";
import { DISABLED_PASSWORD_OTP_PATHS, passwordRecoveryPlugin, passwordRecoveryRateLimitPlugin } from "@/lib/auth/password-recovery";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { nextCookies } from "better-auth/next-js";
import { after } from "next/server";
import { isTransientDbConnection } from "@/lib/api/transient-db";
import { getDb, schema } from "@/lib/db";
import {
  ACCOUNT_LINKING_POLICY,
  evaluateOAuthAccountLink,
} from "@/lib/auth/account-linking";
import {
  buildTrustedOrigins,
  MOBILE_APP_SCHEME,
} from "@/lib/auth/trusted-origins";
import {
  getEmailProvider,
  shouldEnforceEmailVerification,
} from "@/lib/email/provider";
import {
  buildPasswordResetEmail,
  buildPasswordResetOtpEmail,
  buildVerificationEmail,
} from "@/lib/email/templates";
import { getServerEnv, isGoogleOAuthConfigured } from "@/lib/env";
import {
  checkRateLimit,
  RATE_LIMIT_POLICIES,
} from "@/lib/security/rate-limit";

export const AUTH_COOKIE_PREFIX = "roomieflow";
export { MOBILE_APP_SCHEME };

/**
 * Seeds idempotent real onboarding notifications for newly created accounts.
 * Uses unique (user_id, dedupe_key) so duplicates or resets can never occur.
 */
export async function seedOnboardingNotifications(userId: string): Promise<void> {
  const db = getDb();
  const now = new Date();

  const initialRows = [
    {
      id: randomUUID(),
      userId,
      type: "SYSTEM" as const,
      title: "Welcome to RoomieFlow",
      body: "Your account is live and protected with encrypted sessions. Explore your dashboard or customize your profile.",
      dedupeKey: "onboarding-welcome",
      createdAt: now,
    },
    {
      id: randomUUID(),
      userId,
      type: "SETTLEMENT" as const,
      title: "Add your UPI ID for settlements",
      body: "Open Settings to save your UPI handle so flatmates can reimburse you cleanly using simplified settlements.",
      dedupeKey: "onboarding-upi",
      createdAt: new Date(now.getTime() - 1000 * 60),
    },
    {
      id: randomUUID(),
      userId,
      type: "ROOM" as const,
      title: "Create or join your shared flat",
      body: "Head to Rooms & Members to set up a flat, invite roommates, and start tracking shared expenses, bills, and household tasks.",
      dedupeKey: "onboarding-notifications-live",
      createdAt: new Date(now.getTime() - 1000 * 120),
    },
  ];

  await db
    .insert(schema.notifications)
    .values(initialRows)
    .onConflictDoNothing({
      target: [schema.notifications.userId, schema.notifications.dedupeKey],
    });
}

function createAuthInstance() {
  const env = getServerEnv();
  const db = getDb();
  const isProduction = process.env.NODE_ENV === "production";
  const googleEnabled = isGoogleOAuthConfigured();
  const enforceEmailVerification = shouldEnforceEmailVerification();

  return betterAuth({
    appName: "RoomieFlow",
    ...(isProduction ? {
      logger: {
        level: "warn" as const,
        log: (level: string, _message: string, ...args: unknown[]) => {
          // Better Auth errors may contain SQL parameters/session tokens. Log a
          // fixed event classification instead of raw messages, args or stacks.
          const entry = JSON.stringify({ event: "roomieflow.auth", level, transientDb: args.some(isTransientDbConnection) });
          if (level === "error") console.error(entry);
          else console.warn(entry);
        },
      },
    } : {}),
    baseURL: env.BETTER_AUTH_URL,
    secret: env.BETTER_AUTH_SECRET,
    trustedOrigins: buildTrustedOrigins({
      baseUrl: env.BETTER_AUTH_URL,
      nodeEnv: process.env.NODE_ENV,
      vercelEnv: process.env.VERCEL_ENV,
      vercelDeploymentHost: process.env.VERCEL_URL,
    }),
    disabledPaths: DISABLED_PASSWORD_OTP_PATHS,
    database: drizzleAdapter(db, {
      provider: "pg",
      schema: {
        user: schema.user,
        session: schema.session,
        account: schema.account,
        verification: schema.verification,
        rateLimit: schema.rateLimit,
      },
    }),
    ...(googleEnabled
      ? {
          socialProviders: {
            google: {
              clientId: process.env.GOOGLE_CLIENT_ID!.trim(),
              clientSecret: process.env.GOOGLE_CLIENT_SECRET!.trim(),
              prompt: "select_account" as const,
              requireEmailVerification: enforceEmailVerification,
            },
          },
        }
      : {}),
    account: {
      accountLinking: {
        enabled: ACCOUNT_LINKING_POLICY.enabled,
        // Keep trustedProviders empty so Better Auth enforces provider `emailVerified === true`
        // During mandatory verification, local email must be verified too (prevents
        // an unverified credential account from becoming active through Google linking).
        trustedProviders: ACCOUNT_LINKING_POLICY.trustedProviders,
        requireLocalEmailVerified: enforceEmailVerification || ACCOUNT_LINKING_POLICY.requireLocalEmailVerified,
        allowDifferentEmails: ACCOUNT_LINKING_POLICY.allowDifferentEmails,
      },
    },
    user: {
      // Defense-in-depth gate: reject any OAuth link attempt unless Google confirms
      // a verified email matching the existing local account's email address.
      async validateUserInfo({ user: candidate, source }) {
        if (source.method !== "oauth" || source.action !== "link-account") {
          return;
        }
        if (!candidate.id) {
          return {
            error: "account_not_linked",
            errorDescription: "Unable to verify account identity for linking.",
          };
        }
        const providerId = source.oauth?.providerId ?? "";
        const localRows = await db
          .select({ email: schema.user.email })
          .from(schema.user)
          .where(eq(schema.user.id, candidate.id))
          .limit(1);

        const localEmail = localRows[0]?.email ?? "";
        const decision = evaluateOAuthAccountLink({
          providerId,
          localEmail,
          providerEmail: candidate.email ?? "",
          providerEmailVerified: candidate.emailVerified === true,
        });

        if (!decision.allowed) {
          return {
            error: "account_not_linked",
            errorDescription:
              decision.reason === "email_mismatch"
                ? "Google account email does not match your existing account email."
                : "A verified Google email address is required to link your account.",
          };
        }
      },
    },
    emailAndPassword: {
      enabled: true,
      minPasswordLength: 8,
      maxPasswordLength: 128,
      autoSignIn: true,
      requireEmailVerification: enforceEmailVerification,
      resetPasswordTokenExpiresIn: 1800, // 30 minutes
      revokeSessionsOnPasswordReset: true,
      async sendResetPassword({ user: targetUser, url }) {
        const rendered = buildPasswordResetEmail({ name: targetUser.name, url });
        await getEmailProvider().send({
          to: targetUser.email,
          subject: rendered.subject,
          html: rendered.html,
          text: rendered.text,
        });
      },
    },
    emailVerification: {
      sendOnSignUp: true,
      sendOnSignIn: enforceEmailVerification,
      autoSignInAfterVerification: true,
      expiresIn: 3600, // 1 hour
      async sendVerificationEmail({ user: targetUser, url }) {
        const rendered = buildVerificationEmail({ name: targetUser.name, url });
        await getEmailProvider().send({
          to: targetUser.email,
          subject: rendered.subject,
          html: rendered.html,
          text: rendered.text,
        });
      },
    },
    session: {
      expiresIn: 60 * 60 * 24 * 7, // 7 days
      updateAge: 60 * 60 * 24, // Rotate session age daily
      cookieCache: {
        enabled: true,
        maxAge: 60 * 5, // 5-minute signed cookie cache (bypassed on sensitive actions)
      },
    },
    // Distributed PostgreSQL-backed rate limiting (atomic, multi-instance safe).
    // Fails closed via `failMode: "throw"` if the database is unreachable.
    rateLimit: {
      enabled: true,
      window: RATE_LIMIT_POLICIES.authDefault.windowSeconds,
      max: RATE_LIMIT_POLICIES.authDefault.max,
      storage: "database",
      customStorage: {
        async consume(key, rule) {
          const result = await checkRateLimit({
            namespace: "auth",
            identifier: key,
            rule: { windowSeconds: rule.window, max: rule.max },
            failMode: "throw",
          });
          return {
            allowed: result.allowed,
            retryAfter: result.allowed ? null : result.retryAfterSeconds,
          };
        },
      },
      customRules: {
        "/sign-in/email": {
          window: RATE_LIMIT_POLICIES.authSignIn.windowSeconds,
          max: RATE_LIMIT_POLICIES.authSignIn.max,
        },
        "/sign-up/email": {
          window: RATE_LIMIT_POLICIES.authSignUp.windowSeconds,
          max: RATE_LIMIT_POLICIES.authSignUp.max,
        },
        "/request-password-reset": {
          window: RATE_LIMIT_POLICIES.authPasswordReset.windowSeconds,
          max: RATE_LIMIT_POLICIES.authPasswordReset.max,
        },
        "/send-verification-email": {
          window: RATE_LIMIT_POLICIES.authEmailVerification.windowSeconds,
          max: RATE_LIMIT_POLICIES.authEmailVerification.max,
        },
      },
    },
    databaseHooks: {
      session: {
        create: {
          before: async (sessionData) => {
            const dbInstance = getDb();
            const rows = await dbInstance
              .select({ deletedAt: schema.user.deletedAt })
              .from(schema.user)
              .where(eq(schema.user.id, sessionData.userId))
              .limit(1);
            if (!rows[0] || rows[0].deletedAt !== null) {
              return false;
            }
            return { data: sessionData };
          },
        },
      },
      user: {
        create: {
          after: async (createdUser) => {
            try {
              await seedOnboardingNotifications(createdUser.id);
            } catch {
              // Non-blocking: account creation must still succeed if seed fails transiently
            }
          },
        },
      },
    },
    advanced: {
      cookiePrefix: AUTH_COOKIE_PREFIX,
      useSecureCookies: isProduction,
      defaultCookieAttributes: {
        httpOnly: true,
        sameSite: "lax",
        secure: isProduction,
      },
    },
    // Put `nextCookies()` last so hooks from `expo()` forward all Set-Cookie headers cleanly.
    plugins: [
      passwordRecoveryRateLimitPlugin(checkRateLimit),
      passwordRecoveryPlugin(env.BETTER_AUTH_SECRET, async ({ email, otp }) => {
        const rendered = buildPasswordResetOtpEmail({ otp });
        // Return the same public response whether or not an account exists.
        // Next.js after() keeps the serverless request alive for email delivery.
        after(async () => {
          try { await getEmailProvider().send({ to: email, ...rendered }); }
          catch { console.error(JSON.stringify({ event: "roomieflow.auth.otp-delivery-failed" })); }
        });
      }),
      expo(),
      nextCookies(),
    ],
  });
}

type BetterAuthInstance = ReturnType<typeof createAuthInstance>;

declare global {
  var __roomieflowAuth: BetterAuthInstance | undefined;
}

/**
 * Lazily initializes and caches the Better Auth server instance in BOTH dev and production.
 */
export function getAuth(): BetterAuthInstance {
  if (globalThis.__roomieflowAuth) return globalThis.__roomieflowAuth;
  const instance = createAuthInstance();
  globalThis.__roomieflowAuth = instance;
  return instance;
}

export type AuthSession = BetterAuthInstance["$Infer"]["Session"];
