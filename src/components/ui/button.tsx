import * as React from "react";
import { cn } from "@/lib/utils";

type ButtonVariant = "primary" | "secondary" | "navy" | "ghost" | "outline" | "danger";
type ButtonSize = "sm" | "md" | "lg" | "icon";

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
}

const variantClasses: Record<ButtonVariant, string> = {
  primary:
    "rf-neu-action rf-neu-primary bg-royal-700 text-white hover:bg-royal-800 active:bg-royal-900 hover:shadow-[var(--shadow-glow-royal)]",
  secondary:
    "rf-neu-control bg-sky-soft-50 text-accent-strong hover:bg-accent-surface-strong border border-accent-border",
  navy: "rf-neu-action bg-navy-900 text-white hover:bg-navy-800",
  outline:
    "rf-neu-control bg-surface text-ink-900 border border-control-border hover:border-border-strong hover:bg-surface-muted",
  ghost: "bg-transparent text-ink-700 hover:bg-surface-subtle hover:text-ink-900",
  danger: "rf-neu-control bg-danger-50 text-danger-ink border border-danger-100 hover:bg-danger-100",
};

const sizeClasses: Record<ButtonSize, string> = {
  sm: "h-8 px-3 text-xs rounded-lg gap-1.5",
  md: "h-10 px-4 text-sm rounded-xl gap-2",
  lg: "h-12 px-6 text-sm font-semibold rounded-xl gap-2",
  icon: "h-9 w-9 rounded-xl",
};

export const buttonVariants = ({
  variant = "primary",
  size = "md",
  className,
}: {
  variant?: ButtonVariant;
  size?: ButtonSize;
  className?: string;
} = {}) =>
  cn(
    "inline-flex items-center justify-center font-semibold transition-all duration-150 disabled:opacity-50 disabled:pointer-events-none cursor-pointer whitespace-nowrap",
    variantClasses[variant],
    sizeClasses[size],
    className
  );

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant = "primary", size = "md", type = "button", ...props }, ref) => (
    <button
      ref={ref}
      type={type}
      className={buttonVariants({ variant, size, className })}
      {...props}
    />
  )
);
Button.displayName = "Button";
