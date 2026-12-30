/**
 * A response can be lost after a transaction commits. Never replay a write on
 * a connection error alone. A caller must verify current server state first,
 * and must explicitly allow a single retry only for a replay-safe operation.
 */
export type Verification = "applied" | "unchanged" | "unknown";
export type VerifiedWriteResult<T> = { kind: "response"; response: T } | { kind: "verified" };

export class UnconfirmedWriteError extends Error {
  constructor() {
    super("Could not verify whether the change was saved. Refresh before trying again.");
    this.name = "UnconfirmedWriteError";
  }
}

export async function recoverWrite<T>({
  write, verify, isAmbiguous, isSuccess, onStage = () => {}, allowRetry,
}: {
  write: (retry: boolean) => Promise<T>;
  verify: () => Promise<Verification>;
  isAmbiguous: (error: unknown) => boolean;
  isSuccess: (response: T) => boolean;
  onStage?: (stage: "checking" | "retrying") => void;
  allowRetry: boolean;
}): Promise<VerifiedWriteResult<T>> {
  try {
    return { kind: "response", response: await write(false) };
  } catch (error) {
    if (!isAmbiguous(error)) throw error;
  }
  const inspect = async (): Promise<Verification> => {
    onStage("checking");
    try { return await verify(); }
    catch { return "unknown"; }
  };
  const state = await inspect();
  if (state === "applied") return { kind: "verified" };
  if (state !== "unchanged" || !allowRetry) throw new UnconfirmedWriteError();

  onStage("retrying");
  try {
    const response = await write(true);
    if (isSuccess(response)) return { kind: "response", response };
    if (await inspect() === "applied") return { kind: "verified" };
    return { kind: "response", response };
  } catch (error) {
    // A concurrent commit may cause the retry to return a conflict/validation error.
    if (await inspect() === "applied") return { kind: "verified" };
    if (!isAmbiguous(error)) throw error;
    throw new UnconfirmedWriteError();
  }
}

