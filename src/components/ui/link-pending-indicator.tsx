"use client";

import { useLinkStatus } from "next/link";
import { Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Lightweight inline pending spinner for `<Link>` transitions using Next.js 16 `useLinkStatus`.
 * Renders zero layout shift by toggling visibility/opacity on a fixed-size slot.
 */
export function LinkPendingIndicator({ className }: { className?: string }) {
  const { pending } = useLinkStatus();

  return (
    <Loader2
      aria-hidden="true"
      className={cn(
        "h-3.5 w-3.5 shrink-0 animate-spin transition-opacity duration-150",
        pending ? "opacity-100" : "opacity-0 pointer-events-none hidden",
        className
      )}
    />
  );
}

/**
 * Swaps an idle trailing icon (e.g. ArrowRight) with a spinner while a `<Link>` transition is pending.
 */
export function LinkPendingArrow({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  const { pending } = useLinkStatus();

  if (pending) {
    return (
      <Loader2
        aria-label="Loading"
        className={cn("h-3.5 w-3.5 shrink-0 animate-spin", className)}
      />
    );
  }

  return <>{children}</>;
}
