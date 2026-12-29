"use client";

import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { AnalyticsSeriesPoint } from "@/lib/dal/analytics";
import { formatINR } from "@/lib/money";

function formatShortRupee(value: number): string {
  const n = Math.round(Number(value));
  if (n >= 100000) return `₹${(n / 100000).toFixed(1)}L`;
  if (n >= 1000) {
    const k = n / 1000;
    return `₹${Number.isInteger(k) ? k : k.toFixed(1)}k`;
  }
  return `₹${n}`;
}

export function MiniSpendChart({ series }: { series: AnalyticsSeriesPoint[] }) {
  const data = series.map((p) => ({
    label: p.label,
    Total: Math.round(p.totalPaise / 100),
  }));

  return (
    <div
      role="img"
      aria-label={`Monthly shared spending bar chart across ${series.length} periods`}
      className="h-48 w-full min-w-0"
    >
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
          <XAxis
            dataKey="label"
            tick={{ fill: "#526071", fontSize: 11 }}
            axisLine={false}
            tickLine={false}
          />
          <YAxis
            tick={{ fill: "#526071", fontSize: 10 }}
            axisLine={false}
            tickLine={false}
            width={52}
            tickFormatter={formatShortRupee}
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
