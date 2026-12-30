import { observeApiRoute } from "@/lib/observability/api-timing";
import {
  enforceApiRateLimit,
  jsonError,
  jsonOk,
  requireApiRoomMembership,
  requireApiSession,
} from "@/lib/api/v1";
import { validateResourceId } from "@/lib/api/v1-core";
import { getAssistantThreadByIdDTO } from "@/lib/dal/assistant";
import { RATE_LIMIT_POLICIES } from "@/lib/security/rate-limit-core";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  _request: Request,
  context: { params: Promise<{ roomId: string; threadId: string }> }
) {
  return observeApiRoute("GET", "/api/v1/rooms/[roomId]/assistant/threads/[threadId]", async () => {
    const auth = await requireApiSession();
    if (auth.response) return auth.response;

    const limited = await enforceApiRateLimit({
      namespace: "api:v1:read",
      identifier: auth.session.user.id,
      rule: RATE_LIMIT_POLICIES.mobileApiRead,
    });
    if (limited) return limited;

    const { roomId, threadId: rawThreadId } = await context.params;
    const member = await requireApiRoomMembership(auth.session.user.id, roomId);
    if (member.response) return member.response;

    const threadId = validateResourceId(rawThreadId);
    if (!threadId) {
      return jsonError("Invalid threadId.", 400);
    }

    // DAL verifies thread belongs to BOTH session.user.id AND roomId
    const thread = await getAssistantThreadByIdDTO(
      member.membership.roomId,
      threadId
    );
    if (!thread) {
      return jsonError("Conversation thread not found.", 404);
    }

    return jsonOk({ thread });
  });
}
