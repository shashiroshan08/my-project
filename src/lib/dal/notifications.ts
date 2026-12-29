import "server-only";
import { cache } from "react";
import { and, count, desc, eq, inArray, isNull } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { getCurrentSession } from "@/lib/dal/auth";
import { seedOnboardingNotifications } from "@/lib/auth";
import { isAuthConfigured } from "@/lib/env";
import {
  buildNotificationFallbackTarget,
  parseNotificationDedupeKey,
  type NotificationEntityRef,
} from "@/lib/notifications/targets";
import type { NotificationType } from "@/types/domain";

/**
 * Minimal safe DTO returned to Server & Client Components.
 */
export interface NotificationDTO {
  id: string;
  type: NotificationType;
  title: string;
  body: string;
  readAt: string | null;
  createdAt: string;
  targetHref: string | null;
  targetLabel: string | null;
  targetUnavailableReason: string | null;
}

export const NOTIFICATIONS_PAGE_SIZE = 50;

export interface NotificationsPageDTO {
  items: NotificationDTO[];
  totalCount: number;
  hasMore: boolean;
}

declare global {
  var __roomieflowOnboardedUsers: Set<string> | undefined;
}

const MAX_ONBOARDED_CACHE = 5_000;

function getOnboardedUserCache(): Set<string> {
  if (!globalThis.__roomieflowOnboardedUsers) {
    globalThis.__roomieflowOnboardedUsers = new Set<string>();
  }
  return globalThis.__roomieflowOnboardedUsers;
}

/**
 * Ensures pre-Phase-1-fix accounts (with 0 rows) get the idempotent onboarding
 * notifications once. Caches established users in-memory so page navigations
 * avoid an extra `COUNT(*)` query on every single request.
 */
async function ensureOnboardingForExistingUser(userId: string): Promise<void> {
  const onboardedCache = getOnboardedUserCache();
  if (onboardedCache.has(userId)) return;

  const db = getDb();
  const existing = await db
    .select({ total: count() })
    .from(schema.notifications)
    .where(eq(schema.notifications.userId, userId));

  if ((existing[0]?.total ?? 0) === 0) {
    await seedOnboardingNotifications(userId);
  }

  if (onboardedCache.size >= MAX_ONBOARDED_CACHE) {
    onboardedCache.clear();
  }
  onboardedCache.add(userId);
}

interface ResolvedTarget {
  targetHref: string | null;
  targetLabel: string | null;
  targetUnavailableReason: string | null;
}

/**
 * Batch-resolves exact notification links while verifying room membership,
 * non-archived rooms, and non-deleted records (zero N+1 queries).
 */
async function resolveNotificationTargets(
  userId: string,
  rows: {
    id: string;
    type: NotificationType;
    dedupeKey: string | null;
  }[]
): Promise<Map<string, ResolvedTarget>> {
  const results = new Map<string, ResolvedTarget>();
  if (rows.length === 0) return results;

  const parsedRefs = new Map<string, NotificationEntityRef>();
  const billIds = new Set<string>();
  const choreIds = new Set<string>();
  const expenseIds = new Set<string>();
  const settlementIds = new Set<string>();

  for (const row of rows) {
    const ref = parseNotificationDedupeKey(row.dedupeKey);
    if (!ref) continue;
    parsedRefs.set(row.id, ref);
    if (ref.kind === "BILL_CYCLE") {
      billIds.add(ref.id);
      if (ref.linkedExpenseId) expenseIds.add(ref.linkedExpenseId);
    } else if (ref.kind === "CHORE_OCCURRENCE") {
      choreIds.add(ref.id);
    } else if (ref.kind === "EXPENSE") {
      expenseIds.add(ref.id);
    } else if (ref.kind === "SETTLEMENT") {
      settlementIds.add(ref.id);
    }
  }

  const db = getDb();
  const [membershipRows, billRows, choreRows, expenseRows, settlementRows] =
    await Promise.all([
      db
        .select({
          roomId: schema.roomMembers.roomId,
          archivedAt: schema.rooms.archivedAt,
        })
        .from(schema.roomMembers)
        .innerJoin(schema.rooms, eq(schema.rooms.id, schema.roomMembers.roomId))
        .where(eq(schema.roomMembers.userId, userId)),
      billIds.size > 0
        ? db
            .select({
              id: schema.billCycles.id,
              roomId: schema.billCycles.roomId,
              billingMonth: schema.billCycles.billingMonth,
              linkedExpenseId: schema.billCycles.linkedExpenseId,
            })
            .from(schema.billCycles)
            .where(inArray(schema.billCycles.id, Array.from(billIds)))
        : Promise.resolve([]),
      choreIds.size > 0
        ? db
            .select({
              id: schema.choreOccurrences.id,
              roomId: schema.choreOccurrences.roomId,
              status: schema.choreOccurrences.status,
              choreIsActive: schema.chores.isActive,
            })
            .from(schema.choreOccurrences)
            .innerJoin(schema.chores, eq(schema.chores.id, schema.choreOccurrences.choreId))
            .where(inArray(schema.choreOccurrences.id, Array.from(choreIds)))
        : Promise.resolve([]),
      expenseIds.size > 0
        ? db
            .select({
              id: schema.expenses.id,
              roomId: schema.expenses.roomId,
              deletedAt: schema.expenses.deletedAt,
            })
            .from(schema.expenses)
            .where(inArray(schema.expenses.id, Array.from(expenseIds)))
        : Promise.resolve([]),
      settlementIds.size > 0
        ? db
            .select({
              id: schema.settlements.id,
              roomId: schema.settlements.roomId,
            })
            .from(schema.settlements)
            .where(inArray(schema.settlements.id, Array.from(settlementIds)))
        : Promise.resolve([]),
    ]);

  const activeRoomIds = new Set(
    membershipRows.filter((m) => m.archivedAt === null).map((m) => m.roomId)
  );
  const archivedMemberRoomIds = new Set(
    membershipRows.filter((m) => m.archivedAt !== null).map((m) => m.roomId)
  );
  const billById = new Map(billRows.map((b) => [b.id, b]));
  const choreById = new Map(choreRows.map((c) => [c.id, c]));
  const expenseById = new Map(expenseRows.map((e) => [e.id, e]));
  const settlementById = new Map(settlementRows.map((s) => [s.id, s]));

  const roomAccessError = (roomId: string): string =>
    archivedMemberRoomIds.has(roomId)
      ? "This room has been archived."
      : "You no longer have access to this room.";

  for (const row of rows) {
    const ref = parsedRefs.get(row.id);

    if (!ref) {
      const fallback = buildNotificationFallbackTarget(row.type);
      results.set(row.id, {
        targetHref: fallback?.href ?? null,
        targetLabel: fallback?.label ?? null,
        targetUnavailableReason: null,
      });
      continue;
    }

    if (ref.kind === "STATIC") {
      results.set(row.id, {
        targetHref: ref.href,
        targetLabel: ref.label,
        targetUnavailableReason: null,
      });
      continue;
    }

    if (ref.kind === "BILL_CYCLE") {
      const bill = billById.get(ref.id);
      if (!bill) {
        results.set(row.id, {
          targetHref: null,
          targetLabel: null,
          targetUnavailableReason: "This bill record is no longer available.",
        });
        continue;
      }
      if (!activeRoomIds.has(bill.roomId)) {
        results.set(row.id, {
          targetHref: null,
          targetLabel: null,
          targetUnavailableReason: roomAccessError(bill.roomId),
        });
        continue;
      }
      if (ref.linkedExpenseId) {
        const exp = expenseById.get(ref.linkedExpenseId);
        if (exp && exp.deletedAt === null && exp.roomId === bill.roomId) {
          results.set(row.id, {
            targetHref: `/expenses/${exp.id}`,
            targetLabel: "Open Expense",
            targetUnavailableReason: null,
          });
          continue;
        }
      }
      results.set(row.id, {
        targetHref: `/bills?month=${encodeURIComponent(bill.billingMonth)}&cycle=${encodeURIComponent(bill.id)}`,
        targetLabel: "Open Bill",
        targetUnavailableReason: null,
      });
      continue;
    }

    if (ref.kind === "CHORE_OCCURRENCE") {
      const occ = choreById.get(ref.id);
      if (!occ) {
        results.set(row.id, {
          targetHref: null,
          targetLabel: null,
          targetUnavailableReason: "This household task is no longer available.",
        });
        continue;
      }
      if (!activeRoomIds.has(occ.roomId)) {
        results.set(row.id, {
          targetHref: null,
          targetLabel: null,
          targetUnavailableReason: roomAccessError(occ.roomId),
        });
        continue;
      }
      if (occ.status !== "COMPLETED" && !occ.choreIsActive) {
        results.set(row.id, {
          targetHref: null,
          targetLabel: null,
          targetUnavailableReason: "This household task schedule was archived.",
        });
        continue;
      }
      const tabParam = occ.status === "COMPLETED" ? "&tab=HISTORY" : "";
      results.set(row.id, {
        targetHref: `/chores?occurrence=${encodeURIComponent(occ.id)}${tabParam}`,
        targetLabel: "Open Task",
        targetUnavailableReason: null,
      });
      continue;
    }

    if (ref.kind === "EXPENSE") {
      const exp = expenseById.get(ref.id);
      if (!exp) {
        results.set(row.id, {
          targetHref: null,
          targetLabel: null,
          targetUnavailableReason: "This expense is no longer available.",
        });
        continue;
      }
      if (!activeRoomIds.has(exp.roomId)) {
        results.set(row.id, {
          targetHref: null,
          targetLabel: null,
          targetUnavailableReason: roomAccessError(exp.roomId),
        });
        continue;
      }
      if (exp.deletedAt !== null || ref.deletedEvent) {
        results.set(row.id, {
          targetHref: null,
          targetLabel: null,
          targetUnavailableReason: "This expense was deleted.",
        });
        continue;
      }
      results.set(row.id, {
        targetHref: `/expenses/${encodeURIComponent(exp.id)}`,
        targetLabel: "Open Expense",
        targetUnavailableReason: null,
      });
      continue;
    }

    if (ref.kind === "SETTLEMENT") {
      const st = settlementById.get(ref.id);
      if (!st) {
        results.set(row.id, {
          targetHref: null,
          targetLabel: null,
          targetUnavailableReason: "This settlement is no longer available.",
        });
        continue;
      }
      if (!activeRoomIds.has(st.roomId)) {
        results.set(row.id, {
          targetHref: null,
          targetLabel: null,
          targetUnavailableReason: roomAccessError(st.roomId),
        });
        continue;
      }
      results.set(row.id, {
        targetHref: `/expenses/balances?settlement=${encodeURIComponent(st.id)}`,
        targetLabel: "Open Settlement",
        targetUnavailableReason: null,
      });
      continue;
    }

    if (ref.kind === "ROOM") {
      if (ref.removedEvent || !activeRoomIds.has(ref.id)) {
        results.set(row.id, {
          targetHref: null,
          targetLabel: null,
          targetUnavailableReason: ref.removedEvent
            ? "You are no longer a member of this room."
            : roomAccessError(ref.id),
        });
        continue;
      }
      results.set(row.id, {
        targetHref: `/rooms/${encodeURIComponent(ref.id)}`,
        targetLabel: "Open Room",
        targetUnavailableReason: null,
      });
    }
  }

  return results;
}

export async function getNotificationsPageForUser(
  userId: string,
  options?: { limit?: number; offset?: number }
): Promise<NotificationsPageDTO> {
  const limit = Math.max(1, Math.min(options?.limit ?? NOTIFICATIONS_PAGE_SIZE, 100));
  const offset = Math.max(0, options?.offset ?? 0);

  await ensureOnboardingForExistingUser(userId);

  const db = getDb();
  const [rows, totalRows] = await Promise.all([
    db
      .select({
        id: schema.notifications.id,
        type: schema.notifications.type,
        title: schema.notifications.title,
        body: schema.notifications.body,
        dedupeKey: schema.notifications.dedupeKey,
        readAt: schema.notifications.readAt,
        createdAt: schema.notifications.createdAt,
      })
      .from(schema.notifications)
      .where(eq(schema.notifications.userId, userId))
      .orderBy(desc(schema.notifications.createdAt))
      .limit(limit)
      .offset(offset),
    db
      .select({ total: count() })
      .from(schema.notifications)
      .where(eq(schema.notifications.userId, userId)),
  ]);

  const totalCount = totalRows[0]?.total ?? 0;
  const targetMap = await resolveNotificationTargets(userId, rows);

  const items: NotificationDTO[] = rows.map((row) => {
    const target = targetMap.get(row.id);
    return {
      id: row.id,
      type: row.type,
      title: row.title,
      body: row.body,
      readAt: row.readAt ? row.readAt.toISOString() : null,
      createdAt: row.createdAt.toISOString(),
      targetHref: target?.targetHref ?? null,
      targetLabel: target?.targetLabel ?? null,
      targetUnavailableReason: target?.targetUnavailableReason ?? null,
    };
  });

  return {
    items,
    totalCount,
    hasMore: offset + items.length < totalCount,
  };
}

export const getNotificationsPageForCurrentUser = cache(
  async (
    limit: number = NOTIFICATIONS_PAGE_SIZE,
    offset: number = 0
  ): Promise<NotificationsPageDTO> => {
    if (!isAuthConfigured()) return { items: [], totalCount: 0, hasMore: false };
    const session = await getCurrentSession();
    if (!session) return { items: [], totalCount: 0, hasMore: false };
    return getNotificationsPageForUser(session.user.id, { limit, offset });
  }
);

export const getNotificationsForCurrentUser = cache(
  async (): Promise<NotificationDTO[]> => {
    const page = await getNotificationsPageForCurrentUser(NOTIFICATIONS_PAGE_SIZE, 0);
    return page.items;
  }
);

export const getUnreadNotificationCount = cache(async (): Promise<number> => {
  if (!isAuthConfigured()) return 0;

  const session = await getCurrentSession();
  if (!session) return 0;

  await ensureOnboardingForExistingUser(session.user.id);

  const db = getDb();
  const rows = await db
    .select({ total: count() })
    .from(schema.notifications)
    .where(
      and(
        eq(schema.notifications.userId, session.user.id),
        isNull(schema.notifications.readAt)
      )
    );

  return rows[0]?.total ?? 0;
});
