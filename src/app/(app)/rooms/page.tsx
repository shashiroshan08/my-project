import { RoomsHub } from "@/features/rooms/components/rooms-hub";
import { requireSession } from "@/lib/dal/auth";
import { getActiveRoomId, getUserRoomsDTO } from "@/lib/dal/rooms";
import { isAuthConfigured } from "@/lib/env";

export const dynamic = "force-dynamic";

export default async function RoomsPage() {
  const authConfigured = isAuthConfigured();

  if (authConfigured) {
    await requireSession();
  }

  const [rooms, activeRoomId] = authConfigured
    ? await Promise.all([getUserRoomsDTO(), getActiveRoomId()])
    : [[], null];

  return (
    <RoomsHub
      rooms={rooms}
      activeRoomId={activeRoomId}
      authConfigured={authConfigured}
    />
  );
}
