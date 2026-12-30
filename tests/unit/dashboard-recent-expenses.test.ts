import { describe, expect, it } from "vitest";
import { dateToYmdIST, getBillingMonthBoundsIST } from "@/lib/bills/dates";
import { readFileSync } from "node:fs";

describe("bounded dashboard expenses and exact monthly totals", () => {
  it.each([
    ["2026-12", "2026-11-30T18:30:00.000Z", "2026-12-31T18:30:00.000Z"],
    ["2024-02", "2024-01-31T18:30:00.000Z", "2024-02-29T18:30:00.000Z"],
    ["2027-01", "2026-12-31T18:30:00.000Z", "2027-01-31T18:30:00.000Z"],
  ])("matches existing IST filtering at boundaries for %s", (month, startIso, endIso) => {
    const { start, end } = getBillingMonthBoundsIST(month);
    expect(start.toISOString()).toBe(startIso);
    expect(end.toISOString()).toBe(endIso);
    const boundaries = [start.getTime()-1, start.getTime(), end.getTime()-1, end.getTime()];
    for (const time of boundaries) {
      expect(time >= start.getTime() && time < end.getTime()).toBe(dateToYmdIST(new Date(time)).startsWith(month));
    }
  });

  it("matches full historical filtering while recent rows stay limited", () => {
    const month = "2026-12";
    const { start, end } = getBillingMonthBoundsIST(month);
    // Simulate many months and more rows than the dashboard displays.
    const entries = Array.from({ length: 1000 }, (_, i) => ({
      date: new Date(start.getTime() - 40*86400000 + i*7200000),
      amount: i*13 + 1,
      deleted: i%13===0,
      room: i%11===0?"other":"current",
    }));
    const visible = entries.filter(e => !e.deleted && e.room === "current");
    const original = visible.filter(e => dateToYmdIST(e.date).startsWith(month));
    const bounded = visible.filter(e => e.date >= start && e.date < end);
    expect(bounded).toEqual(original);
    expect(bounded.reduce((sum,e)=>sum+e.amount,0)).toBe(original.reduce((sum,e)=>sum+e.amount,0));
    expect(bounded.length).toBeGreaterThan(5);
  });

  it("does not paginate or truncate the existing full expense API", () => {
    const dal = readFileSync("src/lib/dal/expenses.ts", "utf8");
    const dashboard = readFileSync("src/app/(app)/dashboard/page.tsx", "utf8");
    const api = readFileSync("src/app/api/v1/rooms/[roomId]/expenses/route.ts", "utf8");
    expect(dashboard).toContain("getRoomExpensesDTO(activeRoom.id, 5)");
    expect(dashboard).toContain("getRoomMonthlyExpenseSummary(activeRoom.id, currentMonth)");
    expect(dashboard).toContain("monthlyExpenses.totalPaise");
    expect(dashboard).toContain("monthlyExpenses.count");
    expect(api).toContain("getRoomExpensesDTO(member.membership.roomId)");
    expect(api).toContain('view === "recent"');
    expect(api).toContain("getRoomExpensesDTO(member.membership.roomId, 4)");
    expect(dal).toContain("recentLimit === undefined");
    expect(dal).toContain("isNull(schema.expenses.deletedAt)");
    expect(dal).toContain("gte(schema.expenses.incurredAt, start)");
    expect(dal).toContain("lt(schema.expenses.incurredAt, end)");
  });
});
