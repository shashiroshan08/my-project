import Link from "next/link";
import { Menu } from "lucide-react";
import { RoomieFlowLogo } from "@/components/layout/logo";
import { buttonVariants } from "@/components/ui/button";
import { MarketingMobileMenu } from "@/components/layout/marketing-mobile-menu";

export default function MarketingLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="rf-neu-marketing flex min-h-screen flex-col bg-page">
      <header className="sticky top-0 z-40 border-b border-navy-800/40 bg-navy-900/95 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 sm:px-6 lg:px-8">
          <Link href="/" className="shrink-0" aria-label="RoomieFlow home">
            <RoomieFlowLogo variant="light" size="md" />
          </Link>

          <nav className="hidden items-center gap-5 whitespace-nowrap text-sm font-medium text-sky-soft-100/85 md:flex lg:gap-7">
            <a href="#features" className="transition-colors hover:text-white">
              Features
            </a>
            <a href="#how-it-works" className="transition-colors hover:text-white">
              How it works
            </a>
            <a href="#india-ready" className="transition-colors hover:text-white">
              Built for India
            </a>
            <a href="#security" className="transition-colors hover:text-white">
              Security
            </a>
          </nav>

          <div className="hidden shrink-0 items-center gap-2.5 whitespace-nowrap md:flex lg:gap-3">
            <Link
              href="/login"
              className="text-sm font-semibold text-sky-soft-100 transition-colors hover:text-white px-2.5 py-1.5"
            >
              Sign in
            </Link>
            <Link
              href="/dashboard"
              className={buttonVariants({
                variant: "primary",
                size: "sm",
                className: "h-9 px-4 text-sm shadow-[var(--shadow-glow-royal)]",
              })}
            >
              Open Workspace
            </Link>
          </div>

          <MarketingMobileMenu triggerIcon={<Menu className="h-5 w-5" />} />
        </div>
      </header>

      <main className="flex-1">{children}</main>

      <footer className="border-t border-navy-800 bg-navy-950 text-sky-soft-100/75">
        <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:px-8">
          <div className="grid gap-8 md:grid-cols-4">
            <div className="md:col-span-2">
              <RoomieFlowLogo variant="light" size="md" />
              <p className="mt-3 max-w-md text-sm leading-relaxed text-sky-soft-100/65">
                Independent shared-living operating system for college students and young
                professionals across India. Split rent, manage household tasks, and stay balanced
                without spreadsheet friction.
              </p>
            </div>
            <div>
              <h4 className="text-xs font-bold uppercase tracking-wider text-white">Product</h4>
              <ul className="mt-3 space-y-2 text-sm">
                <li>
                  <Link href="/dashboard" className="hover:text-white transition-colors">
                    Dashboard
                  </Link>
                </li>
                <li>
                  <Link href="/expenses" className="hover:text-white transition-colors">
                    Expense Splitting
                  </Link>
                </li>
                <li>
                  <Link href="/bills" className="hover:text-white transition-colors">
                    Rent &amp; Utilities
                  </Link>
                </li>
                <li>
                  <Link href="/chores" className="hover:text-white transition-colors">
                    Household Tasks
                  </Link>
                </li>
              </ul>
            </div>
            <div>
              <h4 className="text-xs font-bold uppercase tracking-wider text-white">Workspace</h4>
              <ul className="mt-3 space-y-2 text-sm">
                <li>
                  <Link href="/assistant" className="hover:text-white transition-colors">
                    Smart Assistant
                  </Link>
                </li>
                <li>
                  <Link href="/analytics" className="hover:text-white transition-colors">
                    Spend Analytics
                  </Link>
                </li>
                <li>
                  <Link href="/login" className="hover:text-white transition-colors">
                    Sign In
                  </Link>
                </li>
                <li>
                  <Link href="/signup" className="hover:text-white transition-colors">
                    Create Account
                  </Link>
                </li>
              </ul>
            </div>
          </div>

          <div className="mt-10 flex flex-col items-start justify-between gap-3 border-t border-navy-800/80 pt-6 text-xs text-sky-soft-100/50 sm:flex-row sm:items-center">
            <p>© {new Date().getFullYear()} RoomieFlow. All rights reserved.</p>
            <p>Crafted for modern shared living in India · INR (₹) &amp; UPI ready</p>
          </div>
        </div>
      </footer>
    </div>
  );
}
