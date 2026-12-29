import { describe, expect, it } from "vitest";
import { buildDeterministicReply, classifyAssistantIntent } from "@/lib/ai/intent";

const SAMPLE_CONTEXT = {
  roomName: "Indiranagar 3BHK",
  memberCount: 3,
  monthlyBudgetPaise: 5000000,
  spentThisMonthPaise: 4120000,
  previousMonthPaise: 3800000,
  rentTotalPaise: 3000000,
  utilitiesTotalPaise: 620000,
  topCategoryLabel: "Rent",
  topCategoryPaise: 3000000,
  userBalancePaise: 150000,
  suggestedTransfersCount: 1,
  pendingSettlementsCount: 1,
  pendingBillsCount: 2,
  dueTodayBillsCount: 1,
  overdueBillsCount: 1,
  openChoresCount: 3,
  overdueChoresCount: 0,
  categorySpends: [],
};

describe("Smart Assistant intent classification", () => {
  it("treats greetings naturally without returning spending summaries", () => {
    for (const prompt of ["hi", "hello!", "hiii", "hey there", "good morning"]) {
      expect(classifyAssistantIntent(prompt)).toBe("GREETING");
      const { message } = buildDeterministicReply(prompt, SAMPLE_CONTEXT, []);
      expect(message).not.toContain("₹41,200");
    }
  });

  it("answers financial queries accurately from context", () => {
    expect(classifyAssistantIntent("How much did we spend this month?")).toBe(
      "BUDGET_SUMMARY"
    );
    expect(classifyAssistantIntent("What is my balance?")).toBe("BALANCE");
    expect(classifyAssistantIntent("Any overdue bills?")).toBe("BILLS");
    expect(classifyAssistantIntent("What chores are pending?")).toBe("CHORES");
  });

  it("clarifies unsupported queries instead of dumping an unrelated summary", () => {
    expect(classifyAssistantIntent("What is the capital of France?")).toBe("UNSUPPORTED");
    const { message } = buildDeterministicReply(
      "Write a poem about clouds",
      SAMPLE_CONTEXT,
      []
    );
    expect(message).not.toContain("₹41,200");
  });
});
