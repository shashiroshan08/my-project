import { observeApiRoute } from "@/lib/observability/api-timing";
import { z } from "zod";
import {
  enforceApiRateLimit,
  jsonError,
  parseJsonObject,
  requireApiRoomMembership,
  requireApiSession,
  toActionResponse,
} from "@/lib/api/v1";
import { RATE_LIMIT_POLICIES } from "@/lib/security/rate-limit-core";
import { transferOwnershipAction } from "@/features/rooms/actions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const transferBodySchema = z.object({
  targetUserId: z.string().trim().min(1, "targetUserId is required.").max(100),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ roomId: string }> }
) {
  return observeApiRoute("POST", "/api/v1/rooms/[roomId]/transfer-ownership", async () => {
    const auth = await requireApiSession();
    if (auth.response) return auth.response;

    const limited = await enforceApiRateLimit({
      namespace: "api:v1:write",
      identifier: auth.session.user.id,
      rule: RATE_LIMIT_POLICIES.mobileApiWrite,
    });
    if (limited) return limited;

    const { roomId } = await context.params;
    const member = await requireApiRoomMembership(auth.session.user.id, roomId);
    if (member.response) return member.response;

    const parsed = await parseJsonObject(request);
    if (parsed.response) return parsed.response;

    const validated = transferBodySchema.safeParse(parsed.body);
    if (!validated.success) {
      return jsonError(
        validated.error.issues[0]?.message ?? "Invalid targetUserId.",
        400
      );
    }

    const result = await transferOwnershipAction(
      member.membership.roomId,
      validated.data.targetUserId
    );
    return toActionResponse(result);
  });
}
