import { recoverWrite, type Verification, UnconfirmedWriteError } from "./recover-write";

export interface WebMutationResult {
  ok: boolean;
  message: string;
  fieldErrors?: Record<string, string>;
  data?: { expenseId?: string };
}
export type WriteStage = "saving" | "checking" | "retrying";

class AmbiguousWriteError extends Error {}

/** Same-origin mobile-compatible API. The timer covers both headers and JSON. */
export async function requestJson<T>(
  path: string,
  method = "GET",
  payload?: unknown,
  timeoutMs = method === "GET" ? 10_000 : 25_000,
): Promise<{ status: number; data: T }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(path, {
      method, credentials: "same-origin", cache: "no-store",
      ...(payload !== undefined ? { body: JSON.stringify(payload), headers: { "Content-Type": "application/json" } } : {}),
      signal: controller.signal,
    });
    const data = await response.json() as T;
    if (response.status >= 500 || response.status === 408) throw new AmbiguousWriteError();
    return { status: response.status, data };
  } catch (error) {
    if (error instanceof AmbiguousWriteError) throw error;
    throw new AmbiguousWriteError();
  } finally {
    clearTimeout(timer);
  }
}

export function mutationMessage(result: WebMutationResult): string {
  const errors = Object.values(result.fieldErrors ?? {}).filter(Boolean);
  return errors.length ? errors.join(" · ") : result.message;
}

export async function webMutation({
  path, method, payload, verify, onStage, retrySafe = false,
}: {
  path: string; method: "POST" | "PATCH" | "DELETE"; payload?: unknown;
  verify?: () => Promise<Verification>;
  onStage: (stage: WriteStage) => void;
  retrySafe?: boolean;
}): Promise<WebMutationResult> {
  onStage("saving");
  const write = async () => {
    const { status, data } = await requestJson<WebMutationResult>(path, method, payload);
    if (status === 409 && retrySafe) throw new AmbiguousWriteError();
    if (typeof data?.ok !== "boolean") throw new AmbiguousWriteError();
    return data;
  };
  if (!verify) {
    try { return await write(); }
    catch { throw new UnconfirmedWriteError(); }
  }
  const result = await recoverWrite({
    write, verify, onStage,
    isAmbiguous: error => error instanceof AmbiguousWriteError,
    isSuccess: value => value.ok,
    allowRetry: retrySafe,
  });
  return result.kind === "verified"
    ? { ok: true, message: "Change confirmed on the server." }
    : result.response;
}

export const stageLabel = (stage: WriteStage | null, fallback: string) =>
  stage === "checking" ? "Checking status…" : stage === "retrying" ? "Retrying safely…" : stage === "saving" ? "Saving…" : fallback;
