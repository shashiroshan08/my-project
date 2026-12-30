import { cookies } from "next/headers";
import { initialWebTheme, THEME_CHOICE_COOKIE, THEME_RESOLVED_COOKIE } from "@/lib/web-theme";
import { AppTheme } from "@/components/layout/app-theme";
import { AppShell } from "@/components/layout/app-shell";
import { requireSession } from "@/lib/dal/auth";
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

  const cookieStore = await cookies();
  const appearance = initialWebTheme(cookieStore.get(THEME_CHOICE_COOKIE)?.value, cookieStore.get(THEME_RESOLVED_COOKIE)?.value);

  return (
    <AppTheme initialChoice={appearance.choice} initialTheme={appearance.theme}>
    <AppShell
      currentUser={currentUser}
      authConfigured={authConfigured}
      unreadNotificationCount={unreadNotificationCount}
      rooms={rooms}
      activeRoomId={activeRoomId}
    >
      {children}
    </AppShell>
    </AppTheme>
  );
}
