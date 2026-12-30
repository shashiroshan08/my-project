/** Summarize privacy-safe roomieflow.api log events from newline-delimited Vercel logs. */
import { createInterface } from "node:readline";

/** Accept raw event lines or Vercel JSONL with an escaped JSON message. */
export function parseEvent(line) {
  let value;
  try { value = JSON.parse(line); } catch { return null; }
  if (typeof value?.message === "string") {
    try { value = JSON.parse(value.message); } catch { return null; }
  }
  if (!value || value.event !== "roomieflow.api" ||
      !["GET", "POST", "PATCH", "DELETE", "PUT"].includes(value.method) ||
      typeof value.route !== "string" || !/^\/api\/v1\/[a-zA-Z0-9_\-/\[\]]+$/.test(value.route) ||
      !Number.isInteger(value.status) || value.status < 100 || value.status > 599 ||
      !Number.isFinite(value.durationMs) || value.durationMs < 0) return null;
  return { method: value.method, route: value.route, status: value.status, durationMs: value.durationMs };
}

export function summarize(events) {
  const groups = new Map();
  for (const event of events) {
    const key = `${event.method} ${event.route}`;
    const values = groups.get(key) ?? [];
    values.push(event);
    groups.set(key, values);
  }
  return [...groups].map(([route, values]) => {
    const durations = values.map(value => value.durationMs).sort((a, b) => a - b);
    const p95 = durations[Math.ceil(0.95 * durations.length) - 1];
    return {
      route, samples: values.length, p95Ms: p95,
      maxMs: durations.at(-1), serverErrors: values.filter(value => value.status >= 500).length,
    };
  }).sort((a, b) => b.p95Ms - a.p95Ms);
}

if (import.meta.url === new URL(process.argv[1], "file:").href) {
  const events = [];
  for await (const line of createInterface({ input: process.stdin, crlfDelay: Infinity })) {
    const event = parseEvent(line);
    if (event) events.push(event);
  }
  console.log(JSON.stringify(summarize(events), null, 2));
}
