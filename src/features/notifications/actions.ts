"use server";

import { revalidatePath } from "next/cache";
import { and, count, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { getDb, schema } from "@/lib/db";
import { getVerifiedSessionForAction } from "@/lib/dal/auth";
import {
  getNotificationsPageForUser,
  NOTIFICATIONS_PAGE_SIZE,
  type NotificationDTO,
} from "@/lib/dal/notifications";
import { isAuthConfigured } from "@/lib/env";

const loadMoreSchema = z.object({
  offset: z.number().int().min(0).max(10_000),
  limit: z.number().int().min(1).max(100).optional(),
});

const toggleNotificationSchema = z.object({
  id: z.string().trim().min(1, "Notification ID is required").max(100),
  read: z.boolean(),
});

export interface NotificationActionResult {
  ok: boolean;
  message: string;
  readAt?: string | null;
  unreadCount?: number;
}

async function queryUnreadCount(userId: string): Promise<number> {
  const db = getDb();
  const rows = await db
    .select({ total: count() })
    .from(schema.notifications)
    .where(
      and(eq(schema.notifications.userId, userId), isNull(schema.notifications.readAt))
    );
  return rows[0]?.total ?? 0;
}

export async function toggleNotificationReadAction(input: {
  id: string;
  read: boolean;
}): Promise<NotificationActionResult> {
  if (!isAuthConfigured()) {
    return {
      ok: false,
      message: "Database is not configured yet.",
    };
  }

  const session = await getVerifiedSessionForAction();
  if (!session) {
    return {
      ok: false,
      message: "Your session has expired. Please sign in again.",
    };
  }

  const parsed = toggleNotificationSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      message: "Invalid notification request.",
    };
  }

  const nextReadAt = parsed.data.read ? new Date() : null;

  try {
    const db = getDb();
    // Strictly scoped to session.user.id to prevent IDOR across accounts
    const updated = await db
      .update(schema.notifications)
      .set({ readAt: nextReadAt })
      .where(
        and(
          eq(schema.notifications.id, parsed.data.id),
          eq(schema.notifications.userId, session.user.id)
        )
      )
      .returning({
        id: schema.notifications.id,
        readAt: schema.notifications.readAt,
      });

    if (updated.length === 0) {
      return {
        ok: false,
        message: "Notification not found or you do not have access to it.",
      };
    }

    const unreadCount = await queryUnreadCount(session.user.id);

    revalidatePath("/notifications");
    revalidatePath("/", "layout");

    return {
      ok: true,
      message: parsed.data.read ? "Marked as read." : "Marked as unread.",
      readAt: updated[0].readAt ? updated[0].readAt.toISOString() : null,
      unreadCount,
    };
  } catch {
    return {
      ok: false,
      message: "Could not update notification status. Please try again.",
    };
  }
}

export async function loadMoreNotificationsAction(input: {
  offset: number;
  limit?: number;
}): Promise<{
  ok: boolean;
  items: NotificationDTO[];
  totalCount: number;
  hasMore: boolean;
  message?: string;
}> {
  if (!isAuthConfigured()) {
    return {
      ok: false,
      items: [],
      totalCount: 0,
      hasMore: false,
      message: "Database is not configured yet.",
    };
  }

  const session = await getVerifiedSessionForAction();
  if (!session) {
    return {
      ok: false,
      items: [],
      totalCount: 0,
      hasMore: false,
      message: "Your session has expired. Please sign in again.",
    };
  }

  const parsed = loadMoreSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      items: [],
      totalCount: 0,
      hasMore: false,
      message: "Invalid pagination request.",
    };
  }

  try {
    const page = await getNotificationsPageForUser(session.user.id, {
      limit: parsed.data.limit ?? NOTIFICATIONS_PAGE_SIZE,
      offset: parsed.data.offset,
    });
    return {
      ok: true,
      items: page.items,
      totalCount: page.totalCount,
      hasMore: page.hasMore,
    };
  } catch {
    return {
      ok: false,
      items: [],
      totalCount: 0,
      hasMore: false,
      message: "Could not load older notifications. Please try again.",
    };
  }
}

export async function markAllNotificationsReadAction(): Promise<NotificationActionResult> {
  if (!isAuthConfigured()) {
    return {
      ok: false,
      message: "Database is not configured yet.",
    };
  }

  const session = await getVerifiedSessionForAction();
  if (!session) {
    return {
      ok: false,
      message: "Your session has expired. Please sign in again.",
    };
  }

  try {
    const db = getDb();
    const now = new Date();

    const updated = await db
      .update(schema.notifications)
      .set({ readAt: now })
      .where(
        and(
          eq(schema.notifications.userId, session.user.id),
          isNull(schema.notifications.readAt)
        )
      )
      .returning({ id: schema.notifications.id });

    revalidatePath("/notifications");
    revalidatePath("/", "layout");

    return {
      ok: true,
      message:
        updated.length > 0
          ? `Marked ${updated.length} notification${updated.length === 1 ? "" : "s"} as read.`
          : "All notifications are already read.",
      readAt: now.toISOString(),
      unreadCount: 0,
    };
  } catch {
    return {
      ok: false,
      message: "Could not mark notifications as read. Please try again.",
    };
  }
}
