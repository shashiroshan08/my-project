import * as React from "react";
import { cn } from "@/lib/utils";

type BadgeVariant = "default" | "royal" | "navy" | "success" | "warning" | "danger" | "muted";

const badgeClasses: Record<BadgeVariant, string> = {
  default: "bg-sky-soft-50 text-royal-800 border-sky-soft-200",
  royal: "bg-royal-700 text-white border-royal-700",
  navy: "bg-navy-900 text-sky-soft-100 border-navy-800",
  success: "bg-success-50 text-success-600 border-success-100",
  warning: "bg-warning-50 text-warning-600 border-warning-100",
  danger: "bg-danger-50 text-danger-600 border-danger-100",
  muted: "bg-surface-subtle text-ink-500 border-border",
};

export interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  variant?: BadgeVariant;
}

export function Badge({ className, variant = "default", ...props }: BadgeProps) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold leading-4 whitespace-nowrap",
        badgeClasses[variant],
        className
      )}
      {...props}
    />
  );
}
