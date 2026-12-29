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
}
