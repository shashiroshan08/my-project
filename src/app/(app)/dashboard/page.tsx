import Link from "next/link";
import {
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  ClipboardCheck,
  Home,
  ReceiptIndianRupee,
  Sparkles,
  Users,
  Wallet,
} from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Avatar } from "@/components/ui/avatar";
import { ProgressBar } from "@/components/ui/progress";
import { buttonVariants } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { MiniSpendChartLazy } from "@/features/analytics/components/mini-spend-chart-lazy";
import {
  formatDateShortIST,
  getCurrentBillingMonthIST,
} from "@/lib/bills/dates";
import { CHORE_FREQUENCY_LABELS } from "@/lib/chores/rotation";
import { getRoomAnalyticsDTO } from "@/lib/dal/analytics";
import { requireSession } from "@/lib/dal/auth";
import { getRoomBillsDTO, getRoomOpenBillCounts } from "@/lib/dal/bills";
import { getRoomChoresDTO } from "@/lib/dal/chores";
import { getRoomBalancesDTO, getRoomExpensesDTO, getRoomMonthlyExpenseSummary } from "@/lib/dal/expenses";
import { getCurrentProfileDTO } from "@/lib/dal/profile";
import { getActiveRoomId, getUserRoomsDTO } from "@/lib/dal/rooms";
import { isAuthConfigured } from "@/lib/env";
import { EXPENSE_CATEGORY_META } from "@/lib/expenses/categories";
import { formatINR } from "@/lib/money";

export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  const authConfigured = isAuthConfigured();
  if (authConfigured) {
    await requireSession();
  }

  const [profile, rooms, activeRoomId] = authConfigured
    ? await Promise.all([
        getCurrentProfileDTO(),
        getUserRoomsDTO(),
        getActiveRoomId(),
      ])
    : [null, [], null];

  const greetingName = profile?.firstName ?? "there";
  // Match AppShell active-room fallback so sidebar and Dashboard never contradict each other
  const activeRoom = rooms.find((r) => r.id === activeRoomId) ?? rooms[0] ?? null;

  if (!authConfigured || !activeRoom) {
    return (
      <div className="space-y-6">
        <PageHeader
          title={`Welcome back, ${greetingName}`}
          description="Set up your first shared flat to unlock live expense tracking, bills, household tasks, and insights."
        />
        <EmptyState
          icon={Home}
          title={authConfigured ? "No flat yet — let's create one" : "Database setup required"}
          description={
            authConfigured
              ? "Create a 2BHK, 3BHK, PG, or hostel room, or paste an invite code from your flatmates."
              : "Configure DATABASE_URL and BETTER_AUTH_SECRET in .env.local."
          }
          action={
            authConfigured ? (
              <Link href="/rooms" className={buttonVariants({ variant: "primary", size: "sm" })}>
                Go to Rooms &amp; Members
              </Link>
            ) : undefined
          }
        />
      </div>
    );
  }

  const currentMonth = getCurrentBillingMonthIST();
  const monthLabel = new Intl.DateTimeFormat("en-IN", {
    month: "long", year: "numeric", timeZone: "UTC",
  }).format(new Date(`${currentMonth}-01T00:00:00Z`));
  const [expenses, monthlyExpenses, balances, bills, openBillCounts, chores, analytics] = await Promise.all([
    getRoomExpensesDTO(activeRoom.id, 5),
    getRoomMonthlyExpenseSummary(activeRoom.id, currentMonth),
    getRoomBalancesDTO(activeRoom.id),
    getRoomBillsDTO(activeRoom.id, currentMonth),
    getRoomOpenBillCounts(activeRoom.id),
    getRoomChoresDTO(activeRoom.id),
    getRoomAnalyticsDTO(activeRoom.id, "6m"),
  ]);

  // Full monthly total and count are independent of the five recent displayed rows.
  const spentThisMonthPaise = monthlyExpenses.totalPaise;
  const myBalancePaise =
    balances?.members.find((m) => m.isCurrentUser)?.balancePaise ?? 0;

  const openBills = bills?.cycles.filter((c) => c.status !== "PAID") ?? [];
  const upcomingBillsTotalPaise = openBillCounts.pendingTotalPaise;
  const openBillsHref =
    openBillCounts.priorMonthOverdueCount > 0 && openBillCounts.oldestOverdueMonth
      ? `/bills?month=${encodeURIComponent(openBillCounts.oldestOverdueMonth)}`
      : `/bills?month=${encodeURIComponent(currentMonth)}`;
  const openChores = chores?.activeOccurrences ?? [];
  const pendingSettlements =
    balances?.settlements.filter((s) => s.status === "PENDING_CONFIRMATION") ?? [];
  const pendingSettlementTotal = pendingSettlements.reduce(
    (sum, s) => sum + s.amountPaise,
    0
  );

  const insights = analytics?.insights ?? [];

  const getInsightHref = (insightId: string): string => {
    if (insightId.includes("bill")) return openBillsHref;
    if (insightId.includes("settle")) return "/expenses/balances";
    if (insightId.includes("chore")) return "/chores";
    return "/analytics";
  };

  const budgetPct =
    activeRoom.monthlyBudgetPaise > 0
      ? Math.round((spentThisMonthPaise / activeRoom.monthlyBudgetPaise) * 100)
      : 0;

  return (
    <div className="rf-neu-dashboard space-y-4 sm:space-y-6">
      <PageHeader
        title={`Welcome back, ${greetingName}`}
        description={`${activeRoom.name} · ${monthLabel}`}
        className="mb-3 sm:mb-5"
        badge={
          <Badge variant="default">
            {activeRoom.memberCount} {activeRoom.memberCount === 1 ? "roommate" : "roommates"}
          </Badge>
        }
        actions={
          <>
            <Link
              href="/expenses/balances"
              className={buttonVariants({ variant: "outline", size: "sm" })}
            >
              View Settlements
            </Link>
            <Link
              href="/assistant"
              className={buttonVariants({ variant: "navy", size: "sm" })}
            >
              <Sparkles className="h-3.5 w-3.5 text-sky-soft-300" />
              Ask Assistant
            </Link>
          </>
        }
      />

      <section aria-label="Quick actions" className="grid grid-cols-3 gap-2.5 sm:gap-3">
        {[
          { href: "/expenses?add=1", icon: ReceiptIndianRupee, label: "Add expense", detail: "Log a shared purchase" },
          { href: openBillsHref, icon: CalendarClock, label: "Pay bills", detail: "Review upcoming dues" },
          { href: "/chores?tab=MINE", icon: ClipboardCheck, label: "My tasks", detail: "View your assignments" },
        ].map(({ href, icon: Icon, label, detail }) => (
          <Link key={label} href={href}
            className="rf-neu-raised rf-neu-quick-action group flex min-h-22 min-w-0 flex-col items-center justify-center gap-2 rounded-2xl border border-border bg-surface px-1.5 py-3 text-center text-xs font-semibold text-ink-900 hover:bg-surface-muted sm:text-sm lg:min-h-20 lg:flex-row lg:justify-start lg:gap-3 lg:px-3.5 lg:text-left xl:px-5">
            <span className="rf-neu-molded-icon"><Icon className="h-5 w-5" aria-hidden="true" /></span>
            <span className="min-w-0"><span className="block font-bold leading-tight">{label}</span><span className="mt-1 hidden text-[11px] font-medium text-ink-500 xl:block">{detail}</span></span>
            <ArrowRight className="ml-auto hidden h-4 w-4 shrink-0 text-accent-ink xl:block" aria-hidden="true" />
          </Link>
        ))}
      </section>

      {/* KPI Row */}
      <section aria-label="Household overview" className="rf-neu-kpi-grid grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Link href="/expenses/balances" className="group block min-w-0 rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-royal-500">
          <Card className="h-full border-accent-border bg-surface text-ink-900 transition-transform group-hover:-translate-y-0.5">
            <CardContent className="rf-neu-kpi-content p-4 sm:p-5">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-semibold text-ink-600">Your Net Balance</p>
                <div className="rf-neu-kpi-icon flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-sky-soft-50 text-accent-ink">
                  <Wallet className="h-4 w-4" />
                </div>
              </div>
              <p className="rf-neu-kpi-number mt-3 text-xl font-extrabold tracking-tight tabular-nums sm:text-2xl text-ink-900">
                {formatINR(myBalancePaise, { showSign: true })}
              </p>
              <p className="mt-1.5 text-xs text-ink-500">
                {myBalancePaise > 0
                  ? "Roommates owe you overall"
                  : myBalancePaise < 0
                    ? "Pending share to settle"
                    : "You're all settled up"}
              </p>
            </CardContent>
          </Card>
        </Link>

        <Link href="/expenses" className="group block min-w-0 rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-royal-500">
          <Card className="h-full transition-colors group-hover:border-sky-soft-200 group-hover:bg-sky-soft-50/30">
            <CardContent className="rf-neu-kpi-content p-4 sm:p-5">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-semibold text-ink-500">Monthly Shared Spend</p>
                <div className="rf-neu-kpi-icon flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-sky-soft-50 text-royal-700">
                  <ReceiptIndianRupee className="h-4 w-4" />
                </div>
              </div>
              <p className="rf-neu-kpi-number mt-3 text-xl font-extrabold tracking-tight tabular-nums sm:text-2xl text-navy-900">
                {formatINR(spentThisMonthPaise)}
              </p>
              {activeRoom.monthlyBudgetPaise > 0 ? (
                <div className="mt-2.5 space-y-2">
                  <div className="flex items-center gap-2">
                    <ProgressBar value={spentThisMonthPaise} max={activeRoom.monthlyBudgetPaise}
                      label="Monthly shared spending budget progress" className="h-1.5" />
                    <span className="shrink-0 text-[11px] font-bold text-royal-700 tabular-nums">{budgetPct}%</span>
                  </div>
                  <p className="text-xs font-semibold text-ink-600 tabular-nums">
                    {formatINR(Math.abs(activeRoom.monthlyBudgetPaise-spentThisMonthPaise))}
                    {spentThisMonthPaise<=activeRoom.monthlyBudgetPaise?" budget left":" over budget"}
                  </p>
                </div>
              ) : (
                <p className="mt-1.5 text-xs text-ink-500">
                  {monthlyExpenses.count} expenses this month
                </p>
              )}
            </CardContent>
          </Card>
        </Link>

        <Link href={openBillsHref} className="group block min-w-0 rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-royal-500">
          <Card className="h-full transition-colors group-hover:border-sky-soft-200 group-hover:bg-sky-soft-50/30">
            <CardContent className="rf-neu-kpi-content p-4 sm:p-5">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-semibold text-ink-500">Upcoming Rent &amp; Bills</p>
                <div className="rf-neu-kpi-icon flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-warning-50 text-warning-600">
                  <CalendarClock className="h-4 w-4" />
                </div>
              </div>
              <p className="rf-neu-kpi-number mt-3 text-xl font-extrabold tracking-tight tabular-nums sm:text-2xl text-navy-900">
                {formatINR(upcomingBillsTotalPaise)}
              </p>
              <p className="mt-1.5 text-xs text-ink-500">
                {openBillCounts.pendingCount} unpaid · {openBillCounts.overdueCount} overdue
                {openBillCounts.priorMonthOverdueCount > 0 && openBillCounts.oldestOverdueMonth
                  ? ` · ${openBillCounts.priorMonthOverdueCount} from prior months`
                  : ""}
              </p>
            </CardContent>
          </Card>
        </Link>

        <Link href="/chores" className="group block min-w-0 rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-royal-500">
          <Card className="h-full transition-colors group-hover:border-sky-soft-200 group-hover:bg-sky-soft-50/30">
            <CardContent className="rf-neu-kpi-content p-4 sm:p-5">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-semibold text-ink-500">Household Tasks</p>
                <div className="rf-neu-kpi-icon flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-success-50 text-success-600">
                  <ClipboardCheck className="h-4 w-4" />
                </div>
              </div>
              <p className="rf-neu-kpi-number mt-3 text-xl font-extrabold tracking-tight tabular-nums sm:text-2xl text-navy-900">
                {chores
                  ? chores.upcomingCount +
                    chores.pendingCount +
                    chores.inProgressCount +
                    chores.overdueCount
                  : openChores.length}{" "}
                open
              </p>
              <p className="mt-1.5 text-xs text-ink-500">
                {chores?.myOpenCount ?? 0} assigned to you · {chores?.overdueCount ?? 0} overdue
              </p>
            </CardContent>
          </Card>
        </Link>
      </section>

      {/* Analytics Trend & Pending Settlements */}
      <div className="grid gap-6 lg:grid-cols-12">
        <Card className="lg:col-span-8">
          <CardHeader>
            <div>
              <CardTitle>6-Month Spending Trend</CardTitle>
              <CardDescription>Total shared outlay across {activeRoom.name}</CardDescription>
            </div>
            <Link
              href="/analytics"
              className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap text-xs font-semibold text-royal-700 hover:underline"
            >
              Full analytics
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </CardHeader>
          <CardContent>
            {analytics && analytics.expenseCount > 0 ? (
              <MiniSpendChartLazy series={analytics.series} />
            ) : (
              <p className="py-12 text-center text-xs text-ink-500">
                Log expenses to visualize your 6-month trend here.
              </p>
            )}
          </CardContent>
        </Card>

        <Card className="lg:col-span-4">
          <CardHeader>
            <div>
              <CardTitle>Pending Settlements</CardTitle>
              <CardDescription>Payments awaiting recipient confirmation</CardDescription>
            </div>
            <Link
              href="/expenses/balances"
              className="inline-flex items-center gap-1 text-xs font-semibold text-royal-700 hover:underline"
            >
              Open
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="rounded-xl border border-border bg-surface-muted/60 p-4">
              <p className="text-xs font-medium text-ink-500">Total awaiting confirm</p>
              <p className="mt-1 text-2xl font-extrabold text-navy-900 tabular-nums">
                {formatINR(pendingSettlementTotal)}
              </p>
              <p className="mt-1 text-xs text-ink-500">
                {pendingSettlements.length} pending{" "}
                {pendingSettlements.length === 1 ? "transfer" : "transfers"}
              </p>
            </div>
            {pendingSettlements.length === 0 ? (
              <p className="py-2 text-center text-xs text-ink-500">
                No settlements awaiting confirmation right now.
              </p>
            ) : (
              pendingSettlements.slice(0, 2).map((s) => (
                <Link
                  key={s.id}
                  href={`/expenses/balances?settlement=${encodeURIComponent(s.id)}`}
                  className="flex items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-xs transition-colors hover:bg-sky-soft-50/70"
                >
                  <span className="truncate font-semibold text-navy-900">
                    {s.fromName} → {s.toName}
                  </span>
                  <span className="shrink-0 font-bold text-warning-700 tabular-nums">
                    {formatINR(s.amountPaise)}
                  </span>
                </Link>
              ))
            )}
          </CardContent>
        </Card>
      </div>

      {/* Main Content */}
      <div className="grid gap-6 lg:grid-cols-12">
        <Card className="lg:col-span-7">
          <CardHeader>
            <div>
              <CardTitle>Recent Shared Expenses</CardTitle>
              <CardDescription>Latest logged items across {activeRoom.name}</CardDescription>
            </div>
            <Link
              href="/expenses"
              className="inline-flex items-center gap-1 text-xs font-semibold text-royal-700 hover:underline"
            >
              View all
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </CardHeader>
          <CardContent className="space-y-2.5">
            {expenses.length === 0 ? (
              <p className="py-6 text-center text-xs text-ink-500">
                No expenses logged yet. Use <strong>+ Add Expense</strong> above to start.
              </p>
            ) : (
              expenses.slice(0, 5).map((expense) => {
                const meta = EXPENSE_CATEGORY_META[expense.category];
                return (
                  <Link
                    key={expense.id}
                    href={`/expenses/${expense.id}`}
                    className="flex items-center justify-between gap-3 rounded-xl border border-border bg-surface-muted/60 px-3.5 py-3 transition-colors hover:border-sky-soft-200 hover:bg-sky-soft-50/40"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <Avatar name={expense.paidByName} size="sm" colorClass="bg-royal-700 text-white" />
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-navy-900">
                          {expense.title}
                        </p>
                        <p className="mt-0.5 text-xs text-ink-500">
                          Paid by {expense.paidByName} · {formatDateShortIST(expense.incurredAt)}
                        </p>
                      </div>
                    </div>
                    <div className="flex shrink-0 flex-col items-end gap-1">
                      <span className="text-sm font-bold text-navy-900 tabular-nums">
                        {formatINR(expense.amountPaise)}
                      </span>
                      <span
                        className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${meta.badgeClass}`}
                      >
                        {meta.shortLabel}
                      </span>
                    </div>
                  </Link>
                );
              })
            )}
          </CardContent>
        </Card>

        <div className="space-y-6 lg:col-span-5">
          <Card className="border-sky-soft-200 bg-gradient-to-br from-sky-soft-50 via-white to-white">
            <CardHeader>
              <div className="flex items-center gap-2.5">
                <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-royal-700 text-white">
                  <Sparkles className="h-4 w-4" />
                </div>
                <div>
                  <CardTitle>RoomieFlow Smart Insights</CardTitle>
                  <CardDescription>Computed from your live flat data</CardDescription>
                </div>
              </div>
            </CardHeader>
            <CardContent className="space-y-3">
              {insights.length === 0 ? (
                <p className="text-xs text-ink-500">
                  Add a budget, recurring bill, or household task to unlock personalized insights.
                </p>
              ) : (
                insights.map((insight) => (
                  <Link
                    key={insight.id}
                    href={getInsightHref(insight.id)}
                    className="block rounded-xl border border-border bg-white p-3.5 shadow-2xs transition-colors hover:border-sky-soft-200 hover:bg-sky-soft-50/40"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs font-bold text-navy-900">{insight.title}</p>
                      {insight.metric && (
                        <Badge
                          variant={
                            insight.tone === "warning"
                              ? "warning"
                              : insight.tone === "positive"
                                ? "success"
                                : "default"
                          }
                        >
                          {insight.metric}
                        </Badge>
                      )}
                    </div>
                    <p className="mt-1 text-xs leading-relaxed text-ink-500">{insight.summary}</p>
                  </Link>
                ))
              )}
              <Link
                href="/assistant"
                className={buttonVariants({ variant: "secondary", className: "w-full", size: "sm" })}
              >
                Open Smart Assistant
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <div>
                <CardTitle>Flatmate Balances</CardTitle>
                <CardDescription>Live net position across {balances?.members.length ?? 0} members</CardDescription>
              </div>
              <Users className="h-4 w-4 text-ink-400" />
            </CardHeader>
            <CardContent className="space-y-2.5">
              {(balances?.members ?? []).map((member) => (
                <Link
                  key={member.userId}
                  href="/expenses/balances"
                  className="flex items-center justify-between gap-3 rounded-xl px-2 py-1.5 transition-colors hover:bg-sky-soft-50/60"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <Avatar
                      name={member.name}
                      size="sm"
                      colorClass={member.isCurrentUser ? "bg-royal-700 text-white" : "bg-navy-900 text-sky-soft-100"}
                    />
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-navy-900">
                        {member.name}
                      </p>
                      <p className="truncate text-[11px] text-ink-500">
                        {member.upiId || member.email}
                      </p>
                    </div>
                  </div>
                  <span
                    className={`shrink-0 text-sm font-bold tabular-nums ${
                      member.balancePaise > 0
                        ? "text-success-600"
                        : member.balancePaise < 0
                          ? "text-danger-600"
                          : "text-ink-500"
                    }`}
                  >
                    {formatINR(member.balancePaise, { showSign: true })}
                  </span>
                </Link>
              ))}
            </CardContent>
          </Card>
        </div>
      </div>

      {/* Bottom Row: Bills & Household Tasks */}
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <div>
              <CardTitle>Upcoming Rent &amp; Utilities</CardTitle>
              <CardDescription>Unpaid cycles for {currentMonth}</CardDescription>
            </div>
            <Link
              href="/bills"
              className="inline-flex items-center gap-1 text-xs font-semibold text-royal-700 hover:underline"
            >
              Manage
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </CardHeader>
          <CardContent className="space-y-2.5">
            {openBills.length === 0 ? (
              <div className="space-y-2 py-5 text-center text-xs text-ink-500">
                <p>All bills for {currentMonth} are settled (or none created yet).</p>
                {openBillCounts.priorMonthOverdueCount > 0 && openBillCounts.oldestOverdueMonth && (
                  <Link
                    href={openBillsHref}
                    className="inline-flex items-center gap-1 font-semibold text-danger-700 hover:underline"
                  >
                    View {openBillCounts.priorMonthOverdueCount} overdue bill
                    {openBillCounts.priorMonthOverdueCount === 1 ? "" : "s"} from prior months
                    <ArrowRight className="h-3 w-3" />
                  </Link>
                )}
              </div>
            ) : (
              openBills.slice(0, 4).map((bill) => (
                <Link
                  key={bill.cycleId}
                  href={`/bills?month=${encodeURIComponent(bill.billingMonth)}&cycle=${encodeURIComponent(bill.cycleId)}`}
                  className="flex items-center justify-between gap-3 rounded-xl border border-border bg-surface-muted/60 px-3.5 py-3 transition-colors hover:border-sky-soft-200 hover:bg-sky-soft-50/40"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-navy-900">{bill.title}</p>
                    <p className="truncate text-xs text-ink-500">
                      {bill.provider || "Recurring bill"} · Due {bill.dueDate}
                    </p>
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-1">
                    <span className="text-sm font-bold tabular-nums text-navy-900">
                      {formatINR(bill.amountPaise)}
                    </span>
                    <Badge
                      variant={
                        bill.status === "OVERDUE"
                          ? "danger"
                          : bill.status === "DUE_TODAY"
                            ? "royal"
                            : bill.status === "DUE_SOON"
                              ? "warning"
                              : "default"
                      }
                    >
                      {bill.status === "OVERDUE"
                        ? "Overdue"
                        : bill.status === "DUE_TODAY"
                          ? "Due Today"
                          : bill.status === "DUE_SOON"
                            ? "Due Soon"
                            : "Upcoming"}
                    </Badge>
                  </div>
                </Link>
              ))
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
              <div>
                <CardTitle>Upcoming Household Tasks</CardTitle>
                <CardDescription>Assigned duties and active rotation</CardDescription>
              </div>
              <Link
                href="/chores"
                className="inline-flex items-center gap-1 text-xs font-semibold text-royal-700 hover:underline"
              >
                All tasks
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </CardHeader>
            <CardContent className="space-y-2.5">
              {openChores.length === 0 ? (
                <p className="py-5 text-center text-xs text-ink-500">
                  No household tasks scheduled yet.
                </p>
              ) : (
                openChores.slice(0, 4).map((chore) => (
                  <Link
                    key={chore.id}
                    href={`/chores?occurrence=${encodeURIComponent(chore.id)}`}
                    className="flex items-center justify-between gap-3 rounded-xl border border-border bg-surface-muted/60 px-3.5 py-3 transition-colors hover:border-sky-soft-200 hover:bg-sky-soft-50/40"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <div
                        className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl ${
                          chore.isOverdue
                            ? "bg-danger-50 text-danger-600"
                            : chore.inProgress
                              ? "bg-royal-700 text-white"
                              : "bg-sky-soft-50 text-royal-700"
                        }`}
                      >
                        <CheckCircle2 className="h-4 w-4" />
                      </div>
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-navy-900">{chore.title}</p>
                        <p className="truncate text-xs text-ink-500">
                          {chore.assignedToName} · Due {chore.dueDate}
                        </p>
                      </div>
                    </div>
                    <Badge
                      variant={
                        chore.isOverdue
                          ? "danger"
                          : chore.inProgress
                            ? "royal"
                            : "muted"
                      }
                    >
                      {chore.isOverdue
                        ? "Overdue"
                        : chore.inProgress
                          ? "In Progress"
                          : chore.isRecurring
                            ? CHORE_FREQUENCY_LABELS[chore.frequency]
                            : "One-time"}
                    </Badge>
                  </Link>
                ))
              )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
