"use client";

import Link from "next/link";
import { AlertTriangle, Home, RotateCcw } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";

export default function AppSectionError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="flex min-h-[55vh] flex-col items-center justify-center rounded-3xl border border-border bg-white px-6 py-12 text-center">
      <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-danger-50 text-danger-600 ring-1 ring-danger-100">
        <AlertTriangle className="h-6 w-6" />
      </div>
      <h2 className="text-xl font-extrabold tracking-tight text-navy-900">
        Could not load this view
      </h2>
      <p className="mt-2 max-w-md text-xs leading-relaxed text-ink-500">
        A temporary error interrupted rendering. Your rooms, expenses, and balances are safe.
        {error.digest ? ` Reference: ${error.digest}` : ""}
      </p>
      <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
        <Button size="sm" onClick={reset}>
          <RotateCcw className="h-3.5 w-3.5" />
          Try again
        </Button>
        <Link href="/dashboard" className={buttonVariants({ variant: "outline", size: "sm" })}>
          <Home className="h-3.5 w-3.5" />
          Back to Dashboard
        </Link>
      </div>
    </div>
  );
}
