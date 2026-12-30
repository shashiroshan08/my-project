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
import { getRoomDetailDTO } from "@/lib/dal/rooms";
import { RATE_LIMIT_POLICIES } from "@/lib/security/rate-limit-core";
import {
  archiveRoomAction,
  updateRoomAction,
} from "@/features/rooms/actions";
import type { UpdateRoomInput } from "@/features/rooms/schemas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  _request: Request,
  context: { params: Promise<{ roomId: string }> }
) {
  return observeApiRoute("GET", "/api/v1/rooms/[roomId]", async () => {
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

    const room = await getRoomDetailDTO(member.membership.roomId);
    if (!room) {
      return jsonError("Room not found.", 404);
    }

    return jsonOk({ room });
  });
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ roomId: string }> }
) {
  return observeApiRoute("PATCH", "/api/v1/rooms/[roomId]", async () => {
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

    const result = await updateRoomAction({
      ...(parsed.body as unknown as UpdateRoomInput),
      roomId: member.membership.roomId,
    });
    return toActionResponse(result);
  });
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ roomId: string }> }
) {
  return observeApiRoute("DELETE", "/api/v1/rooms/[roomId]", async () => {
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

    const result = await archiveRoomAction(member.membership.roomId);
    return toActionResponse(result);
  });
}
