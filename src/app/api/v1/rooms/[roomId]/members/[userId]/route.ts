import { observeApiRoute } from "@/lib/observability/api-timing";
import { z } from "zod";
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
  removeMemberAction,
  updateMemberRoleAction,
} from "@/features/rooms/actions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const updateRoleBodySchema = z.object({
  role: z.enum(["ADMIN", "MEMBER"]),
});

export async function PATCH(
  request: Request,
  context: { params: Promise<{ roomId: string; userId: string }> }
) {
  return observeApiRoute("PATCH", "/api/v1/rooms/[roomId]/members/[userId]", async () => {
    const auth = await requireApiSession();
    if (auth.response) return auth.response;

    const limited = await enforceApiRateLimit({
      namespace: "api:v1:write",
      identifier: auth.session.user.id,
      rule: RATE_LIMIT_POLICIES.mobileApiWrite,
    });
    if (limited) return limited;

    const { roomId, userId: rawUserId } = await context.params;
    const member = await requireApiRoomMembership(auth.session.user.id, roomId);
    if (member.response) return member.response;

    const targetUserId = validateResourceId(rawUserId);
    if (!targetUserId) {
      return jsonError("Invalid userId.", 400);
    }

    const parsed = await parseJsonObject(request);
    if (parsed.response) return parsed.response;

    const validated = updateRoleBodySchema.safeParse(parsed.body);
    if (!validated.success) {
      return jsonError("Role must be ADMIN or MEMBER.", 400);
    }

    const result = await updateMemberRoleAction(
      member.membership.roomId,
      targetUserId,
      validated.data.role
    );
    return toActionResponse(result);
  });
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ roomId: string; userId: string }> }
) {
  return observeApiRoute("DELETE", "/api/v1/rooms/[roomId]/members/[userId]", async () => {
    const auth = await requireApiSession();
    if (auth.response) return auth.response;

    const limited = await enforceApiRateLimit({
      namespace: "api:v1:write",
      identifier: auth.session.user.id,
      rule: RATE_LIMIT_POLICIES.mobileApiWrite,
    });
    if (limited) return limited;

    const { roomId, userId: rawUserId } = await context.params;
    const member = await requireApiRoomMembership(auth.session.user.id, roomId);
    if (member.response) return member.response;

    const targetUserId = validateResourceId(rawUserId);
    if (!targetUserId) {
      return jsonError("Invalid userId.", 400);
    }

    const result = await removeMemberAction(
      member.membership.roomId,
      targetUserId
    );
    return toActionResponse(result);
  });
}
