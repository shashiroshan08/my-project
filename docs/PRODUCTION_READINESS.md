# RoomieFlow production readiness

Scope: production web/API and Android. Prefer verified improvements, existing free
infrastructure, backward-compatible contracts and one tested APK batch. No new paid
services, no production database migrations or data mutations for this pass.

## Checklist, reviewed 30 Dec 2026

| # | Item | Decision / evidence |
|---|---|---|
| 1 | Redis caching | Not justified now. Existing React DAL cache and account-scoped mobile query cache; private API responses remain no-store. Avoid shared caching of personal balances. |
| 2 | Search debouncing | Expense/bill/task search filters local data; it does not send a request per keystroke. Virtualized expense list already present. Revisit if long histories show input lag. |
| 3 | Image lazy loading | Receipt photo fetched only on explicit View photo; landing illustrations are lightweight SVG. |
| 4 | WebP | Existing receipt JPEG is size-limited to 180 KB and stripped of metadata; preserve legibility and existing contract. No large decorative image backlog identified. |
| 5 | API pagination | Notifications already bounded; recent-only expense request added for Home (4 Android, 5 web). Full expense API unchanged so filters, exports and totals are not silently truncated. Cursor paging for full archive can be added when history volume justifies it. |
| 6 | N+1 / redundant reads | DAL batches expenses/splits, bills, rooms and analytics. Home no longer loads the entire visual expense list; monthly sum/count aggregate in SQL with exact IST half-open bounds. Other historical calculations still require correctness-first review. |
| 7 | Brotli compression | Hosting-managed; verify independently before changing. Do not double-compress or rewrite private responses. |
| 8 | Skeletons | Existing web loading routes and mobile low-GPU skeletons. |
| 9 | Optimistic UI | Confirmed-write cache updates; avoid falsely displaying success for financial writes. Idempotent drafts and timeout reconciliation stay enabled. |
| 10 | Layout shifts | Existing responsive card/skeleton layouts. Real-device CLS/performance numbers not available, so no unsupported score claim. |
| 11 | Responsive layouts | Existing mobile web navigation and native responsive components; physical device matrix still requires real devices. |
| 12 | Empty states | Explicit empty, error, offline and loading UI; current Android audit removes misleading zero/empty states on failed reads. |
| 13 | Transitions | Existing native slide transitions; avoid costly animations on low-memory phones. |
| 14 | Password hashing | Installed Better Auth uses memory-hard scrypt. Do not swap algorithms without a tested migration and legacy-login compatibility. |
| 15 | Server-only secrets | Server env and auth provider keep credentials off mobile/client; existing origin and auth checks remain. |
| 16 | RBAC | Room membership and role guards enforced server-side; API tests cover guards. |
| 17 | SQL injection | Drizzle parameterized queries, strict ID/input validation, no raw user-built SQL in audited source. |
| 18 | Rate limiting | Atomic DB-backed auth/API limits with Retry-After. |
| 19 | Secure cookies | HTTP-only, secure in production, SameSite=Lax; sensitive operations bypass cached sessions. |
| 20 | Horizontal scaling | Existing serverless hosting; no new service or paid upgrade justified. |
| 21 | Background job queues | Existing reminder endpoint and local phone reminders; no demonstrated heavy job requiring queue service. |
| 22 | Stateless servers | Durable application data in PostgreSQL. Process-local caches optimize reads only, not correctness. |
| 23 | Load balancing | Managed by hosting platform. No separate paid load-balancer needed. |
| 24 | Circuit breakers | Existing bounded requests and conservative retries. No new remote dependency; avoid blocking financial actions via speculative circuit state. |
| 25 | Idempotency keys | Existing deterministic expense keys, transaction guards and duplicate payment protection. Preserve tests. |
| 26 | Backups | Neon production restore UI verified 6-hour PITR history; one manual nonexpiring snapshot created 2026-12-30 17:25:59 UTC. Free plan's one snapshot slot now used. Scheduled snapshots require upgrade, not enabled. No restore/delete performed. |
| 27 | Structured logging | Added privacy-safe static route template, method, status, elapsed milliseconds across all v1 handlers (no request URL, user IDs, cookies, body or raw errors). |
| 28 | OpenTelemetry | Commercial observability query returned 402 Observability Plus required. No paid service or tracing data exporter added. Start with safe runtime logs. |
| 29 | API timeouts | Existing JSON deadline covers headers/body/cookie read; added bounded CSV export and account-scope guard. |
| 30 | Integration tests | Existing Vitest/Playwright, database integration tests, synthetic native emulator flows and regression coverage. Do not call emulated results physical-device testing. |
| 31 | Rollback | Vercel retains deployment history; known prior production commit allows code rollback without DB changes. Do not automatically roll back data or perform an untested automatic production mutation. |
| 32 | p95 latency | Added Server-Timing plus privacy-safe logs and an offline p95 summarizer; report sample count and time period. Existing Pro-only observability query not used. |

## Runtime diagnostics

Use the existing free Vercel Runtime Logs view, filter for `roomieflow.api` and the
production environment. Never export account records, cookies, headers, request
payloads or unredacted unrelated logs. Only these telemetry event objects are needed.
For JSONL records with the event or a JSON string in the `message` field:

```sh
node scripts/api-latency.mjs < safe-roomieflow-api-events.jsonl
```

Report sample count, p95, maximum and server errors per static route. p95 is nearest-rank
within the supplied window; low sample count does not represent real-user population
latency. `Server-Timing: roomieflow;dur=...` measures handler time, not device/network
roundtrip. A failed telemetry sink must never invalidate a completed financial write.

## Release checks

Run type generation, TypeScript, lint, unit tests, production build, and isolated
UI/API tests before release. The new recent mode is optional: old APKs still see
the complete expense list; newer APKs remain functional against an old server
(the recent mode is simply ignored and Home shows the first four).
Check production health and runtime error counts after deployment. Do not test
destructive operations against active user data. Do not restore over production
without explicit scoped authorization. Backups are managed in Neon (no copying
or exporting personal user data to unrelated storage).
