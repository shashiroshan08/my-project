"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
  MailCheck,
} from "lucide-react";
import { authClient } from "@/lib/auth/client";
import { Card, CardContent } from "@/components/ui/card";
import { Input, Label } from "@/components/ui/input";
import { Button, buttonVariants } from "@/components/ui/button";

export function ForgotPasswordForm({ authConfigured }: { authConfigured: boolean }) {
  const [email, setEmail] = useState("");
  const [requestedEmail, setRequestedEmail] = useState("");
  const [otp, setOtp] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resendAfter, setResendAfter] = useState(0);
  const [now, setNow] = useState(0);
  const lock = useRef(false);

  useEffect(() => {
    if (!requestedEmail || done) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [requestedEmail, done]);

  const requestCode = async (address: string) => {
    if (lock.current || !authConfigured) return;
    setError(null);
    const normalized = address.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)) {
      setError("Enter a valid email address.");
      return;
    }
    lock.current = true;
    setSubmitting(true);
    try {
      const { error: requestError } = await authClient.emailOtp.requestPasswordReset({ email: normalized });
      if (requestError) {
        setError(requestError.status === 429 ? "Too many requests. Please wait before requesting another code." : "Could not request a code right now. Please try again.");
        return;
      }
      setRequestedEmail(normalized);
      setOtp("");
      const requestedAt = Date.now();
      setNow(requestedAt);
      setResendAfter(requestedAt + 60_000);
    } catch {
      setError("Could not connect. Please try again.");
    } finally {
      setSubmitting(false);
      lock.current = false;
    }
  };

  const resetPassword = async (event: React.FormEvent) => {
    event.preventDefault();
    if (lock.current || !requestedEmail) return;
    setError(null);
    if (!/^\d{6}$/.test(otp)) { setError("Enter the 6-digit email code."); return; }
    if (password.length < 8 || password.length > 128) { setError("Use 8 to 128 characters for your password."); return; }
    if (password !== confirmPassword) { setError("Passwords do not match."); return; }
    lock.current = true;
    setSubmitting(true);
    try {
      const { error: resetError } = await authClient.emailOtp.resetPassword({ email: requestedEmail, otp, password });
      if (resetError) {
        setError(resetError.status === 429 || resetError.code === "TOO_MANY_ATTEMPTS"
          ? "Too many attempts. Wait a moment or request a new code."
          : "The code is incorrect or expired. Check your email or request a new code.");
        return;
      }
      setOtp(""); setPassword(""); setConfirmPassword(""); setDone(true);
    } catch {
      setError("Could not connect. Please try again.");
    } finally {
      lock.current = false; setSubmitting(false);
    }
  };

  const resendSeconds = Math.max(0, Math.ceil((resendAfter - now) / 1000));
  return (
    <Card className="shadow-[var(--shadow-elevated)]">
      <CardContent className="p-6 sm:p-8">
        <h2 className="text-2xl font-extrabold tracking-tight text-navy-900">{done ? "Password updated" : "Reset your password"}</h2>
        <p className="mt-1 text-sm text-ink-500">{done ? "Sign in with your new password." : requestedEmail ? "Enter your email code and choose a new password." : "Enter your email to request a 6-digit verification code."}</p>
        {error && <div role="alert" className="mt-4 flex items-start gap-2.5 rounded-xl border border-danger-100 bg-danger-50 p-3 text-xs font-medium text-danger-600"><AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />{error}</div>}
        {!authConfigured && <p role="status" className="mt-4 rounded-xl border border-warning-100 bg-warning-50 p-3 text-xs text-amber-900">Password recovery is temporarily unavailable.</p>}
        {done ? (
          <div className="mt-6 space-y-4">
            <div role="status" className="flex items-start gap-2.5 rounded-xl border border-success-100 bg-success-50 p-4 text-sm text-success-600"><CheckCircle2 className="h-5 w-5 shrink-0" />Your password has been reset. Previous sessions have been signed out.</div>
            <Link href="/login?reset=1" className={buttonVariants({ variant: "primary", className: "h-11 w-full" })}>Sign In <ArrowRight className="h-4 w-4" /></Link>
          </div>
        ) : requestedEmail ? (
          <form onSubmit={resetPassword} className="mt-6 space-y-4" noValidate>
            <div role="status" className="flex items-start gap-2.5 rounded-xl border border-sky-soft-100 bg-sky-soft-50 p-4 text-sm text-navy-900"><MailCheck className="mt-0.5 h-5 w-5 shrink-0" /><span>If an account matches <strong>{requestedEmail}</strong>, a code will arrive in your inbox or spam folder. It expires in 5 minutes.</span></div>
            <div><Label htmlFor="reset-otp">6-digit OTP</Label><Input id="reset-otp" type="text" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={otp} onChange={event => setOtp(event.target.value.replace(/\D/g, "").slice(0, 6))} disabled={submitting} placeholder="000000" required /></div>
            <div><Label htmlFor="otp-password">New password</Label><Input id="otp-password" type="password" autoComplete="new-password" minLength={8} maxLength={128} value={password} onChange={event => setPassword(event.target.value)} disabled={submitting} required /></div>
            <div><Label htmlFor="otp-confirm-password">Confirm new password</Label><Input id="otp-confirm-password" type="password" autoComplete="new-password" maxLength={128} value={confirmPassword} onChange={event => setConfirmPassword(event.target.value)} disabled={submitting} required /></div>
            <Button type="submit" disabled={submitting || !authConfigured} className="h-11 w-full">{submitting ? <><Loader2 className="h-4 w-4 animate-spin" /> Verifying...</> : "Verify OTP & Reset Password"}</Button>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Button type="button" variant="ghost" disabled={submitting || resendSeconds > 0} onClick={() => void requestCode(requestedEmail)}>{resendSeconds ? `Resend in ${resendSeconds}s` : "Resend code"}</Button>
              <Button type="button" variant="ghost" disabled={submitting} onClick={() => { setRequestedEmail(""); setOtp(""); setPassword(""); setConfirmPassword(""); setError(null); }}>Change email</Button>
            </div>
          </form>
        ) : (
          <form onSubmit={event => { event.preventDefault(); void requestCode(email); }} className="mt-6 space-y-4" noValidate>
            <div><Label htmlFor="forgot-email">Email address</Label><Input id="forgot-email" type="email" autoComplete="email" placeholder="arjun@example.in" value={email} onChange={event => setEmail(event.target.value)} disabled={!authConfigured || submitting} required /></div>
            <Button type="submit" className="h-11 w-full" disabled={!authConfigured || submitting}>{submitting ? <><Loader2 className="h-4 w-4 animate-spin" /> Sending code...</> : <>Send OTP <ArrowRight className="h-4 w-4" /></>}</Button>
          </form>
        )}
        {!done && <Link href="/login" className="mt-5 flex items-center justify-center gap-2 text-sm font-semibold text-royal-700 hover:underline"><ArrowLeft className="h-4 w-4" /> Back to Sign In</Link>}
      </CardContent>
    </Card>
  );
}

export function ResetPasswordForm({
  token,
  errorCode,
}: {
  token?: string;
  errorCode?: string;
}) {
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState(false);
  const [formError, setFormError] = useState<string | null>(
    errorCode ? "This password reset link is invalid or has expired." : null
  );
  const redirectTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (redirectTimerRef.current !== null) {
        window.clearTimeout(redirectTimerRef.current);
      }
    };
  }, []);

  const missingToken = !token || Boolean(errorCode);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setFormError(null);

    if (!token) {
      setFormError("This reset link is missing a token. Request a new link.");
      return;
    }

    if (password.length < 8) {
      setFormError("Password must be at least 8 characters long.");
      return;
    }
    if (password.length > 128) {
      setFormError("Password must be 128 characters or fewer.");
      return;
    }
    if (password !== confirmPassword) {
      setFormError("Passwords do not match.");
      return;
    }

    setSubmitting(true);
    try {
      const { error } = await authClient.resetPassword({
        newPassword: password,
        token,
      });

      if (error) {
        setFormError(
          "This reset link is invalid or has expired. Request a fresh link and try again."
        );
        return;
      }

      setDone(true);
      redirectTimerRef.current = window.setTimeout(() => {
        router.push("/login?reset=1");
      }, 1500);
    } catch {
      setFormError("Could not reset your password right now. Please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Card className="shadow-[var(--shadow-elevated)]">
      <CardContent className="p-6 sm:p-8">
        <h2 className="text-2xl font-extrabold tracking-tight text-navy-900">
          Choose a new password
        </h2>
        <p className="mt-1 text-sm text-ink-500">
          Use at least 8 characters. All existing sessions will be signed out.
        </p>

        {done ? (
          <div className="mt-6 space-y-5">
            <div
              role="status"
              className="flex items-start gap-2.5 rounded-xl border border-success-100 bg-success-50 p-4 text-xs text-success-600"
            >
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
              <span>Your password has been updated. Redirecting you to Sign In...</span>
            </div>
            <Link
              href="/login"
              className={buttonVariants({ variant: "primary", className: "h-11 w-full" })}
            >
              Go to Sign In
              <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
        ) : missingToken ? (
          <div className="mt-6 space-y-4">
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-xl border border-danger-100 bg-danger-50 p-4 text-xs text-danger-600"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>
                {formError ??
                  "This password reset link is invalid or has expired. Please request a new one."}
              </span>
            </div>
            <Link
              href="/forgot-password"
              className={buttonVariants({ variant: "primary", className: "h-11 w-full" })}
            >
              Request a New Reset Code
            </Link>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="mt-6 space-y-4" noValidate>
            {formError && (
              <div
                role="alert"
                className="flex items-start gap-2.5 rounded-xl border border-danger-100 bg-danger-50 p-3 text-xs font-medium text-danger-600"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{formError}</span>
              </div>
            )}

            <div>
              <Label htmlFor="reset-password">New password</Label>
              <div className="relative">
                <Input
                  id="reset-password"
                  type={showPassword ? "text" : "password"}
                  autoComplete="new-password"
                  placeholder="Minimum 8 characters"
                  className="pr-10"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  disabled={submitting}
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-pressed={showPassword}
                  aria-label={showPassword ? "Hide passwords" : "Show passwords"}
                  className="absolute right-1.5 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-lg text-ink-500 hover:bg-surface-subtle hover:text-navy-900"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <div>
              <Label htmlFor="reset-confirm">Confirm new password</Label>
              <Input
                id="reset-confirm"
                type={showPassword ? "text" : "password"}
                autoComplete="new-password"
                placeholder="Re-enter your password"
                value={confirmPassword}
                onChange={(event) => setConfirmPassword(event.target.value)}
                disabled={submitting}
                required
              />
            </div>

            <Button type="submit" className="h-11 w-full" disabled={submitting}>
              {submitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Updating password...
                </>
              ) : (
                <>
                  Update Password
                  <ArrowRight className="h-4 w-4" />
                </>
              )}
            </Button>
          </form>
        )}
      </CardContent>
    </Card>
  );
}

export function VerifyEmailStatus({
  verified,
  errorCode,
}: {
  verified: boolean;
  errorCode?: string;
}) {
  const isError = Boolean(errorCode) && !verified;
  const [email, setEmail] = useState("");
  const [sending, setSending] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  async function resend(event: React.FormEvent) {
    event.preventDefault();
    if (sending) return;
    setFeedback(null);
    setSending(true);
    try {
      const { error } = await authClient.sendVerificationEmail({
        email: email.trim().toLowerCase(),
        callbackURL: "/verify-email?verified=1",
      });
      setFeedback(error
        ? "Could not request a link right now. Please wait and try again."
        : "If verification is needed, a new link will be sent. Check your inbox and spam folder.");
    } catch {
      setFeedback("Could not request a link right now. Please try again.");
    } finally {
      setSending(false);
    }
  }

  return (
    <Card className="shadow-[var(--shadow-elevated)]">
      <CardContent className="space-y-5 p-6 text-center sm:p-8">
        <div
          className={`mx-auto flex h-12 w-12 items-center justify-center rounded-2xl ${
            isError
              ? "bg-danger-50 text-danger-600"
              : verified
                ? "bg-success-50 text-success-600"
                : "bg-sky-soft-50 text-royal-700"
          }`}
        >
          {isError ? (
            <AlertCircle className="h-6 w-6" />
          ) : verified ? (
            <CheckCircle2 className="h-6 w-6" />
          ) : (
            <MailCheck className="h-6 w-6" />
          )}
        </div>

        <div>
          <h2 className="text-2xl font-extrabold tracking-tight text-navy-900">
            {isError
              ? "Verification link invalid"
              : verified
                ? "Email verified"
                : "Check your inbox"}
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-ink-500">
            {isError
              ? "This verification link may have expired or is invalid. Request a fresh link below."
              : verified
                ? "Thanks for verifying your email address. Your RoomieFlow account is ready to go."
                : "If a verification link is needed, check your inbox and spam folder. Open it within 1 hour to confirm your account."}
          </p>
        </div>

        {!verified && (
          <form onSubmit={resend} className="space-y-2 text-left">
            <Label htmlFor="verify-resend-email">Email address</Label>
            <Input id="verify-resend-email" type="email" autoComplete="email" required
              value={email} onChange={(event) => setEmail(event.target.value)} disabled={sending} />
            <Button type="submit" variant="outline" className="w-full" disabled={sending || !email.trim()}>
              {sending ? "Requesting link..." : "Resend verification link"}
            </Button>
            {feedback && <p role="status" className="text-xs text-ink-600">{feedback}</p>}
          </form>
        )}

        <Link
          href={verified ? "/dashboard" : "/login"}
          className={buttonVariants({ variant: "primary", className: "h-11 w-full" })}
        >
          {verified ? "Continue to Dashboard" : "Go to Sign In"}
          <ArrowRight className="h-4 w-4" />
        </Link>
        {!verified && (
          <p className="text-sm text-ink-500">
            Already have an account?{" "}
            <Link href="/login" className="font-semibold text-royal-700 hover:underline">Sign in</Link>
            {" or "}
            <Link href="/forgot-password" className="font-semibold text-royal-700 hover:underline">reset your password</Link>.
          </p>
        )}
      </CardContent>
    </Card>
  );
}
