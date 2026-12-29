import { NextResponse } from "next/server";
import { sql } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { isAuthConfigured, isDatabaseConfigured } from "@/lib/env";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const databaseConfigured = isDatabaseConfigured();
  const authConfigured = isAuthConfigured();

  let databaseReachable = false;

  if (databaseConfigured) {
    try {
      await getDb().execute(sql`select 1`);
      databaseReachable = true;
    } catch {
      databaseReachable = false;
    }
  }

  const healthy = databaseReachable && authConfigured;

  return NextResponse.json(
    {
      status: healthy ? "ok" : "setup_required",
      databaseConfigured,
      databaseReachable,
      authConfigured,
    },
    {
      status: healthy ? 200 : 503,
      headers: {
        "Cache-Control": "no-store, max-age=0",
      },
    }
  );
}
