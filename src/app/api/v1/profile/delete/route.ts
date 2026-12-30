import { observeApiRoute } from "@/lib/observability/api-timing";
import { z } from "zod";
import {
  enforceApiRateLimit,
  jsonError,
  parseJsonObject,
  requireApiSession,
  toActionResponse,
} from "@/lib/api/v1";
import { RATE_LIMIT_POLICIES } from "@/lib/security/rate-limit-core";
import { deleteAccountAction } from "@/features/profile/actions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const deleteBodySchema = z.object({
  confirmText: z.string().trim().min(1).max(32),
  currentPassword: z.string().max(128).optional(),
});

export async function POST(request: Request) {
  return observeApiRoute("POST", "/api/v1/profile/delete", async () => {
    const auth = await requireApiSession();
    if (auth.response) return auth.response;

    // Tighter accountDelete rate limit is also enforced inside deleteAccountAction
    const limited = await enforceApiRateLimit({
      namespace: "api:v1:write",
      identifier: auth.session.user.id,
      rule: RATE_LIMIT_POLICIES.mobileApiWrite,
    });
    if (limited) return limited;

    const parsed = await parseJsonObject(request);
    if (parsed.response) return parsed.response;

    const validated = deleteBodySchema.safeParse(parsed.body);
    if (!validated.success) {
      return jsonError(
        validated.error.issues[0]?.message ?? "Invalid account deletion payload.",
        400
      );
    }

    const result = await deleteAccountAction(validated.data);
    return toActionResponse(result);
  });
}
