import { NotificationsView } from "@/features/notifications/components/notifications-view";
import { requireSession } from "@/lib/dal/auth";
import {
  getNotificationsPageForCurrentUser,
  getUnreadNotificationCount,
  NOTIFICATIONS_PAGE_SIZE,
} from "@/lib/dal/notifications";
import { isAuthConfigured } from "@/lib/env";

export const dynamic = "force-dynamic";

export default async function NotificationsPage() {
  const authConfigured = isAuthConfigured();

  if (authConfigured) {
    await requireSession();
  }

  const [page, unreadTotal] = authConfigured
    ? await Promise.all([
        getNotificationsPageForCurrentUser(NOTIFICATIONS_PAGE_SIZE, 0),
        getUnreadNotificationCount(),
      ])
    : [{ items: [], totalCount: 0, hasMore: false }, 0];

  return (
    <NotificationsView
      initialNotifications={page.items}
      initialTotalCount={page.totalCount}
      initialUnreadCount={unreadTotal}
      initialHasMore={page.hasMore}
      authConfigured={authConfigured}
    />
  );
}
