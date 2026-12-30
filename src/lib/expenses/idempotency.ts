import { createHash } from "node:crypto";

/** Use the existing globally unique expense primary key, scoped to user and room.
 * No new schema or migration. Same key never creates a second expense.
 */
export function expenseIdForRequest(userId: string, roomId: string, requestKey: string): string {
  const hex = createHash("sha256").update(JSON.stringify(["roomieflow-expense-v1", userId, roomId, requestKey])).digest("hex").slice(0, 32);
  const variant = ((parseInt(hex[16], 16) & 3) | 8).toString(16);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-5${hex.slice(13, 16)}-${variant}${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}
interface ExpenseRequestSnapshot {
  title: string;
  category: string;
  amountPaise: number;
  paidByUserId: string;
  splitType: string;
  incurredAt: Date;
  note: string | null;
  splits: { userId: string; sharePaise: number; percentageBps: number | null }[];
}
function snapshot(s: ExpenseRequestSnapshot) {
  return [s.title, s.category, s.amountPaise, s.paidByUserId, s.splitType, s.incurredAt.getTime(), s.note || null,
    [...s.splits].sort((a,b) => a.userId.localeCompare(b.userId)).map(x => [x.userId, x.sharePaise, x.percentageBps])];
}
export function sameExpenseRequest(a: ExpenseRequestSnapshot, b: ExpenseRequestSnapshot): boolean {
  return JSON.stringify(snapshot(a)) === JSON.stringify(snapshot(b));
}
