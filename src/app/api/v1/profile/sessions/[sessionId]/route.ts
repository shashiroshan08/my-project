import { observeApiRoute } from "@/lib/observability/api-timing";
import {
  enforceApiRateLimit,
  jsonError,
  requireApiSession,
  toActionResponse,
} from "@/lib/api/v1";
import { validateResourceId } from "@/lib/api/v1-core";
import { RATE_LIMIT_POLICIES } from "@/lib/security/rate-limit-core";
import { revokeSessionAction } from "@/features/profile/actions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ sessionId: string }> }
) {
  return observeApiRoute("DELETE", "/api/v1/profile/sessions/[sessionId]", async () => {
    const auth = await requireApiSession();
    if (auth.response) return auth.response;

    const limited = await enforceApiRateLimit({
      namespace: "api:v1:write",
      identifier: auth.session.user.id,
      rule: RATE_LIMIT_POLICIES.mobileApiWrite,
    });
    if (limited) return limited;

    const { sessionId: rawSessionId } = await context.params;
    const sessionId = validateResourceId(rawSessionId);
    if (!sessionId) {
      return jsonError("Invalid sessionId.", 400);
    }

    const result = await revokeSessionAction(sessionId);
    return toActionResponse(result);
  });
}
