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
  archiveChoreAction,
  updateChoreAction,
} from "@/features/chores/actions";
import type { UpdateChoreInput } from "@/features/chores/schemas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ choreId: string }> }
) {
  return observeApiRoute("PATCH", "/api/v1/chores/[choreId]", async () => {
    const auth = await requireApiSession();
    if (auth.response) return auth.response;

    const limited = await enforceApiRateLimit({
      namespace: "api:v1:write",
      identifier: auth.session.user.id,
      rule: RATE_LIMIT_POLICIES.mobileApiWrite,
    });
    if (limited) return limited;

    const { choreId: rawChoreId } = await context.params;
    const choreId = validateResourceId(rawChoreId);
    if (!choreId) {
      return jsonError("Invalid choreId.", 400);
    }

    const parsed = await parseJsonObject(request);
    if (parsed.response) return parsed.response;

    const roomId = typeof parsed.body.roomId === "string" ? parsed.body.roomId : "";
    const member = await requireApiRoomMembership(auth.session.user.id, roomId);
    if (member.response) return member.response;

    const result = await updateChoreAction({
      ...(parsed.body as unknown as UpdateChoreInput),
      roomId: member.membership.roomId,
      choreId,
    });
    return toActionResponse(result);
  });
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ choreId: string }> }
) {
  return observeApiRoute("DELETE", "/api/v1/chores/[choreId]", async () => {
    const auth = await requireApiSession();
    if (auth.response) return auth.response;

    const limited = await enforceApiRateLimit({
      namespace: "api:v1:write",
      identifier: auth.session.user.id,
      rule: RATE_LIMIT_POLICIES.mobileApiWrite,
    });
    if (limited) return limited;

    const { choreId: rawChoreId } = await context.params;
    const choreId = validateResourceId(rawChoreId);
    if (!choreId) {
      return jsonError("Invalid choreId.", 400);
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

    const result = await archiveChoreAction(member.membership.roomId, choreId);
    return toActionResponse(result);
  });
}
