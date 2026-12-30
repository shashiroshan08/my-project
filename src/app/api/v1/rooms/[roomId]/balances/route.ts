import { observeApiRoute } from "@/lib/observability/api-timing";
import {
  enforceApiRateLimit,
  jsonError,
  jsonOk,
  requireApiRoomMembership,
  requireApiSession,
} from "@/lib/api/v1";
import { getRoomBalancesDTO } from "@/lib/dal/expenses";
import { RATE_LIMIT_POLICIES } from "@/lib/security/rate-limit-core";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  _request: Request,
  context: { params: Promise<{ roomId: string }> }
) {
  return observeApiRoute("GET", "/api/v1/rooms/[roomId]/balances", async () => {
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

    const balances = await getRoomBalancesDTO(member.membership.roomId);
    if (!balances) {
      return jsonError("Balances not found.", 404);
    }

    return jsonOk({ balances });
  });
}
