import { observeApiRoute } from "@/lib/observability/api-timing";
import {
  enforceApiRateLimit,
  jsonOk,
  parseJsonObject,
  requireApiSession,
  toActionResponse,
} from "@/lib/api/v1";
import { getActiveRoomId, getUserRoomsDTO } from "@/lib/dal/rooms";
import { RATE_LIMIT_POLICIES } from "@/lib/security/rate-limit-core";
import {
  createRoomAction,
  type RoomActionResult,
} from "@/features/rooms/actions";
import type { CreateRoomInput } from "@/features/rooms/schemas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  return observeApiRoute("GET", "/api/v1/rooms", async () => {
    const auth = await requireApiSession();
    if (auth.response) return auth.response;

    const limited = await enforceApiRateLimit({
      namespace: "api:v1:read",
      identifier: auth.session.user.id,
      rule: RATE_LIMIT_POLICIES.mobileApiRead,
    });
    if (limited) return limited;

    const [rooms, activeRoomId] = await Promise.all([
      getUserRoomsDTO(),
      getActiveRoomId(),
    ]);

    return jsonOk({ rooms, activeRoomId });
  });
}

export async function POST(request: Request) {
  return observeApiRoute("POST", "/api/v1/rooms", async () => {
    const auth = await requireApiSession();
    if (auth.response) return auth.response;

    const limited = await enforceApiRateLimit({
      namespace: "api:v1:write",
      identifier: auth.session.user.id,
      rule: RATE_LIMIT_POLICIES.mobileApiWrite,
    });
    if (limited) return limited;

    const parsed = await parseJsonObject(request);
    if (parsed.response) return parsed.response;

    const result: RoomActionResult<{ roomId: string }> = await createRoomAction(
      parsed.body as unknown as CreateRoomInput
    );
    return toActionResponse(result, 201);
  });
}
