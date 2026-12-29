import { describe, expect, it } from "vitest";
import {
  computeEqualSplits,
  computeExactSplits,
  computePercentageSplits,
  simplifyDebtsPaise,
} from "@/lib/expenses/calc";

describe("expense calculations (integer paise)", () => {
  it("splits equal expenses with exact remainder allocation", () => {
    const splits = computeEqualSplits(1000, ["u1", "u2", "u3"]);
    expect(splits.reduce((s, x) => s + x.sharePaise, 0)).toBe(1000);
    expect(splits.map((s) => s.sharePaise)).toEqual([334, 333, 333]);
  });

  it("validates exact splits must sum to total paise", () => {
    expect(() =>
      computeExactSplits(1000, [
        { userId: "u1", sharePaise: 600 },
        { userId: "u2", sharePaise: 300 },
      ])
    ).toThrow();

    const valid = computeExactSplits(1000, [
      { userId: "u1", sharePaise: 600 },
      { userId: "u2", sharePaise: 400 },
    ]);
    expect(valid.reduce((s, x) => s + x.sharePaise, 0)).toBe(1000);
  });

  it("computes percentage splits in basis points summing to 10000", () => {
    const splits = computePercentageSplits(10001, [
      { userId: "u1", percentageBps: 5000 },
      { userId: "u2", percentageBps: 3000 },
      { userId: "u3", percentageBps: 2000 },
    ]);
    expect(splits.reduce((s, x) => s + x.sharePaise, 0)).toBe(10001);
  });

  it("simplifies net balances into minimal settlement transfers", () => {
    const transfers = simplifyDebtsPaise({
      u1: 15000,
      u2: -10000,
      u3: -5000,
    });
    expect(transfers).toHaveLength(2);
    expect(transfers.reduce((s, t) => s + t.amountPaise, 0)).toBe(15000);
  });
});
