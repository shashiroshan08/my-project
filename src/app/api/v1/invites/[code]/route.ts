import { observeApiRoute } from "@/lib/observability/api-timing";
import {
  enforceApiRateLimit,
  jsonError,
  jsonOk,
} from "@/lib/api/v1";
import { extractClientIp, validateResourceId } from "@/lib/api/v1-core";
import { getInvitePreviewDTO } from "@/lib/dal/rooms";
import { isAuthConfigured } from "@/lib/env";
import { RATE_LIMIT_POLICIES } from "@/lib/security/rate-limit-core";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Public invite preview endpoint matching `/invite/[code]` on the website.
 * Strictly rate-limited by SHA-256-hashed client IP. Never exposes member lists or secrets.
 */
export async function GET(
  request: Request,
  context: { params: Promise<{ code: string }> }
) {
  return observeApiRoute("GET", "/api/v1/invites/[code]", async () => {
    if (!isAuthConfigured()) {
      return jsonError("Service is not configured.", 503);
    }

    const limited = await enforceApiRateLimit({
      namespace: "api:v1:invite-preview",
      identifier: extractClientIp(request),
      rule: RATE_LIMIT_POLICIES.mobileApiRead,
    });
    if (limited) return limited;

    const { code: rawCode } = await context.params;
    const code = validateResourceId(rawCode);
    if (!code) {
      return jsonError("Invalid invite code.", 400);
    }

    const preview = await getInvitePreviewDTO(code);
    return jsonOk({ invite: preview });
  });
}
