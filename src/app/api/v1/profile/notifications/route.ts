import { observeApiRoute } from "@/lib/observability/api-timing";
import {
  enforceApiRateLimit,
  parseJsonObject,
  requireApiSession,
  toActionResponse,
} from "@/lib/api/v1";
import { RATE_LIMIT_POLICIES } from "@/lib/security/rate-limit-core";
import { updateNotificationPrefsAction } from "@/features/profile/actions";
import type { NotificationPrefsInput } from "@/features/auth/schemas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function PATCH(request: Request) {
  return observeApiRoute("PATCH", "/api/v1/profile/notifications", async () => {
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

    const result = await updateNotificationPrefsAction(
      parsed.body as unknown as NotificationPrefsInput
    );
    return toActionResponse(result);
  });
}
