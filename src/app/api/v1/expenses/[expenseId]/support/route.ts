import { observeApiRoute } from "@/lib/observability/api-timing";
import {revalidatePath} from "next/cache";
import {enforceApiRateLimit,jsonError,jsonOk,requireApiRoomMembership,requireApiSession} from "@/lib/api/v1";
import {validateResourceId} from "@/lib/api/v1-core";
import {RATE_LIMIT_POLICIES} from "@/lib/security/rate-limit-core";
import {getExpenseReceiptPhoto,getExpenseSupport,mutateExpenseSupport} from "@/lib/dal/expense-support";
import {expenseSupportInput,MAX_RECEIPT_BODY_BYTES} from "@/lib/expenses/support-contract";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
type Context={params:Promise<{expenseId:string}>};
async function boundedJSON(request:Request){
  if(!request.headers.get("content-type")?.toLowerCase().startsWith("application/json"))throw new Error("Send JSON.");
  const length=request.headers.get("content-length");
  if(length&&Number(length)>MAX_RECEIPT_BODY_BYTES)throw new Error("Photo is too large.");
  if(!request.body)throw new Error("Missing request body.");
  const reader=request.body.getReader(),decoder=new TextDecoder();
  let size=0,text="";
  try{
    while(true){const next=await reader.read();if(next.done)break;size+=next.value.byteLength;if(size>MAX_RECEIPT_BODY_BYTES){await reader.cancel();throw new Error("Photo is too large.");}text+=decoder.decode(next.value,{stream:true});}
    return JSON.parse(text+decoder.decode()) as unknown;
  }finally{reader.releaseLock();}
}
export async function GET(request:Request,context:Context){
  return observeApiRoute("GET", "/api/v1/expenses/[expenseId]/support", async () => {
    const auth=await requireApiSession();
    if(auth.response)return auth.response;
    const limited=await enforceApiRateLimit({namespace:"api:v1:read",identifier:auth.session.user.id,rule:RATE_LIMIT_POLICIES.mobileApiRead});
    if(limited)return limited;
    const query=new URL(request.url).searchParams;
    const member=await requireApiRoomMembership(auth.session.user.id,query.get("roomId")??"");
    if(member.response)return member.response;
    const expenseId=validateResourceId((await context.params).expenseId);
    if(!expenseId)return jsonError("Invalid expense.",400);
    const data=query.get("photo")==="1"?await getExpenseReceiptPhoto(member.membership.roomId,expenseId,auth.session.user.id):await getExpenseSupport(member.membership.roomId,expenseId,auth.session.user.id);
    return data?jsonOk(data):jsonError("Expense or receipt not found.",404);
  });
}
export async function POST(request:Request,context:Context){
  return observeApiRoute("POST", "/api/v1/expenses/[expenseId]/support", async () => {
    const auth=await requireApiSession();
    if(auth.response)return auth.response;
    const limited=await enforceApiRateLimit({namespace:"api:v1:write",identifier:auth.session.user.id,rule:RATE_LIMIT_POLICIES.mobileApiWrite});
    if(limited)return limited;
    const member=await requireApiRoomMembership(auth.session.user.id,new URL(request.url).searchParams.get("roomId")??"");
    if(member.response)return member.response;
    const expenseId=validateResourceId((await context.params).expenseId);
    if(!expenseId)return jsonError("Invalid expense.",400);
    let raw:unknown;
    try{raw=await boundedJSON(request)}catch{return jsonError("Invalid request or photo exceeds 180 KB.",400);}
    const input=expenseSupportInput.safeParse(raw);
    if(!input.success)return jsonError("Check the receipt or concern details.",400);
    if(input.data.expectedActorUserId!==auth.session.user.id)return jsonError("Sign in to the original account.",403);
    const result=await mutateExpenseSupport(member.membership.roomId,expenseId,auth.session.user.id,input.data);
    if(result.ok)revalidatePath("/expenses");
    return result.ok?jsonOk(result):jsonError(result.message,400);
  });
}
