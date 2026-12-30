import { observeApiRoute } from "@/lib/observability/api-timing";
import { enforceApiRateLimit, jsonError, jsonOk, parseJsonObject, requireApiRoomMembership, requireApiSession } from "@/lib/api/v1";
import { RATE_LIMIT_POLICIES } from "@/lib/security/rate-limit-core";
import { getHouseholdTools, mutateHouseholdTool } from "@/lib/dal/household-tools";
import { householdToolInput } from "@/lib/rooms/household-tools-contract";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
type Context = {params:Promise<{roomId:string}>};
export async function GET(_request:Request,context:Context){
  return observeApiRoute("GET", "/api/v1/rooms/[roomId]/household-tools", async () => {
    const auth=await requireApiSession();
    if(auth.response)return auth.response;
    const limited=await enforceApiRateLimit({namespace:"api:v1:read",identifier:auth.session.user.id,rule:RATE_LIMIT_POLICIES.mobileApiRead});
    if(limited)return limited;
    const member=await requireApiRoomMembership(auth.session.user.id,(await context.params).roomId);
    if(member.response)return member.response;
    return jsonOk(await getHouseholdTools(member.membership.roomId));
  });
}
export async function POST(request:Request,context:Context){
  return observeApiRoute("POST", "/api/v1/rooms/[roomId]/household-tools", async () => {
    const auth=await requireApiSession();
    if(auth.response)return auth.response;
    const limited=await enforceApiRateLimit({namespace:"api:v1:write",identifier:auth.session.user.id,rule:RATE_LIMIT_POLICIES.mobileApiWrite});
    if(limited)return limited;
    const member=await requireApiRoomMembership(auth.session.user.id,(await context.params).roomId);
    if(member.response)return member.response;
    const parsed=await parseJsonObject(request);
    if(parsed.response)return parsed.response;
    if(parsed.body.expectedActorUserId!==auth.session.user.id)return jsonError("Sign in to the original account before saving.",403);
    const input=householdToolInput.safeParse(parsed.body);
    if(!input.success)return jsonError("Check the entered household tool details.",400);
    const result=await mutateHouseholdTool(member.membership.roomId,auth.session.user.id,input.data);
    return result.ok?jsonOk(result):jsonError(result.message,400);
  });
}
