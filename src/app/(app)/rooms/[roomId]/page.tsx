import Link from "next/link";
import { ShieldAlert } from "lucide-react";
import { RoomDetailView } from "@/features/rooms/components/room-detail-view";
import { EmptyState } from "@/components/ui/empty-state";
import { buttonVariants } from "@/components/ui/button";
import { requireSession } from "@/lib/dal/auth";
import { getRoomDetailDTO } from "@/lib/dal/rooms";
import { isAuthConfigured } from "@/lib/env";

export const dynamic = "force-dynamic";

export default async function RoomDetailPage({
  params,
}: {
  params: Promise<{ roomId: string }>;
}) {
  const authConfigured = isAuthConfigured();
  if (authConfigured) {
    await requireSession();
  }

  const { roomId } = await params;
  const room = authConfigured ? await getRoomDetailDTO(roomId) : null;

  if (!room) {
    return (
      <EmptyState
        icon={ShieldAlert}
        title="Room not found or access denied"
        description="This flat may have been archived, or you are not currently a member of it."
        action={
          <Link href="/rooms" className={buttonVariants({ variant: "primary", size: "sm" })}>
            Back to My Rooms
          </Link>
        }
      />
    );
  }

  return <RoomDetailView room={room} />;
}
