"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  ArrowUpRight,
  Bell,
  CalendarClock,
  Check,
  CheckCheck,
  ClipboardCheck,
  Home,
  Info,
  Loader2,
  ReceiptIndianRupee,
  Wallet,
} from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import {
  loadMoreNotificationsAction,
  markAllNotificationsReadAction,
  toggleNotificationReadAction,
} from "@/features/notifications/actions";
import type { NotificationDTO } from "@/lib/dal/notifications";
import type { NotificationType } from "@/types/domain";
import { cn } from "@/lib/utils";

const TYPE_ICONS: Record<NotificationType, React.ComponentType<{ className?: string }>> = {
  SETTLEMENT: Wallet,
  BILL: CalendarClock,
  CHORE: ClipboardCheck,
  EXPENSE: ReceiptIndianRupee,
  ROOM: Home,
  SYSTEM: Info,
};

function formatTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("en-IN", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Asia/Kolkata",
  }).format(date);
}

interface NotificationsViewProps {
  initialNotifications: NotificationDTO[];
  initialTotalCount?: number;
  initialUnreadCount?: number;
  initialHasMore?: boolean;
  authConfigured: boolean;
}

export function NotificationsView({
  initialNotifications,
  initialTotalCount,
  initialUnreadCount,
  initialHasMore = false,
  authConfigured,
}: NotificationsViewProps) {
  const router = useRouter();
  const [items, setItems] = useState<NotificationDTO[]>(initialNotifications);
  const [totalCount, setTotalCount] = useState<number>(
    initialTotalCount ?? initialNotifications.length
  );
  const [serverUnreadCount, setServerUnreadCount] = useState<number>(
    initialUnreadCount ?? initialNotifications.filter((n) => n.readAt === null).length
  );
  const [hasMore, setHasMore] = useState<boolean>(initialHasMore);
  const [loadingMore, setLoadingMore] = useState(false);
  const [filter, setFilter] = useState<"ALL" | "UNREAD" | NotificationType>("ALL");
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{
    tone: "success" | "error";
    text: string;
  } | null>(null);
  const [isBulkPending, startBulkTransition] = useTransition();

  const handleLoadMore = async () => {
    if (!authConfigured || loadingMore || !hasMore) return;
    setLoadingMore(true);
    setFeedback(null);
    try {
      const res = await loadMoreNotificationsAction({ offset: items.length });
      if (!res.ok) {
        setFeedback({
          tone: "error",
          text: res.message ?? "Could not load older notifications.",
        });
        return;
      }
      setItems((prev) => {
        const seen = new Set(prev.map((n) => n.id));
        const merged = [...prev];
        for (const row of res.items) {
          if (!seen.has(row.id)) merged.push(row);
        }
        return merged;
      });
      setTotalCount(res.totalCount);
      setHasMore(res.hasMore);
    } catch {
      setFeedback({
        tone: "error",
        text: "Could not reach the server. Please try again.",
      });
    } finally {
      setLoadingMore(false);
    }
  };

  const unreadCount = serverUnreadCount;
  const visible =
    filter === "ALL"
      ? items
      : filter === "UNREAD"
        ? items.filter((n) => n.readAt === null)
        : items.filter((n) => n.type === filter);

  const markAllRead = () => {
    if (!authConfigured || unreadCount === 0 || isBulkPending) return;
    setFeedback(null);

    const previous = items;
    const optimisticTimestamp = new Date().toISOString();
    setItems((prev) =>
      prev.map((item) => (item.readAt ? item : { ...item, readAt: optimisticTimestamp }))
    );

    startBulkTransition(async () => {
      const result = await markAllNotificationsReadAction();
      if (!result.ok) {
        setItems(previous);
        setFeedback({ tone: "error", text: result.message });
        return;
      }

      const confirmedAt = result.readAt ?? optimisticTimestamp;
      setItems((prev) =>
        prev.map((item) => (item.readAt ? item : { ...item, readAt: confirmedAt }))
      );
      setServerUnreadCount(result.unreadCount ?? 0);
      setFeedback({ tone: "success", text: result.message });
    });
  };

  const toggleRead = async (notification: NotificationDTO) => {
    if (!authConfigured || pendingId === notification.id || isBulkPending) return;
    setFeedback(null);

    const nextRead = notification.readAt === null;
    const previousReadAt = notification.readAt;
    const optimisticReadAt = nextRead ? new Date().toISOString() : null;

    setPendingId(notification.id);
    setItems((prev) =>
      prev.map((item) =>
        item.id === notification.id ? { ...item, readAt: optimisticReadAt } : item
      )
    );

    try {
      const result = await toggleNotificationReadAction({
        id: notification.id,
        read: nextRead,
      });

      if (!result.ok) {
        setItems((prev) =>
          prev.map((item) =>
            item.id === notification.id ? { ...item, readAt: previousReadAt } : item
          )
        );
        setFeedback({ tone: "error", text: result.message });
        return;
      }

      setItems((prev) =>
        prev.map((item) =>
          item.id === notification.id
            ? { ...item, readAt: result.readAt ?? null }
            : item
        )
      );
      if (typeof result.unreadCount === "number") {
        setServerUnreadCount(result.unreadCount);
      } else {
        setServerUnreadCount((prev) => Math.max(0, prev + (nextRead ? -1 : 1)));
      }
      setFeedback({ tone: "success", text: result.message });
    } catch {
      setItems((prev) =>
        prev.map((item) =>
          item.id === notification.id ? { ...item, readAt: previousReadAt } : item
        )
      );
      setFeedback({
        tone: "error",
        text: "Could not reach the server. Please try again.",
      });
    } finally {
      setPendingId(null);
    }
  };

  const openNotificationTarget = async (notification: NotificationDTO) => {
    if (!notification.targetHref || isBulkPending || pendingId === notification.id) return;

    const href = notification.targetHref;
    if (notification.readAt === null && authConfigured) {
      setPendingId(notification.id);
      const optimisticReadAt = new Date().toISOString();
      setItems((prev) =>
        prev.map((item) =>
          item.id === notification.id ? { ...item, readAt: optimisticReadAt } : item
        )
      );
      try {
        const res = await toggleNotificationReadAction({ id: notification.id, read: true });
        if (!res.ok) {
          setItems((prev) =>
            prev.map((item) =>
              item.id === notification.id ? { ...item, readAt: null } : item
            )
          );
          setFeedback({
            tone: "error",
            text: res.message || "Could not mark notification as read.",
          });
        } else if (typeof res.unreadCount === "number") {
          setServerUnreadCount(res.unreadCount);
        } else {
          setServerUnreadCount((prev) => Math.max(0, prev - 1));
        }
      } catch {
        setItems((prev) =>
          prev.map((item) =>
            item.id === notification.id ? { ...item, readAt: null } : item
          )
        );
        setFeedback({
          tone: "error",
          text: "Could not mark notification as read. Please try again.",
        });
      } finally {
        setPendingId(null);
      }
    }

    router.push(href);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Notifications & Reminders"
        description="Stay ahead of rent due dates, settlement confirmations, and account updates."
        badge={
          unreadCount > 0 ? (
            <Badge variant="royal" className="tabular-nums">
              {unreadCount} unread
            </Badge>
          ) : (
            <Badge variant="success">All caught up</Badge>
          )
        }
        actions={
          <Button
            variant="outline"
            size="sm"
            onClick={markAllRead}
            disabled={!authConfigured || unreadCount === 0 || isBulkPending}
          >
            {isBulkPending ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <CheckCheck className="h-4 w-4" />
            )}
            {isBulkPending ? "Updating..." : "Mark all read"}
          </Button>
        }
      />

      {feedback && (
        <div
          role={feedback.tone === "error" ? "alert" : "status"}
          className={cn(
            "flex items-center gap-2.5 rounded-xl border px-4 py-2.5 text-xs font-medium",
            feedback.tone === "success"
              ? "border-success-100 bg-success-50 text-success-600"
              : "border-danger-100 bg-danger-50 text-danger-600"
          )}
        >
          {feedback.tone === "success" ? (
            <Check className="h-4 w-4 shrink-0" />
          ) : (
            <AlertCircle className="h-4 w-4 shrink-0" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
        <div
          role="tablist"
          aria-label="Filter notifications"
          className="rf-neu-segment scrollbar-subtle flex flex-nowrap gap-1.5 overflow-x-auto rounded-xl border border-border bg-surface p-1 sm:flex-wrap"
        >
          {(
            [
              { id: "ALL", label: `All (${totalCount})` },
              { id: "UNREAD", label: `Unread (${unreadCount})` },
              { id: "BILL", label: "Bills" },
              { id: "CHORE", label: "Tasks" },
              { id: "EXPENSE", label: "Expenses" },
              { id: "SETTLEMENT", label: "Settlements" },
              { id: "ROOM", label: "Rooms" },
              { id: "SYSTEM", label: "System" },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={filter === tab.id}
              onClick={() => setFilter(tab.id)}
              className={cn(
                "shrink-0 whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer",
                filter === tab.id ? "bg-royal-700 text-white" : "text-ink-500 hover:text-navy-900"
              )}
            >
              {tab.label}
            </button>
          ))}
        </div>
        <p className="text-xs text-ink-400">
          Click a linked notification to open it, or use Mark read/unread.
        </p>
      </div>

      {visible.length === 0 ? (
        <EmptyState
          icon={Bell}
          title={authConfigured ? "Inbox is clear" : "Notifications require database setup"}
          description={
            authConfigured
              ? "You have no unread notifications right now. Upcoming rent, settlement, and account alerts will appear here."
              : "Configure DATABASE_URL and BETTER_AUTH_SECRET in .env.local to persist notifications."
          }
          action={
            filter !== "ALL" && items.length > 0 ? (
              <Button variant="outline" size="sm" onClick={() => setFilter("ALL")}>
                View All Activity
              </Button>
            ) : undefined
          }
        />
      ) : (
        <Card className="overflow-hidden">
          <div className="divide-y divide-border">
            {visible.map((notification) => {
              const Icon = TYPE_ICONS[notification.type];
              const isRead = notification.readAt !== null;
              const isRowBusy = pendingId === notification.id;

              return (
                <div
                  key={notification.id}
                  className={cn(
                    "flex items-start gap-3.5 p-4 transition-colors hover:bg-sky-soft-50/50 sm:px-5",
                    !isRead && "bg-sky-soft-50/35"
                  )}
                >
                  <button
                    type="button"
                    onClick={() =>
                      notification.targetHref
                        ? void openNotificationTarget(notification)
                        : void toggleRead(notification)
                    }
                    disabled={isRowBusy || isBulkPending}
                    aria-label={
                      notification.targetHref && notification.targetLabel
                        ? `${notification.title} — ${notification.targetLabel}`
                        : isRead
                          ? `Mark "${notification.title}" as unread`
                          : `Mark "${notification.title}" as read`
                    }
                    className="flex min-w-0 flex-1 items-start gap-3.5 text-left cursor-pointer disabled:opacity-70"
                  >
                    <div
                      className={cn(
                        "flex h-10 w-10 shrink-0 items-center justify-center rounded-xl",
                        isRead ? "bg-surface-subtle text-ink-500" : "bg-royal-700 text-white"
                      )}
                    >
                      {isRowBusy ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <Icon className="h-4 w-4" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <p
                          className={cn(
                            "text-sm text-navy-900",
                            isRead ? "font-semibold" : "font-bold"
                          )}
                        >
                          {notification.title}
                        </p>
                        <span className="shrink-0 text-[11px] font-medium text-ink-400">
                          {formatTimestamp(notification.createdAt)}
                        </span>
                      </div>
                      <p className="mt-0.5 text-xs text-ink-500">{notification.body}</p>
                      <div className="mt-2 flex flex-wrap items-center gap-2.5">
                        {notification.targetHref && notification.targetLabel && (
                          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-royal-700">
                            {notification.targetLabel}
                            <ArrowUpRight className="h-3 w-3" />
                          </span>
                        )}
                        {notification.targetUnavailableReason && (
                          <span className="inline-flex items-center gap-1 rounded-md bg-surface-subtle px-2 py-0.5 text-[11px] font-medium text-ink-500">
                            <AlertCircle className="h-3 w-3 shrink-0" />
                            {notification.targetUnavailableReason}
                          </span>
                        )}
                      </div>
                    </div>
                  </button>
                  <div className="flex shrink-0 flex-col items-end gap-2">
                    {!isRead && (
                      <span
                        aria-hidden="true"
                        className="mt-1 h-2 w-2 rounded-full bg-royal-700"
                      />
                    )}
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-9 px-2.5 text-[11px] text-ink-600 hover:text-navy-900 sm:h-8"
                      disabled={isRowBusy || isBulkPending}
                      onClick={() => void toggleRead(notification)}
                    >
                      {isRead ? "Mark unread" : "Mark read"}
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
          {hasMore && (
            <div className="border-t border-border bg-surface-muted/40 p-3 text-center">
              <Button
                variant="outline"
                size="sm"
                onClick={() => void handleLoadMore()}
                disabled={loadingMore || isBulkPending}
              >
                {loadingMore ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    Loading older...
                  </>
                ) : (
                  `Load older notifications (${items.length} of ${totalCount})`
                )}
              </Button>
            </div>
          )}
        </Card>
      )}
    </div>
  );
}
