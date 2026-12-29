import { NotificationsView } from "@/features/notifications/components/notifications-view";
import { requireSession } from "@/lib/dal/auth";
import {
  getNotificationsPageForCurrentUser,
  NOTIFICATIONS_PAGE_SIZE,
} from "@/lib/dal/notifications";
import { isAuthConfigured } from "@/lib/env";

export const dynamic = "force-dynamic";

export default async function NotificationsPage() {
  const authConfigured = isAuthConfigured();

  if (authConfigured) {
    await requireSession();
  }

  const page = authConfigured
    ? await getNotificationsPageForCurrentUser(NOTIFICATIONS_PAGE_SIZE, 0)
    : { items: [], totalCount: 0, hasMore: false };

  return (
    <NotificationsView
      initialNotifications={page.items}
      initialTotalCount={page.totalCount}
      initialHasMore={page.hasMore}
      authConfigured={authConfigured}
    />
  );
}
