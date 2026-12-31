"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertCircle, ArrowRight, CheckCircle2, Eye, EyeOff, Info, Loader2 } from "lucide-react";
import { authClient } from "@/lib/auth/client";
import { getSafeRedirectPath } from "@/lib/security/redirect";
import { loginSchema, signupSchema } from "@/features/auth/schemas";
import { Card, CardContent } from "@/components/ui/card";
import { Input, Label } from "@/components/ui/input";
import { Button, buttonVariants } from "@/components/ui/button";

function extractErrorMessage(error: unknown, fallback: string): string {
  if (error && typeof error === "object" && "message" in error) {
    const msg = (error as { message?: unknown }).message;
    if (typeof msg === "string" && msg.trim().length > 0) {
      return msg;
    }
  }
  return fallback;
}

function mapOAuthErrorMessage(code?: string): string | null {
  if (!code) return null;
  switch (code) {
    case "access_denied":
      return "Sign-in was cancelled. Please try again when ready.";
    case "account_not_linked":
      return "An account already exists with this email. Verify your email and sign in with your password first to link it.";
    case "email_not_verified":
      return "Your email address must be verified before signing in.";
    default:
      return "Could not complete Google sign-in. Please try again or use email and password.";
  }
}

function GoogleIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className="h-4 w-4 shrink-0">
      <path
        fill="#4285F4"
        d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z"
      />
      <path
        fill="#FBBC05"
        d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"
      />
    </svg>
  );
}

function GoogleSignInSection({
  callbackURL,
  disabled,
  onError,
}: {
  callbackURL: string;
  disabled: boolean;
  onError: (msg: string) => void;
}) {
  const [loading, setLoading] = useState(false);

  const handleGoogle = async () => {
    if (disabled || loading) return;
    setLoading(true);
    try {
      const { error } = await authClient.signIn.social({
        provider: "google",
        callbackURL,
        errorCallbackURL: "/login?error=oauth_failed",
      });
      if (error) {
        onError("Could not start Google sign-in. Please try again.");
        setLoading(false);
      }
    } catch {
      onError("Could not reach the authentication server. Please try again.");
      setLoading(false);
    }
  };

  return (
    <div className="mt-5 space-y-4">
      <Button
        type="button"
        variant="outline"
        className="h-11 w-full bg-white text-navy-900 hover:bg-surface-muted"
        disabled={disabled || loading}
        onClick={() => void handleGoogle()}
      >
        {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <GoogleIcon />}
        <span>{loading ? "Redirecting..." : "Continue with Google"}</span>
      </Button>
      <div className="flex items-center gap-3 text-[11px] font-medium uppercase tracking-wider text-ink-400">
        <span className="h-px flex-1 bg-border" />
        <span>or with email</span>
        <span className="h-px flex-1 bg-border" />
      </div>
    </div>
  );
}

export function LoginForm({
  authConfigured,
  googleEnabled = false,
  nextPath,
  oauthError,
  resetSuccess = false,
  sessionExpired = false,
}: {
  authConfigured: boolean;
  googleEnabled?: boolean;
  nextPath?: string;
  oauthError?: string;
  resetSuccess?: boolean;
  sessionExpired?: boolean;
}) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(mapOAuthErrorMessage(oauthError));
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const target = getSafeRedirectPath(nextPath, "/dashboard");

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setFormError(null);
    setFieldErrors({});

    const parsed = loginSchema.safeParse({ email, password });
    if (!parsed.success) {
      const nextErrors: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const key = String(issue.path[0] ?? "form");
        if (!nextErrors[key]) nextErrors[key] = issue.message;
      }
      setFieldErrors(nextErrors);
      return;
    }

    setSubmitting(true);
    try {
      const { error } = await authClient.signIn.email({
        email: parsed.data.email,
        password: parsed.data.password,
      });

      if (error) {
        if (error.code === "EMAIL_NOT_VERIFIED") {
          router.push("/verify-email");
          return;
        }
        setFormError(extractErrorMessage(error, "Invalid email or password."));
        return;
      }

      router.push(target);
      router.refresh();
    } catch {
      setFormError("Could not reach the authentication server. Please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Card className="shadow-[var(--shadow-elevated)]">
      <CardContent className="p-6 sm:p-8">
        <h2 className="text-2xl font-extrabold tracking-tight text-navy-900">Welcome back</h2>
        <p className="mt-1 text-sm text-ink-500">
          Sign in to manage your flat&apos;s expenses, bills, and household tasks.
        </p>

        {!authConfigured && (
          <div className="mt-5 flex items-start gap-2.5 rounded-xl border border-warning-100 bg-warning-50 p-3 text-xs text-amber-900">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-warning-600" />
            <span>
              <strong>Neon setup required:</strong> Add{" "}
              <code className="font-mono font-semibold">DATABASE_URL</code> and{" "}
              <code className="font-mono font-semibold">BETTER_AUTH_SECRET</code> in{" "}
              <code className="font-mono font-semibold">.env.local</code>, push the schema,
              and restart the dev server.
            </span>
          </div>
        )}

        {sessionExpired && !resetSuccess && !formError && (
          <div
            role="status"
            className="mt-5 flex items-start gap-2.5 rounded-xl border border-sky-soft-200 bg-sky-soft-50 p-3 text-xs font-medium text-royal-800"
          >
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-royal-700" />
            <span>Your session expired or was signed out. Please sign in again.</span>
          </div>
        )}

        {resetSuccess && !formError && (
          <div
            role="status"
            className="mt-5 flex items-start gap-2.5 rounded-xl border border-success-100 bg-success-50 p-3 text-xs font-medium text-success-600"
          >
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
            <span>Your password has been updated. Sign in with your new password.</span>
          </div>
        )}

        {formError && (
          <div
            role="alert"
            className="mt-5 flex items-start gap-2.5 rounded-xl border border-danger-100 bg-danger-50 p-3 text-xs font-medium text-danger-600"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{formError}</span>
          </div>
        )}

        {googleEnabled && (
          <GoogleSignInSection
            callbackURL={target}
            disabled={!authConfigured || submitting}
            onError={setFormError}
          />
        )}

        <form onSubmit={handleSubmit} className="mt-6 space-y-4" noValidate>
          <div>
            <Label htmlFor="login-email">Email address</Label>
            <Input
              id="login-email"
              type="email"
              autoComplete="email"
              placeholder="arjun@example.in"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              disabled={!authConfigured || submitting}
              required
            />
            {fieldErrors.email && (
              <p className="mt-1 text-xs font-medium text-danger-600">{fieldErrors.email}</p>
            )}
          </div>

          <div>
            <div className="mb-1 flex items-center justify-between gap-2">
              <Label htmlFor="login-password" className="mb-0">
                Password
              </Label>
              <Link
                href="/forgot-password"
                className="text-xs font-semibold text-royal-700 hover:underline"
              >
                Forgot password?
              </Link>
            </div>
            <div className="relative">
              <Input
                id="login-password"
                type={showPassword ? "text" : "password"}
                autoComplete="current-password"
                placeholder="••••••••"
                className="pr-10"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                disabled={!authConfigured || submitting}
                required
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                disabled={!authConfigured || submitting}
                aria-pressed={showPassword}
                aria-label={showPassword ? "Hide password" : "Show password"}
                className="absolute right-1 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-lg text-ink-500 hover:bg-surface-subtle hover:text-navy-900 disabled:pointer-events-none disabled:opacity-40"
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
            {fieldErrors.password && (
              <p className="mt-1 text-xs font-medium text-danger-600">{fieldErrors.password}</p>
            )}
          </div>

          {authConfigured ? (
            <Button type="submit" className="h-11 w-full" disabled={submitting}>
              {submitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Signing in...
                </>
              ) : (
                <>
                  Sign In
                  <ArrowRight className="h-4 w-4" />
                </>
              )}
            </Button>
          ) : (
            <Link
              href="/dashboard"
              className={buttonVariants({ variant: "primary", className: "h-11 w-full" })}
            >
              Preview Workspace Shell
              <ArrowRight className="h-4 w-4" />
            </Link>
          )}
        </form>

        <p className="mt-6 text-center text-xs text-ink-500">
          New to RoomieFlow?{" "}
          <Link
            href={nextPath ? `/signup?next=${encodeURIComponent(target)}` : "/signup"}
            className="font-semibold text-royal-700 hover:underline"
          >
            Create an account
          </Link>
        </p>
      </CardContent>
    </Card>
  );
}

export function SignupForm({
  authConfigured,
  googleEnabled = false,
  nextPath,
}: {
  authConfigured: boolean;
  googleEnabled?: boolean;
  nextPath?: string;
}) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [verificationPending, setVerificationPending] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const target = getSafeRedirectPath(nextPath, "/dashboard");

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setFormError(null);
    setFieldErrors({});

    const parsed = signupSchema.safeParse({ name, email, password });
    if (!parsed.success) {
      const nextErrors: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const key = String(issue.path[0] ?? "form");
        if (!nextErrors[key]) nextErrors[key] = issue.message;
      }
      setFieldErrors(nextErrors);
      return;
    }

    setSubmitting(true);
    try {
      const { data, error } = await authClient.signUp.email({
        name: parsed.data.name,
        email: parsed.data.email,
        password: parsed.data.password,
        callbackURL: "/verify-email?verified=1",
      });

      if (error) {
        setFormError(
          extractErrorMessage(error, "Could not create your account. Please try again.")
        );
        return;
      }

      // Better Auth deliberately returns no session token until email ownership is verified.
      if (!data?.token) {
        setPassword("");
        setVerificationPending(true);
        return;
      }
      router.push(target);
      router.refresh();
    } catch {
      setFormError("Could not reach the authentication server. Please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Card className="shadow-[var(--shadow-elevated)]">
      <CardContent className="p-6 sm:p-8">
        <h2 className="text-2xl font-extrabold tracking-tight text-navy-900">
          Create your account
        </h2>
        <p className="mt-1 text-sm text-ink-500">
          Set up your flat, hostel room, or PG in under a minute.
        </p>

        {!authConfigured && (
          <div className="mt-5 flex items-start gap-2.5 rounded-xl border border-warning-100 bg-warning-50 p-3 text-xs text-amber-900">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-warning-600" />
            <span>
              <strong>Neon setup required:</strong> Add{" "}
              <code className="font-mono font-semibold">DATABASE_URL</code> and{" "}
              <code className="font-mono font-semibold">BETTER_AUTH_SECRET</code> in{" "}
              <code className="font-mono font-semibold">.env.local</code> to enable account
              registration.
            </span>
          </div>
        )}

        {formError && (
          <div
            role="alert"
            className="mt-5 flex items-start gap-2.5 rounded-xl border border-danger-100 bg-danger-50 p-3 text-xs font-medium text-danger-600"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{formError}</span>
          </div>
        )}

        {googleEnabled && !verificationPending && (
          <GoogleSignInSection
            callbackURL={target}
            disabled={!authConfigured || submitting}
            onError={setFormError}
          />
        )}

        {verificationPending && (
          <div className="mt-6 space-y-4">
            <div role="status" className="space-y-2 rounded-xl border border-sky-soft-100 bg-sky-soft-50 p-4 text-sm text-navy-900">
              <h3 className="font-semibold">Check your email</h3>
              <p>If your email needs verification, open the link sent to your inbox (or spam folder).</p>
              <p>Account already exists? Sign in or reset your password instead of creating another account.</p>
            </div>
            <Link href={nextPath ? `/login?next=${encodeURIComponent(target)}` : "/login"}
              className={buttonVariants({ variant: "primary", className: "h-11 w-full" })}>
              Sign in
            </Link>
            <Link href="/forgot-password" className={buttonVariants({ variant: "outline", className: "h-11 w-full" })}>
              Forgot password
            </Link>
            <Link href="/verify-email" className="block text-center text-sm font-semibold text-royal-700 hover:underline">
              Resend verification link
            </Link>
            <Button type="button" variant="ghost" className="w-full" onClick={() => { setVerificationPending(false); setEmail(""); }}>
              Use a different email
            </Button>
          </div>
        )}

        <form hidden={verificationPending} onSubmit={handleSubmit} className="mt-6 space-y-4" noValidate>
          <div>
            <Label htmlFor="signup-name">Full name</Label>
            <Input
              id="signup-name"
              type="text"
              autoComplete="name"
              placeholder="Arjun Mehta"
              value={name}
              onChange={(event) => setName(event.target.value)}
              disabled={!authConfigured || submitting}
              required
            />
            {fieldErrors.name && (
              <p className="mt-1 text-xs font-medium text-danger-600">{fieldErrors.name}</p>
            )}
          </div>

          <div>
            <Label htmlFor="signup-email">Email address</Label>
            <Input
              id="signup-email"
              type="email"
              autoComplete="email"
              placeholder="arjun@example.in"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              disabled={!authConfigured || submitting}
              required
            />
            {fieldErrors.email && (
              <p className="mt-1 text-xs font-medium text-danger-600">{fieldErrors.email}</p>
            )}
          </div>

          <div>
            <Label htmlFor="signup-password">Password</Label>
            <div className="relative">
              <Input
                id="signup-password"
                type={showPassword ? "text" : "password"}
                autoComplete="new-password"
                placeholder="Minimum 8 characters"
                className="pr-10"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                disabled={!authConfigured || submitting}
                required
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                disabled={!authConfigured || submitting}
                aria-pressed={showPassword}
                aria-label={showPassword ? "Hide password" : "Show password"}
                className="absolute right-1 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-lg text-ink-500 hover:bg-surface-subtle hover:text-navy-900 disabled:pointer-events-none disabled:opacity-40"
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
            {fieldErrors.password && (
              <p className="mt-1 text-xs font-medium text-danger-600">{fieldErrors.password}</p>
            )}
          </div>

          {authConfigured ? (
            <Button type="submit" className="h-11 w-full" disabled={submitting}>
              {submitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Creating account...
                </>
              ) : (
                <>
                  Create Account
                  <ArrowRight className="h-4 w-4" />
                </>
              )}
            </Button>
          ) : (
            <Link
              href="/dashboard"
              className={buttonVariants({ variant: "primary", className: "h-11 w-full" })}
            >
              Preview Dashboard
              <ArrowRight className="h-4 w-4" />
            </Link>
          )}
        </form>

        {!verificationPending && <p className="mt-6 text-center text-xs text-ink-500">
          Already have an account?{" "}
          <Link
            href={nextPath ? `/login?next=${encodeURIComponent(target)}` : "/login"}
            className="font-semibold text-royal-700 hover:underline"
          >
            Sign in
          </Link>
        </p>}
      </CardContent>
    </Card>
  );
}
