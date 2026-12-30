import "server-only";
import { createHash, randomUUID } from "node:crypto";
import { and, desc, eq, isNull, ne, sql } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { validateDepositEntry } from "@/lib/rooms/deposit-balance";
import { calculateMeter, moneyPaise } from "@/lib/rooms/household-calculators";
import type { HouseholdToolInput, HouseholdToolsDTO } from "@/lib/rooms/household-tools-contract";

function requestId(roomId:string, actorId:string, key:string) {
  return createHash("sha256").update(JSON.stringify(["household-tool",roomId,actorId,key])).digest("hex");
}
export async function getHouseholdTools(roomId:string):Promise<HouseholdToolsDTO> {
  const db=getDb();
  const accounts=await db.select({id:schema.depositAccounts.id,memberUserId:schema.depositAccounts.memberUserId,memberName:schema.user.name,
    balancePaise:sql<number>`coalesce(sum(case when ${schema.depositEntries.kind} = 'DEPOSIT' then ${schema.depositEntries.amountPaise} else -${schema.depositEntries.amountPaise} end),0)::bigint`.mapWith(Number)})
    .from(schema.depositAccounts).leftJoin(schema.user,eq(schema.depositAccounts.memberUserId,schema.user.id)).leftJoin(schema.depositEntries,eq(schema.depositEntries.accountId,schema.depositAccounts.id))
    .where(eq(schema.depositAccounts.roomId,roomId)).groupBy(schema.depositAccounts.id,schema.depositAccounts.memberUserId,schema.user.name);
  const [history,groceries,meter]=await Promise.all([
    db.select({id:schema.depositEntries.id,accountId:schema.depositEntries.accountId,kind:schema.depositEntries.kind,amountPaise:schema.depositEntries.amountPaise,note:schema.depositEntries.note,createdAt:schema.depositEntries.createdAt})
      .from(schema.depositEntries).innerJoin(schema.depositAccounts,eq(schema.depositEntries.accountId,schema.depositAccounts.id)).where(eq(schema.depositAccounts.roomId,roomId)).orderBy(desc(schema.depositEntries.createdAt)).limit(100),
    db.select({id:schema.groceryItems.id,title:schema.groceryItems.title,quantity:schema.groceryItems.quantity,status:schema.groceryItems.status,convertedExpenseId:schema.groceryItems.convertedExpenseId})
      .from(schema.groceryItems).where(and(eq(schema.groceryItems.roomId,roomId),ne(schema.groceryItems.status,"REMOVED"))).orderBy(sql`case when ${schema.groceryItems.status} = 'CONVERTED' then 1 else 0 end`,desc(schema.groceryItems.createdAt)).limit(200),
    db.select({id:schema.meterReadings.id,readingDate:schema.meterReadings.readingDate,previousMilli:schema.meterReadings.previousMilli,currentMilli:schema.meterReadings.currentMilli,tariffPaise:schema.meterReadings.tariffPaise,fixedPaise:schema.meterReadings.fixedPaise,totalPaise:schema.meterReadings.totalPaise})
      .from(schema.meterReadings).where(eq(schema.meterReadings.roomId,roomId)).orderBy(desc(schema.meterReadings.readingDate),desc(schema.meterReadings.createdAt)).limit(50)
  ]);
  const deposits=accounts.map(a=>({...a,memberName:a.memberName||"Former member"}));
  return {deposits,depositHistory:history.map(h=>({...h,createdAt:h.createdAt.toISOString(),memberName:deposits.find(a=>a.id===h.accountId)?.memberName||"Former member"})),groceries,meter};
}

export async function mutateHouseholdTool(roomId:string, actorId:string, input:HouseholdToolInput):Promise<{ok:boolean;message:string}> {
  // Serialize new household operations per room, including role recheck and ledger balances.
  return getDb().transaction(async tx=>{
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${"household:"+roomId}, 0))`);
    const [member]=await tx.select({role:schema.roomMembers.role}).from(schema.roomMembers).innerJoin(schema.rooms,eq(schema.rooms.id,schema.roomMembers.roomId))
      .where(and(eq(schema.roomMembers.roomId,roomId),eq(schema.roomMembers.userId,actorId),isNull(schema.rooms.archivedAt))).for("update",{of:schema.roomMembers}).limit(1);
    if(!member)return {ok:false,message:"You are not a member of this room."};
    const fail=(message:string)=>({ok:false,message}), success={ok:true,message:"Saved."};
    const log=async(entityId:string,action:string,summary:string)=>tx.insert(schema.activityLogs).values({id:randomUUID(),roomId,actorUserId:actorId,entityType:"HOUSEHOLD_TOOL",entityId,action,summary});
    if(input.action==="deposit"){
      if(member.role!=="OWNER"&&member.role!=="ADMIN")return fail("Only room admins can record deposits.");
      if(Boolean(input.memberId)===Boolean(input.accountId))return fail("Select one deposit account or member.");
      let amountPaise:number;
      try{amountPaise=moneyPaise(input.amount)}catch(e){return fail((e as Error).message)}
      if(amountPaise<=0)return fail("Enter a positive amount.");
      const id=requestId(roomId,actorId,input.requestKey);
      const [replay]=await tx.select({accountId:schema.depositEntries.accountId,kind:schema.depositEntries.kind,amountPaise:schema.depositEntries.amountPaise,note:schema.depositEntries.note,memberUserId:schema.depositAccounts.memberUserId}).from(schema.depositEntries).innerJoin(schema.depositAccounts,eq(schema.depositEntries.accountId,schema.depositAccounts.id)).where(and(eq(schema.depositEntries.id,id),eq(schema.depositAccounts.roomId,roomId))).limit(1);
      if(replay)return (input.accountId?replay.accountId===input.accountId:replay.memberUserId===input.memberId)&&replay.kind===input.kind&&replay.amountPaise===amountPaise&&replay.note===input.note?success:fail("Request already used with different details.");
      let accountId=input.accountId;
      if(!accountId){
        const [target]=await tx.select({id:schema.roomMembers.userId}).from(schema.roomMembers).where(and(eq(schema.roomMembers.roomId,roomId),eq(schema.roomMembers.userId,input.memberId!))).limit(1);
        if(!target)return fail("Choose a current room member.");
        const [old]=await tx.select({id:schema.depositAccounts.id}).from(schema.depositAccounts).where(and(eq(schema.depositAccounts.roomId,roomId),eq(schema.depositAccounts.memberUserId,target.id))).limit(1);
        if(old)accountId=old.id;
        else {
          if(input.kind!=="DEPOSIT")return fail("Record the deposit first.");
          accountId=randomUUID();
          await tx.insert(schema.depositAccounts).values({id:accountId,roomId,memberUserId:target.id});
        }
      }
      const [account]=await tx.select({id:schema.depositAccounts.id}).from(schema.depositAccounts).where(and(eq(schema.depositAccounts.id,accountId),eq(schema.depositAccounts.roomId,roomId))).limit(1);
      if(!account)return fail("Deposit account not found.");
      const [balance]=await tx.select({paise:sql<number>`coalesce(sum(case when ${schema.depositEntries.kind} = 'DEPOSIT' then ${schema.depositEntries.amountPaise} else -${schema.depositEntries.amountPaise} end),0)::bigint`.mapWith(Number)}).from(schema.depositEntries).where(eq(schema.depositEntries.accountId,accountId));
      const validation=validateDepositEntry(balance.paise,input.kind,amountPaise);
      if(validation)return fail(validation);
      await tx.insert(schema.depositEntries).values({id,accountId,kind:input.kind,amountPaise,note:input.note,actorUserId:actorId});
      await log(id,"DEPOSIT_RECORDED","Security deposit ledger updated.");
      return success;
    }
    if(input.action==="grocery-add"){
      const id=requestId(roomId,actorId,input.requestKey);
      const [replay]=await tx.select().from(schema.groceryItems).where(eq(schema.groceryItems.id,id)).limit(1);
      if(replay)return replay.title===input.title&&replay.quantity===input.quantity?success:fail("Request already used with different details.");
      const [count]=await tx.select({count:sql<number>`count(*)`.mapWith(Number)}).from(schema.groceryItems).where(and(eq(schema.groceryItems.roomId,roomId),ne(schema.groceryItems.status,"REMOVED"),ne(schema.groceryItems.status,"CONVERTED")));
      if(count.count>=100)return fail("Finish existing grocery items first (100 active items maximum).");
      await tx.insert(schema.groceryItems).values({id,roomId,title:input.title,quantity:input.quantity,createdByUserId:actorId});
      await log(id,"GROCERY_ADDED","Grocery checklist item added.");
      return success;
    }
    if(input.action==="grocery-status"){
      const [item]=await tx.select().from(schema.groceryItems).where(and(eq(schema.groceryItems.id,input.id),eq(schema.groceryItems.roomId,roomId))).for("update").limit(1);
      if(!item)return fail("Grocery item not found.");
      if(item.status===input.status)return success;
      if(item.status==="CONVERTED"||item.status==="REMOVED")return fail("This item is already closed.");
      await tx.update(schema.groceryItems).set({status:input.status,updatedAt:new Date()}).where(eq(schema.groceryItems.id,item.id));
      await log(item.id,"GROCERY_UPDATED","Grocery checklist updated.");
      return success;
    }
    let calc:ReturnType<typeof calculateMeter>;
    try{
      if(input.date>new Date(Date.now()+330*60000).toISOString().slice(0,10)||new Date(input.date+"T00:00:00Z").toISOString().slice(0,10)!==input.date)throw new Error("Choose a valid reading date.");
      calc=calculateMeter(input.previous,input.current,input.rate,input.fixed);
    }catch(e){return fail(e instanceof Error?e.message:"Invalid reading.")}
    const id=requestId(roomId,actorId,input.requestKey);
    const [replay]=await tx.select().from(schema.meterReadings).where(eq(schema.meterReadings.id,id)).limit(1);
    if(replay)return replay.readingDate===input.date&&replay.previousMilli===calc.previousMilli&&replay.currentMilli===calc.currentMilli&&replay.tariffPaise===calc.tariffPaise&&replay.fixedPaise===calc.fixedPaise?success:fail("Request already used with different details.");
    const [count]=await tx.select({count:sql<number>`count(*)`.mapWith(Number)}).from(schema.meterReadings).where(eq(schema.meterReadings.roomId,roomId));
    if(count.count>=1000)return fail("Meter history has reached its record limit.");
    await tx.insert(schema.meterReadings).values({id,roomId,readingDate:input.date,previousMilli:calc.previousMilli,currentMilli:calc.currentMilli,tariffPaise:calc.tariffPaise,fixedPaise:calc.fixedPaise,totalPaise:calc.totalPaise,actorUserId:actorId});
    await log(id,"METER_RECORDED","Electricity meter reading recorded.");
    return success;
  });
}
