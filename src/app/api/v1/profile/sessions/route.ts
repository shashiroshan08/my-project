import { observeApiRoute } from "@/lib/observability/api-timing";
import {
  enforceApiRateLimit,
  jsonOk,
  requireApiSession,
  toActionResponse,
} from "@/lib/api/v1";
import { getActiveSessionsDTO } from "@/lib/dal/profile";
import { RATE_LIMIT_POLICIES } from "@/lib/security/rate-limit-core";
import { revokeOtherSessionsAction } from "@/features/profile/actions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  return observeApiRoute("GET", "/api/v1/profile/sessions", async () => {
    const auth = await requireApiSession();
    if (auth.response) return auth.response;

    const limited = await enforceApiRateLimit({
      namespace: "api:v1:read",
      identifier: auth.session.user.id,
      rule: RATE_LIMIT_POLICIES.mobileApiRead,
    });
    if (limited) return limited;

    const sessions = await getActiveSessionsDTO();
    return jsonOk({ sessions });
  });
}

export async function DELETE() {
  return observeApiRoute("DELETE", "/api/v1/profile/sessions", async () => {
    const auth = await requireApiSession();
    if (auth.response) return auth.response;

    const limited = await enforceApiRateLimit({
      namespace: "api:v1:write",
      identifier: auth.session.user.id,
      rule: RATE_LIMIT_POLICIES.mobileApiWrite,
    });
    if (limited) return limited;

    const result = await revokeOtherSessionsAction();
    return toActionResponse(result);
  });
}
