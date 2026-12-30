"use client";

import { useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Filter, Home, Plus, ReceiptIndianRupee, Scale, Search } from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { Card, CardContent } from "@/components/ui/card";
import { PickerInput } from "@/components/ui/picker-input";
import { Input, Select } from "@/components/ui/input";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { ExpenseFormModal } from "@/features/expenses/components/expense-form-modal";
import { restoreExpenseAction } from "@/features/expenses/actions";
import type {
  ExpenseListItemDTO,
  ExpenseMemberOptionDTO,
} from "@/lib/dal/expenses";
import {
  EXPENSE_CATEGORIES,
  EXPENSE_CATEGORY_META,
  SPLIT_TYPES,
} from "@/lib/expenses/categories";
import { formatINR } from "@/lib/money";
import { dateToYmdIST } from "@/lib/bills/dates";

interface ExpensesViewProps {
  roomId: string | null;
  roomName: string | null;
  expenses: ExpenseListItemDTO[];
  members: ExpenseMemberOptionDTO[];
  authConfigured: boolean;
  initialAddOpen?: boolean;
  undoExpenseId?: string | null;
}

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

export function ExpensesView({
  roomId,
  roomName,
  expenses,
  members,
  authConfigured,
  initialAddOpen = false,
  undoExpenseId = null,
}: ExpensesViewProps) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("ALL");
  const [payerFilter, setPayerFilter] = useState("ALL");
  const [splitFilter, setSplitFilter] = useState("ALL");
  const [monthFilter, setMonthFilter] = useState("");
  const [addOpen, setAddOpen] = useState(initialAddOpen);
  const [undoBusy,setUndoBusy]=useState(false);
  const undoLock=useRef(false);
  const [undoMessage,setUndoMessage]=useState<{text:string;ok:boolean}|null>(null);
  const undo=async()=>{
    if(!roomId||!undoExpenseId||undoLock.current)return;
    undoLock.current=true;setUndoBusy(true);setUndoMessage(null);
    try{const res=await restoreExpenseAction(roomId,undoExpenseId);setUndoMessage({text:res.message,ok:res.ok});if(res.ok){router.replace("/expenses",{scroll:false});router.refresh();}}
    catch{setUndoMessage({text:"Could not undo. Review expense history and try again.",ok:false});}
    finally{undoLock.current=false;setUndoBusy(false);}
  };

  const filteredExpenses = useMemo(() => {
    const q = query.trim().toLowerCase();
    return expenses.filter((item) => {
      if (categoryFilter !== "ALL" && item.category !== categoryFilter) return false;
      if (payerFilter !== "ALL" && item.paidByUserId !== payerFilter) return false;
      if (splitFilter !== "ALL" && item.splitType !== splitFilter) return false;
      if (
        monthFilter &&
        !dateToYmdIST(new Date(item.incurredAt)).startsWith(monthFilter)
      ) {
        return false;
      }
      if (q.length > 0) {
        const hit =
          item.title.toLowerCase().includes(q) ||
          item.note.toLowerCase().includes(q) ||
          item.paidByName.toLowerCase().includes(q);
        if (!hit) return false;
      }
      return true;
    });
  }, [expenses, query, categoryFilter, payerFilter, splitFilter, monthFilter]);

  const totalFiltered = filteredExpenses.reduce((sum, item) => sum + item.amountPaise, 0);
  const myTotalShare = filteredExpenses.reduce((sum, item) => sum + item.mySharePaise, 0);

  if (!authConfigured || !roomId || !roomName) {
    return (
      <div className="space-y-6">
        <PageHeader
          title="Shared Expenses"
          description="Track shared payments with integer-paise split accuracy."
        />
        <EmptyState
          icon={Home}
          title={authConfigured ? "Create or join a flat first" : "Database setup required"}
          description={
            authConfigured
              ? "Expenses belong to a shared room. Create a flat or join with an invite code to start splitting bills."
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

  return (
    <div className="space-y-6">
      <PageHeader
        title="Shared Expenses"
        description={`Ledger for ${roomName} · ${filteredExpenses.length} items · Total ${formatINR(totalFiltered)} · Your share ${formatINR(myTotalShare)}`}
        actions={
          <>
            <Link
              href="/expenses/balances"
              className={buttonVariants({ variant: "secondary", size: "sm" })}
            >
              <Scale className="h-4 w-4" />
              Balances &amp; UPI
            </Link>
            <Button size="sm" onClick={() => setAddOpen(true)}>
              <Plus className="h-4 w-4" />
              Add Expense
            </Button>
          </>
        }
      />

      {undoExpenseId && !undoMessage?.ok ? (
        <Card className="border-accent-border bg-surface-muted">
          <CardContent className="flex flex-col gap-2 p-4 sm:flex-row sm:items-center sm:justify-between">
            <div><p className="text-sm font-semibold">Expense deleted</p><p className="text-xs text-ink-500">Undo within 15 minutes if no membership or settlement has changed.</p>{undoMessage?<p role="alert" className="text-xs text-danger-600">{undoMessage.text}</p>:null}</div>
            <div className="flex gap-2"><Button disabled={undoBusy} onClick={()=>void undo()}>{undoBusy?"Restoring...":"Undo delete"}</Button><Button variant="ghost" disabled={undoBusy} onClick={()=>router.replace("/expenses",{scroll:false})}>Dismiss</Button></div>
          </CardContent>
        </Card>
      ):undoMessage?.ok?<p role="status" className="text-sm text-success-700">{undoMessage.text}</p>:null}
      {/* Filters */}
      <Card>
        <CardContent className="grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-12">
          <div className="relative sm:col-span-2 lg:col-span-3">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-400" />
            <Input
              placeholder="Search title, note, or payer..."
              className="pl-9"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
          <div className="flex items-center gap-2 lg:col-span-3">
            <Filter className="h-4 w-4 shrink-0 text-ink-400" />
            <Select
              aria-label="Filter by category"
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
            >
              <option value="ALL">All Categories</option>
              {EXPENSE_CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {EXPENSE_CATEGORY_META[cat].label}
                </option>
              ))}
            </Select>
          </div>
          <div className="lg:col-span-2">
            <Select
              aria-label="Filter by payer"
              value={payerFilter}
              onChange={(e) => setPayerFilter(e.target.value)}
            >
              <option value="ALL">All Payers</option>
              {members.map((m) => (
                <option key={m.userId} value={m.userId}>
                  {m.firstName}
                </option>
              ))}
            </Select>
          </div>
          <div className="lg:col-span-2">
            <Select
              aria-label="Filter by split type"
              value={splitFilter}
              onChange={(e) => setSplitFilter(e.target.value)}
            >
              <option value="ALL">All Splits</option>
              {SPLIT_TYPES.map((st) => (
                <option key={st} value={st}>
                  {st}
                </option>
              ))}
            </Select>
          </div>
          <div className="lg:col-span-2">
            <PickerInput
              type="month"
              aria-label="Filter by month"
              value={monthFilter}
              onChange={(e) => setMonthFilter(e.target.value)}
            />
          </div>
          {(query ||
            categoryFilter !== "ALL" ||
            payerFilter !== "ALL" ||
            splitFilter !== "ALL" ||
            monthFilter) && (
            <div className="flex justify-end sm:col-span-2 lg:col-span-12">
              <Button
                variant="ghost"
                size="sm"
                className="h-8 text-xs text-ink-600"
                onClick={() => {
                  setQuery("");
                  setCategoryFilter("ALL");
                  setPayerFilter("ALL");
                  setSplitFilter("ALL");
                  setMonthFilter("");
                }}
              >
                Reset filters
              </Button>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Ledger */}
      {expenses.length === 0 ? (
        <EmptyState
          icon={ReceiptIndianRupee}
          title="No expenses logged yet"
          description={`Start adding rent, electricity, Wi-Fi, groceries, or maid payments for ${roomName}.`}
          action={
            <Button size="sm" onClick={() => setAddOpen(true)}>
              <Plus className="h-4 w-4" />
              Add First Expense
            </Button>
          }
        />
      ) : filteredExpenses.length === 0 ? (
        <EmptyState
          icon={ReceiptIndianRupee}
          title="No matching expenses"
          description="Try clearing your search or filters to see the full flat ledger."
          action={
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setQuery("");
                setCategoryFilter("ALL");
                setPayerFilter("ALL");
                setSplitFilter("ALL");
                setMonthFilter("");
              }}
            >
              Reset Filters
            </Button>
          }
        />
      ) : (
        <Card className="overflow-hidden">
          <div className="divide-y divide-border">
            {filteredExpenses.map((expense) => {
              const meta = EXPENSE_CATEGORY_META[expense.category];
              return (
                <Link
                  key={expense.id}
                  href={`/expenses/${expense.id}`}
                  className="flex flex-col gap-3 p-4 transition-colors hover:bg-sky-soft-50/45 sm:flex-row sm:items-center sm:justify-between sm:px-5"
                >
                  <div className="flex min-w-0 items-start gap-3.5">
                    <Avatar
                      name={expense.paidByName}
                      size="md"
                      colorClass="bg-royal-700 text-white"
                    />
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-sm font-bold text-navy-900">{expense.title}</p>
                        <span
                          className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${meta.badgeClass}`}
                        >
                          {meta.label}
                        </span>
                        <Badge variant="muted">{expense.splitType}</Badge>
                        {expense.hasReceipt && <Badge variant="muted">Receipt</Badge>}
                        {expense.hasOpenConcern && <Badge variant="warning">Concern open</Badge>}
                      </div>
                      <p className="mt-0.5 text-xs text-ink-500">
                        Paid by <span className="font-semibold text-ink-700">{expense.paidByName}</span> ·{" "}
                        {formatDateIST(expense.incurredAt)} · {expense.participantCount} members
                      </p>
                      {expense.note && (
                        <p className="mt-1 truncate text-xs text-ink-400">{expense.note}</p>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-4 border-t border-border/60 pt-2.5 sm:flex-col sm:items-end sm:border-t-0 sm:pt-0">
                    <span className="text-base font-extrabold text-navy-900 tabular-nums">
                      {formatINR(expense.amountPaise)}
                    </span>
                    <span className="text-[11px] font-semibold text-royal-700 tabular-nums">
                      Your share: {formatINR(expense.mySharePaise)}
                    </span>
                  </div>
                </Link>
              );
            })}
          </div>
        </Card>
      )}

      <ExpenseFormModal
        open={addOpen}
        onClose={() => { setAddOpen(false); if (initialAddOpen) router.replace("/expenses", { scroll: false }); }}
        roomId={roomId}
        roomName={roomName}
        members={members}
      />
    </div>
  );
}
