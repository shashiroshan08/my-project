import { describe, expect, it, vi, beforeEach } from "vitest";
const mocks = vi.hoisted(() => ({
  session: vi.fn(), membership: vi.fn(), rate: vi.fn(), expenses: vi.fn()
}));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/api/v1", () => ({
  requireApiSession: mocks.session,
  requireApiRoomMembership: mocks.membership,
  enforceApiRateLimit: mocks.rate,
  jsonOk: (body: unknown, status=200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } }),
  parseJsonObject: vi.fn(),
  toActionResponse: vi.fn(),
}));
vi.mock("@/lib/dal/expenses", () => ({ getRoomExpensesDTO: mocks.expenses }));
vi.mock("@/features/expenses/actions", () => ({ createExpenseAction: vi.fn() }));

import { GET } from "@/app/api/v1/rooms/[roomId]/expenses/route";
const ctx = { params: Promise.resolve({ roomId: "room" }) };
const entries = Array.from({length:20}, (_,i)=>({id:`expense-${i}`}));

describe("recent-only opt-in without modifying full-list clients", () => {
  beforeEach(() => {
    mocks.session.mockReset().mockResolvedValue({session:{user:{id:"user"}}});
    mocks.membership.mockReset().mockResolvedValue({membership:{roomId:"room"}});
    mocks.rate.mockReset().mockResolvedValue(null);
    mocks.expenses.mockReset().mockImplementation(async (_room: string, limit?: number) => limit ? entries.slice(0,limit) : entries);
  });

  it("returns the full list by default and retains cache policy", async () => {
    const resp=await GET(new Request("https://example.invalid/api/v1/rooms/room/expenses"),ctx);
    expect(await resp.json()).toEqual({expenses:entries});
    expect(mocks.expenses).toHaveBeenCalledWith("room");
    expect(resp.headers.get("Cache-Control")).toBe("no-store");
  });

  it("bounds a dashboard request to four rows with identical response shape", async () => {
    const resp=await GET(new Request("https://example.invalid/api/v1/rooms/room/expenses?view=recent"),ctx);
    expect(await resp.json()).toEqual({expenses:entries.slice(0,4)});
    expect(mocks.expenses).toHaveBeenCalledWith("room",4);
  });

  it("still checks authentication, rate limits and membership before reading recent rows", async () => {
    mocks.membership.mockResolvedValue({response:Response.json({error:"Forbidden"},{status:403})});
    const resp=await GET(new Request("https://example.invalid/api/v1/rooms/room/expenses?view=recent"),ctx);
    expect(resp.status).toBe(403);
    expect(mocks.session).toHaveBeenCalled();
    expect(mocks.rate).toHaveBeenCalled();
    expect(mocks.membership).toHaveBeenCalledWith("user","room");
    expect(mocks.expenses).not.toHaveBeenCalled();
  });
});
