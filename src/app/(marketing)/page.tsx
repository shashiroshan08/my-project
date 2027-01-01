import Link from "next/link";
import {
  ArrowRight,
  BarChart3,
  Bell,
  CalendarClock,
  CheckCircle2,
  ClipboardCheck,
  Lock,
  ReceiptIndianRupee,
  ShieldCheck,
  Sparkles,
  Split,
  Users,
  Wallet,
} from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Avatar } from "@/components/ui/avatar";
import { ProgressBar } from "@/components/ui/progress";
import { SAMPLE_MEMBERS } from "@/lib/mock-data";

export const dynamic = "force-dynamic";

const MODULES = [
  {
    icon: ReceiptIndianRupee,
    title: "Shared Expense Tracking",
    description:
      "Log groceries, maid salary, Wi-Fi, water cans, and house orders in seconds with clean Indian categories.",
  },
  {
    icon: Split,
    title: "Automatic Bill Splitting",
    description:
      "Integer-paise precision across equal, exact, percentage, or custom shares with simplified UPI settlement plans.",
  },
  {
    icon: CalendarClock,
    title: "Rent & Utility Cycles",
    description:
      "Track recurring monthly rent, BESCOM/MSEDCL power, society maintenance, and gas refills before due dates.",
  },
  {
    icon: ClipboardCheck,
    title: "Fair Household Tasks",
    description:
      "Automatic rotation schedules for kitchen wipe-downs, trash duty, and water refills so everyone contributes fairly.",
  },
  {
    icon: Sparkles,
    title: "RoomieFlow Smart Assistant",
    description:
      "Ask about monthly spend, spot rising utility bills, and draft friendly reminders — always requiring your approval.",
  },
  {
    icon: BarChart3,
    title: "Analytics & Insights",
    description:
      "Visual monthly trends, category shares, and per-member contribution charts that keep budgets transparent.",
  },
  {
    icon: Users,
    title: "Rooms & Member Roles",
    description:
      "Manage 2BHK flats, 3BHK apartments, or PG rooms with Owner, Admin, and Member permissions and invite codes.",
  },
  {
    icon: Bell,
    title: "Reminders & Notifications",
    description:
      "Timely alerts for rent deadlines, pending UPI confirmations, and assigned household tasks without noisy group chats.",
  },
];

const STEPS = [
  {
    step: "01",
    title: "Create your flat & invite roommates",
    description:
      "Set up your 2BHK, 3BHK, or PG room in under a minute, define rent cycle dates, and share a secure invite code.",
  },
  {
    step: "02",
    title: "Log expenses, bills & household tasks",
    description:
      "Split rent, cook salaries, Blinkit runs, and electricity bills with zero rounding errors while rotating weekly household tasks.",
  },
  {
    step: "03",
    title: "Settle up in fewer UPI transfers",
    description:
      "See net balances at a glance, simplify circular debts, and confirm settlements with transparent audit trails.",
  },
];

const INDIA_HIGHLIGHTS = [
  "Native ₹ INR formatting with paise-accurate split math",
  "Built for 2BHK/3BHK flats, PGs, hostels, and coliving homes",
  "Ready-made categories: Rent, Cook/Maid, Wi-Fi, Power, Water, Gas",
  "UPI ID profiles and two-step payment confirmation flow",
];

export default function LandingPage() {
  return (
    <>
      {/* Hero Section */}
      <section className="bg-navy-grid relative overflow-hidden text-white">
        <div className="mx-auto grid max-w-7xl items-center gap-12 px-4 py-16 sm:px-6 sm:py-22 lg:grid-cols-12 lg:px-8 lg:py-26">
          <div className="lg:col-span-6">
            <div className="inline-flex items-center gap-2 rounded-full border border-sky-soft-300/25 bg-royal-900/50 px-3.5 py-1.5 text-xs font-semibold text-sky-soft-200">
              <Sparkles className="h-3.5 w-3.5 text-sky-soft-300" />
              Shared living made effortless for India
            </div>

            <h1 className="mt-6 text-4xl font-extrabold leading-[1.08] tracking-tight sm:text-5xl lg:text-[54px]">
              One calm hub for{" "}
              <span className="bg-gradient-to-r from-sky-soft-200 via-sky-soft-300 to-royal-500 bg-clip-text text-transparent">
                rent, splits, bills &amp; tasks.
              </span>
            </h1>

            <p className="mt-5 max-w-xl text-base leading-relaxed text-sky-soft-100/80 sm:text-lg">
              RoomieFlow replaces messy WhatsApp threads and spreadsheets with accurate ₹ INR
              bill splitting, automated rent reminders, fair household task rotation, and smart
              household insights — crafted for college students and young professionals.
            </p>

            <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:items-center">
              <Link
                href="/dashboard"
                className={buttonVariants({
                  variant: "primary",
                  size: "lg",
                  className: "shadow-[var(--shadow-glow-royal)]",
                })}
              >
                Explore Live Workspace
                <ArrowRight className="h-4 w-4" />
              </Link>
              <Link
                href="/signup"
                className={buttonVariants({
                  variant: "outline",
                  size: "lg",
                  className:
                    "border-sky-soft-300/30 bg-navy-800/80 text-white hover:bg-navy-700 hover:border-sky-soft-300/50",
                })}
              >
                Create Free Account
              </Link>
            </div>

            <div className="mt-8 flex flex-wrap items-center gap-x-6 gap-y-2.5 text-xs font-medium text-sky-soft-200/80">
              <span className="inline-flex items-center gap-1.5">
                <CheckCircle2 className="h-4 w-4 text-sky-soft-300" />
                Zero rounding drift
              </span>
              <span className="inline-flex items-center gap-1.5">
                <CheckCircle2 className="h-4 w-4 text-sky-soft-300" />
                Mobile-first responsive UI
              </span>
              <span className="inline-flex items-center gap-1.5">
                <CheckCircle2 className="h-4 w-4 text-sky-soft-300" />
                Privacy-first architecture
              </span>
            </div>
          </div>

          {/* Interactive-style Workspace Preview Card */}
          <div className="lg:col-span-6">
            <div className="rf-neu-preview relative mx-auto max-w-lg rounded-3xl border border-sky-soft-300/20 bg-surface p-5 text-navy-900 sm:p-6">
              <div className="flex items-center justify-between gap-3 border-b border-border pb-4">
                <div>
                  <p className="text-[11px] font-bold uppercase tracking-wider text-royal-700">
                    Active Flat
                  </p>
                  <h2 className="text-lg font-extrabold tracking-tight text-navy-900">
                    Koramangala 3BHK
                  </h2>
                </div>
                <div className="flex -space-x-2">
                  {SAMPLE_MEMBERS.map((member) => (
                    <Avatar
                      key={member.id}
                      name={member.name}
                      size="sm"
                      colorClass={member.avatarColor}
                    />
                  ))}
                </div>
              </div>

              <div className="mt-4 grid grid-cols-2 gap-3">
                <div className="rounded-2xl bg-navy-900 p-4 text-white">
                  <p className="text-[11px] font-medium text-sky-soft-200">Your net balance</p>
                  <p className="mt-1 text-2xl font-extrabold tabular-nums text-white">
                    +₹37,916.91
                  </p>
                  <p className="mt-1 text-[11px] text-sky-soft-300">Owed by 3 flatmates</p>
                </div>
                <div className="rounded-2xl border border-sky-soft-200 bg-sky-soft-50 p-4">
                  <p className="text-[11px] font-medium text-ink-500">Monthly budget</p>
                  <p className="mt-1 text-2xl font-extrabold tabular-nums text-navy-900">
                    90.5%
                  </p>
                  <ProgressBar value={70589} max={78000} className="mt-2 h-1.5" />
                </div>
              </div>

              <div className="mt-4 space-y-2.5">
                {[
                  {
                    title: "BESCOM Electricity Bill",
                    sub: "Due tomorrow · Equal (4)",
                    amount: "₹3,640",
                    badge: "Due Soon",
                    variant: "warning" as const,
                  },
                  {
                    title: "ACT Fibernet 300 Mbps",
                    sub: "Paid by Sneha · Equal (4)",
                    amount: "₹1,179",
                    badge: "Paid",
                    variant: "success" as const,
                  },
                  {
                    title: "Kitchen Counter Wipe",
                    sub: "Assigned to Arjun · Today",
                    amount: "5-day streak",
                    badge: "Task",
                    variant: "default" as const,
                  },
                ].map((row) => (
                  <div
                    key={row.title}
                    className="rf-neu-inset flex items-center justify-between gap-3 rounded-xl border border-border bg-surface-muted px-3.5 py-2.5"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-navy-900">{row.title}</p>
                      <p className="truncate text-xs text-ink-500">{row.sub}</p>
                    </div>
                    <div className="flex shrink-0 flex-col items-end gap-1">
                      <span className="text-xs font-bold tabular-nums text-navy-900">
                        {row.amount}
                      </span>
                      <Badge variant={row.variant}>{row.badge}</Badge>
                    </div>
                  </div>
                ))}
              </div>

              <div className="mt-4 flex items-start gap-3 rounded-2xl border border-sky-soft-200 bg-gradient-to-r from-sky-soft-50 to-white p-3.5">
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-royal-700 text-white">
                  <Sparkles className="h-4 w-4" />
                </div>
                <p className="text-xs leading-relaxed text-ink-700">
                  <span className="font-bold text-navy-900">Smart Insight:</span> All December
                  balances can be cleared in just{" "}
                  <span className="font-semibold text-royal-700">3 direct UPI transfers</span>{" "}
                  with zero circular payments.
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Metrics Strip */}
      <section className="border-b border-border bg-white">
        <div className="mx-auto grid max-w-7xl grid-cols-2 gap-6 px-4 py-8 sm:px-6 md:grid-cols-4 lg:px-8">
          {[
            { value: "10", label: "Core shared-living modules" },
            { value: "₹0.01", label: "Paise-accurate split precision" },
            { value: "100%", label: "Responsive desktop & mobile" },
            { value: "2-Step", label: "Settlement confirmation flow" },
          ].map((stat) => (
            <div key={stat.label} className="text-center md:text-left">
              <p className="text-2xl font-extrabold tracking-tight text-royal-700 tabular-nums sm:text-3xl">
                {stat.value}
              </p>
              <p className="mt-1 text-xs font-medium text-ink-500 sm:text-sm">{stat.label}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Features Grid */}
      <section id="features" className="bg-surface-muted py-18 sm:py-22">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="mx-auto max-w-2xl text-center">
            <Badge variant="default" className="mb-3">
              Complete Platform
            </Badge>
            <h2 className="text-3xl font-extrabold tracking-tight text-navy-900 sm:text-4xl">
              Everything your flat needs to run smoothly
            </h2>
            <p className="mt-3 text-base text-ink-500">
              Designed from the ground up to remove awkward money talks, missed due dates, and
              uneven household work.
            </p>
          </div>

          <div className="mt-12 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {MODULES.map((mod) => (
              <div
                key={mod.title}
                className="rf-neu-card group rounded-2xl border border-border bg-surface p-5 shadow-[var(--shadow-card)] transition-all duration-200 hover:-translate-y-0.5 hover:border-sky-soft-300 hover:shadow-[var(--shadow-elevated)]"
              >
                <div className="mb-4 flex h-11 w-11 items-center justify-center rounded-xl bg-sky-soft-50 text-royal-700 ring-1 ring-sky-soft-200 transition-colors group-hover:bg-royal-700 group-hover:text-white group-hover:ring-royal-700">
                  <mod.icon className="h-5 w-5" />
                </div>
                <h3 className="text-base font-bold text-navy-900">{mod.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-ink-500">{mod.description}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* How It Works */}
      <section id="how-it-works" className="bg-light-grid border-y border-border py-18 sm:py-22">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="max-w-xl">
            <Badge variant="navy" className="mb-3">
              How It Works
            </Badge>
            <h2 className="text-3xl font-extrabold tracking-tight text-navy-900 sm:text-4xl">
              From chaotic group chat to clarity in 3 steps
            </h2>
          </div>

          <div className="mt-10 grid gap-6 md:grid-cols-3">
            {STEPS.map((item) => (
              <div
                key={item.step}
                className="rf-neu-card rounded-2xl border border-border bg-surface p-6 shadow-[var(--shadow-card)]"
              >
                <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-navy-900 font-mono text-sm font-bold text-sky-soft-200">
                  {item.step}
                </span>
                <h3 className="mt-5 text-lg font-bold text-navy-900">{item.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-ink-500">{item.description}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Built for India */}
      <section id="india-ready" className="bg-white py-18 sm:py-22">
        <div className="mx-auto grid max-w-7xl items-center gap-12 px-4 sm:px-6 lg:grid-cols-12 lg:px-8">
          <div className="lg:col-span-6">
            <Badge variant="default" className="mb-3">
              Tailored for India
            </Badge>
            <h2 className="text-3xl font-extrabold tracking-tight text-navy-900 sm:text-4xl">
              Built for real Indian flats, PGs, and hostel life
            </h2>
            <p className="mt-4 text-base leading-relaxed text-ink-500">
              Generic splitting apps miss the essentials of shared living in Bengaluru, Pune,
              Mumbai, Delhi NCR, Hyderabad, and Chennai. RoomieFlow treats cook salaries, water
              cans, electricity slabs, and society maintenance as first-class citizens.
            </p>
            <ul className="mt-6 space-y-3">
              {INDIA_HIGHLIGHTS.map((item) => (
                <li key={item} className="flex items-start gap-3 text-sm font-medium text-ink-700">
                  <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-royal-700" />
                  {item}
                </li>
              ))}
            </ul>
            <div className="mt-8">
              <Link href="/bills" className={buttonVariants({ variant: "secondary" })}>
                Preview Rent &amp; Utilities
                <ArrowRight className="h-4 w-4" />
              </Link>
            </div>
          </div>

          <div className="lg:col-span-6">
            <div className="grid gap-4 sm:grid-cols-2">
              {[
                {
                  icon: Wallet,
                  title: "UPI-Ready Settlements",
                  body: "Store UPI IDs per roommate and confirm incoming transfers cleanly.",
                  accent: "bg-navy-900 text-white",
                },
                {
                  icon: CalendarClock,
                  title: "Rent Cycle Discipline",
                  body: "Automated monthly reminders before the 1st or 5th so landlords stay happy.",
                  accent: "bg-sky-soft-50 text-navy-900 border border-sky-soft-200",
                },
                {
                  icon: Users,
                  title: "Kitchen-Only Splits",
                  body: "Exclude non-participants from gas refills or groceries without manual math.",
                  accent: "bg-sky-soft-50 text-navy-900 border border-sky-soft-200",
                },
                {
                  icon: Sparkles,
                  title: "Independent Intelligence",
                  body: "Clean smart insights embedded natively into your household workflow.",
                  accent: "bg-royal-700 text-white",
                },
              ].map((card) => (
                <div
                  key={card.title}
                  className={`rounded-2xl p-5 shadow-[var(--shadow-card)] ${card.accent}`}
                >
                  <card.icon className="h-6 w-6 opacity-90" />
                  <h3 className="mt-4 text-base font-bold">{card.title}</h3>
                  <p className="mt-1.5 text-sm leading-relaxed opacity-80">{card.body}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Security Trust Section */}
      <section id="security" className="border-t border-border bg-surface-muted py-16">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="grid items-center gap-8 rounded-3xl border border-navy-800/10 bg-white p-7 shadow-[var(--shadow-card)] sm:p-10 lg:grid-cols-12">
            <div className="lg:col-span-7">
              <div className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-royal-700">
                <ShieldCheck className="h-4 w-4" />
                Security &amp; Privacy by Design
              </div>
              <h2 className="mt-2 text-2xl font-extrabold tracking-tight text-navy-900 sm:text-3xl">
                Your flat&apos;s finances stay strictly inside your flat
              </h2>
              <p className="mt-3 text-sm leading-relaxed text-ink-500">
                RoomieFlow enforces room-level isolation, server-validated money math in integer
                paise, soft-deleted audit histories, and human-confirmed actions for every
                smart assistant suggestion.
              </p>
            </div>
            <div className="grid gap-3 sm:grid-cols-2 lg:col-span-5">
              {[
                { icon: Lock, label: "Scoped room access control" },
                { icon: ReceiptIndianRupee, label: "Immutable audit trail ready" },
                { icon: ShieldCheck, label: "Validated server mutations" },
                { icon: CheckCircle2, label: "Two-step settlement checks" },
              ].map((item) => (
                <div
                  key={item.label}
                  className="rf-neu-inset flex items-center gap-2.5 rounded-xl border border-border bg-surface-muted px-3.5 py-3 text-xs font-semibold text-navy-900"
                >
                  <item.icon className="h-4 w-4 shrink-0 text-royal-700" />
                  {item.label}
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Final CTA */}
      <section className="bg-navy-grid py-16 text-white sm:py-20">
        <div className="mx-auto max-w-4xl px-4 text-center sm:px-6 lg:px-8">
          <h2 className="text-3xl font-extrabold tracking-tight sm:text-4xl">
            Ready to bring calm to your shared flat?
          </h2>
          <p className="mx-auto mt-3 max-w-xl text-base text-sky-soft-100/80">
            Explore the full RoomieFlow workspace with accurate rupee splitting,
            recurring bills, household tasks, and live settlement tracking.
          </p>
          <div className="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row">
            <Link
              href="/dashboard"
              className={buttonVariants({
                variant: "primary",
                size: "lg",
                className: "shadow-[var(--shadow-glow-royal)]",
              })}
            >
              Launch Workspace Preview
              <ArrowRight className="h-4 w-4" />
            </Link>
            <Link
              href="/rooms"
              className={buttonVariants({
                variant: "outline",
                size: "lg",
                className:
                  "border-sky-soft-300/30 bg-navy-800/80 text-white hover:bg-navy-700",
              })}
            >
              View Room &amp; Member Setup
            </Link>
          </div>
        </div>
      </section>
    </>
  );
}
