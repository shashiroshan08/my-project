import { observeApiRoute } from "@/lib/observability/api-timing";
import {
  enforceApiRateLimit,
  jsonError,
  jsonOk,
  parseJsonObject,
  requireApiSession,
  toActionResponse,
} from "@/lib/api/v1";
import { getCurrentProfileDTO } from "@/lib/dal/profile";
import { RATE_LIMIT_POLICIES } from "@/lib/security/rate-limit-core";
import { updateProfileAction } from "@/features/profile/actions";
import type { UpdateProfileInput } from "@/features/auth/schemas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  return observeApiRoute("GET", "/api/v1/profile", async () => {
    const auth = await requireApiSession();
    if (auth.response) return auth.response;

    const limited = await enforceApiRateLimit({
      namespace: "api:v1:read",
      identifier: auth.session.user.id,
      rule: RATE_LIMIT_POLICIES.mobileApiRead,
    });
    if (limited) return limited;

    const profile = await getCurrentProfileDTO();
    if (!profile) {
      return jsonError("Profile not found.", 404);
    }

    return jsonOk({ profile });
  });
}

export async function PATCH(request: Request) {
  return observeApiRoute("PATCH", "/api/v1/profile", async () => {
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

    const result = await updateProfileAction(
      parsed.body as unknown as UpdateProfileInput
    );
    return toActionResponse(result);
  });
}
