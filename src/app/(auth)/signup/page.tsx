import { SignupForm } from "@/features/auth/components/auth-forms";
import { isAuthConfigured, isGoogleOAuthConfigured } from "@/lib/env";

export const dynamic = "force-dynamic";

export default function SignupPage() {
  const authConfigured = isAuthConfigured();
  const googleEnabled = authConfigured && isGoogleOAuthConfigured();

  return <SignupForm authConfigured={authConfigured} googleEnabled={googleEnabled} />;
}
