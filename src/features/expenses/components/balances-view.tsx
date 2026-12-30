"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  ExternalLink,
  Home,
  Info,
  Loader2,
  Sparkles,
  X,
  XCircle,
} from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Input, Label, Select } from "@/components/ui/input";
import {
  confirmSettlementAction,
  createSettlementAction,
  rejectSettlementAction,
} from "@/features/expenses/actions";
import { useDialogAccessibility } from "@/lib/hooks/use-dialog-accessibility";
import type { SettlementMethodValue } from "@/features/expenses/schemas";
import type { RoomBalancesDTO } from "@/lib/dal/expenses";
import { formatINR } from "@/lib/money";
import { buildUpiDeepLink } from "@/lib/upi";

function formatIST(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("en-IN", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Asia/Kolkata",
  }).format(date);
}

interface BalancesViewProps {
  balances: RoomBalancesDTO | null;
  authConfigured: boolean;
  highlightSettlementId?: string | null;
}

export function BalancesView({
  balances,
  authConfigured,
  highlightSettlementId = null,
}: BalancesViewProps) {
  const router = useRouter();
  const [feedback, setFeedback] = useState<{
    tone: "success" | "error";
    text: string;
  } | null>(null);
  const [copiedUpi, setCopiedUpi] = useState<string | null>(null);
  const [historySearch, setHistorySearch] = useState("");
  const [historyStatus, setHistoryStatus] = useState("ALL");
  const [settleModal, setSettleModal] = useState<{
    toUserId: string;
    toName: string;
    toUpiId?: string | null;
    amountRupees: string;
  } | null>(null);
  const [confirmDecision, setConfirmDecision] = useState<{
    settlementId: string;
    label: "Reject" | "Cancel";
  } | null>(null);

  useEffect(() => {
    if (!highlightSettlementId) return;
    const el = document.getElementById(`settlement-${highlightSettlementId}`);
    if (el) el.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [highlightSettlementId]);
  const [method, setMethod] = useState<SettlementMethodValue>("UPI");
  const [referenceNote, setReferenceNote] = useState("");
  const [settleModalError, setSettleModalError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const [activeSettlementId, setActiveSettlementId] = useState<string | null>(null);
  const actionInFlightRef = useRef(false);

  const closeSettleModal = () => {
    setSettleModal(null);
    setSettleModalError(null);
    setMethod("UPI");
    setReferenceNote("");
  };
  const openSettleModal = (target: {
    toUserId: string;
    toName: string;
    toUpiId?: string | null;
    amountRupees: string;
  }) => {
    setMethod("UPI");
    setReferenceNote("");
    setSettleModalError(null);
    setSettleModal(target);
  };
  const settleDialogRef = useDialogAccessibility<HTMLDivElement>({
    open: Boolean(settleModal),
    onClose: closeSettleModal,
    busy: isPending,
  });
  const decisionDialogRef = useDialogAccessibility<HTMLDivElement>({
    open: Boolean(confirmDecision),
    onClose: () => setConfirmDecision(null),
    busy: isPending,
  });

  if (!authConfigured || !balances) {
    return (
      <div className="space-y-6">
        <PageHeader
          title="Balances & UPI Settlements"
          description="Simplified flat balances with two-step payee confirmation."
        />
        <EmptyState
          icon={Home}
          title={authConfigured ? "Create or join a flat first" : "Database setup required"}
          description={
            authConfigured
              ? "Balances calculate automatically once you join a room and log expenses."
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

  const copyUpi = async (upiId: string) => {
    try {
      await navigator.clipboard.writeText(upiId);
      setCopiedUpi(upiId);
      setTimeout(() => setCopiedUpi(null), 1600);
    } catch {
      setFeedback({ tone: "error", text: "Clipboard copy blocked. Copy manually." });
    }
  };

  const term=historySearch.trim().toLowerCase();
  const filteredSettlements=balances.settlements.filter(item =>
    (historyStatus==="ALL" || item.status===historyStatus) &&
    (!term || `${item.fromName} ${item.toName} ${item.method} ${item.referenceNote} ${item.status}`.toLowerCase().includes(term))
  );

  const handleMarkPaid = (event: React.FormEvent) => {
    event.preventDefault();
    if (!settleModal || actionInFlightRef.current || isPending) return;
    actionInFlightRef.current = true;
    setFeedback(null);
    setSettleModalError(null);

    startTransition(async () => {
      try {
        const result = await createSettlementAction({
          roomId: balances.roomId,
          toUserId: settleModal.toUserId,
          amountRupees: settleModal.amountRupees,
          method,
          referenceNote: referenceNote.trim() || undefined,
        });

        if (result.ok) {
          setFeedback({ tone: "success", text: result.message });
          setSettleModal(null);
          setSettleModalError(null);
          setReferenceNote("");
        } else if (
          result.message.includes("already awaiting confirmation") ||
          result.message.includes("no remaining balance")
        ) {
          setFeedback({ tone: "error", text: result.message });
          setSettleModal(null);
          setSettleModalError(null);
          router.refresh();
        } else {
          setSettleModalError(result.message);
        }
      } finally {
        actionInFlightRef.current = false;
      }
    });
  };

  const handleConfirm = (settlementId: string) => {
    if (actionInFlightRef.current || isPending) return;
    actionInFlightRef.current = true;
    setActiveSettlementId(settlementId);
    setFeedback(null);

    startTransition(async () => {
      try {
        const result = await confirmSettlementAction(balances.roomId, settlementId);
        setFeedback({ tone: result.ok ? "success" : "error", text: result.message });
        if (!result.ok) router.refresh();
      } finally {
        actionInFlightRef.current = false;
        setActiveSettlementId(null);
      }
    });
  };

  const handleReject = (settlementId: string) => {
    if (actionInFlightRef.current || isPending) return;
    actionInFlightRef.current = true;
    setActiveSettlementId(settlementId);
    setFeedback(null);

    startTransition(async () => {
      try {
        const result = await rejectSettlementAction(balances.roomId, settlementId);
        setFeedback({ tone: result.ok ? "success" : "error", text: result.message });
        if (!result.ok) router.refresh();
      } finally {
        actionInFlightRef.current = false;
        setActiveSettlementId(null);
      }
    });
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Balances & Settlements"
        description={`${balances.roomName} · ${balances.expenseCount} expenses totaling ${formatINR(balances.totalExpensesPaise)}`}
        actions={
          <Link
            href="/expenses"
            className={buttonVariants({ variant: "outline", size: "sm" })}
          >
            <ArrowLeft className="h-4 w-4" />
            Back to Expenses
          </Link>
        }
      />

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

      {/* Honest P2P disclaimer */}
      <div className="flex flex-col gap-3 rounded-2xl border border-accent-border bg-gradient-to-r from-surface to-sky-soft-50 p-5 text-ink-900 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-sky-soft-50 text-accent-ink">
            <Sparkles className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-base font-bold">Simplified Two-Step UPI Settlements</h2>
            <p className="mt-0.5 text-xs text-ink-600">
              {balances.suggestions.length === 0
                ? "Everyone is completely settled up!"
                : `All current dues clear in just ${balances.suggestions.length} direct transfer${balances.suggestions.length === 1 ? "" : "s"}.`}{" "}
              Balances update <strong>only after the recipient confirms receipt</strong> — RoomieFlow
              does not automatically verify bank/UPI transfers.
            </p>
          </div>
        </div>
        <Badge variant="royal" className="self-start sm:self-center">
          <Info className="h-3 w-3" />
          Manual confirm
        </Badge>
      </div>

      {/* Member Net Balances */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {balances.members.map((member) => (
          <Card key={member.userId}>
            <CardContent className="p-5">
              <div className="flex items-center gap-3">
                <Avatar
                  name={member.name}
                  size="md"
                  colorClass={member.isCurrentUser ? "bg-royal-700 text-white" : "bg-navy-900 text-sky-soft-100"}
                />
                <div className="min-w-0">
                  <p className="truncate text-sm font-bold text-navy-900">
                    {member.name} {member.isCurrentUser ? "(You)" : ""}
                  </p>
                  <p className="truncate text-[11px] text-ink-500">
                    {member.upiId || "No UPI ID saved"}
                  </p>
                </div>
              </div>
              <p
                className={`mt-4 text-2xl font-extrabold tabular-nums ${
                  member.balancePaise > 0
                    ? "text-success-600"
                    : member.balancePaise < 0
                      ? "text-danger-600"
                      : "text-ink-500"
                }`}
              >
                {formatINR(member.balancePaise, { showSign: true })}
              </p>
              <p className="mt-1 text-xs text-ink-500">
                {member.balancePaise > 0
                  ? "Gets back in total"
                  : member.balancePaise < 0
                    ? "Owes to flat"
                    : "All settled up"}
              </p>
            </CardContent>
          </Card>
        ))}
      </div>

      {/* Suggested Transfers */}
      <Card>
        <CardHeader>
          <div>
            <CardTitle>Recommended Settlement Plan</CardTitle>
            <CardDescription>
              Pay via your UPI app, then click Mark as Paid so the recipient can confirm
            </CardDescription>
          </div>
        </CardHeader>
        <CardContent className="space-y-3">
          {balances.suggestions.length === 0 ? (
            <p className="py-4 text-center text-sm text-ink-500">
              All room balances are ₹0. Nothing to settle!
            </p>
          ) : (
            balances.suggestions.map((transfer, idx) => {
              const upiLink = buildUpiDeepLink({
                payeeUpiId: transfer.toUpiId,
                payeeName: transfer.toName,
                amountPaise: transfer.amountPaise,
                note: `RoomieFlow ${balances.roomName}`,
              });

              const isAwaitingConfirmation =
                transfer.workflowStatus === "AWAITING_CONFIRMATION";
              const isPartialPending =
                isAwaitingConfirmation &&
                transfer.pendingAmountPaise !== null &&
                transfer.pendingAmountPaise !== transfer.amountPaise;

              const isHighlighted =
                Boolean(highlightSettlementId) &&
                transfer.pendingSettlementId === highlightSettlementId;

              return (
                <div
                  key={`${transfer.fromUserId}-${transfer.toUserId}-${idx}`}
                  className={`flex flex-col gap-4 rounded-2xl border p-4 lg:flex-row lg:items-center lg:justify-between ${
                    isHighlighted
                      ? "border-royal-600 bg-sky-soft-50/70 ring-2 ring-royal-500/25"
                      : "border-border bg-surface-muted/60"
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <Avatar name={transfer.fromName} size="sm" colorClass="bg-sky-soft-100 text-navy-900" />
                    <ArrowRight className="h-4 w-4 shrink-0 text-royal-600" />
                    <Avatar name={transfer.toName} size="sm" colorClass="bg-navy-900 text-white" />
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-sm font-bold text-navy-900">
                          {transfer.fromName} pays {transfer.toName}
                        </p>
                        {isAwaitingConfirmation && (
                          <Badge variant="warning">
                            <Clock className="h-3 w-3" />
                            Awaiting Confirmation
                          </Badge>
                        )}
                      </div>
                      <p className="truncate text-xs text-ink-500">
                        {isPartialPending && transfer.pendingAmountPaise !== null
                          ? `${formatINR(transfer.pendingAmountPaise)} marked paid · awaiting confirmation`
                          : transfer.toUpiId
                            ? `UPI: ${transfer.toUpiId}`
                            : "Recipient has not saved a UPI ID yet"}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 lg:justify-end">
                    <span className="mr-1 text-lg font-extrabold text-navy-900 tabular-nums">
                      {formatINR(transfer.amountPaise)}
                    </span>
                    {transfer.toUpiId && (
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => void copyUpi(transfer.toUpiId)}
                      >
                        {copiedUpi === transfer.toUpiId ? (
                          <Check className="h-3.5 w-3.5" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" />
                        )}
                        {copiedUpi === transfer.toUpiId ? "Copied" : "UPI"}
                      </Button>
                    )}
                    {transfer.workflowStatus === "PENDING" &&
                      transfer.canMarkAsPaid &&
                      upiLink && (
                        <a
                          href={upiLink}
                          className={buttonVariants({ variant: "secondary", size: "sm" })}
                        >
                          <ExternalLink className="h-3.5 w-3.5" />
                          Pay via UPI App
                        </a>
                      )}
                    {transfer.workflowStatus === "PENDING" &&
                      transfer.canMarkAsPaid && (
                        <Button
                          size="sm"
                          disabled={isPending}
                          onClick={() =>
                            openSettleModal({
                              toUserId: transfer.toUserId,
                              toName: transfer.toName,
                              toUpiId: transfer.toUpiId,
                              amountRupees: (transfer.amountPaise / 100).toFixed(2),
                            })
                          }
                        >
                          Mark as Paid
                        </Button>
                      )}
                    {isAwaitingConfirmation &&
                      transfer.canConfirmReceived &&
                      transfer.pendingSettlementId && (
                        <Button
                          size="sm"
                          disabled={isPending}
                          onClick={() => handleConfirm(transfer.pendingSettlementId!)}
                        >
                          {isPending &&
                          activeSettlementId === transfer.pendingSettlementId ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <CheckCircle2 className="h-3.5 w-3.5" />
                          )}
                          Confirm Received
                        </Button>
                      )}
                    {isAwaitingConfirmation &&
                      transfer.canRejectOrCancel &&
                      transfer.pendingSettlementId && (
                        <Button
                          variant="danger"
                          size="sm"
                          disabled={isPending}
                          onClick={() =>
                            setConfirmDecision({
                              settlementId: transfer.pendingSettlementId!,
                              label: transfer.canConfirmReceived ? "Reject" : "Cancel",
                            })
                          }
                        >
                          {isPending &&
                          activeSettlementId === transfer.pendingSettlementId ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : transfer.canConfirmReceived ? (
                            "Reject"
                          ) : (
                            "Cancel"
                          )}
                        </Button>
                      )}
                  </div>
                </div>
              );
            })
          )}
        </CardContent>
      </Card>

      {/* Settlement History */}
      <Card>
        <CardHeader>
          <div>
            <CardTitle>Settlement History ({filteredSettlements.length})</CardTitle>
            <CardDescription>
              Pending payments require recipient confirmation before balances change
            </CardDescription>
          </div>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="grid gap-2 sm:grid-cols-[1fr_auto]">
            <Input aria-label="Search payments" placeholder="Search name, method, or reference..." value={historySearch} onChange={e=>setHistorySearch(e.target.value)} />
            <Select aria-label="Filter settlement status" value={historyStatus} onChange={e=>setHistoryStatus(e.target.value)}>
              <option value="ALL">All payments</option><option value="PENDING_CONFIRMATION">Pending</option><option value="CONFIRMED">Confirmed</option><option value="REJECTED">Rejected / cancelled</option>
            </Select>
          </div>
          {filteredSettlements.length === 0 ? (
            <p className="py-4 text-center text-xs text-ink-500">
              {balances.settlements.length ? "No matching payments." : "No settlement records yet."}
            </p>
          ) : (
            filteredSettlements.map((item) => (
              <div
                key={item.id}
                id={`settlement-${item.id}`}
                className={`flex flex-col gap-3 rounded-xl border p-4 sm:flex-row sm:items-center sm:justify-between ${
                  highlightSettlementId === item.id
                    ? "border-royal-600 bg-sky-soft-50/70 ring-2 ring-royal-500/25"
                    : "border-border bg-surface-muted/50"
                }`}
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-sm font-bold text-navy-900">
                      {item.fromName} → {item.toName}
                    </p>
                    <Badge
                      variant={
                        item.workflowStatus === "CONFIRMED"
                          ? "success"
                          : item.workflowStatus === "REJECTED"
                            ? "danger"
                            : "warning"
                      }
                    >
                      {item.workflowStatus === "CONFIRMED" && (
                        <CheckCircle2 className="h-3 w-3" />
                      )}
                      {item.workflowStatus === "AWAITING_CONFIRMATION" && (
                        <Clock className="h-3 w-3" />
                      )}
                      {item.workflowStatus === "REJECTED" && (
                        <XCircle className="h-3 w-3" />
                      )}
                      {item.workflowStatus === "AWAITING_CONFIRMATION"
                        ? "Awaiting Confirmation"
                        : item.workflowStatus === "CONFIRMED"
                          ? "Confirmed"
                          : "Rejected / Cancelled"}
                    </Badge>
                  </div>
                  <p className="mt-0.5 text-xs text-ink-500">
                    {item.method} · {formatIST(item.createdAt)}
                    {item.referenceNote ? ` · Ref: ${item.referenceNote}` : ""}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-base font-extrabold text-navy-900 tabular-nums">
                    {formatINR(item.amountPaise)}
                  </span>
                  {item.workflowStatus === "AWAITING_CONFIRMATION" &&
                    item.canConfirm && (
                      <Button
                        size="sm"
                        disabled={isPending}
                        onClick={() => handleConfirm(item.id)}
                      >
                        {isPending && activeSettlementId === item.id ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <CheckCircle2 className="h-3.5 w-3.5" />
                        )}
                        Confirm Received
                      </Button>
                    )}
                  {item.workflowStatus === "AWAITING_CONFIRMATION" &&
                    item.canRejectOrCancel && (
                      <Button
                        variant="danger"
                        size="sm"
                        disabled={isPending}
                        onClick={() =>
                          setConfirmDecision({
                            settlementId: item.id,
                            label: item.canConfirm ? "Reject" : "Cancel",
                          })
                        }
                      >
                        {isPending && activeSettlementId === item.id ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : item.canConfirm ? (
                          "Reject"
                        ) : (
                          "Cancel"
                        )}
                      </Button>
                    )}
                </div>
              </div>
            ))
          )}
        </CardContent>
      </Card>

      {/* Mark as Paid Modal */}
      {settleModal && (
        <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4">
          <div
            className="fixed inset-0 bg-navy-950/60 backdrop-blur-[2px]"
            onClick={() => {
              if (!isPending) closeSettleModal();
            }}
            aria-hidden="true"
          />
          <div
            ref={settleDialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="settle-modal-title"
            tabIndex={-1}
            className="relative z-10 max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-t-3xl border border-border bg-white p-5 shadow-2xl sm:rounded-3xl sm:p-6"
          >
            <div className="flex items-center justify-between border-b border-border pb-4">
              <div>
                <h2 id="settle-modal-title" className="text-lg font-extrabold text-navy-900">Mark Payment as Sent</h2>
                <p className="text-xs text-ink-500">
                  Paying <strong className="text-navy-900">{settleModal.toName}</strong> — waits
                  for their confirmation
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  if (!isPending) closeSettleModal();
                }}
                aria-label="Close modal"
                className="flex h-8 w-8 items-center justify-center rounded-xl text-ink-500 hover:bg-surface-subtle"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {settleModalError && (
              <div
                role="alert"
                className="mt-4 flex items-center gap-2 rounded-xl border border-danger-100 bg-danger-50 px-3 py-2.5 text-xs font-medium text-danger-700"
              >
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>{settleModalError}</span>
              </div>
            )}

            {settleModal.toUpiId && (
              <div className="mt-4 flex items-center justify-between gap-2 rounded-xl border border-sky-soft-200 bg-sky-soft-50/70 px-3 py-2 text-xs">
                <span className="truncate font-mono font-semibold text-royal-900">
                  {settleModal.toUpiId}
                </span>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-8 shrink-0"
                  onClick={() => void copyUpi(settleModal.toUpiId!)}
                >
                  {copiedUpi === settleModal.toUpiId ? (
                    <Check className="h-3.5 w-3.5" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                  {copiedUpi === settleModal.toUpiId ? "Copied" : "Copy UPI"}
                </Button>
              </div>
            )}

            <form onSubmit={handleMarkPaid} className="mt-4 space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <Label htmlFor="settle-amount">Amount (₹)</Label>
                  <Input
                    id="settle-amount"
                    type="number"
                    min="0.01"
                    step="0.01"
                    className="tabular-nums"
                    value={settleModal.amountRupees}
                    onChange={(e) =>
                      setSettleModal((prev) =>
                        prev ? { ...prev, amountRupees: e.target.value } : null
                      )
                    }
                    required
                  />
                </div>
                <div>
                  <Label htmlFor="settle-method">Method</Label>
                  <Select
                    id="settle-method"
                    value={method}
                    onChange={(e) => setMethod(e.target.value as SettlementMethodValue)}
                  >
                    <option value="UPI">UPI</option>
                    <option value="BANK">Bank Transfer</option>
                    <option value="CASH">Cash</option>
                  </Select>
                </div>
              </div>

              <div>
                <Label htmlFor="settle-ref">UTR / Reference Note (optional)</Label>
                <Input
                  id="settle-ref"
                  placeholder="e.g., transaction UTR or receipt note"
                  maxLength={140}
                  value={referenceNote}
                  onChange={(e) => setReferenceNote(e.target.value)}
                />
                <p className="mt-1 text-xs text-ink-500">Reference is supplied by the payer, not verified by a bank. The recipient must confirm funds arrived.</p>
              </div>

              <div className="flex gap-2.5">
                <Button
                  variant="outline"
                  className="flex-1"
                  disabled={isPending}
                  onClick={closeSettleModal}
                >
                  Cancel
                </Button>
                <Button type="submit" className="flex-1" disabled={isPending}>
                  {isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : "Submit Payment"}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Reject / Cancel Settlement Confirmation Modal */}
      {confirmDecision && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="fixed inset-0 bg-navy-950/60 backdrop-blur-[2px]"
            onClick={() => {
              if (!isPending) setConfirmDecision(null);
            }}
            aria-hidden="true"
          />
          <div
            ref={decisionDialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="settlement-decision-title"
            tabIndex={-1}
            className="relative z-10 max-h-[90dvh] w-full max-w-sm overflow-y-auto rounded-3xl border border-border bg-white p-6 shadow-2xl"
          >
            <h2 id="settlement-decision-title" className="text-lg font-extrabold text-navy-900">
              {confirmDecision.label} pending settlement?
            </h2>
            <p className="mt-2 text-xs leading-relaxed text-ink-500">
              Balances will stay unchanged and the payer can submit a new settlement record
              if needed.
            </p>
            <div className="mt-5 flex gap-2.5">
              <Button
                variant="outline"
                className="flex-1"
                disabled={isPending}
                onClick={() => setConfirmDecision(null)}
              >
                Keep
              </Button>
              <Button
                variant="danger"
                className="flex-1"
                disabled={isPending}
                onClick={() => {
                  const id = confirmDecision.settlementId;
                  setConfirmDecision(null);
                  handleReject(id);
                }}
              >
                {isPending ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  confirmDecision.label
                )}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
