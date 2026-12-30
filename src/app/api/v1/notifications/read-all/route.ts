import { observeApiRoute } from "@/lib/observability/api-timing";
import {
  enforceApiRateLimit,
  requireApiSession,
  toActionResponse,
} from "@/lib/api/v1";
import { RATE_LIMIT_POLICIES } from "@/lib/security/rate-limit-core";
import { markAllNotificationsReadAction } from "@/features/notifications/actions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST() {
  return observeApiRoute("POST", "/api/v1/notifications/read-all", async () => {
    const auth = await requireApiSession();
    if (auth.response) return auth.response;

    const limited = await enforceApiRateLimit({
      namespace: "api:v1:write",
      identifier: auth.session.user.id,
      rule: RATE_LIMIT_POLICIES.mobileApiWrite,
    });
    if (limited) return limited;

    const result = await markAllNotificationsReadAction();
    return toActionResponse(result);
  });
}
