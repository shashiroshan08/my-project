import "server-only";
import { cache } from "react";
import { and, asc, desc, eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { getCurrentSession } from "@/lib/dal/auth";
import { getRoomAnalyticsDTO } from "@/lib/dal/analytics";
import { getRoomBalancesDTO } from "@/lib/dal/expenses";
import { getRoomOpenBillCounts } from "@/lib/dal/bills";
import { getRoomChoresDTO } from "@/lib/dal/chores";
import { requireRoomMember } from "@/lib/dal/rooms";
import { isAuthConfigured } from "@/lib/env";
import type { AssistantContextSnapshot } from "@/lib/ai/provider";

export interface AssistantMessageDTO {
  id: string;
  role: "user" | "assistant";
  content: string;
  source: "deterministic-fallback" | "remote";
  createdAt: string;
}

export interface AssistantThreadSummaryDTO {
  id: string;
  roomId: string;
  title: string;
  updatedAt: string;
}

export interface AssistantThreadDTO {
  id: string;
  roomId: string;
  title: string;
  messages: AssistantMessageDTO[];
}

/**
 * Lists recent Assistant threads owned by the current user inside a specific room.
 * Strictly isolated by BOTH `userId` AND `roomId`.
 */
export const getAssistantThreadsDTO = cache(
  async (roomId: string): Promise<AssistantThreadSummaryDTO[]> => {
    if (!isAuthConfigured()) return [];
    const session = await getCurrentSession();
    if (!session) return [];

    const membership = await requireRoomMember(session.user.id, roomId);
    if (!membership) return [];

    const db = getDb();
    const rows = await db
      .select({
        id: schema.assistantThreads.id,
        roomId: schema.assistantThreads.roomId,
        title: schema.assistantThreads.title,
        updatedAt: schema.assistantThreads.updatedAt,
      })
      .from(schema.assistantThreads)
      .where(
        and(
          eq(schema.assistantThreads.userId, session.user.id),
          eq(schema.assistantThreads.roomId, roomId)
        )
      )
      .orderBy(desc(schema.assistantThreads.updatedAt))
      .limit(15);

    return rows.map((row) => ({
      ...row,
      updatedAt: row.updatedAt.toISOString(),
    }));
  }
);

/**
 * Loads a specific Assistant thread owned by the signed-in user for a room.
 */
export const getAssistantThreadByIdDTO = cache(
  async (roomId: string, threadId: string): Promise<AssistantThreadDTO | null> => {
    if (!isAuthConfigured()) return null;
    const session = await getCurrentSession();
    if (!session) return null;

    const membership = await requireRoomMember(session.user.id, roomId);
    if (!membership) return null;

    const db = getDb();
    const threads = await db
      .select({
        id: schema.assistantThreads.id,
        roomId: schema.assistantThreads.roomId,
        title: schema.assistantThreads.title,
      })
      .from(schema.assistantThreads)
      .where(
        and(
          eq(schema.assistantThreads.id, threadId),
          eq(schema.assistantThreads.userId, session.user.id),
          eq(schema.assistantThreads.roomId, roomId)
        )
      )
      .limit(1);

    const thread = threads[0];
    if (!thread) return null;

    const messages = await db
      .select({
        id: schema.assistantMessages.id,
        role: schema.assistantMessages.role,
        content: schema.assistantMessages.content,
        source: schema.assistantMessages.source,
        createdAt: schema.assistantMessages.createdAt,
      })
      .from(schema.assistantMessages)
      .where(eq(schema.assistantMessages.threadId, thread.id))
      .orderBy(asc(schema.assistantMessages.createdAt))
      .limit(60);

    return {
      ...thread,
      messages: messages.map((m) => ({
        ...m,
        createdAt: m.createdAt.toISOString(),
      })),
    };
  }
);

/**
 * Loads the signed-in user's latest Assistant thread for a specific room.
 * Strictly isolated by BOTH `userId` AND `roomId`.
 */
export const getLatestAssistantThreadDTO = cache(
  async (roomId: string): Promise<AssistantThreadDTO | null> => {
    if (!isAuthConfigured()) return null;
    const session = await getCurrentSession();
    if (!session) return null;

    const membership = await requireRoomMember(session.user.id, roomId);
    if (!membership) return null;

    const db = getDb();
    const threads = await db
      .select({
        id: schema.assistantThreads.id,
        roomId: schema.assistantThreads.roomId,
        title: schema.assistantThreads.title,
      })
      .from(schema.assistantThreads)
      .where(
        and(
          eq(schema.assistantThreads.userId, session.user.id),
          eq(schema.assistantThreads.roomId, roomId)
        )
      )
      .orderBy(desc(schema.assistantThreads.updatedAt))
      .limit(1);

    const thread = threads[0];
    if (!thread) return null;

    const messages = await db
      .select({
        id: schema.assistantMessages.id,
        role: schema.assistantMessages.role,
        content: schema.assistantMessages.content,
        source: schema.assistantMessages.source,
        createdAt: schema.assistantMessages.createdAt,
      })
      .from(schema.assistantMessages)
      .where(eq(schema.assistantMessages.threadId, thread.id))
      .orderBy(asc(schema.assistantMessages.createdAt))
      .limit(60);

    return {
      ...thread,
      messages: messages.map((m) => ({
        ...m,
        createdAt: m.createdAt.toISOString(),
      })),
    };
  }
);

/**
 * Builds a strictly room-scoped, PII-free numeric context snapshot for the Smart Assistant.
 * Never includes passwords, tokens, emails, phones, invite hashes, or other rooms' data.
 */
export async function buildAssistantContext(
  roomId: string
): Promise<AssistantContextSnapshot | null> {
  const [analytics, balances, openBillCounts, chores] = await Promise.all([
    getRoomAnalyticsDTO(roomId, "6m"),
    getRoomBalancesDTO(roomId),
    getRoomOpenBillCounts(roomId),
    getRoomChoresDTO(roomId),
  ]);

  if (!analytics || !balances) return null;

  const topCat = analytics.categories[0] ?? null;
  const userBalance =
    balances.members.find((m) => m.isCurrentUser)?.balancePaise ?? 0;
  const pendingSettlements = balances.settlements.filter(
    (s) => s.status === "PENDING_CONFIRMATION"
  ).length;

  return {
    roomName: analytics.roomName,
    memberCount: balances.members.length,
    monthlyBudgetPaise: analytics.monthlyBudgetPaise,
    spentThisMonthPaise: analytics.currentMonthTotalPaise,
    previousMonthPaise: analytics.previousMonthTotalPaise,
    rentTotalPaise: analytics.rentTotalPaise,
    utilitiesTotalPaise: analytics.utilitiesTotalPaise,
    topCategoryLabel: topCat?.label ?? null,
    topCategoryPaise: topCat?.periodTotalPaise ?? 0,
    userBalancePaise: userBalance,
    suggestedTransfersCount: balances.suggestions.length,
    pendingSettlementsCount: pendingSettlements,
    pendingBillsCount: openBillCounts.pendingCount,
    dueTodayBillsCount: openBillCounts.dueTodayCount,
    overdueBillsCount: openBillCounts.overdueCount,
    oldestOverdueBillMonth: openBillCounts.oldestOverdueMonth,
    openChoresCount: chores?.activeOccurrences.length ?? 0,
    overdueChoresCount: chores?.overdueCount ?? 0,
    categorySpends: analytics.categories.map((c) => ({
      category: c.category,
      currentMonthPaise: c.currentMonthPaise,
      baselineAvgPaise: c.baselineAvgPaise,
    })),
  };
}
