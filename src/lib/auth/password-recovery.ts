import { createHmac } from "node:crypto";
import { emailOTP } from "better-auth/plugins";
import { APIError, createAuthMiddleware } from "better-auth/api";
import type { RateLimitRule } from "@/lib/security/rate-limit-core";

// Recovery is deliberately the only new public auth flow. Normal sign-in,
// verification links and the existing app's reset-link route stay intact.
export const DISABLED_PASSWORD_OTP_PATHS = [
  "/email-otp/send-verification-otp",
  "/email-otp/check-verification-otp",
  "/email-otp/verify-email",
  "/sign-in/email-otp",
  "/forget-password/email-otp",
  "/email-otp/request-email-change",
  "/email-otp/change-email",
];

export function passwordRecoveryPlugin(secret: string, send: (input: { email: string; otp: string }) => Promise<void>) {
  return emailOTP({
    otpLength: 6,
    expiresIn: 300,
    allowedAttempts: 3,
    disableSignUp: true,
    resendStrategy: "rotate",
    storeOTP: {
      async hash(otp) {
        // Keyed digest prevents trivial offline enumeration of six-digit codes.
        return createHmac("sha256", secret).update("roomieflow-password-recovery-v1\0").update(otp).digest("hex");
      },
    },
    async sendVerificationOTP({ email, otp, type }) {
      if (type === "forget-password") await send({ email, otp });
    },
  });
}

// Runs inside Better Auth, after its HTTP per-IP rate limit. No alternate URL
// spelling or direct auth endpoint call can bypass the per-address protection.
export function passwordRecoveryRateLimitPlugin(consume: (params: {
  namespace: string; identifier: string; rule: RateLimitRule; failMode: "throw";
}) => Promise<{ allowed: boolean; retryAfterSeconds: number }>) {
  return {
    id: "roomieflow-password-recovery-rate-limit",
    hooks: { before: [{
      matcher: (ctx: {path?: string}) => ctx.path === "/email-otp/request-password-reset" || ctx.path === "/email-otp/reset-password",
      handler: createAuthMiddleware(async (ctx) => {
        const requesting = ctx.path === "/email-otp/request-password-reset";
        const email = typeof ctx.body?.email === "string" ? ctx.body.email.trim().toLowerCase() : "";
        if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
          throw new APIError("BAD_REQUEST", { message: "Enter a valid email address." });
        }
        async function take(namespace: string, windowSeconds: number, max: number) {
          const result = await consume({ namespace, identifier: email, rule: { windowSeconds, max }, failMode: "throw" }).catch(() => null);
          if (!result) {
            ctx.setHeader("Retry-After", "30");
            throw new APIError("SERVICE_UNAVAILABLE", { message: "Service temporarily unavailable. Please try again shortly." }, { "Retry-After": "30", "Cache-Control": "no-store" });
          }
          if (!result.allowed) {
            ctx.setHeader("Retry-After", String(result.retryAfterSeconds));
            throw new APIError("TOO_MANY_REQUESTS", { message: "Too many requests. Please wait and try again." }, { "Retry-After": String(result.retryAfterSeconds), "Cache-Control": "no-store" });
          }
        }
        if (requesting) await take("password-otp-cooldown", 60, 1);
        await take(requesting ? "password-otp-send" : "password-otp-attempt", 900, requesting ? 5 : 8);
      }),
    }] },
  };
}
