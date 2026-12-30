/** Only recognize known transient read/connection failures; never retry writes. */
export function isTransientDbConnection(error: unknown): boolean {
  const known = new Set(["CONNECT_TIMEOUT", "CONNECTION_CLOSED", "ECONNRESET", "ETIMEDOUT", "EPIPE", "57P01", "57P02", "57P03", "08006", "08001", "53300"]);
  const seen = new Set<unknown>();
  for (let current = error; current && typeof current === "object" && !seen.has(current);) {
    seen.add(current);
    const value = current as { code?: unknown; cause?: unknown };
    if (typeof value.code === "string" && known.has(value.code)) return true;
    current = value.cause;
  }
  return false;
}
export async function retrySessionRead<T>(read: () => Promise<T>, wait = () => new Promise<void>(resolve => setTimeout(resolve, 300))): Promise<T> {
  try { return await read(); }
  catch (error) {
    if (!isTransientDbConnection(error)) throw error;
    await wait();
    return read();
  }
}
