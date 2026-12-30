"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { webMutation, requestJson, mutationMessage, stageLabel, type WriteStage } from "@/lib/client/web-write";
import { billCycleFingerprint, billIntentFingerprint } from "@/lib/client/bill-edit-fingerprint";
import {
  AlertCircle,
  AlertTriangle,
  Archive,
  Bell,
  CalendarClock,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  ExternalLink,
  Home,
  IndianRupee,
  Loader2,
  Pencil,
  Percent,
  Plus,
  RotateCcw,
  X,
} from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { PickerInput } from "@/components/ui/picker-input";
import { Input, Label, Select } from "@/components/ui/input";
import { ProgressBar } from "@/components/ui/progress";
import { LinkPendingArrow } from "@/components/ui/link-pending-indicator";
import { useDialogAccessibility } from "@/lib/hooks/use-dialog-accessibility";
import {
  archiveRecurringBillAction,
  reactivateRecurringBillAction,
} from "@/features/bills/actions";
import type { BillCycleDTO, RoomBillsDTO } from "@/lib/dal/bills";
import {
  BILL_LOOKAHEAD_MONTHS,
  isValidBillingMonth,
  formatBillingMonthLabel,
  formatOrdinalDay,
  getCurrentBillingMonthIST,
  getTodayDateIST,
  shiftBillingMonth,
} from "@/lib/bills/dates";
import {
  EXPENSE_CATEGORIES,
  EXPENSE_CATEGORY_META,
  type ExpenseCategoryValue,
  type SplitTypeValue,
} from "@/lib/expenses/categories";
import {
  computeEqualSplits,
  computeExactSplits,
  computePercentageSplits,
  parsePercentToBps,
  parseRupeesToPaise,
} from "@/lib/expenses/calc";
import { formatINR } from "@/lib/money";
import { cn } from "@/lib/utils";

interface BillsViewProps {
  bills: RoomBillsDTO | null;
  authConfigured: boolean;
  highlightCycleId?: string | null;
}

type StatusFilter = "ALL" | "OVERDUE" | "DUE_TODAY" | "DUE_SOON" | "UPCOMING" | "PAID";

export function BillsView({
  bills,
  authConfigured,
  highlightCycleId = null,
}: BillsViewProps) {
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("ALL");
  const [billSearch, setBillSearch] = useState("");
  const [feedback, setFeedback] = useState<{
    tone: "success" | "error";
    text: string;
  } | null>(null);
  const [modalError, setModalError] = useState<string | null>(null);
  const router = useRouter();
  const [transitionPending, startTransition] = useTransition();
  const actionInFlightRef = useRef(false);
  const [writeStage, setWriteStage] = useState<WriteStage | null>(null);
  const [confirmedPaid, setConfirmedPaid] = useState<Record<string, true>>({});
  const [uncertain, setUncertain] = useState(false);
  const isPending = transitionPending || writeStage !== null;
  const finishUncertain = () => {
    setPayCycle(null);
    setTemplateModal(null);
    setUncertain(false);
    setModalError(null);
    startTransition(() => router.refresh());
  };

  // Add/Edit template modal
  const [templateModal, setTemplateModal] = useState<{
    editing: BillCycleDTO | null;
  } | null>(null);
  const [tplTitle, setTplTitle] = useState("");
  const [tplProvider, setTplProvider] = useState("");
  const [tplCategory, setTplCategory] = useState<ExpenseCategoryValue>("RENT");
  const [tplAmount, setTplAmount] = useState("");
  const [tplDueDay, setTplDueDay] = useState("5");
  const [tplEffectiveStart, setTplEffectiveStart] = useState(getTodayDateIST());
  const [tplAutoRemind, setTplAutoRemind] = useState(true);
  const [tplSplitType, setTplSplitType] = useState<SplitTypeValue>("EQUAL");
  const [tplParticipants, setTplParticipants] = useState<string[]>([]);
  const [tplExactMap, setTplExactMap] = useState<Record<string, string>>({});
  const [tplPctMap, setTplPctMap] = useState<Record<string, string>>({});
  const [archiveTarget, setArchiveTarget] = useState<BillCycleDTO | null>(null);
  const [expandedShares, setExpandedShares] = useState<Record<string, boolean>>({});
  const [showArchived, setShowArchived] = useState(false);

  // Pay modal
  const [payCycle, setPayCycle] = useState<BillCycleDTO | null>(null);
  const [payAmount, setPayAmount] = useState("");
  const [payPayerId, setPayPayerId] = useState("");
  const [payDate, setPayDate] = useState(getTodayDateIST());
  const [payNote, setPayNote] = useState("");

  const archiveDialogRef = useDialogAccessibility<HTMLDivElement>({
    open: Boolean(archiveTarget),
    onClose: () => {
      setArchiveTarget(null);
      setModalError(null);
    },
    busy: isPending,
  });
  const templateDialogRef = useDialogAccessibility<HTMLDivElement>({
    open: Boolean(templateModal),
    onClose: () => {
      setTemplateModal(null);
      setModalError(null);
    },
    busy: isPending,
  });
  const payDialogRef = useDialogAccessibility<HTMLDivElement>({
    open: Boolean(payCycle),
    onClose: () => {
      setPayCycle(null);
      setModalError(null);
    },
    busy: isPending,
  });

  useEffect(() => {
    if (!highlightCycleId) return;
    const el = document.getElementById(`bill-${highlightCycleId}`);
    if (el) el.scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "center" });
  }, [highlightCycleId]);

  if (!authConfigured || !bills) {
    return (
      <div className="space-y-6">
        <PageHeader
          title="Rent & Utilities"
          description="Track recurring monthly cycles for rent, electricity, Wi-Fi, gas, and maintenance."
        />
        <EmptyState
          icon={Home}
          title={authConfigured ? "Create or join a flat first" : "Database setup required"}
          description={
            authConfigured
              ? "Recurring bills belong to a shared room. Create or join a flat to manage monthly rent and utilities."
              : "Configure DATABASE_URL and BETTER_AUTH_SECRET in .env.local."
          }
          action={
            authConfigured ? (
              <Link href="/rooms" className={buttonVariants({ variant: "primary", size: "sm" })}>
                Go to Rooms &amp; Members
              </Link>
            ) : undefined
          }
        />
      </div>
    );
  }

  const openCreateModal = () => {
    if (isPending || uncertain || actionInFlightRef.current) return;
    setUncertain(false);
    setModalError(null);
    setTplTitle("");
    setTplProvider("");
    setTplCategory("RENT");
    const todayIst = getTodayDateIST();
    setTplAmount("");
    setTplDueDay("5");
    setTplEffectiveStart(
      todayIst >= bills.roomBillingStartDate ? todayIst : bills.roomBillingStartDate
    );
    setTplAutoRemind(true);
    setTplSplitType("EQUAL");
    setTplParticipants(bills.members.map((m) => m.userId));
    const exactInit: Record<string, string> = {};
    const pctInit: Record<string, string> = {};
    const base = bills.members.length > 0 ? Math.floor(10000 / bills.members.length) : 0;
    let rem = bills.members.length > 0 ? 10000 - base * bills.members.length : 0;
    for (const m of bills.members) {
      exactInit[m.userId] = "0";
      const bps = base + (rem > 0 ? 1 : 0);
      if (rem > 0) rem -= 1;
      pctInit[m.userId] = (bps / 100).toFixed(2);
    }
    setTplExactMap(exactInit);
    setTplPctMap(pctInit);
    setTemplateModal({ editing: null });
  };

  const openEditModal = (cycle: BillCycleDTO) => {
    if (isPending || uncertain || actionInFlightRef.current) return;
    setUncertain(false);
    setModalError(null);
    setTplTitle(cycle.title);
    setTplProvider(cycle.provider);
    setTplCategory(cycle.category);
    setTplAmount((cycle.defaultAmountPaise / 100).toFixed(2));
    setTplDueDay(String(cycle.dueDay));
    setTplEffectiveStart(cycle.effectiveStartDate);
    setTplAutoRemind(cycle.autoRemind);
    setTplSplitType(cycle.splitType);
    setTplParticipants(
      cycle.splitConfig.participantIds && cycle.splitConfig.participantIds.length > 0
        ? cycle.splitConfig.participantIds
        : bills.members.map((m) => m.userId)
    );
    const exactInit: Record<string, string> = {};
    const pctInit: Record<string, string> = {};
    for (const m of bills.members) {
      const ex = cycle.splitConfig.exactShares?.find((s) => s.userId === m.userId);
      const pc = cycle.splitConfig.percentageShares?.find((s) => s.userId === m.userId);
      exactInit[m.userId] = ex ? (ex.sharePaise / 100).toFixed(2) : "0";
      pctInit[m.userId] = pc ? (pc.percentageBps / 100).toFixed(2) : "0";
    }
    setTplExactMap(exactInit);
    setTplPctMap(pctInit);
    setTemplateModal({ editing: cycle });
  };

  const openPayModal = (cycle: BillCycleDTO) => {
    if (isPending || uncertain || actionInFlightRef.current || confirmedPaid[cycle.cycleId] || cycle.status === "PAID") return;
    setUncertain(false);
    setModalError(null);
    const me = bills.members.find((m) => m.isCurrentUser) ?? bills.members[0];
    setPayCycle(cycle);
    setPayAmount((cycle.amountPaise / 100).toFixed(2));
    setPayPayerId(me?.userId ?? "");
    setPayDate(getTodayDateIST());
    setPayNote("");
  };

  const freshBills = async () => {
    const { status, data } = await requestJson<{ bills: RoomBillsDTO }>(
      `/api/v1/rooms/${encodeURIComponent(bills.roomId)}/bills?month=${encodeURIComponent(bills.billingMonth)}`
    );
    if (status !== 200 || !data.bills) throw new Error("Could not check bill status.");
    return data.bills;
  };

  const handleSaveTemplate = (event: React.FormEvent) => {
    event.preventDefault();
    if (actionInFlightRef.current || isPending || uncertain || !templateModal) return;
    actionInFlightRef.current = true;
    setFeedback(null);
    setModalError(null);
    const payload = {
      roomId: bills.roomId,
      title: tplTitle,
      provider: tplProvider,
      category: tplCategory,
      defaultAmountRupees: tplAmount,
      dueDay: Number(tplDueDay),
      effectiveStartDate: tplEffectiveStart || undefined,
      splitType: tplSplitType,
      autoRemind: tplAutoRemind,
      participantIds: tplSplitType === "EQUAL" ? tplParticipants : undefined,
      exactSplits:
        tplSplitType === "EXACT"
          ? bills.members.map((m) => ({
              userId: m.userId,
              amountRupees: tplExactMap[m.userId] || "0",
            }))
          : undefined,
      percentageSplits:
        tplSplitType === "PERCENTAGE"
          ? bills.members.map((m) => ({
              userId: m.userId,
              percentage: tplPctMap[m.userId] || "0",
            }))
          : undefined,
    };


    const editing = templateModal.editing;
    void (async () => {
      try {
        const intent = billIntentFingerprint(payload);
        const initial = editing ? billCycleFingerprint(editing) : null;
        const result = await webMutation({
          path: editing ? `/api/v1/bills/${encodeURIComponent(editing.recurringBillId)}` : `/api/v1/rooms/${encodeURIComponent(bills.roomId)}/bills`,
          method: editing ? "PATCH" : "POST", payload, onStage: setWriteStage,
          verify: editing ? async () => {
            const fresh = (await freshBills()).cycles.find(c => c.recurringBillId === editing.recurringBillId && c.status !== "PAID");
            const actual = fresh ? billCycleFingerprint(fresh) : null;
            return actual && intent && actual === intent ? "applied" : actual && initial && actual === initial ? "unchanged" : "unknown";
          } : undefined,
          // No automatic replay for edits without an atomic revision precondition.
        });
        if (result.ok) {
          setTemplateModal(null);
          setFeedback({ tone: "success", text: result.message });
          router.refresh();
        } else setModalError(mutationMessage(result));
      } catch {
        setUncertain(true);
        setModalError("Could not verify whether the bill was saved. Refresh before trying again.");
      } finally {
        actionInFlightRef.current = false;
        setWriteStage(null);
      }
    })();
  };

  const handlePay = (event: React.FormEvent) => {
    event.preventDefault();
    if (!payCycle || actionInFlightRef.current || isPending || uncertain || confirmedPaid[payCycle.cycleId]) return;
    const cycleId = payCycle.cycleId;
    actionInFlightRef.current = true;
    setFeedback(null);
    setModalError(null);
    void (async () => {
      try {
        const result = await webMutation({
          path: `/api/v1/bill-cycles/${encodeURIComponent(cycleId)}/pay`,
          method: "POST",
          payload: { roomId: bills.roomId, paidByUserId: payPayerId, actualAmountRupees: payAmount, paidDate: payDate, note: payNote.trim() || undefined },
          onStage: setWriteStage,
          retrySafe: true, // Backend atomically guards one payment per cycle.
          verify: async () => {
            const fresh = (await freshBills()).cycles.find(c => c.cycleId === cycleId);
            if (!fresh) return "unknown";
            if (fresh.status === "PAID") return "applied";
            return "unchanged";
          },
        });
        if (result.ok) {
          setConfirmedPaid(previous => ({ ...previous, [cycleId]: true }));
          setPayCycle(null);
          setFeedback({ tone: "success", text: result.message });
          router.refresh();
        } else setModalError(mutationMessage(result));
      } catch {
        setUncertain(true);
        setModalError("Could not confirm this payment. Refresh before trying again to avoid duplicates.");
      } finally {
        actionInFlightRef.current = false;
        setWriteStage(null);
      }
    })();
  };

  const handleArchive = (billId: string) => {
    if (actionInFlightRef.current || isPending) return;
    actionInFlightRef.current = true;
    setFeedback(null);
    setModalError(null);
    startTransition(async () => {
      try {
        const result = await archiveRecurringBillAction(bills.roomId, billId);
        if (result.ok) {
          setFeedback({ tone: "success", text: result.message });
          setArchiveTarget(null);
        } else setModalError(result.message);
      } catch {
        setModalError("Connection interrupted. Refresh to check the current bill status.");
      } finally { actionInFlightRef.current = false; }
    });
  };

  const handleReactivate = (billId: string) => {
    if (actionInFlightRef.current || isPending) return;
    actionInFlightRef.current = true;
    setFeedback(null);
    startTransition(async () => {
      try {
        const result = await reactivateRecurringBillAction(bills.roomId, billId);
        setFeedback({ tone: result.ok ? "success" : "error", text: result.message });
      } catch {
        setFeedback({tone: "error", text: "Connection interrupted. Refresh to check the current bill status."});
      } finally { actionInFlightRef.current = false; }
    });
  };

  // Compute live Pay modal split preview & warn if custom/percentage falls back to equal
  const payAmountPaise = parseRupeesToPaise(payAmount) ?? 0;
  const payPreview = (() => {
    if (!payCycle || payAmountPaise <= 0 || bills.members.length === 0) {
      return { rows: [] as { userId: string; name: string; sharePaise: number }[], fallback: null as string | null };
    }
    const activeIds = bills.members.map((m) => m.userId);
    const activeSet = new Set(activeIds);
    const nameMap = new Map(bills.members.map((m) => [m.userId, m.name]));
    const cfg = payCycle.splitConfig ?? {};
    try {
      if (payCycle.splitType === "EXACT" && cfg.exactShares?.length) {
        const valid = cfg.exactShares.filter((s) => activeSet.has(s.userId));
        const sum = valid.reduce((a, s) => a + s.sharePaise, 0);
        if (valid.length > 0 && sum === payAmountPaise) {
          return {
            rows: computeExactSplits(payAmountPaise, valid).map((s) => ({
              userId: s.userId,
              name: nameMap.get(s.userId) ?? "Member",
              sharePaise: s.sharePaise,
            })),
            fallback: null,
          };
        }
        const pool = valid.length > 0 ? valid.map((s) => s.userId) : activeIds;
        return {
          rows: computeEqualSplits(payAmountPaise, pool).map((s) => ({
            userId: s.userId,
            name: nameMap.get(s.userId) ?? "Member",
            sharePaise: s.sharePaise,
          })),
          fallback:
            "Custom ₹ split totals differ from this payment amount or active members — will log as an equal split.",
        };
      }
      if (payCycle.splitType === "PERCENTAGE" && cfg.percentageShares?.length) {
        const valid = cfg.percentageShares.filter((s) => activeSet.has(s.userId));
        const bps = valid.reduce((a, s) => a + s.percentageBps, 0);
        if (valid.length > 0 && bps === 10_000) {
          return {
            rows: computePercentageSplits(payAmountPaise, valid).map((s) => ({
              userId: s.userId,
              name: nameMap.get(s.userId) ?? "Member",
              sharePaise: s.sharePaise,
            })),
            fallback: null,
          };
        }
        const pool = valid.length > 0 ? valid.map((s) => s.userId) : activeIds;
        return {
          rows: computeEqualSplits(payAmountPaise, pool).map((s) => ({
            userId: s.userId,
            name: nameMap.get(s.userId) ?? "Member",
            sharePaise: s.sharePaise,
          })),
          fallback:
            "Percentage shares no longer sum to 100% for active members — will log as an equal split.",
        };
      }
      const configured = (cfg.participantIds ?? []).filter((id) => activeSet.has(id));
      const pool = configured.length > 0 ? configured : activeIds;
      return {
        rows: computeEqualSplits(payAmountPaise, pool).map((s) => ({
          userId: s.userId,
          name: nameMap.get(s.userId) ?? "Member",
          sharePaise: s.sharePaise,
        })),
        fallback: null,
      };
    } catch {
      return { rows: [], fallback: null };
    }
  })();

  const currentMonth = getCurrentBillingMonthIST();
  const maxMonth = shiftBillingMonth(currentMonth, BILL_LOOKAHEAD_MONTHS);
  const selectableMonths = Array.from({ length: 25 + BILL_LOOKAHEAD_MONTHS }, (_, index) => shiftBillingMonth(currentMonth, index - 24));
  if (!selectableMonths.includes(bills.billingMonth)) selectableMonths.unshift(bills.billingMonth);
  const billTerm=billSearch.trim().toLowerCase();
  const filtered=bills.cycles.filter(c => (statusFilter==="ALL" || c.status===statusFilter) &&
    (!billTerm || [c.title,c.provider,c.paidByName??"",EXPENSE_CATEGORY_META[c.category].label,c.dueDate].join(" ").toLowerCase().includes(billTerm)));
  const pctCleared =
    bills.totalAmountPaise > 0
      ? Math.round((bills.paidAmountPaise / bills.totalAmountPaise) * 100)
      : 0;
  const tplTotalPaise = parseRupeesToPaise(tplAmount) ?? 0;
  const exactSumPaise = bills.members.reduce(
    (sum, m) => sum + (parseRupeesToPaise(tplExactMap[m.userId] ?? "0") ?? 0),
    0
  );
  const pctSumBps = bills.members.reduce(
    (sum, m) => sum + (parsePercentToBps(tplPctMap[m.userId] ?? "0") ?? 0),
    0
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Rent & Utilities"
        description={`Recurring monthly billing cycles for ${bills.roomName}. Paying a bill logs it automatically into Shared Expenses.`}
        actions={
          <>
            <div className="inline-flex items-center gap-1 rounded-xl border border-border bg-white p-1">
              <Link
                href={`/bills?month=${shiftBillingMonth(bills.billingMonth, -1)}`}
                prefetch={false}
                aria-label="Previous month"
                className="flex h-8 w-8 items-center justify-center rounded-lg text-ink-600 hover:bg-surface-muted hover:text-navy-900"
              >
                <LinkPendingArrow>
                  <ChevronLeft className="h-4 w-4" />
                </LinkPendingArrow>
              </Link>
              <Select aria-label="Choose billing month" className="h-8 w-40 border-0 px-1 text-xs font-bold" value={bills.billingMonth}
                onChange={event => {
                  const month = event.currentTarget.value;
                  if (isValidBillingMonth(month) && month <= maxMonth) startTransition(() => router.push(`/bills?month=${month}`));
                }}>
                {selectableMonths.map(month => <option key={month} value={month}>{formatBillingMonthLabel(month)}</option>)}
              </Select>
              {bills.billingMonth < maxMonth ? <Link
                href={`/bills?month=${shiftBillingMonth(bills.billingMonth, 1)}`}
                prefetch={false}
                aria-label="Next month"
                className="flex h-8 w-8 items-center justify-center rounded-lg text-ink-600 hover:bg-surface-muted hover:text-navy-900"
              >
                <LinkPendingArrow>
                  <ChevronRight className="h-4 w-4" />
                </LinkPendingArrow>
              </Link> : <Button size="icon" variant="ghost" disabled aria-label="Next month unavailable"><ChevronRight className="h-4 w-4" /></Button>}
            </div>
            {bills.billingMonth !== getCurrentBillingMonthIST() && (
              <Link
                href={`/bills?month=${getCurrentBillingMonthIST()}`}
                prefetch={false}
                className={buttonVariants({ variant: "outline", size: "sm" })}
              >
                Current Month
              </Link>
            )}
            {bills.canManageTemplates && (
              <Button size="sm" onClick={openCreateModal}>
                <Plus className="h-4 w-4" />
                Add Recurring Bill
              </Button>
            )}
          </>
        }
      />

      {uncertain && !payCycle && !templateModal && <div role="alert" className="flex flex-wrap items-center gap-2 rounded-xl border border-warning-100 bg-warning-50 p-3 text-xs text-warning-700">A previous change could not be verified. <Button variant="outline" size="sm" onClick={finishUncertain}>Refresh status</Button></div>}
      {feedback && (
        <div
          role={feedback.tone === "error" ? "alert" : "status"}
          className={`flex items-center gap-2.5 rounded-xl border px-4 py-2.5 text-xs font-medium ${
            feedback.tone === "success"
              ? "border-success-100 bg-success-50 text-success-600"
              : "border-danger-100 bg-danger-50 text-danger-600"
          }`}
        >
          {feedback.tone === "success" ? (
            <Check className="h-4 w-4 shrink-0" />
          ) : (
            <AlertCircle className="h-4 w-4 shrink-0" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* Cycle Summary */}
      <Card className="border-sky-soft-200 bg-gradient-to-br from-white to-sky-soft-50/70">
        <CardContent className="grid gap-6 p-5 sm:p-6 md:grid-cols-3 md:items-center">
          <div>
            <p className="text-xs font-semibold text-ink-500">
              {formatBillingMonthLabel(bills.billingMonth)} Total
            </p>
            <p className="mt-1 text-3xl font-extrabold text-navy-900 tabular-nums">
              {formatINR(bills.totalAmountPaise)}
            </p>
            <p className="mt-1 text-xs text-ink-500">
              {bills.cycles.length} active bill{bills.cycles.length === 1 ? "" : "s"} ·{" "}
              {bills.overdueCount > 0 ? `${bills.overdueCount} overdue` : "No overdue bills"}
            </p>
          </div>
          <div className="md:col-span-2">
            <div className="mb-2 flex items-center justify-between text-xs font-semibold">
              <span className="text-navy-900 tabular-nums">
                Paid: {formatINR(bills.paidAmountPaise)} of {formatINR(bills.totalAmountPaise)}
              </span>
              <span className="text-royal-700 tabular-nums">{pctCleared}% cleared</span>
            </div>
            <ProgressBar value={bills.paidAmountPaise} max={bills.totalAmountPaise || 1} className="h-3" />
          </div>
        </CardContent>
      </Card>

      {/* Filters */}
      <Input type="search" aria-label="Search bills" placeholder="Search rent, utility, provider or payer..." value={billSearch} onChange={e=>setBillSearch(e.target.value)} />
      <div className="flex flex-wrap gap-2">
        {(["ALL", "OVERDUE", "DUE_TODAY", "DUE_SOON", "UPCOMING", "PAID"] as const).map((status) => (
          <button
            key={status}
            type="button"
            onClick={() => setStatusFilter(status)}
            className={cn(
              "rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer",
              statusFilter === status
                ? "border-royal-700 bg-royal-700 text-white"
                : "border-border bg-white text-ink-500 hover:text-navy-900"
            )}
          >
            {status === "ALL"
              ? `All (${bills.cycles.length})`
              : status === "DUE_TODAY"
                ? `Due Today (${bills.dueTodayCount})`
                : status === "DUE_SOON"
                  ? `Due Soon (${bills.dueSoonCount})`
                  : status === "OVERDUE"
                    ? `Overdue (${bills.overdueCount})`
                    : status === "UPCOMING"
                      ? `Upcoming (${bills.upcomingCount})`
                      : `Paid (${bills.paidCount})`}
          </button>
        ))}
      </div>

      {/* Bills Grid */}
      {bills.cycles.length === 0 ? (
        bills.isBeforeRoomBillingStart ? (
          <EmptyState
            icon={CalendarClock}
            title="Before this room's billing start date"
            description={`Billing for ${bills.roomName} starts on ${bills.roomBillingStartDate}. Earlier months do not auto-generate rent or utility bills.`}
            action={
              bills.canManageTemplates ? (
                <Link
                  href={`/rooms/${bills.roomId}`}
                  className={buttonVariants({ variant: "outline", size: "sm" })}
                >
                  Adjust Billing Start Date
                </Link>
              ) : undefined
            }
          />
        ) : (
          <EmptyState
            icon={CalendarClock}
            title={bills.billingMonth > maxMonth ? "Choose a month within the next 12 months" : "No recurring bills for this month"}
            description="Add monthly rent, electricity, Wi-Fi, cook salary, water, or gas templates to automate tracking and reminders."
            action={
              bills.canManageTemplates ? (
                <Button size="sm" onClick={openCreateModal}>
                  <Plus className="h-4 w-4" />
                  Add First Bill
                </Button>
              ) : undefined
            }
          />
        )
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={CalendarClock}
          title="No bills match this filter"
          description="Clear the search or switch back to All to see every bill cycle for this month."
          action={
            <Button variant="outline" size="sm" onClick={() => {setStatusFilter("ALL");setBillSearch("");}}>
              Show All Bills
            </Button>
          }
        />
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {filtered.map((cycle) => {
            const meta = EXPENSE_CATEGORY_META[cycle.category];
            const isPaid = cycle.status === "PAID" || Boolean(confirmedPaid[cycle.cycleId]);
            const isHighlighted = highlightCycleId === cycle.cycleId;
            return (
              <Card
                key={cycle.cycleId}
                id={`bill-${cycle.cycleId}`}
                className={cn(
                  "flex flex-col justify-between",
                  isHighlighted && "border-royal-600 ring-2 ring-royal-500/25"
                )}
              >
                <CardHeader>
                  <div className="min-w-0">
                    <span
                      className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-semibold ${meta.badgeClass}`}
                    >
                      {meta.label}
                    </span>
                    <CardTitle className="mt-2 truncate">{cycle.title}</CardTitle>
                    <CardDescription className="truncate">
                      {cycle.provider || "Recurring monthly bill"}
                    </CardDescription>
                  </div>
                  <Badge
                    variant={
                      isPaid
                        ? "success"
                        : cycle.status === "OVERDUE"
                          ? "danger"
                          : cycle.status === "DUE_TODAY"
                            ? "royal"
                            : cycle.status === "DUE_SOON"
                              ? "warning"
                              : "default"
                    }
                  >
                    {isPaid && <CheckCircle2 className="h-3 w-3" />}
                    {cycle.status === "OVERDUE" && <AlertTriangle className="h-3 w-3" />}
                    {(cycle.status === "DUE_TODAY" || cycle.status === "DUE_SOON") && (
                      <Clock className="h-3 w-3" />
                    )}
                    {isPaid
                      ? "Paid"
                      : cycle.status === "OVERDUE"
                        ? "Overdue"
                        : cycle.status === "DUE_TODAY"
                          ? "Due Today"
                          : cycle.status === "DUE_SOON"
                            ? "Due Soon"
                            : "Upcoming"}
                  </Badge>
                </CardHeader>

                <CardContent className="space-y-4">
                  <div className="flex items-end justify-between rounded-xl bg-surface-muted px-3.5 py-3">
                    <div>
                      <p className="text-[11px] font-medium text-ink-500">Amount</p>
                      <p className="text-xl font-extrabold text-navy-900 tabular-nums">
                        {formatINR(cycle.amountPaise)}
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="text-[11px] font-medium text-ink-500">Due Date</p>
                      <p className="text-xs font-bold text-navy-900">{cycle.dueDate}</p>
                      {Number(cycle.dueDate.slice(8, 10)) !== cycle.dueDay && (
                        <p className="text-[10px] text-ink-400">
                          Adjusted from {formatOrdinalDay(cycle.dueDay)}
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Member-wise Shares */}
                  <div className="space-y-1 rounded-xl border border-border/70 p-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-[10px] font-bold uppercase tracking-wider text-ink-400">
                        Member Shares ({cycle.splitType})
                      </p>
                      {cycle.usesFrozenSplits && (
                        <span className="rounded-md bg-success-50 px-1.5 py-0.5 text-[10px] font-semibold text-success-600">
                          Locked
                        </span>
                      )}
                      {cycle.isArchived && (
                        <span className="rounded-md bg-surface-subtle px-1.5 py-0.5 text-[10px] font-semibold text-ink-500">
                          Archived
                        </span>
                      )}
                    </div>
                    {(expandedShares[cycle.cycleId]
                      ? cycle.memberShares
                      : cycle.memberShares.slice(0, 4)
                    ).map((share) => (
                      <div
                        key={share.userId}
                        className="flex items-center justify-between text-xs"
                      >
                        <span className="truncate text-ink-700">{share.name}</span>
                        <span className="font-bold text-navy-900 tabular-nums">
                          {formatINR(share.sharePaise)}
                        </span>
                      </div>
                    ))}
                    {cycle.memberShares.length > 4 && (
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedShares((prev) => ({
                            ...prev,
                            [cycle.cycleId]: !prev[cycle.cycleId],
                          }))
                        }
                        className="pt-0.5 text-[11px] font-semibold text-royal-700 hover:underline cursor-pointer"
                      >
                        {expandedShares[cycle.cycleId]
                          ? "Show less"
                          : `+${cycle.memberShares.length - 4} more`}
                      </button>
                    )}
                    {cycle.splitFallbackNotice && !isPaid && (
                      <p className="pt-1 text-[10px] font-medium text-warning-600">
                        {cycle.splitFallbackNotice}
                      </p>
                    )}
                  </div>

                  <div className="flex items-center justify-between text-xs text-ink-500">
                    <span className="inline-flex items-center gap-1 font-medium">
                      <Bell
                        className={cn(
                          "h-3.5 w-3.5",
                          cycle.autoRemind ? "text-royal-700" : "text-ink-400"
                        )}
                      />
                      {cycle.autoRemind ? "Auto-remind" : "Manual"}
                    </span>
                    {bills.canManageTemplates && !cycle.isArchived && (
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => openEditModal(cycle)}
                          aria-label="Edit template"
                          className="rounded-lg p-1.5 text-ink-500 hover:bg-surface-subtle hover:text-navy-900"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={isPending}
                          onClick={() => setArchiveTarget(cycle)}
                          aria-label="Archive template"
                          className="rounded-lg p-1.5 text-danger-600 hover:bg-danger-50"
                        >
                          <Archive className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    )}
                  </div>

                  {isPaid && cycle.linkedExpenseId ? (
                    cycle.linkedExpenseDeleted ? (
                      <div className="flex items-center justify-center gap-1.5 rounded-lg border border-border bg-surface-muted px-3 py-2 text-xs font-medium text-ink-500">
                        <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                        Linked expense was deleted (bill history preserved)
                      </div>
                    ) : (
                      <Link
                        href={`/expenses/${cycle.linkedExpenseId}`}
                        className={buttonVariants({
                          variant: "outline",
                          size: "sm",
                          className: "w-full",
                        })}
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                        View Logged Expense
                      </Link>
                    )
                  ) : isPaid ? (
                    <div className="flex items-center justify-center gap-1.5 rounded-lg border border-border bg-surface-muted px-3 py-2 text-xs font-medium text-ink-500">
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-success-600" />
                      Marked paid
                    </div>
                  ) : (
                    <Button
                      size="sm"
                      className="w-full"
                      disabled={isPending}
                      onClick={() => openPayModal(cycle)}
                    >
                      Pay &amp; Log Expense
                    </Button>
                  )}
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      {/* Archived Templates (OWNER/ADMIN) */}
      {bills.canManageTemplates && bills.archivedTemplates.length > 0 && (
        <Card className="border-border/80">
          <CardHeader>
            <button
              type="button"
              onClick={() => setShowArchived((prev) => !prev)}
              className="flex w-full items-center justify-between text-left cursor-pointer"
            >
              <div>
                <CardTitle className="text-sm">
                  Archived Bills ({bills.archivedTemplates.length})
                </CardTitle>
                <CardDescription>
                  Historical paid cycles stay preserved; reactivate anytime to resume future billing.
                </CardDescription>
              </div>
              <span className="text-xs font-semibold text-royal-700">
                {showArchived ? "Hide" : "Show"}
              </span>
            </button>
          </CardHeader>
          {showArchived && (
            <CardContent className="space-y-2">
              {bills.archivedTemplates.map((tpl) => (
                <div
                  key={tpl.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-surface-muted/50 px-3.5 py-2.5"
                >
                  <div className="min-w-0">
                    <p className="truncate text-xs font-bold text-navy-900">{tpl.title}</p>
                    <p className="text-[11px] text-ink-500">
                      {formatINR(tpl.defaultAmountPaise)} · Due {formatOrdinalDay(tpl.dueDay)} · Starts{" "}
                      {tpl.effectiveStartDate}
                    </p>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={isPending}
                    onClick={() => handleReactivate(tpl.id)}
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    Reactivate
                  </Button>
                </div>
              ))}
            </CardContent>
          )}
        </Card>
      )}

      {/* Archive Confirmation Modal */}
      {archiveTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="fixed inset-0 bg-navy-950/60 backdrop-blur-[2px]"
            onClick={() => {
              if (!isPending) {
                setArchiveTarget(null);
                setModalError(null);
              }
            }}
            aria-hidden="true"
          />
          <div
            ref={archiveDialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="archive-bill-title"
            tabIndex={-1}
            className="relative z-10 max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-3xl border border-border bg-white p-6 shadow-2xl"
          >
            <h2 id="archive-bill-title" className="text-lg font-extrabold text-navy-900">Archive recurring bill?</h2>
            {modalError && (
              <div
                role="alert"
                className="mt-3 flex items-center gap-2 rounded-xl border border-danger-100 bg-danger-50 px-3 py-2.5 text-xs font-medium text-danger-700"
              >
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>{modalError}</span>
              </div>
            )}
            <p className="mt-2 text-xs leading-relaxed text-ink-500">
              Stops future cycles for <strong>{archiveTarget.title}</strong>. All paid historical
              cycles and logged expenses remain intact and visible. You can reactivate this bill
              anytime.
            </p>
            <div className="mt-5 flex justify-end gap-2.5">
              <Button variant="outline" size="sm" onClick={() => setArchiveTarget(null)}>
                Cancel
              </Button>
              <Button
                variant="danger"
                size="sm"
                disabled={isPending}
                onClick={() => handleArchive(archiveTarget.recurringBillId)}
              >
                {isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : "Archive Bill"}
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Add / Edit Recurring Bill Modal */}
      {templateModal && (
        <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4">
          <div
            className="fixed inset-0 bg-navy-950/60 backdrop-blur-[2px]"
            onClick={() => {
              if (!isPending) {
                setTemplateModal(null);
                setModalError(null);
              }
            }}
            aria-hidden="true"
          />
          <div
            ref={templateDialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="bill-template-modal-title"
            tabIndex={-1}
            className="relative z-10 max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-t-3xl border border-border bg-white p-5 shadow-2xl sm:rounded-3xl sm:p-6"
          >
            <div className="flex items-center justify-between border-b border-border pb-4">
              <h2 id="bill-template-modal-title" className="text-lg font-extrabold text-navy-900">
                {templateModal.editing ? "Edit Recurring Bill" : "Add Recurring Bill"}
              </h2>
              <button
                type="button"
                onClick={() => {
                  if (!isPending) {
                    setTemplateModal(null);
                    setModalError(null);
                  }
                }}
                aria-label="Close"
                className="flex h-8 w-8 items-center justify-center rounded-xl text-ink-500 hover:bg-surface-subtle"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {modalError && (
              <div
                role="alert"
                className="mt-4 flex items-center gap-2 rounded-xl border border-danger-100 bg-danger-50 px-3 py-2.5 text-xs font-medium text-danger-700"
              >
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>{modalError}</span>
              </div>
            )}

            <form onSubmit={handleSaveTemplate} className="mt-4 space-y-4">
              <div>
                <Label htmlFor="bill-title">Title</Label>
                <Input
                  id="bill-title"
                  placeholder="e.g., Monthly Flat Rent, BESCOM Electricity"
                  value={tplTitle}
                  onChange={(e) => setTplTitle(e.target.value)}
                  required
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <Label htmlFor="bill-category">Category</Label>
                  <Select
                    id="bill-category"
                    value={tplCategory}
                    onChange={(e) => setTplCategory(e.target.value as ExpenseCategoryValue)}
                  >
                    {EXPENSE_CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {EXPENSE_CATEGORY_META[c].label}
                      </option>
                    ))}
                  </Select>
                </div>
                <div>
                  <Label htmlFor="bill-provider">Provider (optional)</Label>
                  <Input
                    id="bill-provider"
                    placeholder="e.g., ACT Fibernet"
                    value={tplProvider}
                    onChange={(e) => setTplProvider(e.target.value)}
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <Label htmlFor="bill-amount">Default Amount (₹)</Label>
                  <Input
                    id="bill-amount"
                    type="number"
                    min="0.01"
                    step="0.01"
                    className="tabular-nums"
                    value={tplAmount}
                    onChange={(e) => setTplAmount(e.target.value)}
                    required
                  />
                </div>
                <div>
                  <Label htmlFor="bill-day">Due Day (1–31)</Label>
                  <Input
                    id="bill-day"
                    type="number"
                    min={1}
                    max={31}
                    value={tplDueDay}
                    onChange={(e) => setTplDueDay(e.target.value)}
                    required
                  />
                  {Number(tplDueDay) >= 29 && (
                    <p className="mt-1 text-[10px] text-ink-400">
                      Uses month-end in shorter months (e.g., Feb 28/29, Apr 30) while keeping{" "}
                      {formatOrdinalDay(Number(tplDueDay))}.
                    </p>
                  )}
                </div>
              </div>

              <div>
                <Label htmlFor="bill-effective-start">Effective Start Date</Label>
                <PickerInput
                  id="bill-effective-start"
                  type="date"
                  value={tplEffectiveStart}
                  onChange={(e) => setTplEffectiveStart(e.target.value)}
                  required
                />
                <p className="mt-1 text-[10px] text-ink-400">
                  Any valid past, current, or future agreement date. Cycles never auto-generate
                  before the later of this date and the room billing start date ({bills.roomBillingStartDate}).
                </p>
              </div>

              <div>
                <Label>Split Rule</Label>
                <div className="grid grid-cols-3 rounded-xl border border-border bg-surface-muted p-1">
                  {(["EQUAL", "EXACT", "PERCENTAGE"] as const).map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => setTplSplitType(t)}
                      className={cn(
                        "rounded-lg py-1.5 text-xs font-semibold cursor-pointer",
                        tplSplitType === t ? "bg-royal-700 text-white" : "text-ink-500"
                      )}
                    >
                      {t === "EQUAL" ? "Equal" : t === "EXACT" ? "Custom ₹" : "Percent %"}
                    </button>
                  ))}
                </div>
              </div>

              {tplSplitType === "EQUAL" && (
                <div className="grid grid-cols-2 gap-2">
                  {bills.members.map((m) => {
                    const active = tplParticipants.includes(m.userId);
                    return (
                      <button
                        key={m.userId}
                        type="button"
                        aria-pressed={active}
                        onClick={() =>
                          setTplParticipants((prev) =>
                            prev.includes(m.userId)
                              ? prev.length > 1
                                ? prev.filter((id) => id !== m.userId)
                                : prev
                              : [...prev, m.userId]
                          )
                        }
                        className={cn(
                          "flex items-center justify-between rounded-xl border px-3 py-2 text-xs font-semibold cursor-pointer",
                          active
                            ? "border-royal-600 bg-sky-soft-50 text-royal-900"
                            : "border-border text-ink-500"
                        )}
                      >
                        <span className="truncate">{m.firstName}</span>
                        {active && <Check className="h-3.5 w-3.5 text-royal-700" />}
                      </button>
                    );
                  })}
                </div>
              )}

              {tplSplitType === "EXACT" && (
                <div className="space-y-2">
                  {bills.members.map((m) => (
                    <div key={m.userId} className="flex items-center justify-between gap-2">
                      <label
                        htmlFor={`bill-exact-${m.userId}`}
                        className="text-xs font-semibold text-navy-900"
                      >
                        {m.name}
                      </label>
                      <div className="relative w-32">
                        <IndianRupee className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-400" />
                        <Input
                          id={`bill-exact-${m.userId}`}
                          aria-label={`Exact bill share in rupees for ${m.name}`}
                          type="number"
                          min="0"
                          step="0.01"
                          className="h-9 pl-7 text-xs tabular-nums"
                          value={tplExactMap[m.userId] ?? "0"}
                          onChange={(e) =>
                            setTplExactMap((p) => ({ ...p, [m.userId]: e.target.value }))
                          }
                        />
                      </div>
                    </div>
                  ))}
                  <div
                    className={cn(
                      "flex items-center justify-between rounded-xl border px-3 py-2 text-xs font-semibold tabular-nums",
                      exactSumPaise === tplTotalPaise && tplTotalPaise > 0
                        ? "border-success-200 bg-success-50 text-success-700"
                        : "border-warning-100 bg-warning-50 text-warning-700"
                    )}
                  >
                    <span>Assigned: {formatINR(exactSumPaise)} / {formatINR(tplTotalPaise)}</span>
                    <span>
                      Diff: {formatINR(tplTotalPaise - exactSumPaise, { showSign: true })}
                    </span>
                  </div>
                </div>
              )}

              {tplSplitType === "PERCENTAGE" && (
                <div className="space-y-2">
                  {bills.members.map((m) => (
                    <div key={m.userId} className="flex items-center justify-between gap-2">
                      <label
                        htmlFor={`bill-pct-${m.userId}`}
                        className="text-xs font-semibold text-navy-900"
                      >
                        {m.name}
                      </label>
                      <div className="relative w-28">
                        <Input
                          id={`bill-pct-${m.userId}`}
                          aria-label={`Percentage bill share for ${m.name}`}
                          type="number"
                          min="0"
                          max="100"
                          step="0.01"
                          className="h-9 pr-7 text-xs tabular-nums"
                          value={tplPctMap[m.userId] ?? "0"}
                          onChange={(e) =>
                            setTplPctMap((p) => ({ ...p, [m.userId]: e.target.value }))
                          }
                        />
                        <Percent className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-400" />
                      </div>
                    </div>
                  ))}
                  <div
                    className={cn(
                      "flex items-center justify-between rounded-xl border px-3 py-2 text-xs font-semibold tabular-nums",
                      pctSumBps === 10000
                        ? "border-success-200 bg-success-50 text-success-700"
                        : "border-warning-100 bg-warning-50 text-warning-700"
                    )}
                  >
                    <span>Total: {(pctSumBps / 100).toFixed(2)}% / 100.00%</span>
                    <span>Left: {((10000 - pctSumBps) / 100).toFixed(2)}%</span>
                  </div>
                </div>
              )}

              <label className="flex items-center gap-2 text-xs font-semibold text-navy-900 cursor-pointer">
                <input
                  type="checkbox"
                  checked={tplAutoRemind}
                  onChange={(e) => setTplAutoRemind(e.target.checked)}
                  className="h-4 w-4 rounded border-border accent-royal-700"
                />
                Enable automatic in-app reminders (due soon &amp; overdue)
              </label>

              <div className="flex gap-2.5 pt-2">
                <Button variant="outline" className="flex-1" onClick={() => setTemplateModal(null)}>
                  Cancel
                </Button>
                {uncertain && <Button type="button" variant="outline" onClick={finishUncertain}>Refresh status</Button>}
                <Button type="submit" className="flex-1" disabled={isPending || uncertain}>
                  {isPending && <Loader2 className="h-4 w-4 animate-spin" />} {stageLabel(writeStage, "Save Bill")}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Pay & Log Expense Modal */}
      {payCycle && (
        <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4">
          <div
            className="fixed inset-0 bg-navy-950/60 backdrop-blur-[2px]"
            onClick={() => {
              if (!isPending) {
                setPayCycle(null);
                setModalError(null);
              }
            }}
            aria-hidden="true"
          />
          <div
            ref={payDialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="pay-bill-modal-title"
            tabIndex={-1}
            className="relative z-10 max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-t-3xl border border-border bg-white p-5 shadow-2xl sm:rounded-3xl sm:p-6"
          >
            <div className="flex items-center justify-between border-b border-border pb-4">
              <div>
                <h2 id="pay-bill-modal-title" className="text-lg font-extrabold text-navy-900">Pay &amp; Log Expense</h2>
                <p className="text-xs text-ink-500">
                  {payCycle.title} · {payCycle.billingMonth}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  if (!isPending) {
                    setPayCycle(null);
                    setModalError(null);
                  }
                }}
                aria-label="Close"
                className="flex h-8 w-8 items-center justify-center rounded-xl text-ink-500 hover:bg-surface-subtle"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {modalError && (
              <div
                role="alert"
                className="mt-4 flex items-center gap-2 rounded-xl border border-danger-100 bg-danger-50 px-3 py-2.5 text-xs font-medium text-danger-700"
              >
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>{modalError}</span>
              </div>
            )}
            <form onSubmit={handlePay} className="mt-4 space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <Label htmlFor="pay-amount">Actual Amount (₹)</Label>
                  <Input
                    id="pay-amount"
                    type="number"
                    min="0.01"
                    step="0.01"
                    className="tabular-nums"
                    value={payAmount}
                    onChange={(e) => setPayAmount(e.target.value)}
                    required
                  />
                </div>
                <div>
                  <Label htmlFor="pay-date">Payment Date</Label>
                  <PickerInput
                    id="pay-date"
                    type="date"
                    value={payDate}
                    onChange={(e) => setPayDate(e.target.value)}
                    required
                  />
                </div>
              </div>
              <div>
                <Label htmlFor="pay-payer">Paid By</Label>
                <Select
                  id="pay-payer"
                  value={payPayerId}
                  onChange={(e) => setPayPayerId(e.target.value)}
                >
                  {bills.members.map((m) => (
                    <option key={m.userId} value={m.userId}>
                      {m.name} {m.isCurrentUser ? "(You)" : ""}
                    </option>
                  ))}
                </Select>
              </div>
              <div>
                <Label htmlFor="pay-note">Note (optional)</Label>
                <Input
                  id="pay-note"
                  placeholder="e.g., Paid via UPI / NEFT"
                  value={payNote}
                  onChange={(e) => setPayNote(e.target.value)}
                />
              </div>
              {payPreview.rows.length > 0 && (
                <div className="space-y-1.5 rounded-xl border border-border/80 bg-surface-muted/50 p-3">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-ink-400">
                    Share Preview ({payCycle.splitType})
                  </p>
                  {payPreview.fallback && (
                    <p
                      role="status"
                      className="rounded-lg border border-warning-100 bg-warning-50 px-2.5 py-1.5 text-[11px] font-medium text-amber-900"
                    >
                      {payPreview.fallback}
                    </p>
                  )}
                  {payPreview.rows.map((r) => (
                    <div key={r.userId} className="flex items-center justify-between text-xs">
                      <span className="truncate text-ink-700">{r.name}</span>
                      <span className="font-bold text-navy-900 tabular-nums">
                        {formatINR(r.sharePaise)}
                      </span>
                    </div>
                  ))}
                </div>
              )}

              <p className="text-[11px] text-ink-500">
                This atomically marks the cycle Paid and adds a shared expense into room balances.
              </p>
              <div className="flex gap-2.5">
                <Button variant="outline" className="flex-1" onClick={() => setPayCycle(null)}>
                  Cancel
                </Button>
                {uncertain && <Button type="button" variant="outline" onClick={finishUncertain}>Refresh status</Button>}
                <Button type="submit" className="flex-1" disabled={isPending || uncertain}>
                  {isPending && <Loader2 className="h-4 w-4 animate-spin" />} {stageLabel(writeStage, "Confirm & Log")}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
