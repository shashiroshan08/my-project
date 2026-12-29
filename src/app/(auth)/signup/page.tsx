import { SignupForm } from "@/features/auth/components/auth-forms";
import { isAuthConfigured, isGoogleOAuthConfigured } from "@/lib/env";

export const dynamic = "force-dynamic";

export default async function SignupPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  const params = await searchParams;
  const authConfigured = isAuthConfigured();
  const googleEnabled = authConfigured && isGoogleOAuthConfigured();

  return (
    <SignupForm
      authConfigured={authConfigured}
      googleEnabled={googleEnabled}
      nextPath={params.next}
    />
  );
}
