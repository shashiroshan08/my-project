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
import { joinRoomByInviteAction } from "@/features/rooms/actions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const joinBodySchema = z.object({
  code: z.string().trim().min(1, "Invite code is required.").max(100),
});

export async function POST(request: Request) {
  return observeApiRoute("POST", "/api/v1/invites/join", async () => {
    const auth = await requireApiSession();
    if (auth.response) return auth.response;

    // Tighter inviteJoin rate limit is also enforced inside joinRoomByInviteAction
    const limited = await enforceApiRateLimit({
      namespace: "api:v1:write",
      identifier: auth.session.user.id,
      rule: RATE_LIMIT_POLICIES.mobileApiWrite,
    });
    if (limited) return limited;

    const parsed = await parseJsonObject(request);
    if (parsed.response) return parsed.response;

    const validated = joinBodySchema.safeParse(parsed.body);
    if (!validated.success) {
      return jsonError(
        validated.error.issues[0]?.message ?? "Invalid invite code.",
        400
      );
    }

    const result = await joinRoomByInviteAction(validated.data.code);
    return toActionResponse(result);
  });
}
