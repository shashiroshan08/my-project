import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
describe("daily dashboard shortcuts", () => {
  it("uses explicit navigation rather than silently mutating bills or tasks", () => {
    const src = readFileSync("src/app/(app)/dashboard/page.tsx","utf8");
    expect(src).toContain('/expenses?add=1');
    expect(src).toContain('/chores?tab=MINE');
    expect(src).toContain('href: openBillsHref');
    const expenses = readFileSync("src/app/(app)/expenses/page.tsx","utf8");
    expect(expenses).toContain('initialAddOpen={params.add === "1"}');
  });
});
