import { observeApiRoute } from "@/lib/observability/api-timing";
import {
  enforceApiRateLimit,
  jsonError,
  jsonOk,
  parseJsonObject,
  requireApiRoomMembership,
  requireApiSession,
  toActionResponse,
} from "@/lib/api/v1";
import { validateResourceId } from "@/lib/api/v1-core";
import { getExpenseDetailDTO } from "@/lib/dal/expenses";
import { RATE_LIMIT_POLICIES } from "@/lib/security/rate-limit-core";
import {
  deleteExpenseAction,
  updateExpenseAction,
} from "@/features/expenses/actions";
import type { UpdateExpenseInput } from "@/features/expenses/schemas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  _request: Request,
  context: { params: Promise<{ expenseId: string }> }
) {
  return observeApiRoute("GET", "/api/v1/expenses/[expenseId]", async () => {
    const auth = await requireApiSession();
    if (auth.response) return auth.response;

    const limited = await enforceApiRateLimit({
      namespace: "api:v1:read",
      identifier: auth.session.user.id,
      rule: RATE_LIMIT_POLICIES.mobileApiRead,
    });
    if (limited) return limited;

    const { expenseId: rawExpenseId } = await context.params;
    const expenseId = validateResourceId(rawExpenseId);
    if (!expenseId) {
      return jsonError("Invalid expenseId.", 400);
    }

    // DAL enforces requireRoomMember(session.user.id, row.roomId)
    const expense = await getExpenseDetailDTO(expenseId);
    if (!expense) {
      return jsonError("Expense not found.", 404);
    }

    return jsonOk({ expense });
  });
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ expenseId: string }> }
) {
  return observeApiRoute("PATCH", "/api/v1/expenses/[expenseId]", async () => {
    const auth = await requireApiSession();
    if (auth.response) return auth.response;

    const limited = await enforceApiRateLimit({
      namespace: "api:v1:write",
      identifier: auth.session.user.id,
      rule: RATE_LIMIT_POLICIES.mobileApiWrite,
    });
    if (limited) return limited;

    const { expenseId: rawExpenseId } = await context.params;
    const expenseId = validateResourceId(rawExpenseId);
    if (!expenseId) {
      return jsonError("Invalid expenseId.", 400);
    }

    const parsed = await parseJsonObject(request);
    if (parsed.response) return parsed.response;

    const roomId = typeof parsed.body.roomId === "string" ? parsed.body.roomId : "";
    const member = await requireApiRoomMembership(auth.session.user.id, roomId);
    if (member.response) return member.response;

    const result = await updateExpenseAction({
      ...(parsed.body as unknown as UpdateExpenseInput),
      roomId: member.membership.roomId,
      expenseId,
    });
    return toActionResponse(result);
  });
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ expenseId: string }> }
) {
  return observeApiRoute("DELETE", "/api/v1/expenses/[expenseId]", async () => {
    const auth = await requireApiSession();
    if (auth.response) return auth.response;

    const limited = await enforceApiRateLimit({
      namespace: "api:v1:write",
      identifier: auth.session.user.id,
      rule: RATE_LIMIT_POLICIES.mobileApiWrite,
    });
    if (limited) return limited;

    const { expenseId: rawExpenseId } = await context.params;
    const expenseId = validateResourceId(rawExpenseId);
    if (!expenseId) {
      return jsonError("Invalid expenseId.", 400);
    }

    const { searchParams } = new URL(request.url);
    let roomId = searchParams.get("roomId") ?? "";
    if (!roomId) {
      const parsed = await parseJsonObject(request).catch(() => null);
      if (parsed && !parsed.response && typeof parsed.body.roomId === "string") {
        roomId = parsed.body.roomId;
      }
    }

    const member = await requireApiRoomMembership(auth.session.user.id, roomId);
    if (member.response) return member.response;

    const result = await deleteExpenseAction(member.membership.roomId, expenseId);
    return toActionResponse(result);
  });
}
