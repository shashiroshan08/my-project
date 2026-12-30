"use client";

import { useEffect, useRef, useState } from "react";
import type { AnalyticsSeriesPoint } from "@/lib/dal/analytics";
import { formatINR } from "@/lib/money";
import { cn } from "@/lib/utils";

export function SpendTrend({ series, compact = false }: { series: AnalyticsSeriesPoint[]; compact?: boolean }) {
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const scrollerRef = useRef<HTMLDivElement>(null);
  const selected = series.find(point => point.key === selectedKey) ?? series.at(-1);
  // When a narrow viewport scrolls horizontally, reveal the selected/current
  // period without moving the page vertically or stealing keyboard focus.
  useEffect(() => {
    const scroller = scrollerRef.current;
    const button = scroller?.querySelector<HTMLButtonElement>('button[aria-pressed="true"]');
    if (!scroller || !button) return;
    const parent = scroller.getBoundingClientRect(), child = button.getBoundingClientRect();
    if (child.right > parent.right) scroller.scrollLeft += child.right - parent.right + 4;
    else if (child.left < parent.left) scroller.scrollLeft -= parent.left - child.left + 4;
  }, [selected?.key]);
  const max = Math.max(1, ...series.map(point => point.totalPaise));
  const categories = [
    { key: "rentPaise", name: "Rent", color: "bg-chart-rent" },
    { key: "utilitiesPaise", name: "Utilities", color: "bg-chart-utilities" },
    { key: "otherPaise", name: "Other", color: "bg-chart-other" },
  ] as const;
  if (!selected) return <p className="text-xs text-ink-500">No periods available.</p>;
  return (
    <div className="min-w-0 space-y-3">
      <p className="text-xs text-ink-500">Tap or select a bar to see exact spending, including months with no expenses.</p>
      <div ref={scrollerRef} className="overflow-x-auto scrollbar-subtle px-1 pt-1 pb-2">
        <div role="group" aria-label="Select a spending period" className="grid grid-flow-col auto-cols-[minmax(2.75rem,1fr)] gap-1">
          {series.map(point => (
            <button key={point.key} type="button" aria-pressed={selected.key === point.key}
              aria-label={`${point.label}, ${formatINR(point.totalPaise)}`}
              onClick={() => setSelectedKey(point.key)}
              className={cn("min-w-0 rounded-xl border px-1 py-2 text-center cursor-pointer transition-colors motion-safe:active:scale-[0.97]", selected.key === point.key ? "border-royal-500 bg-sky-soft-50" : "border-transparent hover:bg-surface-subtle")}
            >
              <span className={cn("relative flex items-end justify-center border-b border-border", compact ? "h-24" : "h-40")}>
                {point.totalPaise > 0 ? (
                  <span aria-hidden="true" className="flex min-h-1 w-full max-w-9 flex-col-reverse overflow-hidden rounded-t-lg" style={{ height: `${Math.min(100, point.totalPaise / max * 100)}%` }}>
                    {categories.map(cat => <span key={cat.key} className={cat.color} style={{ flex: point[cat.key] }} />)}
                  </span>
                ) : <span aria-hidden="true" className="h-1 w-full max-w-9 rounded-full bg-border-strong" />}
              </span>
              <span className="mt-1 block truncate text-[10px] font-semibold text-ink-700">{point.label}</span>
            </button>
          ))}
        </div>
      </div>
      <div aria-live="polite" className="rounded-xl border border-border bg-surface-muted p-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-bold text-ink-700">{selected.label}</span>
          <strong className="text-base tabular-nums text-navy-900">{formatINR(selected.totalPaise)}</strong>
        </div>
        {!compact && <div className="mt-2 grid grid-cols-3 gap-2 text-xs">
          {categories.map(cat => <div key={cat.key} className="min-w-0"><span className="flex items-center gap-1 text-ink-500"><span aria-hidden="true" className={cn("h-2 w-2 rounded-full", cat.color)} />{cat.name}</span><span className="block break-words font-semibold text-ink-900 tabular-nums">{formatINR(selected[cat.key])}</span></div>)}
        </div>}
      </div>
    </div>
  );
}
