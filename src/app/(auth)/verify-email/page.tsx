import { VerifyEmailStatus } from "@/features/auth/components/auth-recovery-forms";

export const dynamic = "force-dynamic";

export default async function VerifyEmailPage({
  searchParams,
}: {
  searchParams: Promise<{ verified?: string; error?: string }>;
}) {
  const params = await searchParams;
  return (
    <VerifyEmailStatus
      verified={params.verified === "1"}
      errorCode={params.error}
    />
  );
}
