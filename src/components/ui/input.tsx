import * as React from "react";
import { cn } from "@/lib/utils";

export const Input = React.forwardRef<
  HTMLInputElement,
  React.InputHTMLAttributes<HTMLInputElement>
>(({ className, ...props }, ref) => (
  <input
    ref={ref}
    className={cn(
      "rf-neu-input h-10 w-full rounded-xl border border-control-border bg-surface-muted px-3.5 text-sm text-ink-900 placeholder:text-ink-400 transition-colors focus:border-royal-600 focus:outline-none focus:ring-2 focus:ring-royal-500/35 disabled:bg-surface-subtle disabled:text-ink-500",
      className
    )}
    {...props}
  />
));
Input.displayName = "Input";

export const Select = React.forwardRef<
  HTMLSelectElement,
  React.SelectHTMLAttributes<HTMLSelectElement>
>(({ className, children, ...props }, ref) => (
  <select
    ref={ref}
    className={cn(
      "rf-neu-input h-10 w-full rounded-xl border border-control-border bg-surface-muted px-3 text-sm text-ink-900 transition-colors focus:border-royal-600 focus:outline-none focus:ring-2 focus:ring-royal-500/35 disabled:bg-surface-subtle disabled:text-ink-500",
      className
    )}
    {...props}
  >
    {children}
  </select>
));
Select.displayName = "Select";

export const Label = React.forwardRef<
  HTMLLabelElement,
  React.LabelHTMLAttributes<HTMLLabelElement>
>(({ className, ...props }, ref) => (
  <label
    ref={ref}
    className={cn("text-xs font-semibold text-ink-700 block mb-1.5", className)}
    {...props}
  />
));
Label.displayName = "Label";
