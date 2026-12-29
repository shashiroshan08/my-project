"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { X } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";

export function MarketingMobileMenu({ triggerIcon }: { triggerIcon: React.ReactNode }) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open]);

  return (
    <div className="md:hidden">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-label={open ? "Close menu" : "Open menu"}
        aria-expanded={open}
        className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-navy-700 bg-navy-800 text-white"
      >
        {open ? <X className="h-5 w-5" /> : triggerIcon}
      </button>

      {open && (
        <>
          <div
            className="fixed inset-0 top-16 z-30 bg-navy-950/35"
            aria-hidden="true"
            onClick={() => setOpen(false)}
          />
          <div className="absolute inset-x-0 top-full z-40 border-b border-navy-800 bg-navy-900 px-4 pb-5 pt-3 shadow-xl">
          <nav className="flex flex-col gap-1 text-sm font-medium text-sky-soft-100">
            {[
              { href: "#features", label: "Features" },
              { href: "#how-it-works", label: "How it works" },
              { href: "#india-ready", label: "Built for India" },
              { href: "#security", label: "Security" },
            ].map((item) => (
              <a
                key={item.href}
                href={item.href}
                onClick={() => setOpen(false)}
                className="rounded-xl px-3 py-2.5 hover:bg-navy-800 hover:text-white"
              >
                {item.label}
              </a>
            ))}
          </nav>
          <div className="mt-4 flex flex-col gap-2 border-t border-navy-800 pt-4">
            <Link
              href="/login"
              onClick={() => setOpen(false)}
              className={buttonVariants({
                variant: "outline",
                className: "w-full border-navy-700 bg-navy-800 text-white hover:bg-navy-700",
              })}
            >
              Sign in
            </Link>
            <Link
              href="/dashboard"
              onClick={() => setOpen(false)}
              className={buttonVariants({ variant: "primary", className: "w-full" })}
            >
              Open Workspace
            </Link>
          </div>
          </div>
        </>
      )}
    </div>
  );
}
