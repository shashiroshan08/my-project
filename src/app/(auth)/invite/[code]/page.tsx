import { InviteJoinCard } from "@/features/rooms/components/invite-join-card";
import { getCurrentSession } from "@/lib/dal/auth";
import { getInvitePreviewDTO } from "@/lib/dal/rooms";

export const dynamic = "force-dynamic";

export default async function InvitePage({
  params,
}: {
  params: Promise<{ code: string }>;
}) {
  const { code } = await params;
  const [session, preview] = await Promise.all([
    getCurrentSession(),
    getInvitePreviewDTO(code),
  ]);

  return (
    <InviteJoinCard
      code={code}
      preview={preview}
      isSignedIn={Boolean(session)}
    />
  );
}
