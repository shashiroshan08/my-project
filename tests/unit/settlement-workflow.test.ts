import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  findPendingSettlementForPair,
  resolveSettlementHistoryPermissions,
  resolveSuggestedTransferWorkflow,
  validateNewSettlementSubmission,
  type SettlementRecordForWorkflow,
} from "@/lib/expenses/settlement-workflow";
import type { RoomBalancesDTO } from "@/lib/dal/expenses";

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
    ...props
  }: {
    href: string;
    children?: React.ReactNode;
    [key: string]: unknown;
  }) => React.createElement("a", { href, ...props }, children),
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

import { BalancesView } from "@/features/expenses/components/balances-view";
import {
  confirmSettlementAction,
  createSettlementAction,
  rejectSettlementAction,
} from "@/features/expenses/actions";
import { schema } from "@/lib/db";

const PAYER = "user-payer";
const PAYEE = "user-payee";
const OTHER = "user-other";
const ROOM = "room-1";

function makeBaseBalances(
  currentUserId: string,
  overrides: Partial<RoomBalancesDTO> = {}
): RoomBalancesDTO {
  return {
    roomId: ROOM,
    roomName: "Indiranagar 3BHK",
    currentUserId,
    members: [
      {
        userId: PAYER,
        name: "Aarav Sharma",
        firstName: "Aarav",
        email: "aarav@example.in",
        upiId: "aarav@okaxis",
        role: "MEMBER",
        isCurrentUser: currentUserId === PAYER,
        balancePaise: -50000,
      },
      {
        userId: PAYEE,
        name: "Meera Nair",
        firstName: "Meera",
        email: "meera@example.in",
        upiId: "meera@okicici",
        role: "OWNER",
        isCurrentUser: currentUserId === PAYEE,
        balancePaise: 50000,
      },
      {
        userId: OTHER,
        name: "Kabir Verma",
        firstName: "Kabir",
        email: "kabir@example.in",
        upiId: "kabir@okhdfcbank",
        role: "ADMIN",
        isCurrentUser: currentUserId === OTHER,
        balancePaise: 0,
      },
    ],
    suggestions: [],
    settlements: [],
    totalExpensesPaise: 100000,
    expenseCount: 1,
    ...overrides,
  };
}

describe("settlement workflow state machine", () => {
  it("PENDING: payer sees Mark as Paid, payee and other members do not see confirm or pay actions", () => {
    const payerState = resolveSuggestedTransferWorkflow({
      currentUserId: PAYER,
      fromUserId: PAYER,
      toUserId: PAYEE,
      pendingSettlement: null,
    });
    expect(payerState).toEqual({
      workflowStatus: "PENDING",
      pendingSettlementId: null,
      pendingAmountPaise: null,
      canMarkAsPaid: true,
      canConfirmReceived: false,
      canRejectOrCancel: false,
    });

    const payeeState = resolveSuggestedTransferWorkflow({
      currentUserId: PAYEE,
      fromUserId: PAYER,
      toUserId: PAYEE,
      pendingSettlement: null,
    });
    expect(payeeState.workflowStatus).toBe("PENDING");
    expect(payeeState.canMarkAsPaid).toBe(false);
    expect(payeeState.canConfirmReceived).toBe(false);

    const otherState = resolveSuggestedTransferWorkflow({
      currentUserId: OTHER,
      fromUserId: PAYER,
      toUserId: PAYEE,
      pendingSettlement: null,
    });
    expect(otherState.canMarkAsPaid).toBe(false);
    expect(otherState.canConfirmReceived).toBe(false);
  });

  it("AWAITING_CONFIRMATION: hides Mark as Paid for everyone and allows only payee to confirm", () => {
    const pending: SettlementRecordForWorkflow = {
      id: "st-1",
      fromUserId: PAYER,
      toUserId: PAYEE,
      amountPaise: 50000,
      status: "PENDING_CONFIRMATION",
      createdAt: "2026-12-29T04:00:00.000Z",
    };

    const payerState = resolveSuggestedTransferWorkflow({
      currentUserId: PAYER,
      fromUserId: PAYER,
      toUserId: PAYEE,
      pendingSettlement: pending,
    });
    expect(payerState.workflowStatus).toBe("AWAITING_CONFIRMATION");
    expect(payerState.canMarkAsPaid).toBe(false);
    expect(payerState.canConfirmReceived).toBe(false);
    expect(payerState.canRejectOrCancel).toBe(true);

    const payeeState = resolveSuggestedTransferWorkflow({
      currentUserId: PAYEE,
      fromUserId: PAYER,
      toUserId: PAYEE,
      pendingSettlement: pending,
    });
    expect(payeeState.workflowStatus).toBe("AWAITING_CONFIRMATION");
    expect(payeeState.canMarkAsPaid).toBe(false);
    expect(payeeState.canConfirmReceived).toBe(true);
    expect(payeeState.canRejectOrCancel).toBe(true);

    const otherState = resolveSuggestedTransferWorkflow({
      currentUserId: OTHER,
      fromUserId: PAYER,
      toUserId: PAYEE,
      pendingSettlement: pending,
    });
    expect(otherState.workflowStatus).toBe("AWAITING_CONFIRMATION");
    expect(otherState.canMarkAsPaid).toBe(false);
    expect(otherState.canConfirmReceived).toBe(false);
    expect(otherState.canRejectOrCancel).toBe(false);
  });

  it("CONFIRMED: hides both action buttons for payer, payee, and other members", () => {
    for (const userId of [PAYER, PAYEE, OTHER]) {
      const perms = resolveSettlementHistoryPermissions({
        currentUserId: userId,
        fromUserId: PAYER,
        toUserId: PAYEE,
        status: "CONFIRMED",
      });
      expect(perms).toEqual({
        workflowStatus: "CONFIRMED",
        canMarkAsPaid: false,
        canConfirm: false,
        canRejectOrCancel: false,
      });
    }
  });

  it("REJECTED: hides all actions in history and allows retrying the transfer as PENDING", () => {
    const rejected: SettlementRecordForWorkflow = {
      id: "st-rej",
      fromUserId: PAYER,
      toUserId: PAYEE,
      amountPaise: 50000,
      status: "REJECTED",
      createdAt: "2026-12-29T04:00:00.000Z",
    };

    expect(findPendingSettlementForPair([rejected], PAYER, PAYEE)).toBeNull();
    expect(
      resolveSettlementHistoryPermissions({
        currentUserId: PAYEE,
        fromUserId: PAYER,
        toUserId: PAYEE,
        status: "REJECTED",
      })
    ).toEqual({
      workflowStatus: "REJECTED",
      canMarkAsPaid: false,
      canConfirm: false,
      canRejectOrCancel: false,
    });

    const retryState = resolveSuggestedTransferWorkflow({
      currentUserId: PAYER,
      fromUserId: PAYER,
      toUserId: PAYEE,
      pendingSettlement: findPendingSettlementForPair([rejected], PAYER, PAYEE),
    });
    expect(retryState.workflowStatus).toBe("PENDING");
    expect(retryState.canMarkAsPaid).toBe(true);
  });

  it("prevents duplicate, already-settled, and overpaid submissions", () => {
    const pending: SettlementRecordForWorkflow = {
      id: "st-pending",
      fromUserId: PAYER,
      toUserId: PAYEE,
      amountPaise: 30000,
      status: "PENDING_CONFIRMATION",
    };

    // Duplicate payment to same pair while one awaits confirmation
    const dup = validateNewSettlementSubmission({
      fromUserId: PAYER,
      toUserId: PAYEE,
      amountPaise: 20000,
      balances: { [PAYER]: -50000, [PAYEE]: 50000 },
      settlements: [pending],
    });
    expect(dup.ok).toBe(false);
    if (!dup.ok) expect(dup.code).toBe("ALREADY_AWAITING_CONFIRMATION");

    // Paying a different creditor with remaining balance is allowed
    const otherCreditor = validateNewSettlementSubmission({
      fromUserId: PAYER,
      toUserId: OTHER,
      amountPaise: 20000,
      balances: { [PAYER]: -50000, [PAYEE]: 30000, [OTHER]: 20000 },
      settlements: [pending],
    });
    expect(otherCreditor.ok).toBe(true);

    // Already confirmed / zero balance
    const settled = validateNewSettlementSubmission({
      fromUserId: PAYER,
      toUserId: PAYEE,
      amountPaise: 50000,
      balances: { [PAYER]: 0, [PAYEE]: 0 },
      settlements: [],
    });
    expect(settled.ok).toBe(false);
    if (!settled.ok) expect(settled.code).toBe("NO_PAYER_BALANCE");

    // Exceeds remaining due balance
    const overpay = validateNewSettlementSubmission({
      fromUserId: PAYER,
      toUserId: PAYEE,
      amountPaise: 50001,
      balances: { [PAYER]: -50000, [PAYEE]: 50000 },
      settlements: [],
    });
    expect(overpay.ok).toBe(false);
    if (!overpay.ok) {
      expect(overpay.code).toBe("EXCEEDS_REMAINING_BALANCE");
      expect(overpay.maxSettleablePaise).toBe(50000);
    }

    // Valid new debt after prior confirmed settlement
    const freshDebt = validateNewSettlementSubmission({
      fromUserId: PAYER,
      toUserId: PAYEE,
      amountPaise: 30000,
      balances: { [PAYER]: -30000, [PAYEE]: 30000 },
      settlements: [
        {
          id: "st-old",
          fromUserId: PAYER,
          toUserId: PAYEE,
          amountPaise: 50000,
          status: "CONFIRMED",
        },
      ],
    });
    expect(freshDebt.ok).toBe(true);
  });
});

describe("BalancesView UI regression tests across all three states", () => {
  it("PENDING state: payer sees Mark as Paid; payee does not see Confirm Received", () => {
    const suggestionBase = {
      fromUserId: PAYER,
      toUserId: PAYEE,
      amountPaise: 50000,
      fromName: "Aarav Sharma",
      toName: "Meera Nair",
      toUpiId: "meera@okicici",
      workflowStatus: "PENDING" as const,
      pendingSettlementId: null,
      pendingAmountPaise: null,
      canRejectOrCancel: false,
    };

    const payerHtml = renderToStaticMarkup(
      React.createElement(BalancesView, {
        authConfigured: true,
        balances: makeBaseBalances(PAYER, {
          suggestions: [
            {
              ...suggestionBase,
              isCurrentUserPayer: true,
              canMarkAsPaid: true,
              canConfirmReceived: false,
            },
          ],
        }),
      })
    );
    expect(payerHtml).toContain("Mark as Paid");
    expect(payerHtml).toContain("Pay via UPI App");
    expect(payerHtml).not.toContain("Confirm Received");

    const payeeHtml = renderToStaticMarkup(
      React.createElement(BalancesView, {
        authConfigured: true,
        balances: makeBaseBalances(PAYEE, {
          suggestions: [
            {
              ...suggestionBase,
              isCurrentUserPayer: false,
              canMarkAsPaid: false,
              canConfirmReceived: false,
            },
          ],
        }),
      })
    );
    expect(payeeHtml).not.toContain("Confirm Received");
    expect(payeeHtml).not.toContain("Pay via UPI App");
    // Only description text mentions Mark as Paid; no Mark as Paid button exists
    expect(payeeHtml).not.toMatch(/<button[^>]*>[^<]*Mark as Paid/);
  });

  it("AWAITING_CONFIRMATION state: hides Mark as Paid for everyone; only payee sees Confirm Received", () => {
    const makeAwaitingBalances = (viewerId: string) =>
      makeBaseBalances(viewerId, {
        suggestions: [
          {
            fromUserId: PAYER,
            toUserId: PAYEE,
            amountPaise: 50000,
            fromName: "Aarav Sharma",
            toName: "Meera Nair",
            toUpiId: "meera@okicici",
            isCurrentUserPayer: viewerId === PAYER,
            workflowStatus: "AWAITING_CONFIRMATION",
            pendingSettlementId: "st-awaiting",
            pendingAmountPaise: 50000,
            canMarkAsPaid: false,
            canConfirmReceived: viewerId === PAYEE,
            canRejectOrCancel: viewerId === PAYEE || viewerId === PAYER,
          },
        ],
        settlements: [
          {
            id: "st-awaiting",
            fromUserId: PAYER,
            fromName: "Aarav Sharma",
            toUserId: PAYEE,
            toName: "Meera Nair",
            toUpiId: "meera@okicici",
            amountPaise: 50000,
            method: "UPI",
            status: "PENDING_CONFIRMATION",
            workflowStatus: "AWAITING_CONFIRMATION",
            referenceNote: "UTR123",
            decisionNote: "",
            confirmedAt: null,
            createdAt: "2026-12-29T04:00:00.000Z",
            canMarkAsPaid: false,
            canConfirm: viewerId === PAYEE,
            canRejectOrCancel: viewerId === PAYEE || viewerId === PAYER,
          },
        ],
      });

    const payerHtml = renderToStaticMarkup(
      React.createElement(BalancesView, {
        authConfigured: true,
        balances: makeAwaitingBalances(PAYER),
      })
    );
    expect(payerHtml).toContain("Awaiting Confirmation");
    expect(payerHtml).not.toMatch(/<button[^>]*>[^<]*Mark as Paid/);
    expect(payerHtml).not.toContain("Pay via UPI App");
    expect(payerHtml).not.toContain("Confirm Received");

    const payeeHtml = renderToStaticMarkup(
      React.createElement(BalancesView, {
        authConfigured: true,
        balances: makeAwaitingBalances(PAYEE),
      })
    );
    expect(payeeHtml).toContain("Awaiting Confirmation");
    expect(payeeHtml).not.toMatch(/<button[^>]*>[^<]*Mark as Paid/);
    expect(payeeHtml).not.toContain("Pay via UPI App");
    expect(payeeHtml).toContain("Confirm Received");
    expect(payeeHtml).toMatch(/<button\b[^>]*>(?:(?!<\/button>)[\s\S])*?Reject(?:(?!<\/button>)[\s\S])*?<\/button>/);

    const otherHtml = renderToStaticMarkup(
      React.createElement(BalancesView, {
        authConfigured: true,
        balances: makeAwaitingBalances(OTHER),
      })
    );
    expect(otherHtml).toContain("Awaiting Confirmation");
    expect(otherHtml).not.toMatch(/<button[^>]*>[^<]*Mark as Paid/);
    expect(otherHtml).not.toContain("Confirm Received");
    expect(otherHtml).not.toMatch(/<button\b[^>]*>(?:(?!<\/button>)[\s\S])*?Reject(?:(?!<\/button>)[\s\S])*?<\/button>/);
    expect(otherHtml).not.toMatch(/<button[^>]*>[^<]*Cancel/);
  });

  it("CONFIRMED state: hides both action buttons and shows Confirmed status", () => {
    const makeConfirmedBalances = (viewerId: string) =>
      makeBaseBalances(viewerId, {
        members: makeBaseBalances(viewerId).members.map((m) => ({
          ...m,
          balancePaise: 0,
        })),
        suggestions: [],
        settlements: [
          {
            id: "st-confirmed",
            fromUserId: PAYER,
            fromName: "Aarav Sharma",
            toUserId: PAYEE,
            toName: "Meera Nair",
            toUpiId: "meera@okicici",
            amountPaise: 50000,
            method: "UPI",
            status: "CONFIRMED",
            workflowStatus: "CONFIRMED",
            referenceNote: "UTR999",
            decisionNote: "",
            confirmedAt: "2026-12-29T04:10:00.000Z",
            createdAt: "2026-12-29T04:00:00.000Z",
            canMarkAsPaid: false,
            canConfirm: false,
            canRejectOrCancel: false,
          },
        ],
      });

    for (const viewerId of [PAYER, PAYEE, OTHER]) {
      const html = renderToStaticMarkup(
        React.createElement(BalancesView, {
          authConfigured: true,
          balances: makeConfirmedBalances(viewerId),
        })
      );
      expect(html).toContain("Confirmed");
      expect(html).not.toMatch(/<button[^>]*>[^<]*Mark as Paid/);
      expect(html).not.toContain("Confirm Received");
      expect(html).not.toMatch(/<button\b[^>]*>(?:(?!<\/button>)[\s\S])*?Reject(?:(?!<\/button>)[\s\S])*?<\/button>/);
      expect(html).not.toMatch(/<button[^>]*>[^<]*Cancel/);
    }
  });
});

/**
 * Lightweight in-memory DB mock that serializes transactions via a promise queue
 * matching `pg_advisory_xact_lock`, verifying real server-action control flow and concurrency.
 */
function createMockDb(initialState: {
  expenses: { id: string; roomId: string; paidByUserId: string; amountPaise: number; deletedAt: Date | null }[];
  splits: { expenseId: string; userId: string; sharePaise: number }[];
  settlements: {
    id: string;
    roomId: string;
    fromUserId: string;
    toUserId: string;
    amountPaise: number;
    method: "UPI" | "BANK" | "CASH";
    status: "PENDING_CONFIRMATION" | "CONFIRMED" | "REJECTED";
    referenceNote: string | null;
    decisionNote: string | null;
    confirmedAt: Date | null;
    createdAt: Date;
    updatedAt: Date;
  }[];
  users: Record<string, string>;
  members: { roomId: string; userId: string }[];
}) {
  const state = initialState;
  let lockChain = Promise.resolve();
  let lockCalls = 0;

  function makeTx() {
    let releaseLock: (() => void) | null = null;

    const tx = {
      execute: async () => {
        lockCalls += 1;
        const previous = lockChain;
        let nextRelease!: () => void;
        lockChain = new Promise<void>((resolve) => {
          nextRelease = resolve;
        });
        await previous;
        releaseLock = nextRelease;
      },
      select: () => ({
        from: (table: unknown) => {
          const query = {
            innerJoin: () => query,
            where: () => {
              const rows =
                table === schema.roomMembers
                  ? state.members
                      .filter((m) => m.roomId === ROOM && m.userId === PAYEE)
                      .map((m) => ({
                        userId: m.userId,
                        name: state.users[m.userId] ?? "Payee",
                      }))
                  : table === schema.expenses
                    ? state.expenses.filter(
                        (e) => e.roomId === ROOM && e.deletedAt === null
                      )
                    : table === schema.expenseSplits
                      ? state.splits
                      : table === schema.settlements
                        ? state.settlements.filter(
                            (s) =>
                              s.roomId === ROOM &&
                              (s.status === "PENDING_CONFIRMATION" ||
                                s.status === "CONFIRMED")
                          )
                        : [];
              const thenable = Object.assign(Promise.resolve(rows), {
                limit: async (n: number) => rows.slice(0, n),
              });
              return thenable;
            },
          };
          return query;
        },
      }),
      insert: (table: unknown) => ({
        values: async (vals: Record<string, unknown> | Record<string, unknown>[]) => {
          if (table === schema.settlements && !Array.isArray(vals)) {
            state.settlements.push(vals as (typeof state.settlements)[number]);
          }
        },
      }),
      update: (table: unknown) => ({
        set: (patch: Record<string, unknown>) => ({
          where: () => ({
            returning: async () => {
              if (table !== schema.settlements) return [];
              const actorId = mockGetVerifiedSession.mock.results.at(-1)?.value;
              const currentActor =
                actorId instanceof Promise ? (await actorId)?.user?.id : undefined;

              const target = state.settlements.find((s) => {
                if (s.status !== "PENDING_CONFIRMATION") return false;
                if (patch.status === "CONFIRMED") {
                  return s.toUserId === currentActor;
                }
                if (patch.status === "REJECTED") {
                  return s.toUserId === currentActor || s.fromUserId === currentActor;
                }
                return false;
              });
              if (!target) return [];
              Object.assign(target, patch);
              return [
                {
                  id: target.id,
                  fromUserId: target.fromUserId,
                  amountPaise: target.amountPaise,
                },
              ];
            },
          }),
        }),
      }),
      _release: () => {
        if (releaseLock) {
          releaseLock();
          releaseLock = null;
        }
      },
    };
    return tx;
  }

  return {
    state,
    getLockCalls: () => lockCalls,
    transaction: async <T>(fn: (tx: ReturnType<typeof makeTx>) => Promise<T>): Promise<T> => {
      const tx = makeTx();
      try {
        return await fn(tx);
      } finally {
        tx._release();
      }
    },
  };
}

describe("settlement server action security and concurrency", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockIsAuthConfigured.mockReturnValue(true);
    mockRequireRoomMember.mockResolvedValue({
      roomId: ROOM,
      roomName: "Indiranagar 3BHK",
      role: "MEMBER",
    });
  });

  it("serializes concurrent Mark as Paid calls and rejects duplicate submission", async () => {
    mockGetVerifiedSession.mockResolvedValue({
      user: { id: PAYER, name: "Aarav Sharma" },
    });

    const db = createMockDb({
      expenses: [
        {
          id: "exp-1",
          roomId: ROOM,
          paidByUserId: PAYEE,
          amountPaise: 100000,
          deletedAt: null,
        },
      ],
      splits: [
        { expenseId: "exp-1", userId: PAYER, sharePaise: 50000 },
        { expenseId: "exp-1", userId: PAYEE, sharePaise: 50000 },
      ],
      settlements: [],
      users: { [PAYER]: "Aarav Sharma", [PAYEE]: "Meera Nair" },
      members: [
        { roomId: ROOM, userId: PAYER },
        { roomId: ROOM, userId: PAYEE },
      ],
    });
    mockGetDb.mockReturnValue(db);

    const [r1, r2] = await Promise.all([
      createSettlementAction({
        roomId: ROOM,
        toUserId: PAYEE,
        amountRupees: "500.00",
        method: "UPI",
      }),
      createSettlementAction({
        roomId: ROOM,
        toUserId: PAYEE,
        amountRupees: "500.00",
        method: "UPI",
      }),
    ]);

    expect([r1.ok, r2.ok].filter(Boolean)).toHaveLength(1);
    expect([r1.ok, r2.ok].filter((ok) => !ok)).toHaveLength(1);
    expect(db.state.settlements).toHaveLength(1);
    expect(db.state.settlements[0].status).toBe("PENDING_CONFIRMATION");
    expect(db.getLockCalls()).toBe(2);
  });

  it("blocks unauthorized confirmation and concurrent double confirmation", async () => {
    const db = createMockDb({
      expenses: [
        {
          id: "exp-1",
          roomId: ROOM,
          paidByUserId: PAYEE,
          amountPaise: 100000,
          deletedAt: null,
        },
      ],
      splits: [
        { expenseId: "exp-1", userId: PAYER, sharePaise: 50000 },
        { expenseId: "exp-1", userId: PAYEE, sharePaise: 50000 },
      ],
      settlements: [
        {
          id: "st-1",
          roomId: ROOM,
          fromUserId: PAYER,
          toUserId: PAYEE,
          amountPaise: 50000,
          method: "UPI",
          status: "PENDING_CONFIRMATION",
          referenceNote: null,
          decisionNote: null,
          confirmedAt: null,
          createdAt: new Date(),
          updatedAt: new Date(),
        },
      ],
      users: { [PAYER]: "Aarav Sharma", [PAYEE]: "Meera Nair", [OTHER]: "Kabir Verma" },
      members: [
        { roomId: ROOM, userId: PAYER },
        { roomId: ROOM, userId: PAYEE },
        { roomId: ROOM, userId: OTHER },
      ],
    });
    mockGetDb.mockReturnValue(db);

    // Payer cannot confirm own payment
    mockGetVerifiedSession.mockResolvedValue({ user: { id: PAYER, name: "Aarav Sharma" } });
    const payerConfirm = await confirmSettlementAction(ROOM, "st-1");
    expect(payerConfirm.ok).toBe(false);
    expect(db.state.settlements[0].status).toBe("PENDING_CONFIRMATION");

    // Third roommate (even ADMIN/OWNER) cannot confirm
    mockRequireRoomMember.mockResolvedValue({
      roomId: ROOM,
      roomName: "Indiranagar 3BHK",
      role: "OWNER",
    });
    mockGetVerifiedSession.mockResolvedValue({ user: { id: OTHER, name: "Kabir Verma" } });
    const otherConfirm = await confirmSettlementAction(ROOM, "st-1");
    expect(otherConfirm.ok).toBe(false);
    expect(db.state.settlements[0].status).toBe("PENDING_CONFIRMATION");

    // Designated payee confirms twice concurrently -> only one succeeds
    mockGetVerifiedSession.mockResolvedValue({ user: { id: PAYEE, name: "Meera Nair" } });
    const [c1, c2] = await Promise.all([
      confirmSettlementAction(ROOM, "st-1"),
      confirmSettlementAction(ROOM, "st-1"),
    ]);
    expect([c1.ok, c2.ok].filter(Boolean)).toHaveLength(1);
    expect([c1.ok, c2.ok].filter((ok) => !ok)).toHaveLength(1);
    expect(db.state.settlements[0].status).toBe("CONFIRMED");

    // Replay createSettlementAction after confirmation fails because balance is settled
    mockGetVerifiedSession.mockResolvedValue({ user: { id: PAYER, name: "Aarav Sharma" } });
    const replayPay = await createSettlementAction({
      roomId: ROOM,
      toUserId: PAYEE,
      amountRupees: "500.00",
      method: "UPI",
    });
    expect(replayPay.ok).toBe(false);
    expect(db.state.settlements).toHaveLength(1);
  });

  it("blocks unauthorized reject/cancel on pending settlement and locks room", async () => {
    const db = createMockDb({
      expenses: [],
      splits: [],
      settlements: [
        {
          id: "st-1",
          roomId: ROOM,
          fromUserId: PAYER,
          toUserId: PAYEE,
          amountPaise: 50000,
          method: "UPI",
          status: "PENDING_CONFIRMATION",
          referenceNote: null,
          decisionNote: null,
          confirmedAt: null,
          createdAt: new Date(),
          updatedAt: new Date(),
        },
      ],
      users: { [PAYER]: "Aarav Sharma", [PAYEE]: "Meera Nair", [OTHER]: "Kabir Verma" },
      members: [
        { roomId: ROOM, userId: PAYER },
        { roomId: ROOM, userId: PAYEE },
        { roomId: ROOM, userId: OTHER },
      ],
    });
    mockGetDb.mockReturnValue(db);

    mockGetVerifiedSession.mockResolvedValue({ user: { id: OTHER, name: "Kabir Verma" } });
    const res = await rejectSettlementAction(ROOM, "st-1");
    expect(res.ok).toBe(false);
    expect(db.state.settlements[0].status).toBe("PENDING_CONFIRMATION");
    expect(db.getLockCalls()).toBe(1);
  });
});
