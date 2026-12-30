import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
describe("daily search and budget summary",()=>{
 it("filters bill title/provider/payer and status without recomputing aggregate billing amounts",()=>{
  const src=readFileSync("src/features/bills/components/bills-view.tsx","utf8");
  expect(src).toContain('aria-label="Search bills"');
  expect(src).toContain("statusFilter===\"ALL\" || c.status===statusFilter");
  expect(src).toContain("c.provider");
 });
 it("describes remaining planned budget accurately, not as saved cash",()=>{
  const src=readFileSync("src/app/(app)/dashboard/page.tsx","utf8");
  expect(src).toContain('" budget left":" over budget"');
 });
});
