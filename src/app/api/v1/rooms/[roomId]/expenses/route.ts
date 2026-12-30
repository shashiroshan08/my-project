import { observeApiRoute } from "@/lib/observability/api-timing";
import {
  enforceApiRateLimit,
  jsonOk,
  parseJsonObject,
  requireApiRoomMembership,
  requireApiSession,
  toActionResponse,
} from "@/lib/api/v1";
import { getRoomExpensesDTO } from "@/lib/dal/expenses";
import { RATE_LIMIT_POLICIES } from "@/lib/security/rate-limit-core";
import { createExpenseAction } from "@/features/expenses/actions";
import type { ExpenseInput } from "@/features/expenses/schemas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  context: { params: Promise<{ roomId: string }> }
) {
  return observeApiRoute("GET", "/api/v1/rooms/[roomId]/expenses", async () => {
    const auth = await requireApiSession();
    if (auth.response) return auth.response;

    const limited = await enforceApiRateLimit({
      namespace: "api:v1:read",
      identifier: auth.session.user.id,
      rule: RATE_LIMIT_POLICIES.mobileApiRead,
    });
    if (limited) return limited;

    const { roomId } = await context.params;
    const member = await requireApiRoomMembership(auth.session.user.id, roomId);
    if (member.response) return member.response;

    // Opt-in compact dashboard read; existing clients get the complete expense list.
    const view = new URL(request.url).searchParams.get("view");
    const expenses = view === "recent"
      ? await getRoomExpensesDTO(member.membership.roomId, 4)
      : await getRoomExpensesDTO(member.membership.roomId);
    return jsonOk({ expenses });
  });
}

export async function POST(
  request: Request,
  context: { params: Promise<{ roomId: string }> }
) {
  return observeApiRoute("POST", "/api/v1/rooms/[roomId]/expenses", async () => {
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

    const result = await createExpenseAction({
      ...(parsed.body as unknown as ExpenseInput),
      roomId: member.membership.roomId,
    });
    return toActionResponse(result, 201);
  });
}
