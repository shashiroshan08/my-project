"use client";

import Link from "next/link";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  BarChart3,
  Download,
  Home,
  Sparkles,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Avatar } from "@/components/ui/avatar";
import { ProgressBar } from "@/components/ui/progress";
import { buttonVariants } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import type { AnalyticsPeriod, RoomAnalyticsDTO } from "@/lib/dal/analytics";
import { EXPENSE_CATEGORY_META } from "@/lib/expenses/categories";
import { formatINR } from "@/lib/money";
import { cn } from "@/lib/utils";

interface AnalyticsViewProps {
  analytics: RoomAnalyticsDTO | null;
  authConfigured: boolean;
}

export function AnalyticsView({ analytics, authConfigured }: AnalyticsViewProps) {
  if (!authConfigured || !analytics) {
    return (
      <div className="space-y-6">
        <PageHeader
          title="Analytics & Insights"
          description="Understand monthly spending trends, category shares, and member contributions."
        />
        <EmptyState
          icon={Home}
          title={authConfigured ? "Create or join a flat first" : "Database setup required"}
          description={
            authConfigured
              ? "Analytics calculate from your shared room's real expense ledger."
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

  const chartData = analytics.series.map((p) => ({
    label: p.label,
    Rent: Math.round(p.rentPaise / 100),
    Utilities: Math.round(p.utilitiesPaise / 100),
    Other: Math.round(p.otherPaise / 100),
  }));

  const memberChartData = analytics.members.map((m) => ({
    name: m.firstName,
    Paid: Math.round(m.paidPaise / 100),
    Share: Math.round(m.owedSharePaise / 100),
  }));

  return (
    <div className="space-y-6">
      <PageHeader
        title="Analytics & Insights"
        description={`Live financial breakdown for ${analytics.roomName} · ${analytics.expenseCount} expenses in selected period.`}
        actions={
          <>
            <div className="inline-flex rounded-xl border border-border bg-white p-1">
              {(
                [
                  { id: "6m", label: "6M" },
                  { id: "12m", label: "12M" },
                  { id: "yearly", label: "Yearly" },
                ] as { id: AnalyticsPeriod; label: string }[]
              ).map((tab) => (
                <Link
                  key={tab.id}
                  href={`/analytics?period=${tab.id}`}
                  className={cn(
                    "rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors",
                    analytics.period === tab.id
                      ? "bg-royal-700 text-white"
                      : "text-ink-500 hover:text-navy-900"
                  )}
                >
                  {tab.label}
                </Link>
              ))}
            </div>
            <a
              href={`/api/exports/expenses?roomId=${encodeURIComponent(analytics.roomId)}`}
              className={buttonVariants({ variant: "outline", size: "sm" })}
            >
              <Download className="h-4 w-4" />
              Export CSV
            </a>
          </>
        }
      />

      {/* KPI Row */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardContent className="p-5">
            <p className="text-xs font-semibold text-ink-500">This Month ({analytics.currentMonth})</p>
            <p className="mt-2 text-2xl font-extrabold text-navy-900 tabular-nums">
              {formatINR(analytics.currentMonthTotalPaise)}
            </p>
            {analytics.momDeltaPct !== null ? (
              <p
                className={cn(
                  "mt-2 flex items-center gap-1 text-xs font-semibold tabular-nums",
                  analytics.momDeltaPct > 0 ? "text-warning-600" : "text-success-600"
                )}
              >
                {analytics.momDeltaPct > 0 ? (
                  <TrendingUp className="h-3.5 w-3.5" />
                ) : (
                  <TrendingDown className="h-3.5 w-3.5" />
                )}
                {analytics.momDeltaPct > 0 ? "+" : ""}
                {analytics.momDeltaPct}% vs last month
              </p>
            ) : (
              <p className="mt-2 text-xs text-ink-400">No prior month data yet</p>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-5">
            <p className="text-xs font-semibold text-ink-500">Housing (Rent)</p>
            <p className="mt-2 text-2xl font-extrabold text-navy-900 tabular-nums">
              {formatINR(analytics.rentTotalPaise)}
            </p>
            <p className="mt-2 text-xs text-ink-500 tabular-nums">
              {analytics.periodTotalPaise > 0
                ? `${Math.round((analytics.rentTotalPaise / analytics.periodTotalPaise) * 100)}% of period spend`
                : "Selected period"}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-5">
            <p className="text-xs font-semibold text-ink-500">Utilities &amp; Fixed Bills</p>
            <p className="mt-2 text-2xl font-extrabold text-navy-900 tabular-nums">
              {formatINR(analytics.utilitiesTotalPaise)}
            </p>
            <p className="mt-2 text-xs text-ink-500">
              Power, Wi-Fi, Water, Gas, Help, Society
            </p>
          </CardContent>
        </Card>

        <Card className="border-sky-soft-200 bg-sky-soft-50/70">
          <CardContent className="p-5">
            <div className="flex items-center gap-1.5 text-xs font-bold text-royal-800">
              <Sparkles className="h-3.5 w-3.5 text-royal-700" />
              Period Average
            </div>
            <p className="mt-2 text-2xl font-extrabold text-navy-900 tabular-nums">
              {formatINR(analytics.periodAveragePaise)}
            </p>
            <p className="mt-2 text-xs text-ink-500">
              {analytics.period === "yearly" ? "Average per year" : "Average per month"}
            </p>
          </CardContent>
        </Card>
      </div>

      {analytics.expenseCount === 0 ? (
        <EmptyState
          icon={BarChart3}
          title="No expenses in this period yet"
          description="Log shared expenses or pay a recurring bill to unlock interactive spending charts and trends."
          action={
            <Link href="/expenses" className={buttonVariants({ variant: "primary", size: "sm" })}>
              Go to Expenses
            </Link>
          }
        />
      ) : (
        <>
          <div className="grid gap-6 lg:grid-cols-12">
            {/* Stacked Spending Trend */}
            <Card className="lg:col-span-8">
              <CardHeader>
                <div>
                  <CardTitle>
                    {analytics.period === "yearly"
                      ? "Yearly Spending Comparison"
                      : `${analytics.period === "12m" ? "12-Month" : "6-Month"} Spending Trend`}
                  </CardTitle>
                  <CardDescription>
                    Stacked view: Rent (dark navy), Utilities (royal blue), Other (light blue)
                  </CardDescription>
                </div>
                <Badge variant="default">INR (₹)</Badge>
              </CardHeader>
              <CardContent className="h-72">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={chartData} margin={{ top: 10, right: 8, left: 0, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                    <XAxis
                      dataKey="label"
                      tick={{ fill: "#64748b", fontSize: 11 }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <YAxis
                      tick={{ fill: "#64748b", fontSize: 11 }}
                      axisLine={false}
                      tickLine={false}
                      tickFormatter={(v) => `₹${Math.round(Number(v) / 1000)}k`}
                    />
                    <Tooltip
                      formatter={(value) => formatINR(Math.round(Number(value) * 100))}
                      contentStyle={{
                        borderRadius: 12,
                        borderColor: "#cbd5e1",
                        fontSize: 12,
                      }}
                    />
                    <Legend wrapperStyle={{ fontSize: 12 }} />
                    <Bar dataKey="Rent" stackId="a" fill="#0b1530" radius={[0, 0, 0, 0]} />
                    <Bar dataKey="Utilities" stackId="a" fill="#1d4ed8" radius={[0, 0, 0, 0]} />
                    <Bar dataKey="Other" stackId="a" fill="#93c5fd" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </CardContent>
            </Card>

            {/* Category Breakdown */}
            <Card className="lg:col-span-4">
              <CardHeader>
                <div>
                  <CardTitle>Category Breakdown</CardTitle>
                  <CardDescription>Share of period total</CardDescription>
                </div>
              </CardHeader>
              <CardContent className="space-y-3.5">
                {analytics.categories.map((row) => {
                  const meta = EXPENSE_CATEGORY_META[row.category];
                  return (
                    <div key={row.category} className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-semibold text-navy-900">{row.label}</span>
                        <span className="font-bold text-ink-700 tabular-nums">
                          {formatINR(row.periodTotalPaise)} ({row.sharePct}%)
                        </span>
                      </div>
                      <ProgressBar
                        value={row.periodTotalPaise}
                        max={analytics.periodTotalPaise || 1}
                        barClassName={meta.barClass}
                        className="h-2"
                      />
                    </div>
                  );
                })}
              </CardContent>
            </Card>
          </div>

          {/* Member Contribution Chart + Cards */}
          <div className="grid gap-6 lg:grid-cols-12">
            <Card className="lg:col-span-7">
              <CardHeader>
                <div>
                  <CardTitle>Paid vs Fair Share by Roommate</CardTitle>
                  <CardDescription>
                    Compare upfront payments against each member&apos;s actual split share
                  </CardDescription>
                </div>
              </CardHeader>
              <CardContent className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={memberChartData} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                    <XAxis
                      dataKey="name"
                      tick={{ fill: "#64748b", fontSize: 11 }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <YAxis
                      tick={{ fill: "#64748b", fontSize: 11 }}
                      axisLine={false}
                      tickLine={false}
                      tickFormatter={(v) => `₹${Math.round(Number(v) / 1000)}k`}
                    />
                    <Tooltip
                      formatter={(value) => formatINR(Math.round(Number(value) * 100))}
                      contentStyle={{ borderRadius: 12, borderColor: "#cbd5e1", fontSize: 12 }}
                    />
                    <Legend wrapperStyle={{ fontSize: 12 }} />
                    <Bar dataKey="Paid" fill="#1d4ed8" radius={[6, 6, 0, 0]} />
                    <Bar dataKey="Share" fill="#93c5fd" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </CardContent>
            </Card>

            <Card className="border-sky-soft-200 bg-gradient-to-br from-sky-soft-50 via-white to-white lg:col-span-5">
              <CardHeader>
                <div>
                  <CardTitle className="flex items-center gap-2">
                    <Sparkles className="h-4 w-4 text-royal-700" />
                    Smart Spending Insights
                  </CardTitle>
                  <CardDescription>Automated anomaly &amp; budget checks</CardDescription>
                </div>
              </CardHeader>
              <CardContent className="space-y-3">
                {analytics.insights.length === 0 ? (
                  <p className="text-xs text-ink-500">
                    No unusual trends detected in this period.
                  </p>
                ) : (
                  analytics.insights.map((ins) => (
                    <div
                      key={ins.id}
                      className="rounded-xl border border-border bg-white p-3.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-xs font-bold text-navy-900">{ins.title}</p>
                        {ins.metric && (
                          <Badge
                            variant={
                              ins.tone === "warning"
                                ? "warning"
                                : ins.tone === "positive"
                                  ? "success"
                                  : "default"
                            }
                          >
                            {ins.metric}
                          </Badge>
                        )}
                      </div>
                      <p className="mt-1 text-xs text-ink-500">{ins.summary}</p>
                    </div>
                  ))
                )}
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader>
              <div>
                <CardTitle>Member Contribution Summary</CardTitle>
                <CardDescription>Upfront outlay, actual owed share, and period difference</CardDescription>
              </div>
            </CardHeader>
            <CardContent className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {analytics.members.map((m) => (
                <div
                  key={m.userId}
                  className="rounded-2xl border border-border bg-surface-muted/60 p-4 space-y-2"
                >
                  <div className="flex items-center gap-2.5">
                    <Avatar
                      name={m.name}
                      size="sm"
                      colorClass={m.isCurrentUser ? "bg-royal-700 text-white" : "bg-navy-900 text-sky-soft-100"}
                    />
                    <p className="truncate text-sm font-bold text-navy-900">{m.firstName}</p>
                  </div>
                  <div className="space-y-1 text-xs tabular-nums">
                    <div className="flex justify-between">
                      <span className="text-ink-500">Paid</span>
                      <span className="font-bold text-navy-900">{formatINR(m.paidPaise)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-ink-500">Share</span>
                      <span className="font-semibold text-ink-700">{formatINR(m.owedSharePaise)}</span>
                    </div>
                    <div className="flex justify-between border-t border-border pt-1">
                      <span className="text-ink-500">Net</span>
                      <span
                        className={cn(
                          "font-extrabold",
                          m.netContributionPaise >= 0 ? "text-success-600" : "text-danger-600"
                        )}
                      >
                        {formatINR(m.netContributionPaise, { showSign: true })}
                      </span>
                    </div>
                  </div>
                </div>
              ))}
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
