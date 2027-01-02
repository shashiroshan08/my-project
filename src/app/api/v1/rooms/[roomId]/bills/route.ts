import { observeApiRoute } from "@/lib/observability/api-timing";
import {
  enforceApiRateLimit,
  jsonError,
  jsonOk,
  parseJsonObject,
  requireApiRoomMembership,
  requireApiSession,
  toActionResponse,
} from "@/lib/api/v1";
import { parseOptionalBillingMonth } from "@/lib/api/v1-core";
import { getRoomBillsDTO, getRoomOpenBillCounts } from "@/lib/dal/bills";
import { RATE_LIMIT_POLICIES } from "@/lib/security/rate-limit-core";
import { createRecurringBillAction } from "@/features/bills/actions";
import type { RecurringBillInput } from "@/features/bills/schemas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  context: { params: Promise<{ roomId: string }> }
) {
  return observeApiRoute("GET", "/api/v1/rooms/[roomId]/bills", async () => {
    const auth = await requireApiSession();
    if (auth.response) return auth.response;

    const limited = await enforceApiRateLimit({
      namespace: "api:v1:read",
      identifier: auth.session.user.id,
      rule: RATE_LIMIT_POLICIES.mobileApiRead,
    });
    if (limited) return limited;

    const { roomId } = await context.params;
    const member = await requireApiRoomMembership(auth.session.user.id, roomId);
    if (member.response) return member.response;

    const { searchParams } = new URL(request.url);
    const month = parseOptionalBillingMonth(searchParams.get("month"));
    if (month === null) {
      return jsonError("Invalid month format. Expected YYYY-MM.", 400);
    }

    const bills = await getRoomBillsDTO(member.membership.roomId, month, true);
    if (!bills) {
      return jsonError("Bills not found.", 404);
    }

    // Only the dashboard requests the web-equivalent cross-month overview.
    // Check membership and generate eligible current cycles first.
    const openBillCounts = searchParams.get("overview") === "1"
      ? await getRoomOpenBillCounts(member.membership.roomId)
      : undefined;
    return jsonOk({ bills, ...(openBillCounts ? { openBillCounts } : {}) });
  });
}

export async function POST(
  request: Request,
  context: { params: Promise<{ roomId: string }> }
) {
  return observeApiRoute("POST", "/api/v1/rooms/[roomId]/bills", async () => {
    const auth = await requireApiSession();
    if (auth.response) return auth.response;

    const limited = await enforceApiRateLimit({
      namespace: "api:v1:write",
      identifier: auth.session.user.id,
      rule: RATE_LIMIT_POLICIES.mobileApiWrite,
    });
    if (limited) return limited;

    const { roomId } = await context.params;
    const member = await requireApiRoomMembership(auth.session.user.id, roomId);
    if (member.response) return member.response;

    const parsed = await parseJsonObject(request);
    if (parsed.response) return parsed.response;

    const result = await createRecurringBillAction({
      ...(parsed.body as unknown as RecurringBillInput),
      roomId: member.membership.roomId,
    });
    return toActionResponse(result, 201);
  });
}
