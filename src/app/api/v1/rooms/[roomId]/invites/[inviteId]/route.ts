import { observeApiRoute } from "@/lib/observability/api-timing";
import {
  enforceApiRateLimit,
  jsonError,
  requireApiRoomMembership,
  requireApiSession,
  toActionResponse,
} from "@/lib/api/v1";
import { validateResourceId } from "@/lib/api/v1-core";
import { RATE_LIMIT_POLICIES } from "@/lib/security/rate-limit-core";
import { revokeInviteAction } from "@/features/rooms/actions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ roomId: string; inviteId: string }> }
) {
  return observeApiRoute("DELETE", "/api/v1/rooms/[roomId]/invites/[inviteId]", async () => {
    const auth = await requireApiSession();
    if (auth.response) return auth.response;

    const limited = await enforceApiRateLimit({
      namespace: "api:v1:write",
      identifier: auth.session.user.id,
      rule: RATE_LIMIT_POLICIES.mobileApiWrite,
    });
    if (limited) return limited;

    const { roomId, inviteId: rawInviteId } = await context.params;
    const member = await requireApiRoomMembership(auth.session.user.id, roomId);
    if (member.response) return member.response;

    const inviteId = validateResourceId(rawInviteId);
    if (!inviteId) {
      return jsonError("Invalid inviteId.", 400);
    }

    const result = await revokeInviteAction(member.membership.roomId, inviteId);
    return toActionResponse(result);
  });
}
