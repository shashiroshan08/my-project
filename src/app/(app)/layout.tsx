import { AppShell } from "@/components/layout/app-shell";
import { requireSession } from "@/lib/dal/auth";
import { getRoomMembersForExpenses } from "@/lib/dal/expenses";
import { getUnreadNotificationCount } from "@/lib/dal/notifications";
import { getCurrentProfileDTO } from "@/lib/dal/profile";
import { getActiveRoomId, getUserRoomsDTO } from "@/lib/dal/rooms";
import { isAuthConfigured } from "@/lib/env";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const authConfigured = isAuthConfigured();

  if (authConfigured) {
    // Strictly verify DB session on the server (never rely on proxy.ts alone)
    await requireSession();
  }

  const [currentUser, unreadNotificationCount, rooms, activeRoomId] = authConfigured
    ? await Promise.all([
        getCurrentProfileDTO(),
        getUnreadNotificationCount(),
        getUserRoomsDTO(),
        getActiveRoomId(),
      ])
    : [null, 0, [], null];

  const activeRoomMembers =
    authConfigured && activeRoomId
      ? await getRoomMembersForExpenses(activeRoomId)
      : [];

  return (
    <AppShell
      currentUser={currentUser}
      authConfigured={authConfigured}
      unreadNotificationCount={unreadNotificationCount}
      rooms={rooms}
      activeRoomId={activeRoomId}
      activeRoomMembers={activeRoomMembers}
    >
      {children}
    </AppShell>
  );
}
