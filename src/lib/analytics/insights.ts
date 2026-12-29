import { formatINR } from "@/lib/money";
import { EXPENSE_CATEGORY_META, type ExpenseCategoryValue } from "@/lib/expenses/categories";
import type { SmartInsight } from "@/types/domain";

export interface CategorySpendSummary {
  category: ExpenseCategoryValue;
  currentMonthPaise: number;
  baselineAvgPaise: number; // Average of previous up to 3 months
}

export interface RoomInsightInput {
  roomName: string;
  monthlyBudgetPaise: number;
  spentThisMonthPaise: number;
  previousMonthPaise: number;
  pendingBillsCount: number;
  dueTodayBillsCount: number;
  overdueBillsCount: number;
  pendingSettlementsCount: number;
  overdueChoresCount: number;
  categorySpends: CategorySpendSummary[];
}

/**
 * Pure, deterministic household insight engine.
 * Surfaces budget warnings, unusual category spikes (>= 20% above 3-month baseline),
 * due/overdue bills, pending settlements, and overdue chores.
 */
export function buildSmartInsights(input: RoomInsightInput): SmartInsight[] {
  const insights: SmartInsight[] = [];

  if (input.monthlyBudgetPaise > 0) {
    const pct = Math.round(
      (input.spentThisMonthPaise / input.monthlyBudgetPaise) * 100
    );
    insights.push({
      id: "ins-budget",
      title:
        pct >= 100
          ? "Monthly budget exceeded"
          : pct >= 80
            ? "Approaching monthly budget"
            : "Monthly budget on track",
      summary: `${input.roomName} has spent ${formatINR(input.spentThisMonthPaise)} of ${formatINR(input.monthlyBudgetPaise)} (${pct}%).`,
      tone: pct >= 80 ? "warning" : "positive",
      metric: `${pct}% used`,
    });
  }

  // Unusual category spending spike (>= 20% over baseline and meaningful delta >= ₹200)
  const spikes = input.categorySpends
    .filter(
      (c) =>
        c.baselineAvgPaise >= 20000 &&
        c.currentMonthPaise - c.baselineAvgPaise >= 20000 &&
        c.currentMonthPaise >= Math.round(c.baselineAvgPaise * 1.2)
    )
    .sort(
      (a, b) =>
        b.currentMonthPaise - b.baselineAvgPaise - (a.currentMonthPaise - a.baselineAvgPaise)
    );

  if (spikes.length > 0) {
    const top = spikes[0];
    const pctUp = Math.round(
      ((top.currentMonthPaise - top.baselineAvgPaise) / top.baselineAvgPaise) * 100
    );
    const label = EXPENSE_CATEGORY_META[top.category].label;
    insights.push({
      id: `ins-spike-${top.category}`,
      title: `Unusual ${label} spend`,
      summary: `${label} is ${formatINR(top.currentMonthPaise)} this month — ${pctUp}% above your recent average (${formatINR(top.baselineAvgPaise)}).`,
      tone: "warning",
      metric: `+${pctUp}%`,
    });
  }

  if (input.overdueBillsCount > 0) {
    insights.push({
      id: "ins-bills-overdue",
      title: "Overdue bills need action",
      summary: `${input.overdueBillsCount} recurring bill${input.overdueBillsCount === 1 ? " is" : "s are"} past due. Log payment in Rent & Utilities.`,
      tone: "warning",
      metric: `${input.overdueBillsCount} overdue`,
    });
  } else if (input.dueTodayBillsCount > 0) {
    insights.push({
      id: "ins-bills-today",
      title: "Bills due today",
      summary: `${input.dueTodayBillsCount} recurring bill${input.dueTodayBillsCount === 1 ? " is" : "s are"} due today.`,
      tone: "info",
      metric: `${input.dueTodayBillsCount} today`,
    });
  } else if (input.pendingBillsCount > 0) {
    insights.push({
      id: "ins-bills-upcoming",
      title: "Upcoming recurring bills",
      summary: `${input.pendingBillsCount} bill${input.pendingBillsCount === 1 ? "" : "s"} remaining this month.`,
      tone: "info",
      metric: `${input.pendingBillsCount} left`,
    });
  }

  if (input.pendingSettlementsCount > 0) {
    insights.push({
      id: "ins-settlements",
      title: "Settlements awaiting confirm",
      summary: `${input.pendingSettlementsCount} marked payment${input.pendingSettlementsCount === 1 ? "" : "s"} waiting for recipient confirmation.`,
      tone: "info",
      metric: `${input.pendingSettlementsCount} pending`,
    });
  }

  if (input.overdueChoresCount > 0) {
    insights.push({
      id: "ins-chores-overdue",
      title: "Overdue household tasks detected",
      summary: `${input.overdueChoresCount} household task${input.overdueChoresCount === 1 ? "" : "s"} passed the due date. Complete or reassign fairly.`,
      tone: "warning",
      metric: `${input.overdueChoresCount} overdue`,
    });
  }

  if (insights.length === 0 && input.previousMonthPaise > 0) {
    const diff = input.spentThisMonthPaise - input.previousMonthPaise;
    const pct = Math.round((diff / input.previousMonthPaise) * 100);
    insights.push({
      id: "ins-mom",
      title: diff > 0 ? "Spending trending higher" : "Spending lower than last month",
      summary: `Total spend is ${formatINR(input.spentThisMonthPaise)} vs ${formatINR(input.previousMonthPaise)} last month.`,
      tone: diff > 0 ? "warning" : "positive",
      metric: `${pct >= 0 ? "+" : ""}${pct}% MoM`,
    });
  }

  return insights.slice(0, 4);
}
