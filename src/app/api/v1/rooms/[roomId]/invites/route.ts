import { observeApiRoute } from "@/lib/observability/api-timing";
import {
  enforceApiRateLimit,
  parseJsonObject,
  requireApiRoomMembership,
  requireApiSession,
  toActionResponse,
} from "@/lib/api/v1";
import { RATE_LIMIT_POLICIES } from "@/lib/security/rate-limit-core";
import { createInviteAction } from "@/features/rooms/actions";
import type { CreateInviteInput } from "@/features/rooms/schemas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(
  request: Request,
  context: { params: Promise<{ roomId: string }> }
) {
  return observeApiRoute("POST", "/api/v1/rooms/[roomId]/invites", async () => {
    const auth = await requireApiSession();
    if (auth.response) return auth.response;

    // Tighter inviteCreate rate limit is also enforced inside createInviteAction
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

    const result = await createInviteAction({
      ...(parsed.body as unknown as CreateInviteInput),
      roomId: member.membership.roomId,
    });
    return toActionResponse(result, 201);
  });
}
