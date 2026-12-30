import { observeApiRoute } from "@/lib/observability/api-timing";
import {
  enforceApiRateLimit,
  jsonError,
  parseJsonObject,
  requireApiRoomMembership,
  requireApiSession,
  toActionResponse,
} from "@/lib/api/v1";
import { validateResourceId } from "@/lib/api/v1-core";
import { RATE_LIMIT_POLICIES } from "@/lib/security/rate-limit-core";
import {
  archiveRecurringBillAction,
  updateRecurringBillAction,
} from "@/features/bills/actions";
import type { UpdateRecurringBillInput } from "@/features/bills/schemas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ billId: string }> }
) {
  return observeApiRoute("PATCH", "/api/v1/bills/[billId]", async () => {
    const auth = await requireApiSession();
    if (auth.response) return auth.response;

    const limited = await enforceApiRateLimit({
      namespace: "api:v1:write",
      identifier: auth.session.user.id,
      rule: RATE_LIMIT_POLICIES.mobileApiWrite,
    });
    if (limited) return limited;

    const { billId: rawBillId } = await context.params;
    const billId = validateResourceId(rawBillId);
    if (!billId) {
      return jsonError("Invalid billId.", 400);
    }

    const parsed = await parseJsonObject(request);
    if (parsed.response) return parsed.response;

    const roomId = typeof parsed.body.roomId === "string" ? parsed.body.roomId : "";
    const member = await requireApiRoomMembership(auth.session.user.id, roomId);
    if (member.response) return member.response;

    const result = await updateRecurringBillAction({
      ...(parsed.body as unknown as UpdateRecurringBillInput),
      roomId: member.membership.roomId,
      billId,
    });
    return toActionResponse(result);
  });
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ billId: string }> }
) {
  return observeApiRoute("DELETE", "/api/v1/bills/[billId]", async () => {
    const auth = await requireApiSession();
    if (auth.response) return auth.response;

    const limited = await enforceApiRateLimit({
      namespace: "api:v1:write",
      identifier: auth.session.user.id,
      rule: RATE_LIMIT_POLICIES.mobileApiWrite,
    });
    if (limited) return limited;

    const { billId: rawBillId } = await context.params;
    const billId = validateResourceId(rawBillId);
    if (!billId) {
      return jsonError("Invalid billId.", 400);
    }

    const { searchParams } = new URL(request.url);
    let roomId = searchParams.get("roomId") ?? "";
    if (!roomId) {
      const parsed = await parseJsonObject(request).catch(() => null);
      if (parsed && !parsed.response && typeof parsed.body.roomId === "string") {
        roomId = parsed.body.roomId;
      }
    }

    const member = await requireApiRoomMembership(auth.session.user.id, roomId);
    if (member.response) return member.response;

    const result = await archiveRecurringBillAction(
      member.membership.roomId,
      billId
    );
    return toActionResponse(result);
  });
}
