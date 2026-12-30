import { mapActionFailureStatus } from "../../src/lib/api/v1-core";
import { observeApiRoute } from "../../src/lib/observability/api-timing";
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


it("returns a recoverable status for internal writes, never for validation or permission failures", async () => {
  expect(mapActionFailureStatus({ ok:false, message:"Could not update expense. Please try again." })).toBe(500);
  expect(mapActionFailureStatus({ ok:false, message:"Could not create household task. Please try again." })).toBe(500);
  expect(mapActionFailureStatus({ ok:false, message:"Please fix the highlighted fields.", fieldErrors:{title:"Required"} })).toBe(400);
  expect(mapActionFailureStatus({ ok:false, message:"Only the assigned roommate can complete this task." })).toBe(403);
  const response = await observeApiRoute<Response>("PATCH","/api/v1/expenses/[expenseId]",async () => {
    throw { cause:{ code:"CONNECT_TIMEOUT" } };
  });
  expect(response.status).toBe(503);
  expect(response.headers.get("Cache-Control")).toContain("no-store");
  expect(response.headers.get("Retry-After")).toBe("1");
});
