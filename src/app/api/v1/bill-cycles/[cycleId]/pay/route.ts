import { observeApiRoute } from "@/lib/observability/api-timing";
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
import { payBillCycleAction } from "@/features/bills/actions";
import type { PayBillCycleInput } from "@/features/bills/schemas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(
  request: Request,
  context: { params: Promise<{ cycleId: string }> }
) {
  return observeApiRoute("POST", "/api/v1/bill-cycles/[cycleId]/pay", async () => {
    const auth = await requireApiSession();
    if (auth.response) return auth.response;

    const limited = await enforceApiRateLimit({
      namespace: "api:v1:write",
      identifier: auth.session.user.id,
      rule: RATE_LIMIT_POLICIES.mobileApiWrite,
    });
    if (limited) return limited;

    const { cycleId: rawCycleId } = await context.params;
    const cycleId = validateResourceId(rawCycleId);
    if (!cycleId) {
      return jsonError("Invalid cycleId.", 400);
    }

    const parsed = await parseJsonObject(request);
    if (parsed.response) return parsed.response;

    const roomId = typeof parsed.body.roomId === "string" ? parsed.body.roomId : "";
    const member = await requireApiRoomMembership(auth.session.user.id, roomId);
    if (member.response) return member.response;

    const result = await payBillCycleAction({
      ...(parsed.body as unknown as PayBillCycleInput),
      roomId: member.membership.roomId,
      cycleId,
    });
    return toActionResponse(result);
  });
}
