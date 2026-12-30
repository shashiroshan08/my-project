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
import {
  confirmSettlementAction,
  rejectSettlementAction,
} from "@/features/expenses/actions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const decisionBodySchema = z.object({
  roomId: z.string().trim().min(1).max(100),
  action: z.enum(["confirm", "reject"]),
  decisionNote: z.string().trim().max(240).optional(),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ settlementId: string }> }
) {
  return observeApiRoute("POST", "/api/v1/settlements/[settlementId]/decision", async () => {
    const auth = await requireApiSession();
    if (auth.response) return auth.response;

    const limited = await enforceApiRateLimit({
      namespace: "api:v1:write",
      identifier: auth.session.user.id,
      rule: RATE_LIMIT_POLICIES.mobileApiWrite,
    });
    if (limited) return limited;

    const { settlementId: rawSettlementId } = await context.params;
    const settlementId = validateResourceId(rawSettlementId);
    if (!settlementId) {
      return jsonError("Invalid settlementId.", 400);
    }

    const parsed = await parseJsonObject(request);
    if (parsed.response) return parsed.response;

    const validated = decisionBodySchema.safeParse(parsed.body);
    if (!validated.success) {
      return jsonError(
        validated.error.issues[0]?.message ?? "Invalid settlement decision payload.",
        400
      );
    }

    const member = await requireApiRoomMembership(
      auth.session.user.id,
      validated.data.roomId
    );
    if (member.response) return member.response;

    const result =
      validated.data.action === "confirm"
        ? await confirmSettlementAction(
            member.membership.roomId,
            settlementId,
            validated.data.decisionNote
          )
        : await rejectSettlementAction(
            member.membership.roomId,
            settlementId,
            validated.data.decisionNote
          );

    return toActionResponse(result);
  });
}
