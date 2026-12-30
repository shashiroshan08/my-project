import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  buildBillPaidDedupeKey,
  buildChoreReassignedDedupeKey,
  buildExpenseDedupeKey,
  buildNotificationFallbackTarget,
  buildRoomDedupeKey,
  buildSettlementDedupeKey,
  parseNotificationDedupeKey,
} from "@/lib/notifications/targets";
import {
  buildAssistantSuggestedLinks,
  buildDeterministicReply,
  type IntentContextSummary,
} from "@/lib/ai/intent";
import { dateToYmdIST } from "@/lib/bills/dates";
import {
  stripUserFromBillSplitConfig,
  stripUserFromRotationOrder,
} from "@/lib/profile/deletion-helpers";
import type { ExpenseDetailDTO } from "@/lib/dal/expenses";
import type { RoomBillsDTO } from "@/lib/dal/bills";

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({
    refresh: vi.fn(),
    push: vi.fn(),
    replace: vi.fn(),
  }),
}));
vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
}));
vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    prefetch: _prefetch,
    ...props
  }: {
    href: string;
    children?: React.ReactNode;
    prefetch?: boolean;
    [key: string]: unknown;
  }) => {
    void _prefetch;
    return React.createElement("a", { href, ...props }, children);
  },
  useLinkStatus: () => ({ pending: false }),
}));

const mockGetVerifiedSession = vi.fn();
const mockRequireRoomMember = vi.fn();
const mockIsAuthConfigured = vi.fn();
const mockGetDb = vi.fn();

vi.mock("@/lib/dal/auth", () => ({
  getVerifiedSessionForAction: (...args: unknown[]) => mockGetVerifiedSession(...args),
}));
vi.mock("@/lib/dal/rooms", () => ({
  requireRoomMember: (...args: unknown[]) => mockRequireRoomMember(...args),
}));
vi.mock("@/lib/env", () => ({
  isAuthConfigured: (...args: unknown[]) => mockIsAuthConfigured(...args),
}));
vi.mock("@/lib/db", async () => {
  const schema = await import("@/lib/db/schema");
  return {
    getDb: (...args: unknown[]) => mockGetDb(...args),
    schema,
  };
});

import { ExpenseDetailView } from "@/features/expenses/components/expense-detail-view";
import { BillsView } from "@/features/bills/components/bills-view";
import { completeChoreOccurrenceAction } from "@/features/chores/actions";
import { schema } from "@/lib/db";

const BASE_ASSISTANT_CONTEXT: IntentContextSummary = {
  roomName: "Koramangala 2BHK",
  memberCount: 3,
  monthlyBudgetPaise: 6000000,
  spentThisMonthPaise: 4200000,
  previousMonthPaise: 4000000,
  rentTotalPaise: 3000000,
  utilitiesTotalPaise: 600000,
  topCategoryLabel: "Rent",
  topCategoryPaise: 3000000,
  userBalancePaise: -150000,
  suggestedTransfersCount: 1,
  pendingSettlementsCount: 1,
  pendingBillsCount: 2,
  dueTodayBillsCount: 1,
  overdueBillsCount: 1,
  oldestOverdueBillMonth: "2026-11",
  openChoresCount: 3,
  overdueChoresCount: 1,
};

describe("notification target encoding and parsing", () => {
  it("round-trips exact entity references for bills, chores, expenses, settlements, and rooms", () => {
    expect(
      parseNotificationDedupeKey(buildBillPaidDedupeKey("cyc-1", "exp-1", "u-1"))
    ).toEqual({
      kind: "BILL_CYCLE",
      id: "cyc-1",
      linkedExpenseId: "exp-1",
    });

    expect(parseNotificationDedupeKey("bill-overdue:cyc-2:u-1")).toEqual({
      kind: "BILL_CYCLE",
      id: "cyc-2",
    });

    expect(
      parseNotificationDedupeKey(buildChoreReassignedDedupeKey("occ-1", "u-2", 12345))
    ).toEqual({
      kind: "CHORE_OCCURRENCE",
      id: "occ-1",
    });

    expect(
      parseNotificationDedupeKey(buildExpenseDedupeKey("created", "exp-9", "u-1"))
    ).toEqual({
      kind: "EXPENSE",
      id: "exp-9",
      deletedEvent: false,
    });

    expect(
      parseNotificationDedupeKey(buildExpenseDedupeKey("deleted", "exp-9", "u-1"))
    ).toEqual({
      kind: "EXPENSE",
      id: "exp-9",
      deletedEvent: true,
    });

    expect(
      parseNotificationDedupeKey(buildSettlementDedupeKey("marked", "st-7", "u-2"))
    ).toEqual({
      kind: "SETTLEMENT",
      id: "st-7",
    });

    expect(
      parseNotificationDedupeKey(buildRoomDedupeKey("removed", "room-3", "u-2", 999))
    ).toEqual({
      kind: "ROOM",
      id: "room-3",
      removedEvent: true,
    });

    expect(parseNotificationDedupeKey("onboarding-welcome:u-1")).toBeNull();
    expect(buildNotificationFallbackTarget("BILL")).toEqual({
      href: "/bills",
      label: "Open Bills",
    });
    expect(buildNotificationFallbackTarget("SYSTEM")).toEqual({
      href: "/settings",
      label: "Open Settings",
    });
  });
});

describe("assistant contextual navigation", () => {
  it("links replies deterministically to the relevant module and overdue bill month", () => {
    const billsReply = buildDeterministicReply(
      "Which bills are overdue?",
      BASE_ASSISTANT_CONTEXT,
      []
    );
    expect(billsReply.intent).toBe("BILLS");
    expect(billsReply.suggestedLinks[0]).toEqual({
      label: "Open Rent & Utilities",
      href: "/bills?month=2026-11",
    });

    const balanceReply = buildDeterministicReply(
      "What is my current balance?",
      BASE_ASSISTANT_CONTEXT,
      []
    );
    expect(balanceReply.suggestedLinks.some((l) => l.href === "/expenses/balances")).toBe(true);

    const choreReply = buildDeterministicReply(
      "Any overdue chores?",
      BASE_ASSISTANT_CONTEXT,
      []
    );
    expect(choreReply.suggestedLinks).toEqual([
      { label: "Open Household Tasks", href: "/chores" },
    ]);

    expect(buildAssistantSuggestedLinks("THANKS")).toEqual([]);
    expect(buildAssistantSuggestedLinks("UNSUPPORTED")).toEqual([]);
  });
});

describe("dashboard IST month consistency and member departure helpers", () => {
  it("aligns UTC timestamps near midnight IST with the IST billing month", () => {
    // 2026-11-30 19:00 UTC === 2026-12-01 00:30 IST
    const utcIso = "2026-11-30T19:00:00.000Z";
    expect(utcIso.startsWith("2026-12")).toBe(false);
    expect(dateToYmdIST(new Date(utcIso)).startsWith("2026-12")).toBe(true);
  });

  it("strips departed members cleanly from future rotations and bill splits", () => {
    expect(stripUserFromRotationOrder(["u1", "u2", "u3"], 2, "u2")).toEqual({
      rotationOrder: ["u1", "u3"],
      nextRotationIndex: 0,
    });
    expect(
      stripUserFromBillSplitConfig(
        { participantIds: ["u1", "u2"], exactShares: [{ userId: "u2", sharePaise: 500 }] },
        "u2"
      )
    ).toEqual({
      participantIds: ["u1"],
      exactShares: [],
    });
  });
});

describe("cross-module UI navigation rendering", () => {
  it("ExpenseDetailView links back to its source bill and to Settlements with balance context", () => {
    const expense: ExpenseDetailDTO = {
      id: "exp-1",
      roomId: "room-1",
      roomName: "Indiranagar 3BHK",
      title: "Monthly Rent (2026-12)",
      category: "RENT",
      amountPaise: 3000000,
      splitType: "EQUAL",
      paidByUserId: "u2",
      paidByName: "Meera",
      createdByUserId: "u2",
      createdByName: "Meera",
      incurredAt: "2026-12-05T06:30:00.000Z",
      note: "Logged from Rent & Utilities",
      canModify: true,
      updatedAt: "2026-12-05T06:30:00.000Z",
      members: [],
      splits: [
        {
          userId: "u1",
          name: "Aarav",
          sharePaise: 1500000,
          percentageBps: null,
          isPayer: false,
          isCurrentUser: true,
        },
        {
          userId: "u2",
          name: "Meera",
          sharePaise: 1500000,
          percentageBps: null,
          isPayer: true,
          isCurrentUser: false,
        },
      ],
      linkedBill: {
        cycleId: "cyc-dec",
        recurringBillId: "bill-rent",
        title: "Monthly Rent",
        billingMonth: "2026-12",
        dueDate: "2026-12-05",
        isArchived: false,
      },
      balanceContext: {
        myRoomBalancePaise: -1500000,
        myExpenseImpactPaise: -1500000,
        payerRoomBalancePaise: 1500000,
        suggestedTransfersCount: 1,
        pendingSettlementsCount: 0,
        directSuggestion: {
          fromName: "Aarav",
          toName: "Meera",
          amountPaise: 1500000,
          workflowStatus: "PENDING",
          canMarkAsPaid: true,
          canConfirmReceived: false,
        },
      },
    };

    const html = renderToStaticMarkup(React.createElement(ExpenseDetailView, { expense }));
    expect(html).toContain("/bills?month=2026-12&amp;cycle=cyc-dec");
    expect(html).toContain("View Bill");
    expect(html).toContain("/expenses/balances");
    expect(html).toContain("Open Settlements");
    expect(html).toContain("Outstanding Balance Context");
  });

  it("BillsView handles a deleted linked expense gracefully without a broken link", () => {
    const bills: RoomBillsDTO = {
      roomId: "room-1",
      roomName: "Indiranagar 3BHK",
      billingMonth: "2026-12",
      roomBillingStartDate: "2026-12-01",
      isBeforeRoomBillingStart: false,
      canManageTemplates: true,
      members: [],
      archivedTemplates: [],
      totalAmountPaise: 100000,
      paidAmountPaise: 100000,
      overdueCount: 0,
      dueTodayCount: 0,
      dueSoonCount: 0,
      upcomingCount: 0,
      paidCount: 1,
      cycles: [
        {
          cycleId: "cyc-1",
          recurringBillId: "tpl-1",
          title: "Wi-Fi",
          provider: "ACT Fibernet",
          category: "WIFI",
          billingMonth: "2026-12",
          dueDay: 5,
          dueDate: "2026-12-05",
          effectiveStartDate: "2026-12-01",
          amountPaise: 100000,
          defaultAmountPaise: 100000,
          status: "PAID",
          splitType: "EQUAL",
          splitConfig: {},
          autoRemind: true,
          isArchived: false,
          paidByUserId: "u1",
          paidByName: "Aarav",
          paidAt: "2026-12-05T06:30:00.000Z",
          linkedExpenseId: "exp-deleted",
          linkedExpenseDeleted: true,
          memberShares: [],
          usesFrozenSplits: true,
          splitFallbackNotice: null,
        },
      ],
    };

    const html = renderToStaticMarkup(
      React.createElement(BillsView, {
        bills,
        authConfigured: true,
        highlightCycleId: "cyc-1",
      })
    );
    expect(html).toContain("Linked expense was deleted");
    expect(html).not.toContain("/expenses/exp-deleted");
    expect(html).toContain('id="bill-cyc-1"');
  });
});

describe("chores to expenses optional atomic logging", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockIsAuthConfigured.mockReturnValue(true);
    mockGetVerifiedSession.mockResolvedValue({ user: { id: "u1", name: "Aarav" } });
    mockRequireRoomMember.mockResolvedValue({
      roomId: "room-1",
      roomName: "Indiranagar 3BHK",
      role: "MEMBER",
    });
  });

  function setupChoreDb() {
    const state = {
      occurrence: {
        id: "occ-1",
        choreId: "chore-1",
        roomId: "room-1",
        assignedToUserId: "u1",
        dueDate: new Date("2026-12-29T06:30:00.000Z"),
        status: "PENDING" as "PENDING" | "COMPLETED",
      },
      chore: {
        id: "chore-1",
        roomId: "room-1",
        title: "Kitchen Supplies",
        frequency: "WEEKLY" as const,
        rotationEnabled: true,
        rotationMode: "ROUND_ROBIN" as const,
        rotationOrderJson: ["u1", "u2"],
        nextRotationIndex: 1,
        isActive: true,
      },
      expenses: [] as Record<string, unknown>[],
      splits: [] as Record<string, unknown>[],
      nextOccurrences: [] as Record<string, unknown>[],
    };

    mockGetDb.mockReturnValue({
      transaction: async (fn: (tx: unknown) => Promise<unknown>) => {
        const tx = {
          select: () => ({
            from: (table: unknown) => {
              const query = {
                where: () => {
                  const rows =
                    table === schema.choreOccurrences
                      ? [state.occurrence]
                      : table === schema.chores
                        ? [state.chore]
                        : table === schema.roomMembers
                          ? [{ userId: "u1" }, { userId: "u2" }]
                          : [];
                  return Object.assign(Promise.resolve(rows), {
                    limit: (n: number) => Object.assign(Promise.resolve(rows.slice(0, n)), { for: async () => rows.slice(0, n) }),
                    for: async () => rows,
                    orderBy: async () => rows,
                    groupBy: async () => [{ userId: "u1", total: 1 }],
                  });
                },
              };
              return query;
            },
          }),
          update: (table: unknown) => ({
            set: (patch: Record<string, unknown>) => ({
              where: () => {
                if (table === schema.choreOccurrences) {
                  const canClaim = state.occurrence.status === "PENDING";
                  if (canClaim) {
                    Object.assign(state.occurrence, patch);
                  }
                  return {
                    returning: async () => (canClaim ? [{ id: state.occurrence.id }] : []),
                  };
                }
                return Promise.resolve([]);
              },
            }),
          }),
          insert: (table: unknown) => ({
            values: (vals: Record<string, unknown> | Record<string, unknown>[]) => {
              if (table === schema.expenses && !Array.isArray(vals)) {
                state.expenses.push(vals);
              } else if (table === schema.expenseSplits && Array.isArray(vals)) {
                state.splits.push(...vals);
              } else if (table === schema.choreOccurrences && !Array.isArray(vals)) {
                state.nextOccurrences.push(vals);
              }
              return Object.assign(Promise.resolve(), {
                onConflictDoNothing: async () => undefined,
              });
            },
          }),
        };
        return fn(tx);
      },
    });

    return state;
  }

  it("does not create an expense when completing a chore without optionalExpense", async () => {
    const state = setupChoreDb();
    const res = await completeChoreOccurrenceAction("room-1", "occ-1");
    expect(res.ok).toBe(true);
    expect(res.data?.expenseId).toBeUndefined();
    expect(state.expenses).toHaveLength(0);
    expect(state.nextOccurrences).toHaveLength(1);
  });

  it("atomically logs one equal-split expense and prevents duplicate creation on retry", async () => {
    const state = setupChoreDb();
    const [first, second] = await Promise.all([
      completeChoreOccurrenceAction("room-1", "occ-1", "Bought dish soap", {
        amountRupees: "300.01",
        category: "GROCERIES",
        title: "Dish soap & sponges",
      }),
      completeChoreOccurrenceAction("room-1", "occ-1", "Bought dish soap", {
        amountRupees: "300.01",
        category: "GROCERIES",
        title: "Dish soap & sponges",
      }),
    ]);

    expect([first.ok, second.ok].filter(Boolean)).toHaveLength(1);
    expect(state.expenses).toHaveLength(1);
    expect(state.expenses[0].amountPaise).toBe(30001);
    expect(state.splits).toHaveLength(2);
    const totalSplitPaise = state.splits.reduce(
      (sum, s) => sum + Number(s.sharePaise),
      0
    );
    expect(totalSplitPaise).toBe(30001);
  });
});
