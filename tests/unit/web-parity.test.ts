import { afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { webMutation, mutationMessage } from "@/lib/client/web-write";
import { billCycleFingerprint, billIntentFingerprint } from "@/lib/client/bill-edit-fingerprint";
import { taskEditFingerprint } from "@/lib/client/task-edit-fingerprint";
import type { BillCycleDTO } from "@/lib/dal/bills";
import { BILL_LOOKAHEAD_MONTHS, shiftBillingMonth } from "@/lib/bills/dates";

const ok = () => Response.json({ ok: true, message: "Saved" });
const lost = () => Promise.reject(new TypeError("Network disappeared"));
afterEach(() => vi.unstubAllGlobals());

describe("website parity", () => {
  it("does not blindly replay a create when response is lost", async () => {
    const fetchMock = vi.fn(lost);
    vi.stubGlobal("fetch", fetchMock);
    await expect(webMutation({ path: "/api/v1/rooms/a/bills", method: "POST", onStage: vi.fn() })).rejects.toThrow("Refresh before trying again");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
  it("returns a verified payment without a duplicate request", async () => {
    const fetchMock = vi.fn(lost);
    vi.stubGlobal("fetch", fetchMock);
    expect(await webMutation({ path: "/api/v1/bill-cycles/a/pay", method: "POST", retrySafe: true, verify: async () => "applied", onStage: vi.fn() })).toMatchObject({ ok: true });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
  it("only retries payment once when fresh state proves unpaid", async () => {
    const fetchMock = vi.fn().mockImplementationOnce(lost).mockResolvedValueOnce(ok());
    const verify = vi.fn().mockResolvedValue("unchanged");
    const onStage = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    expect(await webMutation({ path: "/api/v1/bill-cycles/a/pay", method: "POST", retrySafe: true, verify, onStage })).toMatchObject({ ok: true });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(verify).toHaveBeenCalledTimes(1);
    expect(onStage.mock.calls.flat()).toEqual(["saving", "checking", "retrying"]);
  });
  it("never replays a changed or unverified edit", async () => {
    for (const state of ["unknown", "unchanged"] as const) {
      const fetchMock = vi.fn(lost); vi.stubGlobal("fetch", fetchMock);
      await expect(webMutation({ path: "/api/v1/chores/a", method: "PATCH", verify: async () => state, onStage: vi.fn() })).rejects.toThrow("Refresh");
      expect(fetchMock).toHaveBeenCalledTimes(1);
    }
  });
  it("shows field validation and never retries ordinary 400", async () => {
    const fetchMock = vi.fn().mockResolvedValue(Response.json({ ok: false, message: "Check fields", fieldErrors: { amount: "Invalid amount" } }, { status: 400 }));
    const verify = vi.fn(); vi.stubGlobal("fetch", fetchMock);
    const result = await webMutation({ path: "/api/v1/bills/a", method: "PATCH", verify, onStage: vi.fn() });
    expect(mutationMessage(result)).toBe("Invalid amount");
    expect(verify).not.toHaveBeenCalled();
  });
  it("matches exact paise and preserves paid snapshots", () => {
    const cycle = { title: "Rent", provider: "", category: "RENT", defaultAmountPaise: 10001, dueDay: 5, effectiveStartDate: "2027-01-01", splitType: "EXACT", autoRemind: true, status: "UPCOMING", splitConfig: { exactShares: [{ userId: "a", sharePaise: 10001 }] } } as BillCycleDTO;
    const intent = { title: " Rent ", provider: "", category: "RENT", defaultAmountRupees: "100.01", dueDay: 5, effectiveStartDate: "2027-01-01", splitType: "EXACT", autoRemind: true, exactSplits: [{ userId: "b", amountRupees: "0" }, { userId: "a", amountRupees: "100.01" }] };
    expect(billCycleFingerprint(cycle)).toBe(billIntentFingerprint(intent));
    expect(billCycleFingerprint({ ...cycle, status: "PAID" })).toBeNull();
    expect(billIntentFingerprint({ ...intent, defaultAmountRupees: "100.02" })).not.toBe(billCycleFingerprint(cycle));
  });
  it("preserves intentional rotation order across task edit recovery", () => {
    const fields = { title: "Clean", area: "Cleaning", frequency: "WEEKLY", rotationEnabled: true, rotationMode: "ROUND_ROBIN", rotationOrder: ["a", "b"] };
    expect(taskEditFingerprint(fields)).not.toBe(taskEditFingerprint({ ...fields, rotationOrder: ["b","a"] }));
  });
  it("enables bounded web future-month generation and never bulk-creates intervening months", () => {
    expect(BILL_LOOKAHEAD_MONTHS).toBe(12);
    expect(shiftBillingMonth("2026-12", BILL_LOOKAHEAD_MONTHS)).toBe("2027-12");
    expect(readFileSync("src/app/(app)/bills/page.tsx", "utf8")).toContain("getRoomBillsDTO(activeRoomId, params.month, true)");
  });
});
