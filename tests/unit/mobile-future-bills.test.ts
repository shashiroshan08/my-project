import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PgDialect } from "drizzle-orm/pg-core";
import type { SQL } from "drizzle-orm";
import * as schema from "@/lib/db/schema";
import { GET } from "@/app/api/v1/rooms/[roomId]/bills/route";
import { getRoomBillsDTO, invalidateBillCycleCache } from "@/lib/dal/bills";

const mocks = vi.hoisted(() => ({
  getDb: vi.fn(),
  session: vi.fn(),
  membership: vi.fn(),
  reminders: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", async () => ({ getDb: mocks.getDb, schema: await import("@/lib/db/schema") }));
vi.mock("@/lib/env", () => ({ isAuthConfigured: () => true }));
vi.mock("@/lib/dal/auth", () => ({
  getCurrentSession: mocks.session,
  getVerifiedSessionForAction: mocks.session,
}));
vi.mock("@/lib/dal/rooms", () => ({ requireRoomMember: mocks.membership }));
vi.mock("@/lib/dal/expenses", () => ({
  getRoomMembersForExpenses: async () => [{ userId: "u1", name: "Riya" }],
}));
vi.mock("@/lib/reminders/engine", () => ({ syncRoomReminders: mocks.reminders }));
vi.mock("@/lib/security/rate-limit", () => ({ checkRateLimit: async () => ({ allowed: true }) }));
vi.mock("@/features/bills/actions", () => ({ createRecurringBillAction: vi.fn() }));

const roomId = "mobile-billing-room";
const room = { billingStartDate: "2026-12-01", createdAt: new Date("2026-12-01T06:30Z") };
const template = {
  id: "rent-template",
  title: "Rent",
  provider: "",
  category: "RENT",
  defaultAmountPaise: 800_000,
  dueDay: 31,
  splitType: "EQUAL",
  splitConfigJson: { participantIds: ["u1"] },
  effectiveStartDate: "2027-01-01",
  createdAt: new Date("2026-12-29T06:30Z"),
};

type CycleInsert = typeof schema.billCycles.$inferInsert;
const cycles = new Map<string, CycleInsert>();
const dialect = new PgDialect();

// Mock persistence, but exercise the actual route, authorization, month checks,
// cycle generation and DTO serialization. The real DB's unique index is tested
// separately by billing-start-date.test.ts when its DB suite is enabled.
const insert = vi.fn(() => ({
  values: (rows: CycleInsert[]) => ({
    onConflictDoNothing: ({ target }: { target: unknown[] }) => {
      expect(target).toEqual([schema.billCycles.recurringBillId, schema.billCycles.billingMonth]);
      return {
        returning: async () => rows.flatMap((row) => {
          const key = `${row.recurringBillId}:${row.billingMonth}`;
          if (cycles.has(key)) return [];
          cycles.set(key, row);
          return [{ id: row.id }];
        }),
      };
    },
  }),
}));
function select(projection: Record<string, unknown>) {
  return {
    from: (table: unknown) => {
      if (table === schema.rooms) {
        return { where: () => ({ limit: async () => [room] }) };
      }
      if (table === schema.recurringBills) {
        return { where: () => "splitConfigJson" in projection
          ? Promise.resolve([template])
          : { orderBy: async () => [] } };
      }
      if (table !== schema.billCycles) throw new Error("Unexpected query table");
      return { innerJoin: () => ({ leftJoin: () => ({ where: (where: SQL) => ({
        orderBy: async () => {
          const params = dialect.sqlToQuery(where).params;
          return Array.from(cycles.values())
            .filter((row) => params.includes(row.roomId) && params.includes(row.billingMonth))
            .map((row) => ({
              ...template,
              ...row,
              cycleId: row.id,
              templateCreatedAt: template.createdAt,
              autoRemind: true,
              isActive: true,
              paidByUserId: null,
              paidByName: null,
              paidAt: null,
              linkedExpenseId: null,
            }));
        },
      }) }) }) };
    },
  };
}

function request(month: string) {
  return GET(new Request(`https://example.test/api/v1/rooms/${roomId}/bills?month=${month}`), {
    params: Promise.resolve({ roomId }),
  });
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-29T10:00:00Z"));
  cycles.clear();
  invalidateBillCycleCache(roomId);
  insert.mockClear();
  mocks.getDb.mockReturnValue({ select, insert });
  mocks.session.mockResolvedValue({ user: { id: "u1" } });
  mocks.membership.mockResolvedValue({ roomId, roomName: "Test Room", role: "OWNER" });
  mocks.reminders.mockResolvedValue(undefined);
});
afterEach(() => vi.useRealTimers());

describe("mobile recurring bills on demand", () => {
  it("generates January and February once, never December before the effective start", async () => {
    const december = await request("2026-12");
    expect(december.status).toBe(200);
    expect((await december.json()).bills.cycles).toEqual([]);
    const january = await request("2027-01");
    expect(january.status).toBe(200);
    const januaryBills = (await january.json()).bills;
    expect(januaryBills.cycles).toHaveLength(1);
    expect(januaryBills.cycles[0]).toMatchObject({ dueDate: "2027-01-31", amountPaise: 800_000, status: "UPCOMING" });
    const februaryResponses = await Promise.all([request("2027-02"), request("2027-02")]);
    for (const response of februaryResponses) {
      expect(response.status).toBe(200);
      const { bills } = await response.json();
      expect(bills.cycles).toHaveLength(1);
      expect(bills.cycles[0]).toMatchObject({ dueDate: "2027-02-28", amountPaise: 800_000, status: "UPCOMING" });
    }
    invalidateBillCycleCache(roomId);
    expect((await (await request("2027-02")).json()).bills.cycles).toHaveLength(1);
    expect(cycles.size).toBe(2);
  });

  it("retains the existing web read policy and does not generate past or unbounded future months", async () => {
    expect((await getRoomBillsDTO(roomId, "2027-02"))?.cycles).toEqual([]);
    for (const month of ["2026-11", "2028-01"]) {
      expect((await (await request(month)).json()).bills.cycles).toEqual([]);
    }
    expect(insert).not.toHaveBeenCalled();
    expect((await (await request("2027-12")).json()).bills.cycles).toHaveLength(1);
    expect(cycles.size).toBe(1); // no bulk generation of intervening months
  });

  it("rejects malformed months and unauthorized requests before creating cycles", async () => {
    expect((await request("2027-13")).status).toBe(400);
    mocks.membership.mockResolvedValueOnce(null);
    expect((await request("2027-01")).status).toBe(403);
    mocks.session.mockResolvedValueOnce(null);
    expect((await request("2027-01")).status).toBe(401);
    expect(insert).not.toHaveBeenCalled();
  });
});
