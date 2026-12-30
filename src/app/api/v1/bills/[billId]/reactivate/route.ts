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
import { validateResourceId } from "@/lib/api/v1-core";
import { RATE_LIMIT_POLICIES } from "@/lib/security/rate-limit-core";
import { reactivateRecurringBillAction } from "@/features/bills/actions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const reactivateBodySchema = z.object({
  roomId: z.string().trim().min(1).max(100),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ billId: string }> }
) {
  return observeApiRoute("POST", "/api/v1/bills/[billId]/reactivate", async () => {
    const auth = await requireApiSession();
    if (auth.response) return auth.response;

    const limited = await enforceApiRateLimit({
      namespace: "api:v1:write",
      identifier: auth.session.user.id,
      rule: RATE_LIMIT_POLICIES.mobileApiWrite,
    });
    if (limited) return limited;

    const { billId: rawBillId } = await context.params;
    const billId = validateResourceId(rawBillId);
    if (!billId) {
      return jsonError("Invalid billId.", 400);
    }

    const parsed = await parseJsonObject(request);
    if (parsed.response) return parsed.response;

    const validated = reactivateBodySchema.safeParse(parsed.body);
    if (!validated.success) {
      return jsonError("roomId is required.", 400);
    }

    const member = await requireApiRoomMembership(
      auth.session.user.id,
      validated.data.roomId
    );
    if (member.response) return member.response;

    const result = await reactivateRecurringBillAction(
      member.membership.roomId,
      billId
    );
    return toActionResponse(result);
  });
}
