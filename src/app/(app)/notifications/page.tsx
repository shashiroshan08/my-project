import { NotificationsView } from "@/features/notifications/components/notifications-view";
import { requireSession } from "@/lib/dal/auth";
import { getNotificationsForCurrentUser } from "@/lib/dal/notifications";
import { isAuthConfigured } from "@/lib/env";

export const dynamic = "force-dynamic";

export default async function NotificationsPage() {
  const authConfigured = isAuthConfigured();

  if (authConfigured) {
    await requireSession();
  }

  const notifications = authConfigured ? await getNotificationsForCurrentUser() : [];

  return (
    <NotificationsView
      initialNotifications={notifications}
      authConfigured={authConfigured}
    />
  );
}
