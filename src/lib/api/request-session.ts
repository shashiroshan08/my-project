import { AsyncLocalStorage } from "node:async_hooks";
import type { AuthSession } from "@/lib/auth";

type Context = { verified?: Promise<AuthSession | null> };
const requestSession = new AsyncLocalStorage<Context>();

/** Cache a strict DB-backed session only inside a single API handler. */
export function withRequestSession<T>(run: () => Promise<T>): Promise<T> {
  return requestSession.run({}, run);
}

export function hasRequestSession(): boolean {
  return requestSession.getStore() !== undefined;
}

export function readRequestSession(read: () => Promise<AuthSession | null>): Promise<AuthSession | null> {
  const context = requestSession.getStore();
  if (!context) return read();
  return context.verified ??= read();
}
