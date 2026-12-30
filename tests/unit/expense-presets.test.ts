import { describe, expect, it } from "vitest";
import { parseExpensePreset, presetKey, QUICK_EXPENSES } from "@/lib/expenses/presets";
describe("quick expense presets", () => {
  it("reads only valid category and split methods, never money or account details", () => {
    expect(parseExpensePreset({category: "WIFI", splitType: "PERCENTAGE", amount: 200})).toEqual({category: "WIFI", splitType: "PERCENTAGE"});
    expect(parseExpensePreset({category: "bad", splitType: "EQUAL"})).toBeNull();
    expect(parseExpensePreset({category: "GROCERIES", splitType: "bad"})).toBeNull();
    expect(parseExpensePreset(null)).toBeNull();
  });
  it("isolates users and rooms and offers common quick categories", () => {
    expect(presetKey("u1","r1")).not.toBe(presetKey("u2","r1"));
    expect(presetKey("u1","r1")).not.toBe(presetKey("u1","r2"));
    expect(presetKey(null,"r1")).toBeNull();
    expect(presetKey("a:b","c")).not.toBe(presetKey("a","b:c"));
    expect(QUICK_EXPENSES.map(x=>x.category)).toContain("ELECTRICITY");
  });
});
