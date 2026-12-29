import { ResetPasswordForm } from "@/features/auth/components/auth-recovery-forms";

export const dynamic = "force-dynamic";

export default async function ResetPasswordPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string; error?: string }>;
}) {
  const params = await searchParams;
  return <ResetPasswordForm token={params.token} errorCode={params.error} />;
}
