import { ForgotPasswordForm } from "@/features/auth/components/auth-recovery-forms";
import { isAuthConfigured } from "@/lib/env";

export const dynamic = "force-dynamic";

export default function ForgotPasswordPage() {
  return <ForgotPasswordForm authConfigured={isAuthConfigured()} />;
}
