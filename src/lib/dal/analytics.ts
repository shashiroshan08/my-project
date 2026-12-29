import "server-only";
import { cache } from "react";
import { and, asc, eq, inArray, isNull } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { getCurrentSession } from "@/lib/dal/auth";
import { getRoomOpenBillCounts } from "@/lib/dal/bills";
import { getRoomMembersForExpenses } from "@/lib/dal/expenses";
import { requireRoomMember } from "@/lib/dal/rooms";
import { isAuthConfigured } from "@/lib/env";
import {
  dateToYmdIST,
  getCurrentBillingMonthIST,
  getTodayDateIST,
  shiftBillingMonth,
} from "@/lib/bills/dates";
import {
  EXPENSE_CATEGORY_META,
  type ExpenseCategoryValue,
} from "@/lib/expenses/categories";
import {
  buildSmartInsights,
  type CategorySpendSummary,
} from "@/lib/analytics/insights";
import {
  decodeTaskMeta,
  deriveTaskLifecycleStatus,
  getNowTimeIST,
} from "@/lib/chores/task-metadata";
import type { SmartInsight } from "@/types/domain";

const UTILITY_CATEGORIES = new Set<ExpenseCategoryValue>([
  "ELECTRICITY",
  "WIFI",
  "WATER",
  "GAS",
  "MAID_COOK",
  "MAINTENANCE",
]);

export type AnalyticsPeriod = "6m" | "12m" | "yearly";

export interface AnalyticsSeriesPoint {
  key: string;
  label: string;
  rentPaise: number;
  utilitiesPaise: number;
  otherPaise: number;
  totalPaise: number;
}

export interface AnalyticsCategoryRow {
  category: ExpenseCategoryValue;
  label: string;
  currentMonthPaise: number;
  periodTotalPaise: number;
  baselineAvgPaise: number;
  sharePct: number;
  momDeltaPct: number | null;
}

export interface AnalyticsMemberRow {
  userId: string;
  name: string;
  firstName: string;
  paidPaise: number;
  owedSharePaise: number;
  netContributionPaise: number;
  isCurrentUser: boolean;
}

export interface RoomAnalyticsDTO {
  roomId: string;
  roomName: string;
  period: AnalyticsPeriod;
  currentMonth: string;
  monthlyBudgetPaise: number;
  currentMonthTotalPaise: number;
  previousMonthTotalPaise: number;
  momDeltaPct: number | null;
  periodTotalPaise: number;
  periodAveragePaise: number;
  rentTotalPaise: number;
  utilitiesTotalPaise: number;
  otherTotalPaise: number;
  series: AnalyticsSeriesPoint[];
  categories: AnalyticsCategoryRow[];
  members: AnalyticsMemberRow[];
  insights: SmartInsight[];
  expenseCount: number;
}

function formatShortMonthLabel(yyyyMm: string): string {
  const [y, m] = yyyyMm.split("-").map(Number);
  return new Intl.DateTimeFormat("en-IN", {
    month: "short",
    year: "2-digit",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(y, m - 1, 1)));
}

export const getRoomAnalyticsDTO = cache(
  async (
    roomId: string,
    period: AnalyticsPeriod = "6m"
  ): Promise<RoomAnalyticsDTO | null> => {
    if (!isAuthConfigured()) return null;
    const session = await getCurrentSession();
    if (!session) return null;

    const membership = await requireRoomMember(session.user.id, roomId);
    if (!membership) return null;

    const db = getDb();
    const [roomRows, members, expenseRows] = await Promise.all([
      db
        .select({
          name: schema.rooms.name,
          monthlyBudgetPaise: schema.rooms.monthlyBudgetPaise,
        })
        .from(schema.rooms)
        .where(eq(schema.rooms.id, roomId))
        .limit(1),
      getRoomMembersForExpenses(roomId),
      db
        .select({
          id: schema.expenses.id,
          paidByUserId: schema.expenses.paidByUserId,
          category: schema.expenses.category,
          amountPaise: schema.expenses.amountPaise,
          incurredAt: schema.expenses.incurredAt,
        })
        .from(schema.expenses)
        .where(
          and(eq(schema.expenses.roomId, roomId), isNull(schema.expenses.deletedAt))
        )
        .orderBy(asc(schema.expenses.incurredAt)),
    ]);

    const expenseIds = expenseRows.map((e) => e.id);
    const splitRows =
      expenseIds.length > 0
        ? await db
            .select({
              expenseId: schema.expenseSplits.expenseId,
              userId: schema.expenseSplits.userId,
              sharePaise: schema.expenseSplits.sharePaise,
            })
            .from(schema.expenseSplits)
            .where(inArray(schema.expenseSplits.expenseId, expenseIds))
        : [];

    const roomBudget = roomRows[0]?.monthlyBudgetPaise ?? 0;
    const currentMonth = getCurrentBillingMonthIST();
    const prevMonth = shiftBillingMonth(currentMonth, -1);
    const baselineMonths = new Set([
      shiftBillingMonth(currentMonth, -1),
      shiftBillingMonth(currentMonth, -2),
      shiftBillingMonth(currentMonth, -3),
    ]);

    // Build buckets
    const monthBuckets: string[] = [];
    if (period === "6m") {
      for (let i = -5; i <= 0; i++) monthBuckets.push(shiftBillingMonth(currentMonth, i));
    } else if (period === "12m") {
      for (let i = -11; i <= 0; i++) monthBuckets.push(shiftBillingMonth(currentMonth, i));
    }

    const bucketMap = new Map<string, AnalyticsSeriesPoint>();
    for (const m of monthBuckets) {
      bucketMap.set(m, {
        key: m,
        label: formatShortMonthLabel(m),
        rentPaise: 0,
        utilitiesPaise: 0,
        otherPaise: 0,
        totalPaise: 0,
      });
    }

    const periodExpenseIds = new Set<string>();
    const categoryCurrent = new Map<ExpenseCategoryValue, number>();
    const categoryPrev = new Map<ExpenseCategoryValue, number>();
    const categoryBaseline = new Map<ExpenseCategoryValue, number>();
    const categoryPeriod = new Map<ExpenseCategoryValue, number>();
    const memberPaid = new Map<string, number>();

    let currentMonthTotalPaise = 0;
    let previousMonthTotalPaise = 0;
    let rentTotalPaise = 0;
    let utilitiesTotalPaise = 0;
    let otherTotalPaise = 0;

    for (const exp of expenseRows) {
      const ymd = dateToYmdIST(exp.incurredAt);
      const ym = ymd.slice(0, 7);
      const yr = ymd.slice(0, 4);
      const isRent = exp.category === "RENT";
      const isUtil = UTILITY_CATEGORIES.has(exp.category);

      if (ym === currentMonth) {
        currentMonthTotalPaise += exp.amountPaise;
        categoryCurrent.set(
          exp.category,
          (categoryCurrent.get(exp.category) ?? 0) + exp.amountPaise
        );
      }
      if (ym === prevMonth) {
        previousMonthTotalPaise += exp.amountPaise;
        categoryPrev.set(
          exp.category,
          (categoryPrev.get(exp.category) ?? 0) + exp.amountPaise
        );
      }
      if (baselineMonths.has(ym)) {
        categoryBaseline.set(
          exp.category,
          (categoryBaseline.get(exp.category) ?? 0) + exp.amountPaise
        );
      }

      const key = period === "yearly" ? yr : ym;
      let point = bucketMap.get(key);
      if (period === "yearly" && !point) {
        point = {
          key: yr,
          label: yr,
          rentPaise: 0,
          utilitiesPaise: 0,
          otherPaise: 0,
          totalPaise: 0,
        };
        bucketMap.set(yr, point);
      }

      if (point) {
        periodExpenseIds.add(exp.id);
        point.totalPaise += exp.amountPaise;
        if (isRent) {
          point.rentPaise += exp.amountPaise;
          rentTotalPaise += exp.amountPaise;
        } else if (isUtil) {
          point.utilitiesPaise += exp.amountPaise;
          utilitiesTotalPaise += exp.amountPaise;
        } else {
          point.otherPaise += exp.amountPaise;
          otherTotalPaise += exp.amountPaise;
        }

        categoryPeriod.set(
          exp.category,
          (categoryPeriod.get(exp.category) ?? 0) + exp.amountPaise
        );
        memberPaid.set(
          exp.paidByUserId,
          (memberPaid.get(exp.paidByUserId) ?? 0) + exp.amountPaise
        );
      }
    }

    const memberOwed = new Map<string, number>();
    for (const s of splitRows) {
      if (!periodExpenseIds.has(s.expenseId)) continue;
      memberOwed.set(s.userId, (memberOwed.get(s.userId) ?? 0) + s.sharePaise);
    }

    const series = Array.from(bucketMap.values()).sort((a, b) =>
      a.key.localeCompare(b.key)
    );
    const periodTotalPaise = rentTotalPaise + utilitiesTotalPaise + otherTotalPaise;
    const periodAveragePaise =
      series.length > 0 ? Math.round(periodTotalPaise / series.length) : 0;

    const momDeltaPct =
      previousMonthTotalPaise > 0
        ? Math.round(
            ((currentMonthTotalPaise - previousMonthTotalPaise) /
              previousMonthTotalPaise) *
              100
          )
        : null;

    const categoryRows: AnalyticsCategoryRow[] = Array.from(categoryPeriod.entries())
      .map(([category, periodPaise]) => {
        const cur = categoryCurrent.get(category) ?? 0;
        const prev = categoryPrev.get(category) ?? 0;
        const baselineAvgPaise = Math.round(
          (categoryBaseline.get(category) ?? 0) / 3
        );
        return {
          category,
          label: EXPENSE_CATEGORY_META[category].label,
          currentMonthPaise: cur,
          periodTotalPaise: periodPaise,
          baselineAvgPaise,
          sharePct:
            periodTotalPaise > 0
              ? Math.round((periodPaise / periodTotalPaise) * 100)
              : 0,
          momDeltaPct:
            prev > 0 ? Math.round(((cur - prev) / prev) * 100) : null,
        };
      })
      .sort((a, b) => b.periodTotalPaise - a.periodTotalPaise);

    const categorySpendSummaries: CategorySpendSummary[] = Array.from(
      new Set([...categoryCurrent.keys(), ...categoryBaseline.keys()])
    ).map((category) => ({
      category,
      currentMonthPaise: categoryCurrent.get(category) ?? 0,
      baselineAvgPaise: Math.round((categoryBaseline.get(category) ?? 0) / 3),
    }));

    // Fetch live operational counts for insights (including prior-month unpaid bills)
    const [pendingSetRows, openBillCounts, choreRows] = await Promise.all([
      db
        .select({ id: schema.settlements.id })
        .from(schema.settlements)
        .where(
          and(
            eq(schema.settlements.roomId, roomId),
            eq(schema.settlements.status, "PENDING_CONFIRMATION")
          )
        ),
      getRoomOpenBillCounts(roomId),
      db
        .select({
          dueDate: schema.choreOccurrences.dueDate,
          assignedToUserId: schema.choreOccurrences.assignedToUserId,
          note: schema.choreOccurrences.note,
          area: schema.chores.area,
        })
        .from(schema.choreOccurrences)
        .innerJoin(schema.chores, eq(schema.chores.id, schema.choreOccurrences.choreId))
        .where(
          and(
            eq(schema.choreOccurrences.roomId, roomId),
            eq(schema.choreOccurrences.status, "PENDING"),
            eq(schema.chores.isActive, true)
          )
        ),
    ]);

    const todayYmd = getTodayDateIST();
    const nowTimeIST = getNowTimeIST();

    const overdueChoresCount = choreRows.filter((c) => {
      const meta = decodeTaskMeta(c.note, c.area, c.assignedToUserId);
      return (
        deriveTaskLifecycleStatus({
          dbStatus: "PENDING",
          dueDateYmd: dateToYmdIST(c.dueDate),
          dueTime: meta.dueTime,
          inProgress: meta.inProgress,
          todayYmd,
          nowTimeIST,
        }) === "OVERDUE"
      );
    }).length;

    const insights = buildSmartInsights({
      roomName: membership.roomName,
      monthlyBudgetPaise: roomBudget,
      spentThisMonthPaise: currentMonthTotalPaise,
      previousMonthPaise: previousMonthTotalPaise,
      pendingBillsCount: openBillCounts.pendingCount,
      dueTodayBillsCount: openBillCounts.dueTodayCount,
      overdueBillsCount: openBillCounts.overdueCount,
      pendingSettlementsCount: pendingSetRows.length,
      overdueChoresCount,
      categorySpends: categorySpendSummaries,
    });

    return {
      roomId,
      roomName: membership.roomName,
      period,
      currentMonth,
      monthlyBudgetPaise: roomBudget,
      currentMonthTotalPaise,
      previousMonthTotalPaise,
      momDeltaPct,
      periodTotalPaise,
      periodAveragePaise,
      rentTotalPaise,
      utilitiesTotalPaise,
      otherTotalPaise,
      series,
      categories: categoryRows,
      members: members
        .map((m) => {
          const paidPaise = memberPaid.get(m.userId) ?? 0;
          const owedSharePaise = memberOwed.get(m.userId) ?? 0;
          return {
            userId: m.userId,
            name: m.name,
            firstName: m.firstName,
            paidPaise,
            owedSharePaise,
            netContributionPaise: paidPaise - owedSharePaise,
            isCurrentUser: m.isCurrentUser,
          };
        })
        .sort((a, b) => b.paidPaise - a.paidPaise),
      insights,
      expenseCount: periodExpenseIds.size,
    };
  }
);
