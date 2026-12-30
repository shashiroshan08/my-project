import { observeApiRoute } from "@/lib/observability/api-timing";
import {
  enforceApiRateLimit,
  jsonError,
  jsonOk,
  requireApiRoomMembership,
  requireApiSession,
} from "@/lib/api/v1";
import { parseAnalyticsPeriod } from "@/lib/api/v1-core";
import { getRoomAnalyticsDTO } from "@/lib/dal/analytics";
import { RATE_LIMIT_POLICIES } from "@/lib/security/rate-limit-core";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  context: { params: Promise<{ roomId: string }> }
) {
  return observeApiRoute("GET", "/api/v1/rooms/[roomId]/analytics", async () => {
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

    const { searchParams } = new URL(request.url);
    const period = parseAnalyticsPeriod(searchParams.get("period"));

    const analytics = await getRoomAnalyticsDTO(member.membership.roomId, period);
    if (!analytics) {
      return jsonError("Analytics not found.", 404);
    }

    return jsonOk({ analytics });
  });
}
