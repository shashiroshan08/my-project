import "server-only";
import { randomUUID } from "node:crypto";
import { cache } from "react";
import { and, asc, eq, inArray, isNotNull, isNull, or } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import type { BillSplitConfig } from "@/lib/db/schema";
import { getCurrentSession } from "@/lib/dal/auth";
import { getRoomMembersForExpenses, type ExpenseMemberOptionDTO } from "@/lib/dal/expenses";
import { requireRoomMember } from "@/lib/dal/rooms";
import { isAuthConfigured } from "@/lib/env";
import {
  buildDueDateString,
  dateToYmdIST,
  deriveBillCycleStatus,
  dueDateStringToUtc,
  getTodayDateIST,
  isMonthEligibleForAutoGeneration,
  isValidBillingMonth,
  shiftBillingMonth,
  type DerivedBillStatus,
} from "@/lib/bills/dates";
import { computeEqualSplits, computeExactSplits, computePercentageSplits } from "@/lib/expenses/calc";
import type { ExpenseCategoryValue, SplitTypeValue } from "@/lib/expenses/categories";
import { syncRoomReminders } from "@/lib/reminders/engine";

export interface BillMemberShareDTO {
  userId: string;
  name: string;
  sharePaise: number;
  percentageBps: number | null;
}

export interface BillCycleDTO {
  cycleId: string;
  recurringBillId: string;
  title: string;
  provider: string;
  category: ExpenseCategoryValue;
  billingMonth: string;
  dueDay: number;
  dueDate: string; // YYYY-MM-DD
  effectiveStartDate: string; // YYYY-MM-DD
  amountPaise: number;
  defaultAmountPaise: number;
  status: DerivedBillStatus;
  splitType: SplitTypeValue;
  splitConfig: BillSplitConfig;
  autoRemind: boolean;
  isArchived: boolean;
  paidByUserId: string | null;
  paidByName: string | null;
  paidAt: string | null;
  linkedExpenseId: string | null;
  linkedExpenseDeleted: boolean;
  memberShares: BillMemberShareDTO[];
  usesFrozenSplits: boolean;
  splitFallbackNotice: string | null;
}

export interface ArchivedBillTemplateDTO {
  id: string;
  title: string;
  provider: string;
  category: ExpenseCategoryValue;
  defaultAmountPaise: number;
  dueDay: number;
  effectiveStartDate: string;
}

export interface RoomBillsDTO {
  roomId: string;
  roomName: string;
  billingMonth: string;
  roomBillingStartDate: string; // YYYY-MM-DD
  isBeforeRoomBillingStart: boolean;
  canManageTemplates: boolean;
  members: ExpenseMemberOptionDTO[];
  cycles: BillCycleDTO[];
  archivedTemplates: ArchivedBillTemplateDTO[];
  totalAmountPaise: number;
  paidAmountPaise: number;
  overdueCount: number;
  dueTodayCount: number;
  dueSoonCount: number;
  upcomingCount: number;
  paidCount: number;
}

export interface RoomOpenBillCounts {
  pendingCount: number;
  pendingTotalPaise: number;
  dueTodayCount: number;
  overdueCount: number;
  priorMonthOverdueCount: number;
  oldestOverdueMonth: string | null;
}

function previewSharesForCycle(
  amountPaise: number,
  splitType: SplitTypeValue,
  config: BillSplitConfig,
  members: ExpenseMemberOptionDTO[]
): { shares: BillMemberShareDTO[]; fallbackNotice: string | null } {
  const activeIds = members.map((m) => m.userId);
  const activeSet = new Set(activeIds);
  const nameMap = new Map(members.map((m) => [m.userId, m.name]));

  if (activeIds.length === 0 || amountPaise <= 0) {
    return { shares: [], fallbackNotice: null };
  }

  try {
    if (splitType === "EXACT" && config.exactShares && config.exactShares.length > 0) {
      const valid = config.exactShares.filter((e) => activeSet.has(e.userId));
      const exactSum = valid.reduce((s, e) => s + e.sharePaise, 0);
      if (valid.length > 0 && exactSum === amountPaise) {
        return {
          shares: computeExactSplits(amountPaise, valid).map((s) => ({
            userId: s.userId,
            name: nameMap.get(s.userId) ?? "Member",
            sharePaise: s.sharePaise,
            percentageBps: null,
          })),
          fallbackNotice: null,
        };
      }
      const pool = valid.length > 0 ? valid.map((e) => e.userId) : activeIds;
      return {
        shares: computeEqualSplits(amountPaise, pool).map((s) => ({
          userId: s.userId,
          name: nameMap.get(s.userId) ?? "Member",
          sharePaise: s.sharePaise,
          percentageBps: null,
        })),
        fallbackNotice:
          "Custom split totals no longer match this amount or current members; preview falls back to equal split.",
      };
    }

    if (
      splitType === "PERCENTAGE" &&
      config.percentageShares &&
      config.percentageShares.length > 0
    ) {
      const valid = config.percentageShares.filter((e) => activeSet.has(e.userId));
      const bpsSum = valid.reduce((s, e) => s + e.percentageBps, 0);
      if (valid.length > 0 && bpsSum === 10_000) {
        return {
          shares: computePercentageSplits(amountPaise, valid).map((s) => ({
            userId: s.userId,
            name: nameMap.get(s.userId) ?? "Member",
            sharePaise: s.sharePaise,
            percentageBps: s.percentageBps,
          })),
          fallbackNotice: null,
        };
      }
      const pool = valid.length > 0 ? valid.map((e) => e.userId) : activeIds;
      return {
        shares: computeEqualSplits(amountPaise, pool).map((s) => ({
          userId: s.userId,
          name: nameMap.get(s.userId) ?? "Member",
          sharePaise: s.sharePaise,
          percentageBps: null,
        })),
        fallbackNotice:
          "Percentage shares no longer sum to 100% for current members; preview falls back to equal split.",
      };
    }

    const configuredIds = (config.participantIds ?? []).filter((id) => activeSet.has(id));
    const pool = configuredIds.length > 0 ? configuredIds : activeIds;
    return {
      shares: computeEqualSplits(amountPaise, pool).map((s) => ({
        userId: s.userId,
        name: nameMap.get(s.userId) ?? "Member",
        sharePaise: s.sharePaise,
        percentageBps: null,
      })),
      fallbackNotice: null,
    };
  } catch {
    return {
      shares: computeEqualSplits(amountPaise, activeIds).map((s) => ({
        userId: s.userId,
        name: nameMap.get(s.userId) ?? "Member",
        sharePaise: s.sharePaise,
        percentageBps: null,
      })),
      fallbackNotice: "Split configuration could not be applied; showing equal split.",
    };
  }
}

/**
 * Counts unpaid bill cycles across ALL months for active recurring templates in a room.
 * Prevents prior-month overdue bills from disappearing on month rollover.
 * Note: Callers must authorize room membership before calling this helper.
 */
export const getRoomOpenBillCounts = cache(
  async (roomId: string): Promise<RoomOpenBillCounts> => {
    const db = getDb();
    const todayYmd = getTodayDateIST();
    const currentMonth = todayYmd.slice(0, 7);

    const rows = await db
      .select({
        billingMonth: schema.billCycles.billingMonth,
        dueDate: schema.billCycles.dueDate,
        amountPaise: schema.billCycles.amountPaise,
      })
      .from(schema.billCycles)
      .innerJoin(
        schema.recurringBills,
        eq(schema.recurringBills.id, schema.billCycles.recurringBillId)
      )
      .where(
        and(
          eq(schema.billCycles.roomId, roomId),
          isNull(schema.billCycles.paidAt),
          eq(schema.recurringBills.isActive, true)
        )
      );

    let pendingCount = 0;
    let pendingTotalPaise = 0;
    let dueTodayCount = 0;
    let overdueCount = 0;
    let priorMonthOverdueCount = 0;
    let oldestOverdueMonth: string | null = null;

    for (const row of rows) {
      const dueYmd = dateToYmdIST(row.dueDate);
      const status = deriveBillCycleStatus(false, dueYmd, todayYmd);

      const isActionableFuture = status === "DUE_SOON";
      if (row.billingMonth <= currentMonth || isActionableFuture) {
        pendingCount += 1;
        pendingTotalPaise += row.amountPaise;
      }

      if (status === "DUE_TODAY") {
        dueTodayCount += 1;
      } else if (status === "OVERDUE") {
        overdueCount += 1;
        if (row.billingMonth < currentMonth) {
          priorMonthOverdueCount += 1;
        }
        if (!oldestOverdueMonth || row.billingMonth < oldestOverdueMonth) {
          oldestOverdueMonth = row.billingMonth;
        }
      }
    }

    return {
      pendingCount,
      pendingTotalPaise,
      dueTodayCount,
      overdueCount,
      priorMonthOverdueCount,
      oldestOverdueMonth,
    };
  }
);

declare global {
  var __roomieflowBillCycleCooldown: Map<string, number> | undefined;
  var __roomieflowBillCycleInFlight: Map<string, Promise<number>> | undefined;
}

const BILL_CYCLE_COOLDOWN_MS = 10 * 60 * 1000; // 10 minutes per room+month
const MOBILE_BILL_LOOKAHEAD_MONTHS = 12; // Bounded, explicitly selected month only

function getBillCycleCooldownMap(): Map<string, number> {
  if (!globalThis.__roomieflowBillCycleCooldown) {
    globalThis.__roomieflowBillCycleCooldown = new Map();
  }
  return globalThis.__roomieflowBillCycleCooldown;
}

function getBillCycleInFlightMap(): Map<string, Promise<number>> {
  if (!globalThis.__roomieflowBillCycleInFlight) {
    globalThis.__roomieflowBillCycleInFlight = new Map();
  }
  return globalThis.__roomieflowBillCycleInFlight;
}

/**
 * Clears cached cycle-ensure cooldowns for a room after recurring bill mutations.
 */
export function invalidateBillCycleCache(roomId: string): void {
  const map = getBillCycleCooldownMap();
  for (const key of Array.from(map.keys())) {
    if (key.startsWith(`${roomId}:`)) {
      map.delete(key);
    }
  }
}

/**
 * Idempotently creates monthly `bill_cycles` rows ONLY for eligible months:
 *   billingMonth >= max(room.billingStartDate, template.effectiveStartDate)
 *   AND billingMonth <= currentMonth + the bounded lookahead (default 1)
 * Always snapshots template metadata onto newly created cycles.
 * Uses a safe per-(roomId, billingMonth) cooldown + in-flight deduplication to avoid repeated GET writes.
 */
export async function ensureMonthBillCycles(
  roomId: string,
  billingMonth: string,
  options?: { force?: boolean; maxFutureMonths?: number }
): Promise<number> {
  const maxFutureMonths = options?.maxFutureMonths ?? 1;
  if (!isMonthEligibleForAutoGeneration({ billingMonth, maxFutureMonths })) return 0;

  const cacheKey = `${roomId}:${billingMonth}`;
  const force = options?.force ?? false;
  const cooldownMap = getBillCycleCooldownMap();
  const inFlightMap = getBillCycleInFlightMap();

  if (!force) {
    const lastRun = cooldownMap.get(cacheKey);
    if (lastRun !== undefined && Date.now() - lastRun < BILL_CYCLE_COOLDOWN_MS) {
      return 0;
    }
    const existing = inFlightMap.get(cacheKey);
    if (existing) {
      return existing;
    }
  }

  const run = runEnsureMonthBillCycles(roomId, billingMonth, maxFutureMonths).finally(() => {
    inFlightMap.delete(cacheKey);
  });

  inFlightMap.set(cacheKey, run);
  const created = await run;
  cooldownMap.set(cacheKey, Date.now());
  return created;
}

async function runEnsureMonthBillCycles(
  roomId: string,
  billingMonth: string,
  maxFutureMonths: number
): Promise<number> {
  const db = getDb();
  const [roomRows, templates] = await Promise.all([
    db
      .select({
        billingStartDate: schema.rooms.billingStartDate,
        createdAt: schema.rooms.createdAt,
      })
      .from(schema.rooms)
      .where(and(eq(schema.rooms.id, roomId), isNull(schema.rooms.archivedAt)))
      .limit(1),
    db
      .select({
        id: schema.recurringBills.id,
        title: schema.recurringBills.title,
        provider: schema.recurringBills.provider,
        category: schema.recurringBills.category,
        defaultAmountPaise: schema.recurringBills.defaultAmountPaise,
        dueDay: schema.recurringBills.dueDay,
        splitType: schema.recurringBills.splitType,
        splitConfigJson: schema.recurringBills.splitConfigJson,
        effectiveStartDate: schema.recurringBills.effectiveStartDate,
        createdAt: schema.recurringBills.createdAt,
      })
      .from(schema.recurringBills)
      .where(
        and(
          eq(schema.recurringBills.roomId, roomId),
          eq(schema.recurringBills.isActive, true)
        )
      ),
  ]);

  const room = roomRows[0];
  if (!room || templates.length === 0) return 0;

  const roomStartDate = room.billingStartDate ?? dateToYmdIST(room.createdAt);
  const today = getTodayDateIST();
  const currentMonth = today.slice(0, 7);
  const now = new Date();

  const eligible = templates.filter((tpl) => {
    const tplStartDate = tpl.effectiveStartDate ?? dateToYmdIST(tpl.createdAt);
    return isMonthEligibleForAutoGeneration({
      billingMonth,
      currentMonth,
      roomStartDate,
      templateStartDate: tplStartDate,
      maxFutureMonths,
    });
  });

  if (eligible.length === 0) return 0;

  const values = eligible.map((tpl) => {
    const dueYmd = buildDueDateString(billingMonth, tpl.dueDay);
    return {
      id: randomUUID(),
      recurringBillId: tpl.id,
      roomId,
      billingMonth,
      dueDate: dueDateStringToUtc(dueYmd),
      amountPaise: tpl.defaultAmountPaise,
      status: deriveBillCycleStatus(false, dueYmd, today),
      titleSnapshot: tpl.title,
      providerSnapshot: tpl.provider,
      categorySnapshot: tpl.category,
      dueDaySnapshot: tpl.dueDay,
      splitTypeSnapshot: tpl.splitType,
      splitConfigSnapshot: tpl.splitConfigJson ?? {},
      createdAt: now,
      updatedAt: now,
    };
  });

  const inserted = await db
    .insert(schema.billCycles)
    .values(values)
    .onConflictDoNothing({
      target: [schema.billCycles.recurringBillId, schema.billCycles.billingMonth],
    })
    .returning({ id: schema.billCycles.id });

  return inserted.length;
}

/**
 * Fetches monthly rent & utility cycles for a room.
 * - Never auto-generates past months on GET.
 * - Web/dashboard reads keep the current-month policy; mobile reads may also
 *   ensure an explicitly selected future month within the next 12 months.
 * - Preserves historical PAID cycles even if their template was archived.
 * - Uses snapshot fields for cycle metadata and frozen `expense_splits` for paid cycles.
 */
export const getRoomBillsDTO = cache(
  async (
    roomId: string,
    requestedMonth?: string,
    includeMobileFutureMonths = false
  ): Promise<RoomBillsDTO | null> => {
    if (!isAuthConfigured()) return null;
    const session = await getCurrentSession();
    if (!session) return null;

    const membership = await requireRoomMember(session.user.id, roomId);
    if (!membership) return null;

    const today = getTodayDateIST();
    const currentMonth = today.slice(0, 7);
    const billingMonth =
      requestedMonth && isValidBillingMonth(requestedMonth)
        ? requestedMonth
        : currentMonth;

    // Only generate the selected month, not the entire future range. Leave
    // historical months, cron and web views on their existing policy.
    if (billingMonth === currentMonth) {
      await ensureMonthBillCycles(roomId, currentMonth);
      await syncRoomReminders(roomId).catch(() => {});
    } else if (
      includeMobileFutureMonths &&
      billingMonth > currentMonth &&
      billingMonth <= shiftBillingMonth(currentMonth, MOBILE_BILL_LOOKAHEAD_MONTHS)
    ) {
      await ensureMonthBillCycles(roomId, billingMonth, {
        maxFutureMonths: MOBILE_BILL_LOOKAHEAD_MONTHS,
      });
    }

    const db = getDb();
    const canManageTemplates =
      membership.role === "OWNER" || membership.role === "ADMIN";

    const [roomMetaRows, members, rows, archivedRows] = await Promise.all([
      db
        .select({
          billingStartDate: schema.rooms.billingStartDate,
          createdAt: schema.rooms.createdAt,
        })
        .from(schema.rooms)
        .where(eq(schema.rooms.id, roomId))
        .limit(1),
      getRoomMembersForExpenses(roomId),
      db
        .select({
          cycleId: schema.billCycles.id,
          recurringBillId: schema.recurringBills.id,
          title: schema.recurringBills.title,
          provider: schema.recurringBills.provider,
          category: schema.recurringBills.category,
          titleSnapshot: schema.billCycles.titleSnapshot,
          providerSnapshot: schema.billCycles.providerSnapshot,
          categorySnapshot: schema.billCycles.categorySnapshot,
          dueDaySnapshot: schema.billCycles.dueDaySnapshot,
          splitTypeSnapshot: schema.billCycles.splitTypeSnapshot,
          splitConfigSnapshot: schema.billCycles.splitConfigSnapshot,
          billingMonth: schema.billCycles.billingMonth,
          dueDay: schema.recurringBills.dueDay,
          dueDate: schema.billCycles.dueDate,
          effectiveStartDate: schema.recurringBills.effectiveStartDate,
          templateCreatedAt: schema.recurringBills.createdAt,
          amountPaise: schema.billCycles.amountPaise,
          defaultAmountPaise: schema.recurringBills.defaultAmountPaise,
          splitType: schema.recurringBills.splitType,
          splitConfigJson: schema.recurringBills.splitConfigJson,
          autoRemind: schema.recurringBills.autoRemind,
          isActive: schema.recurringBills.isActive,
          paidByUserId: schema.billCycles.paidByUserId,
          paidByName: schema.user.name,
          paidAt: schema.billCycles.paidAt,
          linkedExpenseId: schema.billCycles.linkedExpenseId,
        })
        .from(schema.billCycles)
        .innerJoin(
          schema.recurringBills,
          eq(schema.recurringBills.id, schema.billCycles.recurringBillId)
        )
        .leftJoin(schema.user, eq(schema.user.id, schema.billCycles.paidByUserId))
        .where(
          and(
            eq(schema.billCycles.roomId, roomId),
            eq(schema.billCycles.billingMonth, billingMonth),
            // Keep historical PAID cycles visible even after their template is archived.
            or(
              eq(schema.recurringBills.isActive, true),
              isNotNull(schema.billCycles.paidAt)
            )
          )
        )
        .orderBy(asc(schema.billCycles.dueDate), asc(schema.recurringBills.title)),
      canManageTemplates
        ? db
            .select({
              id: schema.recurringBills.id,
              title: schema.recurringBills.title,
              provider: schema.recurringBills.provider,
              category: schema.recurringBills.category,
              defaultAmountPaise: schema.recurringBills.defaultAmountPaise,
              dueDay: schema.recurringBills.dueDay,
              effectiveStartDate: schema.recurringBills.effectiveStartDate,
              createdAt: schema.recurringBills.createdAt,
            })
            .from(schema.recurringBills)
            .where(
              and(
                eq(schema.recurringBills.roomId, roomId),
                eq(schema.recurringBills.isActive, false)
              )
            )
            .orderBy(asc(schema.recurringBills.title))
        : Promise.resolve([]),
    ]);

    const roomMeta = roomMetaRows[0];
    const roomBillingStartDate =
      roomMeta?.billingStartDate ??
      (roomMeta ? dateToYmdIST(roomMeta.createdAt) : today);
    const isBeforeRoomBillingStart =
      billingMonth < roomBillingStartDate.slice(0, 7);

    // Fetch frozen expense_splits for any PAID cycles linked to an expense
    const linkedExpenseIds = rows
      .map((r) => r.linkedExpenseId)
      .filter((id): id is string => Boolean(id));

    const frozenSplitsByExpense = new Map<string, BillMemberShareDTO[]>();
    const activeLinkedExpenseIds = new Set<string>();
    if (linkedExpenseIds.length > 0) {
      const [splitRows, expenseStatusRows] = await Promise.all([
        db
          .select({
            expenseId: schema.expenseSplits.expenseId,
            userId: schema.expenseSplits.userId,
            name: schema.user.name,
            sharePaise: schema.expenseSplits.sharePaise,
            percentageBps: schema.expenseSplits.percentageBps,
          })
          .from(schema.expenseSplits)
          .innerJoin(schema.user, eq(schema.user.id, schema.expenseSplits.userId))
          .where(inArray(schema.expenseSplits.expenseId, linkedExpenseIds))
          .orderBy(asc(schema.user.name)),
        db
          .select({
            id: schema.expenses.id,
            deletedAt: schema.expenses.deletedAt,
          })
          .from(schema.expenses)
          .where(inArray(schema.expenses.id, linkedExpenseIds)),
      ]);

      for (const exp of expenseStatusRows) {
        if (exp.deletedAt === null) {
          activeLinkedExpenseIds.add(exp.id);
        }
      }

      for (const sp of splitRows) {
        const list = frozenSplitsByExpense.get(sp.expenseId) ?? [];
        list.push({
          userId: sp.userId,
          name: sp.name,
          sharePaise: sp.sharePaise,
          percentageBps: sp.percentageBps,
        });
        frozenSplitsByExpense.set(sp.expenseId, list);
      }
    }

    const cycles: BillCycleDTO[] = rows.map((row) => {
      const dueYmd = dateToYmdIST(row.dueDate);
      const isPaid = Boolean(row.paidAt);
      const status = deriveBillCycleStatus(isPaid, dueYmd, today);
      const useSnapshot = isPaid || row.titleSnapshot !== null;

      const resolvedTitle = useSnapshot
        ? (row.titleSnapshot ?? row.title)
        : row.title;
      const resolvedProvider = useSnapshot
        ? (row.providerSnapshot ?? row.provider)
        : row.provider;
      const resolvedCategory = useSnapshot
        ? (row.categorySnapshot ?? row.category)
        : row.category;
      const resolvedDueDay = useSnapshot
        ? (row.dueDaySnapshot ?? row.dueDay)
        : row.dueDay;
      const resolvedSplitType = useSnapshot
        ? (row.splitTypeSnapshot ?? row.splitType)
        : row.splitType;
      const resolvedSplitConfig =
        (useSnapshot ? row.splitConfigSnapshot : null) ??
        row.splitConfigJson ??
        {};

      const frozen =
        isPaid && row.linkedExpenseId
          ? frozenSplitsByExpense.get(row.linkedExpenseId)
          : undefined;

      if (frozen && frozen.length > 0) {
        return {
          cycleId: row.cycleId,
          recurringBillId: row.recurringBillId,
          title: resolvedTitle,
          provider: resolvedProvider,
          category: resolvedCategory,
          billingMonth: row.billingMonth,
          dueDay: resolvedDueDay,
          dueDate: dueYmd,
          effectiveStartDate:
            row.effectiveStartDate ?? dateToYmdIST(row.templateCreatedAt),
          amountPaise: row.amountPaise,
          defaultAmountPaise: row.defaultAmountPaise,
          status,
          splitType: resolvedSplitType,
          splitConfig: resolvedSplitConfig,
          autoRemind: row.autoRemind,
          isArchived: !row.isActive,
          paidByUserId: row.paidByUserId,
          paidByName: row.paidByName,
          paidAt: row.paidAt ? row.paidAt.toISOString() : null,
          linkedExpenseId: row.linkedExpenseId,
          linkedExpenseDeleted: Boolean(
            row.linkedExpenseId && !activeLinkedExpenseIds.has(row.linkedExpenseId)
          ),
          memberShares: frozen,
          usesFrozenSplits: true,
          splitFallbackNotice: null,
        };
      }

      const preview = previewSharesForCycle(
        row.amountPaise,
        resolvedSplitType,
        resolvedSplitConfig,
        members
      );

      return {
        cycleId: row.cycleId,
        recurringBillId: row.recurringBillId,
        title: resolvedTitle,
        provider: resolvedProvider,
        category: resolvedCategory,
        billingMonth: row.billingMonth,
        dueDay: resolvedDueDay,
        dueDate: dueYmd,
        effectiveStartDate:
          row.effectiveStartDate ?? dateToYmdIST(row.templateCreatedAt),
        amountPaise: row.amountPaise,
        defaultAmountPaise: row.defaultAmountPaise,
        status,
        splitType: resolvedSplitType,
        splitConfig: resolvedSplitConfig,
        autoRemind: row.autoRemind,
        isArchived: !row.isActive,
        paidByUserId: row.paidByUserId,
        paidByName: row.paidByName,
        paidAt: row.paidAt ? row.paidAt.toISOString() : null,
        linkedExpenseId: row.linkedExpenseId,
        linkedExpenseDeleted: Boolean(
          row.linkedExpenseId && !activeLinkedExpenseIds.has(row.linkedExpenseId)
        ),
        memberShares: preview.shares,
        usesFrozenSplits: false,
        splitFallbackNotice: preview.fallbackNotice,
      };
    });

    const totalAmountPaise = cycles.reduce((sum, c) => sum + c.amountPaise, 0);
    const paidAmountPaise = cycles
      .filter((c) => c.status === "PAID")
      .reduce((sum, c) => sum + c.amountPaise, 0);

    return {
      roomId,
      roomName: membership.roomName,
      billingMonth,
      roomBillingStartDate,
      isBeforeRoomBillingStart,
      canManageTemplates,
      members,
      cycles,
      archivedTemplates: archivedRows.map((a) => ({
        id: a.id,
        title: a.title,
        provider: a.provider,
        category: a.category,
        defaultAmountPaise: a.defaultAmountPaise,
        dueDay: a.dueDay,
        effectiveStartDate: a.effectiveStartDate ?? dateToYmdIST(a.createdAt),
      })),
      totalAmountPaise,
      paidAmountPaise,
      overdueCount: cycles.filter((c) => c.status === "OVERDUE").length,
      dueTodayCount: cycles.filter((c) => c.status === "DUE_TODAY").length,
      dueSoonCount: cycles.filter((c) => c.status === "DUE_SOON").length,
      upcomingCount: cycles.filter((c) => c.status === "UPCOMING").length,
      paidCount: cycles.filter((c) => c.status === "PAID").length,
    };
  }
);
