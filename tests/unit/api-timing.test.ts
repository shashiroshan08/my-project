import { describe, expect, it, vi } from "vitest";
import { observeApiRoute } from "@/lib/observability/api-timing";

describe("private API diagnostics", () => {
  it("returns the original response, preserving status, body and cache safety", async () => {
    const log = vi.spyOn(console, "info").mockImplementation(() => {});
    try {
      const original = new Response(JSON.stringify({ private: "NOT_LOGGED" }), {
        status: 201, headers: { "Cache-Control": "no-store", "Content-Type": "application/json" },
      });
      const response = await observeApiRoute("POST", "/api/v1/rooms/[roomId]/expenses", async () => original);
      expect(response).toBe(original);
      expect(response.status).toBe(201);
      expect(response.headers.get("Cache-Control")).toBe("no-store");
      expect(response.headers.get("Server-Timing")).toMatch(/^roomieflow;dur=\d+$/);
      expect(await response.json()).toEqual({ private: "NOT_LOGGED" });
      const record = JSON.parse(log.mock.calls[0]![0] as string);
      expect(record).toEqual({ event: "roomieflow.api", method: "POST", route: "/api/v1/rooms/[roomId]/expenses", status: 201, durationMs: expect.any(Number) });
      expect(log.mock.calls.flat().join("")).not.toContain("NOT_LOGGED");
    } finally { log.mockRestore(); }
  });

  it("does not swallow exceptions or include exception data in diagnostic logs", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const sensitiveError = new Error("sensitive database connection details");
      await expect(observeApiRoute("GET", "/api/v1/profile", async () => { throw sensitiveError; })).rejects.toBe(sensitiveError);
      expect(JSON.parse(log.mock.calls[0]![0] as string).status).toBe(500);
      expect(log.mock.calls.flat().join("")).not.toContain(sensitiveError.message);
    } finally { log.mockRestore(); }
  });

  it("never turns a successful financial write into a failure if logging throws", async () => {
    const log = vi.spyOn(console, "info").mockImplementation(() => { throw Error("sink unavailable"); });
    try {
      const original = new Response("saved", { status: 200 });
      expect(await observeApiRoute("POST", "/api/v1/rooms/[roomId]/settlements", async () => original)).toBe(original);
    } finally { log.mockRestore(); }
  });

  it("retains early authorization/rate-limit responses", async () => {
    const log = vi.spyOn(console, "info").mockImplementation(() => {});
    try {
      for (const status of [400, 401, 403, 404, 429]) {
        const original = new Response("blocked", { status, headers: { "Retry-After": "30" } });
        const response = await observeApiRoute("GET", "/api/v1/rooms/[roomId]/expenses", async () => original);
        expect(response.status).toBe(status);
        expect(response.headers.get("Retry-After")).toBe("30");
      }
    } finally { log.mockRestore(); }
  });
});
