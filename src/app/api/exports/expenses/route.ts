import { NextResponse } from "next/server";
import { and, desc, eq, isNull } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { getVerifiedSessionForAction } from "@/lib/dal/auth";
import { requireRoomMember } from "@/lib/dal/rooms";
import { isAuthConfigured } from "@/lib/env";
import { buildCsvDocument } from "@/lib/analytics/csv";
import { dateToYmdIST } from "@/lib/bills/dates";
import { EXPENSE_CATEGORY_META } from "@/lib/expenses/categories";
import {
  buildRateLimitErrorResponse,
  checkRateLimit,
  RATE_LIMIT_POLICIES,
} from "@/lib/security/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  if (!isAuthConfigured()) {
    return NextResponse.json({ error: "Database not configured" }, { status: 503 });
  }

  const session = await getVerifiedSessionForAction();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const limitResult = await checkRateLimit({
    namespace: "export:expenses",
    identifier: session.user.id,
    rule: RATE_LIMIT_POLICIES.expenseExport,
  });
  if (!limitResult.allowed) {
    return buildRateLimitErrorResponse(
      limitResult,
      "Too many CSV export requests. Please wait a minute and try again."
    );
  }

  const { searchParams } = new URL(request.url);
  const roomId = searchParams.get("roomId")?.trim() ?? "";
  if (!roomId) {
    return NextResponse.json({ error: "roomId is required" }, { status: 400 });
  }

  const auth = await requireRoomMember(session.user.id, roomId);
  if (!auth) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  try {
    const db = getDb();
    const rows = await db
      .select({
        incurredAt: schema.expenses.incurredAt,
        title: schema.expenses.title,
        category: schema.expenses.category,
        splitType: schema.expenses.splitType,
        amountPaise: schema.expenses.amountPaise,
        paidByName: schema.user.name,
        note: schema.expenses.note,
      })
      .from(schema.expenses)
      .innerJoin(schema.user, eq(schema.user.id, schema.expenses.paidByUserId))
      .where(
        and(eq(schema.expenses.roomId, roomId), isNull(schema.expenses.deletedAt))
      )
      .orderBy(desc(schema.expenses.incurredAt));

    const csv = buildCsvDocument(
      ["Date (IST)", "Title", "Category", "Split Type", "Amount (INR)", "Paid By", "Note"],
      rows.map((row) => [
        dateToYmdIST(row.incurredAt),
        row.title,
        EXPENSE_CATEGORY_META[row.category].label,
        row.splitType,
        (row.amountPaise / 100).toFixed(2),
        row.paidByName,
        row.note ?? "",
      ])
    );

    const safeSlug = auth.roomName.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 40) || "room";

    return new NextResponse(csv, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="roomieflow-${safeSlug}-expenses.csv"`,
        "Cache-Control": "no-store, max-age=0",
      },
    });
  } catch {
    return NextResponse.json(
      { error: "Could not export expenses right now. Please try again." },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}
