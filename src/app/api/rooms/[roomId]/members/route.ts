import { NextResponse } from "next/server";
import { getVerifiedSessionForAction } from "@/lib/dal/auth";
import { getRoomMembersForExpenses } from "@/lib/dal/expenses";
import { isAuthConfigured } from "@/lib/env";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Lazy member list endpoint for the global `+ Add Expense` modal.
 * Strictly verifies DB session and active room membership via `getRoomMembersForExpenses`.
 */
export async function GET(
  _request: Request,
  context: { params: Promise<{ roomId: string }> }
) {
  if (!isAuthConfigured()) {
    return NextResponse.json({ error: "Database not configured" }, { status: 503 });
  }

  const session = await getVerifiedSessionForAction();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { roomId } = await context.params;
  const trimmed = roomId?.trim() ?? "";
  if (!trimmed) {
    return NextResponse.json({ error: "Invalid roomId" }, { status: 400 });
  }

  const members = await getRoomMembersForExpenses(trimmed);
  if (members.length === 0) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  return NextResponse.json(
    { members },
    {
      status: 200,
      headers: { "Cache-Control": "no-store, max-age=0" },
    }
  );
}
