"use client";

import dynamic from "next/dynamic";
import { Skeleton } from "@/components/ui/progress";
import type { AnalyticsSeriesPoint } from "@/lib/dal/analytics";

const LazyMiniSpendChart = dynamic(
  () =>
    import("@/features/analytics/components/mini-spend-chart").then(
      (mod) => mod.MiniSpendChart
    ),
  {
    ssr: false,
    loading: () => <Skeleton className="h-44 w-full rounded-xl" />,
  }
);

export function MiniSpendChartLazy({ series }: { series: AnalyticsSeriesPoint[] }) {
  return <LazyMiniSpendChart series={series} />;
}
