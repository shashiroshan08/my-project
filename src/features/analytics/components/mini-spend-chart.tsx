"use client";
import type { AnalyticsSeriesPoint } from "@/lib/dal/analytics";
import { SpendTrend } from "./spend-trend";
export function MiniSpendChart({ series }: { series: AnalyticsSeriesPoint[] }) {
  return <SpendTrend series={series} compact />;
}
