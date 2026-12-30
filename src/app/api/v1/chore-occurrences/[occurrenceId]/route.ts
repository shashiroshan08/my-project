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
  completeChoreOccurrenceAction,
  reassignChoreOccurrenceAction,
  reopenChoreOccurrenceAction,
  setChoreOccurrenceInProgressAction,
} from "@/features/chores/actions";
import { choreCompletionExpenseSchema } from "@/features/chores/schemas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const occurrenceBodySchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("complete"),
    roomId: z.string().trim().min(1).max(100),
    note: z.string().trim().max(300).optional(),
    optionalExpense: choreCompletionExpenseSchema.optional(),
  }),
  z.object({
    action: z.literal("in-progress"),
    roomId: z.string().trim().min(1).max(100),
    inProgress: z.boolean(),
  }),
  z.object({
    action: z.literal("reopen"),
    roomId: z.string().trim().min(1).max(100),
  }),
  z.object({
    action: z.literal("reassign"),
    roomId: z.string().trim().min(1).max(100),
    assigneeUserId: z.string().trim().min(1).max(100),
    assigneeIds: z.array(z.string().trim().min(1).max(100)).max(20).optional(),
  }),
]);

export async function POST(
  request: Request,
  context: { params: Promise<{ occurrenceId: string }> }
) {
  return observeApiRoute("POST", "/api/v1/chore-occurrences/[occurrenceId]", async () => {
    const auth = await requireApiSession();
    if (auth.response) return auth.response;

    const limited = await enforceApiRateLimit({
      namespace: "api:v1:write",
      identifier: auth.session.user.id,
      rule: RATE_LIMIT_POLICIES.mobileApiWrite,
    });
    if (limited) return limited;

    const { occurrenceId: rawOccurrenceId } = await context.params;
    const occurrenceId = validateResourceId(rawOccurrenceId);
    if (!occurrenceId) {
      return jsonError("Invalid occurrenceId.", 400);
    }

    const parsed = await parseJsonObject(request);
    if (parsed.response) return parsed.response;

    const validated = occurrenceBodySchema.safeParse(parsed.body);
    if (!validated.success) {
      return jsonError(
        validated.error.issues[0]?.message ?? "Invalid task occurrence action.",
        400
      );
    }

    const payload = validated.data;
    const member = await requireApiRoomMembership(
      auth.session.user.id,
      payload.roomId
    );
    if (member.response) return member.response;

    switch (payload.action) {
      case "complete":
        return toActionResponse(
          await completeChoreOccurrenceAction(
            member.membership.roomId,
            occurrenceId,
            payload.note,
            payload.optionalExpense
          )
        );
      case "in-progress":
        return toActionResponse(
          await setChoreOccurrenceInProgressAction(
            member.membership.roomId,
            occurrenceId,
            payload.inProgress
          )
        );
      case "reopen":
        return toActionResponse(
          await reopenChoreOccurrenceAction(member.membership.roomId, occurrenceId)
        );
      case "reassign":
        return toActionResponse(
          await reassignChoreOccurrenceAction(
            member.membership.roomId,
            occurrenceId,
            payload.assigneeUserId,
            payload.assigneeIds
          )
        );
    }
  });
}
