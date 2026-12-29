import {
  enforceApiRateLimit,
  jsonError,
  jsonOk,
  requireApiSession,
} from "@/lib/api/v1";
import { RATE_LIMIT_POLICIES } from "@/lib/security/rate-limit-core";
import { getDeletionStatusAction } from "@/features/profile/actions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const auth = await requireApiSession();
  if (auth.response) return auth.response;

  const limited = await enforceApiRateLimit({
    namespace: "api:v1:read",
    identifier: auth.session.user.id,
    rule: RATE_LIMIT_POLICIES.mobileApiRead,
  });
  if (limited) return limited;

  const result = await getDeletionStatusAction();
  if (!result.ok || !result.status) {
    return jsonError("Could not check account deletion status.", 500);
  }

  return jsonOk({ status: result.status });
}
