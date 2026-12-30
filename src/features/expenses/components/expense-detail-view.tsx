"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CalendarClock,
  Clock,
  Loader2,
  Pencil,
  Trash2,
  Wallet,
} from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { ExpenseSupport } from "./expense-support";
import { ExpenseFormModal } from "@/features/expenses/components/expense-form-modal";
import { deleteExpenseAction } from "@/features/expenses/actions";
import { useDialogAccessibility } from "@/lib/hooks/use-dialog-accessibility";
import type { ExpenseDetailDTO } from "@/lib/dal/expenses";
import { EXPENSE_CATEGORY_META } from "@/lib/expenses/categories";
import { formatINR } from "@/lib/money";

function formatDateIST(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: "Asia/Kolkata",
  }).format(date);
}

export function ExpenseDetailView({ expense }: { expense: ExpenseDetailDTO }) {
  const router = useRouter();
  const [editOpen, setEditOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const deleteDialogRef = useDialogAccessibility<HTMLDivElement>({
    open: deleteOpen,
    onClose: () => setDeleteOpen(false),
    busy: isPending,
  });

  const meta = EXPENSE_CATEGORY_META[expense.category];

  const handleDelete = () => {
    setError(null);
    startTransition(async () => {
      const result = await deleteExpenseAction(expense.roomId, expense.id);
      if (!result.ok) {
        setError(result.message);
        setDeleteOpen(false);
        return;
      }
      router.push(expense.linkedBill ? "/expenses" : `/expenses?undo=${encodeURIComponent(expense.id)}`);
    });
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title={expense.title}
        description={`${expense.roomName} · ${formatDateIST(expense.incurredAt)} · Logged by ${expense.createdByName}`}
        badge={
          <>
            <span
              className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${meta.badgeClass}`}
            >
              {meta.label}
            </span>
            <Badge variant="muted">{expense.splitType} SPLIT</Badge>
          </>
        }
        actions={
          <>
            <Link
              href="/expenses"
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border bg-white px-3 text-xs font-semibold text-navy-900 hover:bg-surface-muted"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Back
            </Link>
            {expense.canModify && (
              <>
                <Button variant="secondary" size="sm" onClick={() => setEditOpen(true)}>
                  <Pencil className="h-3.5 w-3.5" />
                  Edit
                </Button>
                <Button variant="danger" size="sm" onClick={() => setDeleteOpen(true)}>
                  <Trash2 className="h-3.5 w-3.5" />
                  Delete
                </Button>
              </>
            )}
          </>
        }
      />

      {error && (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-xl border border-danger-100 bg-danger-50 px-4 py-2.5 text-xs font-medium text-danger-600"
        >
          <AlertCircle className="h-4 w-4 shrink-0" />
          {error}
        </div>
      )}

      <ExpenseSupport key={expense.id+":"+expense.members.find(m=>m.isCurrentUser)?.userId} expense={expense} />

      <div className="grid gap-6 lg:grid-cols-12">
        <Card className="border-accent-border bg-surface text-ink-900 lg:col-span-5">
          <CardContent className="space-y-4 p-6">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-accent-ink">
                Total Expense Amount
              </p>
              <p className="mt-1 text-3xl font-extrabold tabular-nums">
                {formatINR(expense.amountPaise)}
              </p>
            </div>
            <div className="rounded-xl border border-border bg-surface-muted p-3.5">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-accent-ink">
                Paid By
              </p>
              <p className="mt-1 text-sm font-bold text-ink-900">{expense.paidByName}</p>
            </div>
            {expense.note && (
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wider text-accent-ink">
                  Note
                </p>
                <p className="mt-1 text-xs leading-relaxed text-ink-600">
                  {expense.note}
                </p>
              </div>
            )}
            {expense.linkedBill && (
              <div className="rounded-xl border border-border bg-surface-muted p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-accent-ink">
                      Source Recurring Bill
                    </p>
                    <p className="mt-0.5 truncate text-xs font-bold text-ink-900">
                      {expense.linkedBill.title} ({expense.linkedBill.billingMonth})
                      {expense.linkedBill.isArchived ? " · Archived" : ""}
                    </p>
                  </div>
                  <Link
                    href={`/bills?month=${encodeURIComponent(expense.linkedBill.billingMonth)}&cycle=${encodeURIComponent(expense.linkedBill.cycleId)}`}
                    className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-sky-soft-50 px-2.5 py-1.5 text-[11px] font-semibold text-ink-900 hover:bg-accent-surface-strong"
                  >
                    <CalendarClock className="h-3.5 w-3.5" />
                    View Bill
                  </Link>
                </div>
              </div>
            )}
          </CardContent>
        </Card>

        <Card className="lg:col-span-7">
          <CardHeader>
            <div>
              <CardTitle>Split Breakdown ({expense.splits.length})</CardTitle>
              <CardDescription>
                Exact integer-paise shares saved in your room ledger
              </CardDescription>
            </div>
          </CardHeader>
          <CardContent className="space-y-2.5">
            {expense.splits.map((split) => (
              <div
                key={split.userId}
                className="flex items-center justify-between gap-3 rounded-xl border border-border bg-surface-muted/60 px-4 py-3"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <Avatar
                    name={split.name}
                    size="sm"
                    colorClass={split.isPayer ? "bg-navy-900 text-sky-soft-100" : "bg-royal-700 text-white"}
                  />
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="truncate text-sm font-bold text-navy-900">{split.name}</p>
                      {split.isCurrentUser && <Badge variant="default">You</Badge>}
                      {split.isPayer && <Badge variant="navy">Payer</Badge>}
                    </div>
                    {split.percentageBps !== null && (
                      <p className="text-[11px] text-ink-500 tabular-nums">
                        {(split.percentageBps / 100).toFixed(2)}% share
                      </p>
                    )}
                  </div>
                </div>
                <span className="shrink-0 text-sm font-extrabold text-navy-900 tabular-nums">
                  {formatINR(split.sharePaise)}
                </span>
              </div>
            ))}
          </CardContent>
        </Card>
      </div>

      {/* Outstanding Balance & Settlement Context */}
      {expense.balanceContext && (
        <Card className="border-sky-soft-200 bg-gradient-to-br from-white to-sky-soft-50/60">
          <CardHeader>
            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-royal-700 text-white">
                <Wallet className="h-4 w-4" />
              </div>
              <div>
                <CardTitle>Outstanding Balance Context</CardTitle>
                <CardDescription>
                  Live net position in {expense.roomName} from all confirmed settlements
                </CardDescription>
              </div>
            </div>
            <Link
              href="/expenses/balances"
              className={buttonVariants({ variant: "primary", size: "sm" })}
            >
              Open Settlements
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </CardHeader>
          <CardContent className="grid gap-3 sm:grid-cols-3">
            <div className="rounded-xl border border-border bg-white p-3.5">
              <p className="text-[11px] font-semibold text-ink-500">This Expense (Your Impact)</p>
              <p
                className={`mt-1 text-lg font-extrabold tabular-nums ${
                  expense.balanceContext.myExpenseImpactPaise > 0
                    ? "text-success-600"
                    : expense.balanceContext.myExpenseImpactPaise < 0
                      ? "text-danger-600"
                      : "text-ink-500"
                }`}
              >
                {formatINR(expense.balanceContext.myExpenseImpactPaise, { showSign: true })}
              </p>
              <p className="mt-0.5 text-[11px] text-ink-500">
                {expense.balanceContext.myExpenseImpactPaise > 0
                  ? "Owed to you from this item"
                  : expense.balanceContext.myExpenseImpactPaise < 0
                    ? "Your share to settle"
                    : "No net impact"}
              </p>
            </div>
            <div className="rounded-xl border border-border bg-white p-3.5">
              <p className="text-[11px] font-semibold text-ink-500">Your Overall Room Balance</p>
              <p
                className={`mt-1 text-lg font-extrabold tabular-nums ${
                  expense.balanceContext.myRoomBalancePaise > 0
                    ? "text-success-600"
                    : expense.balanceContext.myRoomBalancePaise < 0
                      ? "text-danger-600"
                      : "text-ink-500"
                }`}
              >
                {formatINR(expense.balanceContext.myRoomBalancePaise, { showSign: true })}
              </p>
              <p className="mt-0.5 text-[11px] text-ink-500">
                {expense.balanceContext.pendingSettlementsCount > 0
                  ? `${expense.balanceContext.pendingSettlementsCount} awaiting confirmation`
                  : `${expense.balanceContext.suggestedTransfersCount} simplified transfer${expense.balanceContext.suggestedTransfersCount === 1 ? "" : "s"}`}
              </p>
            </div>
            <div className="rounded-xl border border-border bg-white p-3.5">
              <p className="text-[11px] font-semibold text-ink-500">Next Settlement Action</p>
              {expense.balanceContext.directSuggestion ? (
                <div className="mt-1 space-y-1">
                  <p className="truncate text-xs font-bold text-navy-900">
                    {expense.balanceContext.directSuggestion.fromName} →{" "}
                    {expense.balanceContext.directSuggestion.toName}{" "}
                    <span className="tabular-nums">
                      ({formatINR(expense.balanceContext.directSuggestion.amountPaise)})
                    </span>
                  </p>
                  {expense.balanceContext.directSuggestion.workflowStatus ===
                  "AWAITING_CONFIRMATION" ? (
                    <Badge variant="warning">
                      <Clock className="h-3 w-3" />
                      Awaiting Confirmation
                    </Badge>
                  ) : (
                    <p className="text-[11px] text-royal-700">
                      {expense.balanceContext.directSuggestion.canMarkAsPaid
                        ? "Ready to mark as paid in Balances"
                        : "Pending payer action"}
                    </p>
                  )}
                </div>
              ) : (
                <p className="mt-1 text-xs font-medium text-success-600">
                  No direct transfer needed right now.
                </p>
              )}
            </div>
          </CardContent>
        </Card>
      )}

      <ExpenseFormModal
        open={editOpen}
        onClose={() => setEditOpen(false)}
        roomId={expense.roomId}
        roomName={expense.roomName}
        members={expense.members}
        initialExpense={expense}
      />

      {deleteOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="fixed inset-0 bg-navy-950/60 backdrop-blur-[2px]"
            onClick={() => {
              if (!isPending) setDeleteOpen(false);
            }}
            aria-hidden="true"
          />
          <div
            ref={deleteDialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="delete-expense-title"
            tabIndex={-1}
            className="relative z-10 max-h-[90dvh] w-full max-w-sm overflow-y-auto rounded-3xl border border-border bg-white p-6 shadow-2xl"
          >
            <h3 id="delete-expense-title" className="text-lg font-extrabold text-navy-900">Delete expense?</h3>
            <p className="mt-2 text-xs leading-relaxed text-ink-500">
              &ldquo;{expense.title}&rdquo; ({formatINR(expense.amountPaise)}) will be removed
              from active balances while preserving the audit trail in Recent Activity.
            </p>
            <div className="mt-5 flex gap-2.5">
              <Button variant="outline" className="flex-1" onClick={() => setDeleteOpen(false)}>
                Cancel
              </Button>
              <Button
                variant="danger"
                className="flex-1"
                disabled={isPending}
                onClick={handleDelete}
              >
                {isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : "Delete"}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
