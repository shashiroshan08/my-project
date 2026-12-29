import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { isNull } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { isDatabaseConfigured } from "@/lib/env";
import {
  getCurrentBillingMonthIST,
  shiftBillingMonth,
} from "@/lib/bills/dates";
import { ensureMonthBillCycles } from "@/lib/dal/bills";
import { syncRoomReminders } from "@/lib/reminders/engine";
import { pruneExpiredRateLimits } from "@/lib/security/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function isAuthorizedCron(request: Request): boolean {
  const configured = process.env.CRON_SECRET ?? "";
  if (configured.length < 16) return false;

  const authHeader = request.headers.get("authorization") ?? "";
  const expected = `Bearer ${configured}`;
  const a = Buffer.from(authHeader, "utf8");
  const b = Buffer.from(expected, "utf8");
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

export async function GET(request: Request) {
  if (!isDatabaseConfigured() || (process.env.CRON_SECRET ?? "").length < 16) {
    return NextResponse.json(
      { error: "Cron endpoint is not configured." },
      { status: 503, headers: { "Cache-Control": "no-store" } }
    );
  }

  if (!isAuthorizedCron(request)) {
    return NextResponse.json(
      { error: "Unauthorized" },
      { status: 401, headers: { "Cache-Control": "no-store" } }
    );
  }

  const db = getDb();
  const activeRooms = await db
    .select({ id: schema.rooms.id })
    .from(schema.rooms)
    .where(isNull(schema.rooms.archivedAt));

  const currentMonth = getCurrentBillingMonthIST();
  const nextMonth = shiftBillingMonth(currentMonth, 1);

  const CRON_ROOM_CONCURRENCY = 4;
  let cyclesCreated = 0;
  let createdCount = 0;

  for (let i = 0; i < activeRooms.length; i += CRON_ROOM_CONCURRENCY) {
    const batch = activeRooms.slice(i, i + CRON_ROOM_CONCURRENCY);
    const results = await Promise.all(
      batch.map(async (room) => {
        const [curCycles, nextCycles] = await Promise.all([
          ensureMonthBillCycles(room.id, currentMonth, { force: true }),
          ensureMonthBillCycles(room.id, nextMonth, { force: true }),
        ]);
        const reminders = await syncRoomReminders(room.id, { force: true });
        return {
          cycles: curCycles + nextCycles,
          reminders,
        };
      })
    );
    for (const r of results) {
      cyclesCreated += r.cycles;
      createdCount += r.reminders;
    }
  }

  const rateLimitRowsPruned = await pruneExpiredRateLimits().catch(() => 0);

  return NextResponse.json(
    {
      status: "ok",
      roomsScanned: activeRooms.length,
      cyclesCreated,
      remindersCreated: createdCount,
      rateLimitRowsPruned,
    },
    { status: 200, headers: { "Cache-Control": "no-store" } }
  );
}
