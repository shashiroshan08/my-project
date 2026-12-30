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
import { getRoomChoresDTO } from "@/lib/dal/chores";
import { RATE_LIMIT_POLICIES } from "@/lib/security/rate-limit-core";
import { createChoreAction } from "@/features/chores/actions";
import type { ChoreInput } from "@/features/chores/schemas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  _request: Request,
  context: { params: Promise<{ roomId: string }> }
) {
  return observeApiRoute("GET", "/api/v1/rooms/[roomId]/chores", async () => {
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

    const chores = await getRoomChoresDTO(member.membership.roomId);
    if (!chores) {
      return jsonError("Household tasks not found.", 404);
    }

    return jsonOk({ chores });
  });
}

export async function POST(
  request: Request,
  context: { params: Promise<{ roomId: string }> }
) {
  return observeApiRoute("POST", "/api/v1/rooms/[roomId]/chores", async () => {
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

    const result = await createChoreAction({
      ...(parsed.body as unknown as ChoreInput),
      roomId: member.membership.roomId,
    });
    return toActionResponse(result, 201);
  });
}
