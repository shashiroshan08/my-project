"use client";

import {
  Bar,
  BarChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
} from "recharts";
import type { AnalyticsSeriesPoint } from "@/lib/dal/analytics";
import { formatINR } from "@/lib/money";

export function MiniSpendChart({ series }: { series: AnalyticsSeriesPoint[] }) {
  const data = series.map((p) => ({
    label: p.label,
    Total: Math.round(p.totalPaise / 100),
  }));

  return (
    <div className="h-44 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 4, left: 4, bottom: 0 }}>
          <XAxis
            dataKey="label"
            tick={{ fill: "#64748b", fontSize: 11 }}
            axisLine={false}
            tickLine={false}
          />
          <Tooltip
            formatter={(value) => formatINR(Math.round(Number(value) * 100))}
            contentStyle={{ borderRadius: 10, borderColor: "#cbd5e1", fontSize: 12 }}
          />
          <Bar dataKey="Total" fill="#1d4ed8" radius={[6, 6, 0, 0]} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
