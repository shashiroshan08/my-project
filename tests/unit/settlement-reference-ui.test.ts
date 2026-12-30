import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
describe("settlement transparency",()=>{
 it("makes references user-submitted rather than bank-verified, and supports history filtering",()=>{
   const s=readFileSync("src/features/expenses/components/balances-view.tsx","utf8");
   expect(s).toContain("Reference is supplied by the payer, not verified by a bank.");
   expect(s).toContain("filteredSettlements.map");
   expect(s).toContain("Search payments");
   expect(s).toContain("Filter settlement status");
 });
});
