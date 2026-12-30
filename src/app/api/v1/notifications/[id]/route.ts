import { observeApiRoute } from "@/lib/observability/api-timing";
import { z } from "zod";
import {
  enforceApiRateLimit,
  jsonError,
  parseJsonObject,
  requireApiSession,
  toActionResponse,
} from "@/lib/api/v1";
import { validateResourceId } from "@/lib/api/v1-core";
import { RATE_LIMIT_POLICIES } from "@/lib/security/rate-limit-core";
import { toggleNotificationReadAction } from "@/features/notifications/actions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const toggleBodySchema = z.object({
  read: z.boolean(),
});

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  return observeApiRoute("PATCH", "/api/v1/notifications/[id]", async () => {
    const auth = await requireApiSession();
    if (auth.response) return auth.response;

    const limited = await enforceApiRateLimit({
      namespace: "api:v1:write",
      identifier: auth.session.user.id,
      rule: RATE_LIMIT_POLICIES.mobileApiWrite,
    });
    if (limited) return limited;

    const { id: rawId } = await context.params;
    const id = validateResourceId(rawId);
    if (!id) {
      return jsonError("Invalid notification id.", 400);
    }

    const parsed = await parseJsonObject(request);
    if (parsed.response) return parsed.response;

    const validated = toggleBodySchema.safeParse(parsed.body);
    if (!validated.success) {
      return jsonError("Boolean 'read' field is required.", 400);
    }

    const result = await toggleNotificationReadAction({
      id,
      read: validated.data.read,
    });
    return toActionResponse(result);
  });
}
