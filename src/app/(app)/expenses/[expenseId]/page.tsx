import Link from "next/link";
import { ShieldAlert } from "lucide-react";
import { ExpenseDetailView } from "@/features/expenses/components/expense-detail-view";
import { EmptyState } from "@/components/ui/empty-state";
import { buttonVariants } from "@/components/ui/button";
import { requireSession } from "@/lib/dal/auth";
import { getExpenseDetailDTO } from "@/lib/dal/expenses";
import { isAuthConfigured } from "@/lib/env";

export const dynamic = "force-dynamic";

export default async function ExpenseDetailPage({
  params,
}: {
  params: Promise<{ expenseId: string }>;
}) {
  const authConfigured = isAuthConfigured();
  if (authConfigured) {
    await requireSession();
  }

  const { expenseId } = await params;
  const expense = authConfigured ? await getExpenseDetailDTO(expenseId) : null;

  if (!expense) {
    return (
      <EmptyState
        icon={ShieldAlert}
        title="Expense not found or access denied"
        description="This expense may have been deleted, or you are not a member of its room."
        action={
          <Link href="/expenses" className={buttonVariants({ variant: "primary", size: "sm" })}>
            Back to Expenses
          </Link>
        }
      />
    );
  }

  return <ExpenseDetailView expense={expense} />;
}
