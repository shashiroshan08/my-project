import { describe, expect, it } from "vitest";
import { readRequestSession, withRequestSession } from "../../src/lib/api/request-session";
import { isTransientDbConnection, retrySessionRead } from "../../src/lib/api/transient-db";
import { isTaskAssignedTo } from "../../src/lib/chores/assignment-permission";

describe("request session and assigned task reliability", () => {
  it("shares the strict verification only inside a request, including parallel callers", async () => {
    let calls = 0;
    const read = async () => { calls++; return null; };
    await Promise.all([withRequestSession(async () => {
      await Promise.all([readRequestSession(read), readRequestSession(read)]);
      await readRequestSession(read);
    }), withRequestSession(async () => { await readRequestSession(read); })]);
    expect(calls).toBe(2);
    await readRequestSession(read);
    await readRequestSession(read);
    expect(calls).toBe(4);
  });
  it("recognizes the actual nested CONNECT_TIMEOUT and retries only a session read once", async () => {
    const timeout = { code: "FAILED_TO_GET_SESSION", cause: { cause: { code: "CONNECT_TIMEOUT" } } };
    expect(isTransientDbConnection(timeout)).toBe(true);
    expect(isTransientDbConnection({ code: "INVALID_PASSWORD" })).toBe(false);
    let count = 0;
    const result = await retrySessionRead(async () => { if (++count === 1) throw timeout; return "ok"; }, async () => {});
    expect(result).toBe("ok");
    expect(count).toBe(2);
    count = 0;
    await expect(retrySessionRead(async () => { count++; throw timeout; }, async () => {})).rejects.toEqual(timeout);
    expect(count).toBe(2);
  });
  it("denies unassigned owner, admin and unassigned tasks; allows primary and co-assignee", () => {
    expect(isTaskAssignedTo("owner", "roommate", ["roommate"])).toBe(false);
    expect(isTaskAssignedTo("admin", null, [])).toBe(false);
    expect(isTaskAssignedTo("roommate", "roommate", [])).toBe(true);
    expect(isTaskAssignedTo("co", "roommate", ["co"])).toBe(true);
    expect(isTaskAssignedTo(null, null, [])).toBe(false);
  });
});
