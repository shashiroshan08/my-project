import { cn } from "@/lib/utils";

interface ProgressBarProps {
  value: number;
  max?: number;
  barClassName?: string;
  className?: string;
  label?: string;
}

export function ProgressBar({
  value,
  max = 100,
  barClassName,
  className,
  label,
}: ProgressBarProps) {
  const safeMax = max > 0 ? max : 100;
  const percentage = Math.max(0, Math.min(100, Math.round((value / safeMax) * 100)));

  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuenow={percentage}
      aria-valuemin={0}
      aria-valuemax={100}
      className={cn("rf-neu-inset h-2.5 w-full overflow-hidden rounded-full bg-accent-surface-strong", className)}
    >
      <div
        className={cn("h-full rounded-full bg-royal-700 transition-all duration-300", barClassName)}
        style={{ width: `${percentage}%` }}
      />
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={cn(
        "animate-pulse rounded-xl bg-gradient-to-r from-surface-subtle via-sky-soft-50 to-surface-subtle",
        className
      )}
    />
  );
}
