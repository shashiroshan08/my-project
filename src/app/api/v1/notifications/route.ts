import { observeApiRoute } from "@/lib/observability/api-timing";
import {
  enforceApiRateLimit,
  jsonOk,
  requireApiSession,
} from "@/lib/api/v1";
import { parsePaginationParams } from "@/lib/api/v1-core";
import {
  getNotificationsPageForUser,
  getUnreadNotificationCount,
} from "@/lib/dal/notifications";
import { RATE_LIMIT_POLICIES } from "@/lib/security/rate-limit-core";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return observeApiRoute("GET", "/api/v1/notifications", async () => {
    const auth = await requireApiSession();
    if (auth.response) return auth.response;

    const limited = await enforceApiRateLimit({
      namespace: "api:v1:read",
      identifier: auth.session.user.id,
      rule: RATE_LIMIT_POLICIES.mobileApiRead,
    });
    if (limited) return limited;

    const { searchParams } = new URL(request.url);
    const { offset, limit } = parsePaginationParams(
      searchParams.get("offset"),
      searchParams.get("limit")
    );

    const [page, unreadCount] = await Promise.all([
      getNotificationsPageForUser(auth.session.user.id, { offset, limit }),
      getUnreadNotificationCount(),
    ]);

    return jsonOk({ ...page, unreadCount });
  });
}
