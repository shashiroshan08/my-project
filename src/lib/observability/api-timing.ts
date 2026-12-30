import { withRequestSession } from "@/lib/api/request-session";
import { isTransientDbConnection } from "@/lib/api/transient-db";

/**
 * Privacy-safe handler measurements, with no new service or paid telemetry.
 * Only static route templates, method, status and elapsed time are recorded.
 * Never pass a Request, URI, user ID, headers, body, or raw exception to logging.
 */
export type ApiMethod = "GET" | "POST" | "PATCH" | "DELETE" | "PUT";

export async function observeApiRoute<T extends Response>(
  method: ApiMethod,
  route: `/api/v1/${string}`,
  handler: () => Promise<T>
): Promise<T> {
  const startedAt = performance.now();
  let status = 500;
  let response: T | undefined;
  try {
    response = await withRequestSession(handler);
    status = response.status;
    return response;
  } catch (error) {
    if (!isTransientDbConnection(error)) throw error;
    // A connection failure may occur during membership/rate limiting or a
    // later read. Never assert whether a write committed; reconcile on client.
    response = Response.json({
      ok: false, error: "Service temporarily unavailable.",
      message: "Service temporarily unavailable. Check whether your change was saved before retrying.",
    }, { status: 503, headers: { "Cache-Control": "no-store, max-age=0", "Retry-After": "1" } }) as T;
    status = response.status;
    return response;
  } finally {
    const durationMs = Math.max(0, Math.round(performance.now() - startedAt));
    const event = JSON.stringify({
      event: "roomieflow.api",
      method,
      route,
      status,
      durationMs,
    });
    // Diagnostics must never turn a successful write into a failed response.
    try {
      if (response) response.headers.append("Server-Timing", `roomieflow;dur=${durationMs}`);
    } catch {
      // Immutable response headers are allowed. Preserve response and body.
    }
    try {
      if (status >= 500) console.error(event);
      else if (durationMs >= 2000) console.warn(event);
      else console.info(event);
    } catch {
      // A telemetry failure is never an application failure.
    }
  }
}
