import { describe,it,expect } from "vitest";
import { readFileSync } from "node:fs";
import {validateDepositEntry} from "@/lib/rooms/deposit-balance";
import {householdToolInput} from "@/lib/rooms/household-tools-contract";
describe("household tools safety",()=>{
  it("rejects overdraws, negative and excessive deposits",()=>{
    expect(validateDepositEntry(50000,"REFUND",50000)).toBeNull();
    expect(validateDepositEntry(50000,"REFUND",50001)).toMatch(/exceeds/);
    expect(validateDepositEntry(50000,"DEDUCTION",1000)).toBeNull();
    expect(validateDepositEntry(50000,"DEPOSIT",0)).toMatch(/positive/);
    expect(validateDepositEntry(100000000,"DEPOSIT",1)).toMatch(/limit/);
  });
  it("requires a stable request key and validates bounded fields",()=>{
    expect(householdToolInput.safeParse({action:"meter",requestKey:"a".repeat(36),date:"2026-12-30",previous:"0",current:"30",rate:"8",fixed:""}).success).toBe(true);
    expect(householdToolInput.safeParse({action:"grocery-add",requestKey:"short",title:"Milk",quantity:"2 L"}).success).toBe(false);
    expect(householdToolInput.safeParse({action:"grocery-status",id:"a",status:"CONVERTED"}).success).toBe(false);
  });
  it("migration adds only household tables, constraints and indexes",()=>{
    const sql=readFileSync("drizzle/0011_household_tools.sql","utf8");
    expect(sql).not.toMatch(/(^|\n)\s*(DROP|TRUNCATE|DELETE FROM|UPDATE)\b/i);
    expect(sql.match(/CREATE TABLE /g)).toHaveLength(4);
  });
  it("requires auth, actor match, role recheck and serializes ledger operations",()=>{
    const route=readFileSync("src/app/api/v1/rooms/[roomId]/household-tools/route.ts","utf8");
    expect(route).toContain("requireApiRoomMembership(");
    expect(route).toContain("parsed.body.expectedActorUserId!==auth.session.user.id");
    const dal=readFileSync("src/lib/dal/household-tools.ts","utf8");
    expect(dal).toContain("pg_advisory_xact_lock");
    expect(dal).toContain('member.role!=="OWNER"&&member.role!=="ADMIN"');
    expect(dal).toContain("validateDepositEntry(balance.paise");
  });
  it("converts a purchased grocery only inside the expense transaction",()=>{
    const src=readFileSync("src/features/expenses/actions.ts","utf8").split("export async function updateExpenseAction")[0];
    expect(src).toContain('eq(schema.groceryItems.roomId,data.roomId)');
    expect(src).toContain('item.status !== "PURCHASED"');
    expect(src.indexOf('tx.update(schema.groceryItems)')).toBeGreaterThan(src.indexOf('tx.insert(schema.expenseSplits)'));
    expect(src).toContain('item.convertedExpenseId === expenseId');
  });
});
