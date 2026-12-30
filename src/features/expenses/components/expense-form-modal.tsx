"use client";

import { useRef, useState, useTransition } from "react";
import { AlertCircle, Check, IndianRupee, Loader2, Percent, X } from "lucide-react";
import { useDialogAccessibility } from "@/lib/hooks/use-dialog-accessibility";
import { Button } from "@/components/ui/button";
import { PickerInput } from "@/components/ui/picker-input";
import { Input, Label, Select } from "@/components/ui/input";
import {
  createExpenseAction,
  updateExpenseAction,
} from "@/features/expenses/actions";
import type {
  ExpenseDetailDTO,
  ExpenseMemberOptionDTO,
} from "@/lib/dal/expenses";
import {
  EXPENSE_CATEGORIES,
  EXPENSE_CATEGORY_META,
  type ExpenseCategoryValue,
  type SplitTypeValue,
} from "@/lib/expenses/categories";
import { parsePercentToBps, parseRupeesToPaise } from "@/lib/expenses/calc";
import { formatINR, splitEquallyPaise } from "@/lib/money";
import { cn } from "@/lib/utils";
import { loadExpensePreset, presetKey, QUICK_EXPENSES, saveExpensePreset } from "@/lib/expenses/presets";

interface ExpenseFormModalProps {
  open: boolean;
  onClose: () => void;
  roomId: string;
  roomName: string;
  members: ExpenseMemberOptionDTO[];
  initialExpense?: ExpenseDetailDTO;
  groceryItem?: {id:string;title:string};
}

function getTodayIST(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

function getInitialExactMap(
  members: ExpenseMemberOptionDTO[],
  initial?: ExpenseDetailDTO
): Record<string, string> {
  const map: Record<string, string> = {};
  for (const m of members) {
    const existing = initial?.splits.find((s) => s.userId === m.userId);
    map[m.userId] = existing ? (existing.sharePaise / 100).toFixed(2) : "0";
  }
  return map;
}

function getInitialPctMap(
  members: ExpenseMemberOptionDTO[],
  initial?: ExpenseDetailDTO
): Record<string, string> {
  const map: Record<string, string> = {};
  if (initial?.splitType === "PERCENTAGE") {
    for (const m of members) {
      const existing = initial.splits.find((s) => s.userId === m.userId);
      map[m.userId] =
        existing && existing.percentageBps !== null
          ? (existing.percentageBps / 100).toFixed(2)
          : "0";
    }
    return map;
  }
  const base = members.length > 0 ? Math.floor(10000 / members.length) : 0;
  let rem = members.length > 0 ? 10000 - base * members.length : 0;
  for (const m of members) {
    const bps = base + (rem > 0 ? 1 : 0);
    if (rem > 0) rem -= 1;
    map[m.userId] = (bps / 100).toFixed(2);
  }
  return map;
}

export function ExpenseFormModal(props: ExpenseFormModalProps) {
  if (!props.open) return null;
  const formKey = `${props.members.find((member) => member.isCurrentUser)?.userId ?? ""}:${props.roomId}:${props.initialExpense?.id ?? props.groceryItem?.id ?? "new"}:${props.initialExpense?.title ?? props.groceryItem?.title ?? ""}:${props.initialExpense?.amountPaise ?? 0}`;
  return <ExpenseFormModalInner key={formKey} {...props} />;
}

function ExpenseFormModalInner({
  open,
  onClose,
  roomId,
  roomName,
  members,
  initialExpense,
  groceryItem,
}: ExpenseFormModalProps) {
  const isEditing = Boolean(initialExpense);
  const currentUser = members.find((m) => m.isCurrentUser) ?? members[0];
  const preferenceKey = presetKey(members.find((m) => m.isCurrentUser)?.userId, roomId);
  const [lastPreset] = useState(() => isEditing ? null : loadExpensePreset(preferenceKey));

  const [title, setTitle] = useState(initialExpense?.title ?? groceryItem?.title ?? "");
  const [amount, setAmount] = useState(
    initialExpense ? (initialExpense.amountPaise / 100).toFixed(2) : ""
  );
  const [category, setCategory] = useState<ExpenseCategoryValue>(
    initialExpense?.category ?? (groceryItem ? "GROCERIES" : lastPreset?.category ?? "GROCERIES")
  );
  const [paidByUserId, setPaidByUserId] = useState(
    initialExpense?.paidByUserId ?? currentUser?.userId ?? ""
  );
  const [splitType, setSplitType] = useState<SplitTypeValue>(
    initialExpense?.splitType ?? lastPreset?.splitType ?? "EQUAL"
  );
  const [incurredDate, setIncurredDate] = useState(
    initialExpense ? initialExpense.incurredAt.slice(0, 10) : getTodayIST()
  );
  const [note, setNote] = useState(initialExpense?.note ?? "");
  const [equalParticipantIds, setEqualParticipantIds] = useState<string[]>(
    initialExpense?.splitType === "EQUAL"
      ? initialExpense.splits.map((s) => s.userId)
      : members.map((m) => m.userId)
  );
  const [exactMap, setExactMap] = useState<Record<string, string>>(() =>
    getInitialExactMap(members, initialExpense)
  );
  const [pctMap, setPctMap] = useState<Record<string, string>>(() =>
    getInitialPctMap(members, initialExpense)
  );
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [isPending, startTransition] = useTransition();
  const submitLock = useRef(false);
  const requestKey = useRef<string | null>(null);
  const dialogRef = useDialogAccessibility<HTMLDivElement>({
    open,
    onClose,
    busy: isPending,
  });

  const totalPaise = parseRupeesToPaise(amount) ?? 0;
  const equalShares = splitEquallyPaise(totalPaise, equalParticipantIds.length);
  const exactSumPaise = members.reduce(
    (sum, m) => sum + (parseRupeesToPaise(exactMap[m.userId] ?? "0") ?? 0),
    0
  );
  const pctSumBps = members.reduce(
    (sum, m) => sum + (parsePercentToBps(pctMap[m.userId] ?? "0") ?? 0),
    0
  );

  const toggleEqualMember = (userId: string) => {
    setEqualParticipantIds((prev) =>
      prev.includes(userId)
        ? prev.length > 1
          ? prev.filter((id) => id !== userId)
          : prev
        : [...prev, userId]
    );
  };

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    if (submitLock.current) return;
    setFormError(null);
    setFieldErrors({});

    if (!isEditing && !requestKey.current) {
      requestKey.current = typeof window.crypto.randomUUID === "function"
        ? window.crypto.randomUUID()
        : Array.from(window.crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, "0")).join("");
    }
    const payload = {
      roomId,
      requestKey: isEditing ? undefined : requestKey.current ?? undefined,
      groceryItemId: isEditing ? undefined : groceryItem?.id,
      expectedCreatorUserId: currentUser?.userId,
      title,
      category,
      amountRupees: amount,
      paidByUserId,
      splitType,
      incurredDate,
      note: note.trim() || undefined,
      participantIds: splitType === "EQUAL" ? equalParticipantIds : undefined,
      exactSplits:
        splitType === "EXACT"
          ? members.map((m) => ({
              userId: m.userId,
              amountRupees: exactMap[m.userId] || "0",
            }))
          : undefined,
      percentageSplits:
        splitType === "PERCENTAGE"
          ? members.map((m) => ({
              userId: m.userId,
              percentage: pctMap[m.userId] || "0",
            }))
          : undefined,
    };

    submitLock.current = true;
    startTransition(async () => {
      try {
        const result = isEditing && initialExpense
          ? await updateExpenseAction({ ...payload, expenseId: initialExpense.id })
          : await createExpenseAction(payload);

        if (!result.ok) {
          setFieldErrors(result.fieldErrors ?? {});
          setFormError(result.message);
          return;
        }

        if (!isEditing) {
          saveExpensePreset(preferenceKey, { category, splitType });
          setTitle("");
          setAmount("");
          setNote("");
        }
        onClose();
      } catch {
        setFormError("Could not confirm the save. Retry this same expense or review your expense history before creating another.");
      } finally {
        submitLock.current = false;
      }
    });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4">
      <div
        className="fixed inset-0 bg-navy-950/60 backdrop-blur-[2px]"
        onClick={() => {
          if (!isPending) onClose();
        }}
        aria-hidden="true"
      />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="expense-modal-title"
        tabIndex={-1}
        className="relative z-10 max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-t-3xl border border-border bg-white p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] shadow-2xl sm:rounded-3xl sm:p-6"
      >
        <div className="flex items-center justify-between gap-3 border-b border-border pb-4">
          <div>
            <h2 id="expense-modal-title" className="text-lg font-extrabold text-navy-900">
              {isEditing ? "Edit Shared Expense" : "Add Shared Expense"}
            </h2>
            <p className="text-xs text-ink-500">
              Logged to <strong className="text-navy-900">{roomName}</strong> · Accurate rupee splitting
            </p>
          </div>
          <button
            type="button"
            disabled={isPending}
            onClick={onClose}
            aria-label="Close modal"
            className="flex h-10 w-10 items-center justify-center rounded-xl text-ink-500 hover:bg-surface-subtle disabled:opacity-50"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {formError && (
          <div
            role="alert"
            className="mt-4 flex items-center gap-2 rounded-xl border border-danger-100 bg-danger-50 px-3 py-2.5 text-xs font-medium text-danger-600"
          >
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{formError}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-4 space-y-4">
          {groceryItem && <p className="text-sm text-ink-600">Record the actual purchase amount and split. This grocery item can be converted only once.</p>}
          {!isEditing && !groceryItem && (
            <div className="space-y-2 rounded-xl border border-border bg-surface-muted p-3">
              <p className="text-xs font-semibold text-ink-700">Quick add</p>
              <div className="flex flex-wrap gap-2">
                {QUICK_EXPENSES.map((preset) => (
                  <Button key={preset.category} type="button" variant="outline" size="sm" className="min-h-11"
                    onClick={() => { setCategory(preset.category); setTitle((value) => value.trim() ? value : preset.title); }}
                    disabled={isPending}>{preset.title}</Button>
                ))}
              </div>
              {lastPreset && <p className="text-xs text-ink-500">Last category and split method remembered. Check the amount and participants before saving.</p>}
            </div>
          )}
          <div>
            <Label htmlFor="exp-form-title">Description</Label>
            <Input
              id="exp-form-title"
              placeholder="e.g., Blinkit groceries, BESCOM bill"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              required
            />
            {fieldErrors.title && (
              <p className="mt-1 text-xs text-danger-600">{fieldErrors.title}</p>
            )}
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <Label htmlFor="exp-form-amount">Amount (₹)</Label>
              <div className="relative">
                <IndianRupee className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-400" />
                <Input
                  id="exp-form-amount"
                  type="number"
                  min="0.01"
                  step="0.01"
                  placeholder="1200.00"
                  className="pl-8 tabular-nums"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  required
                />
              </div>
              {fieldErrors.amountRupees && (
                <p className="mt-1 text-xs text-danger-600">{fieldErrors.amountRupees}</p>
              )}
            </div>

            <div>
              <Label htmlFor="exp-form-category">Category</Label>
              <Select
                id="exp-form-category"
                disabled={Boolean(groceryItem)}
                value={category}
                onChange={(e) => setCategory(e.target.value as ExpenseCategoryValue)}
              >
                {EXPENSE_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {EXPENSE_CATEGORY_META[cat].label}
                  </option>
                ))}
              </Select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <Label htmlFor="exp-form-payer">Paid By</Label>
              <Select
                id="exp-form-payer"
                value={paidByUserId}
                onChange={(e) => setPaidByUserId(e.target.value)}
              >
                {members.map((m) => (
                  <option key={m.userId} value={m.userId}>
                    {m.name} {m.isCurrentUser ? "(You)" : ""}
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <Label htmlFor="exp-form-date">Date</Label>
              <PickerInput
                id="exp-form-date"
                type="date"
                value={incurredDate}
                onChange={(e) => setIncurredDate(e.target.value)}
                required
              />
            </div>
          </div>

          {/* Split Mode Tabs */}
          <div>
            <Label>Split Method</Label>
            <div className="grid grid-cols-3 rounded-xl border border-border bg-surface-muted p-1">
              {(
                [
                  { id: "EQUAL", label: "Equal" },
                  { id: "EXACT", label: "Custom ₹" },
                  { id: "PERCENTAGE", label: "Percent %" },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setSplitType(tab.id)}
                  className={cn(
                    "rounded-lg py-1.5 text-xs font-semibold transition-colors cursor-pointer",
                    splitType === tab.id
                      ? "bg-royal-700 text-white shadow-xs"
                      : "text-ink-500 hover:text-navy-900"
                  )}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          {/* Split Inputs */}
          {splitType === "EQUAL" && (
            <div className="space-y-2">
              <div className="grid grid-cols-2 gap-2">
                {members.map((member) => {
                  const active = equalParticipantIds.includes(member.userId);
                  return (
                    <button
                      key={member.userId}
                      type="button"
                      aria-pressed={active}
                      onClick={() => toggleEqualMember(member.userId)}
                      className={cn(
                        "flex min-h-[40px] items-center justify-between rounded-xl border px-3 py-2 text-xs font-semibold transition-colors cursor-pointer",
                        active
                          ? "border-royal-600 bg-sky-soft-50 text-royal-900"
                          : "border-border bg-white text-ink-500 hover:bg-surface-muted"
                      )}
                    >
                      <span className="truncate">{member.firstName}</span>
                      {active && <Check className="h-3.5 w-3.5 shrink-0 text-royal-700" />}
                    </button>
                  );
                })}
              </div>
              <div className="flex flex-wrap items-center justify-between gap-1 rounded-xl border border-sky-soft-200 bg-sky-soft-50 px-3.5 py-2.5 text-xs">
                <span className="font-semibold text-royal-800">
                  Per person ({equalParticipantIds.length})
                </span>
                <span className="font-extrabold text-navy-900 tabular-nums">
                  {formatINR(equalShares[0] ?? 0)}
                  {equalShares.length > 1 &&
                    equalShares[0] !== equalShares[equalShares.length - 1] && (
                      <span className="ml-1.5 font-medium text-ink-500">
                        (±₹0.01 rounding)
                      </span>
                    )}
                </span>
              </div>
            </div>
          )}

          {splitType === "EXACT" && (
            <div className="space-y-2">
              {members.map((member) => (
                <div key={member.userId} className="flex items-center justify-between gap-3">
                  <label
                    htmlFor={`exp-exact-${member.userId}`}
                    className="truncate text-xs font-semibold text-navy-900"
                  >
                    {member.name}
                  </label>
                  <div className="relative w-32 shrink-0">
                    <IndianRupee className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-400" />
                    <Input
                      id={`exp-exact-${member.userId}`}
                      aria-label={`Exact share in rupees for ${member.name}`}
                      type="number"
                      min="0"
                      step="0.01"
                      className="h-9 pl-7 text-xs tabular-nums"
                      value={exactMap[member.userId] ?? "0"}
                      onChange={(e) =>
                        setExactMap((prev) => ({
                          ...prev,
                          [member.userId]: e.target.value,
                        }))
                      }
                    />
                  </div>
                </div>
              ))}
              <div
                className={cn(
                  "flex items-center justify-between rounded-xl border px-3.5 py-2 text-xs font-semibold tabular-nums",
                  exactSumPaise === totalPaise && totalPaise > 0
                    ? "border-success-200 bg-success-50 text-success-700"
                    : "border-warning-100 bg-warning-50 text-warning-700"
                )}
              >
                <span>Assigned: {formatINR(exactSumPaise)}</span>
                <span>Diff: {formatINR(totalPaise - exactSumPaise, { showSign: true })}</span>
              </div>
              {fieldErrors.exactSplits && (
                <p role="alert" className="text-xs font-medium text-danger-700">
                  {fieldErrors.exactSplits}
                </p>
              )}
            </div>
          )}

          {splitType === "PERCENTAGE" && (
            <div className="space-y-2">
              {members.map((member) => {
                const bps = parsePercentToBps(pctMap[member.userId] ?? "0") ?? 0;
                const estPaise = Math.round((totalPaise * bps) / 10000);
                return (
                  <div key={member.userId} className="flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <label
                        htmlFor={`exp-pct-${member.userId}`}
                        className="block truncate text-xs font-semibold text-navy-900"
                      >
                        {member.name}
                      </label>
                      <p className="text-[10px] text-ink-500 tabular-nums">
                        ≈ {formatINR(estPaise)}
                      </p>
                    </div>
                    <div className="relative w-28 shrink-0">
                      <Input
                        id={`exp-pct-${member.userId}`}
                        aria-label={`Percentage share for ${member.name}`}
                        type="number"
                        min="0"
                        max="100"
                        step="0.01"
                        className="h-9 pr-7 text-xs tabular-nums"
                        value={pctMap[member.userId] ?? "0"}
                        onChange={(e) =>
                          setPctMap((prev) => ({
                            ...prev,
                            [member.userId]: e.target.value,
                          }))
                        }
                      />
                      <Percent className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-400" />
                    </div>
                  </div>
                );
              })}
              <div
                className={cn(
                  "flex items-center justify-between rounded-xl border px-3.5 py-2 text-xs font-semibold tabular-nums",
                  pctSumBps === 10000
                    ? "border-success-200 bg-success-50 text-success-700"
                    : "border-warning-100 bg-warning-50 text-warning-700"
                )}
              >
                <span>Total: {(pctSumBps / 100).toFixed(2)}%</span>
                <span>Left: {((10000 - pctSumBps) / 100).toFixed(2)}%</span>
              </div>
              {fieldErrors.percentageSplits && (
                <p role="alert" className="text-xs font-medium text-danger-700">
                  {fieldErrors.percentageSplits}
                </p>
              )}
            </div>
          )}

          {(fieldErrors.splitType || fieldErrors.paidByUserId || fieldErrors.incurredDate) && (
            <div role="alert" className="space-y-0.5 text-xs font-medium text-danger-700">
              {fieldErrors.splitType && <p>{fieldErrors.splitType}</p>}
              {fieldErrors.paidByUserId && <p>{fieldErrors.paidByUserId}</p>}
              {fieldErrors.incurredDate && <p>{fieldErrors.incurredDate}</p>}
            </div>
          )}

          <div>
            <Label htmlFor="exp-form-note">Note (optional)</Label>
            <Input
              id="exp-form-note"
              placeholder="e.g., Split among kitchen users, NEFT ref..."
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
            {fieldErrors.note && (
              <p role="alert" className="mt-1 text-xs font-medium text-danger-700">
                {fieldErrors.note}
              </p>
            )}
          </div>

          <div className="flex gap-2.5 pt-2">
            <Button
              variant="outline"
              className="flex-1"
              disabled={isPending}
              onClick={onClose}
            >
              Cancel
            </Button>
            <Button type="submit" className="flex-1" disabled={isPending}>
              {isPending ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Saving...
                </>
              ) : isEditing ? (
                "Save Changes"
              ) : (
                "Add Expense"
              )}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
