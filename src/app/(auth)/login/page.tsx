import { LoginForm } from "@/features/auth/components/auth-forms";
import { isAuthConfigured, isGoogleOAuthConfigured } from "@/lib/env";

export const dynamic = "force-dynamic";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string; error?: string; reset?: string; session?: string }>;
}) {
  const params = await searchParams;
  const authConfigured = isAuthConfigured();
  const googleEnabled = authConfigured && isGoogleOAuthConfigured();

  return (
    <LoginForm
      authConfigured={authConfigured}
      googleEnabled={googleEnabled}
      nextPath={params.next}
      oauthError={params.error}
      resetSuccess={params.reset === "1"}
      sessionExpired={params.session === "expired"}
    />
  );
}
