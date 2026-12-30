import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { expenseIdForRequest, sameExpenseRequest } from "@/lib/expenses/idempotency";
import { expenseInputSchema } from "@/features/expenses/schemas";
const snapshot = { title: "Groceries", category: "GROCERIES", amountPaise: 12000, paidByUserId: "a", splitType: "EQUAL", incurredAt: new Date("2026-12-30T06:30:00.000Z"), note: null,
 splits: [{ userId: "a", sharePaise: 6000, percentageBps: null }, { userId: "b", sharePaise: 6000, percentageBps: null }] };
describe("expense idempotency", () => {
 it("is stable, valid UUID-shaped, scoped to both room and author", () => {
   const k = "test-expense-request-123456";
   const id = expenseIdForRequest("a","r",k);
   expect(id).toMatch(/^[a-f0-9]{8}-[a-f0-9]{4}-5[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/);
   expect(expenseIdForRequest("a","r",k)).toBe(id);
   expect(expenseIdForRequest("b","r",k)).not.toBe(id);
   expect(expenseIdForRequest("a","r2",k)).not.toBe(id);
   expect(expenseIdForRequest("a","r",k+"x")).not.toBe(id);
 });
 it("accepts reordered identical splits but rejects modified amounts or participants", () => {
   expect(sameExpenseRequest(snapshot,{...snapshot,splits:[...snapshot.splits].reverse()})).toBe(true);
   expect(sameExpenseRequest(snapshot,{...snapshot, amountPaise: 13000})).toBe(false);
   expect(sameExpenseRequest(snapshot,{...snapshot,splits:[{userId:"c",sharePaise:12000,percentageBps:null}]})).toBe(false);
   expect(sameExpenseRequest(snapshot,{...snapshot,note:"changed"})).toBe(false);
 });
 it("guards linked side effects and cross-account replay", () => {
   const action = readFileSync("src/features/expenses/actions.ts", "utf8").split("export async function updateExpenseAction")[0];
   expect(action.indexOf("expectedCreatorUserId !== session.user.id")).toBeLessThan(action.indexOf("tx.insert(schema.expenses)"));
   expect(action.indexOf("onConflictDoNothing({ target: schema.expenses.id })")).toBeLessThan(action.indexOf("tx.insert(schema.expenseSplits)"));
   expect(action.indexOf("return { expenseId };", action.indexOf("if (insertedExpense.length === 0)"))).toBeLessThan(action.indexOf("tx.insert(schema.expenseSplits)"));
 });
 it("accepts old clients but rejects malformed request keys", () => {
   const data = { roomId:"r", title:"Groceries", category:"GROCERIES", amountRupees:"120", paidByUserId:"a", splitType:"EQUAL", incurredDate:"2026-12-30", participantIds:["a","b"] };
   expect(expenseInputSchema.safeParse(data).success).toBe(true);
   expect(expenseInputSchema.safeParse({...data,requestKey:"test-expense-request-123456"}).success).toBe(true);
   expect(expenseInputSchema.safeParse({...data,requestKey:"x"}).success).toBe(false);
 });
});
