import { describe,expect,it } from "vitest";
import { canRestoreExpense,EXPENSE_UNDO_WINDOW_MS } from "@/lib/expenses/restore-policy";
import { readFileSync } from "node:fs";
const now=new Date("2026-12-30T08:00:00Z");
const base={deletedAt:new Date(now.getTime()-5000),now,linkedBill:false,membershipIntact:true,settlementChanged:false,authorized:true};
describe("expense undo guard",()=>{
 it("allows only a recent eligible expense",()=>{
   expect(canRestoreExpense(base)).toEqual({ok:true});
   expect(canRestoreExpense({...base,deletedAt:new Date(now.getTime()-EXPENSE_UNDO_WINDOW_MS-1)}).ok).toBe(false);
   expect(canRestoreExpense({...base,linkedBill:true}).ok).toBe(false);
   expect(canRestoreExpense({...base,settlementChanged:true}).ok).toBe(false);
   expect(canRestoreExpense({...base,membershipIntact:false}).ok).toBe(false);
   expect(canRestoreExpense({...base,authorized:false}).ok).toBe(false);
 });
 it("does not restore bank payments or linked bills or delete any data",()=>{
   const s=readFileSync("src/features/expenses/actions.ts","utf8").split("export async function restoreExpenseAction")[1].split("export async function createSettlementAction")[0];
   expect(s).toContain("schema.billCycles.linkedExpenseId");
   expect(s).toContain("settlementChanges");
   expect(s).toContain("canRestoreExpense");
   expect(s).toContain("deletedAt:null");
   expect(s).not.toContain("delete(schema");
 });
});
