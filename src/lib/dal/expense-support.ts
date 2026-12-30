import "server-only";
import {createHash,randomUUID} from "node:crypto";
import {and,desc,eq,isNull,sql} from "drizzle-orm";
import {alias} from "drizzle-orm/pg-core";
import {getDb,schema} from "@/lib/db";
import type {ExpenseSupportDTO,ExpenseSupportInput} from "@/lib/expenses/support-contract";
import {GLOBAL_RECEIPT_LIMIT,ROOM_RECEIPT_LIMIT} from "@/lib/expenses/support-contract";
import {normalizeReceiptPhoto} from "@/lib/expenses/receipt-photo";

const isEditor=(role:string,actor:string,expense:{paidByUserId:string;createdByUserId:string|null})=>role==="OWNER"||role==="ADMIN"||actor===expense.paidByUserId||actor===expense.createdByUserId;
async function loadAccess(roomId:string,expenseId:string,actorId:string){
  const [exp]=await getDb().select({paidByUserId:schema.expenses.paidByUserId,createdByUserId:schema.expenses.createdByUserId,role:schema.roomMembers.role}).from(schema.expenses)
    .innerJoin(schema.rooms,eq(schema.expenses.roomId,schema.rooms.id)).innerJoin(schema.roomMembers,and(eq(schema.roomMembers.roomId,schema.expenses.roomId),eq(schema.roomMembers.userId,actorId)))
    .where(and(eq(schema.expenses.id,expenseId),eq(schema.expenses.roomId,roomId),isNull(schema.expenses.deletedAt),isNull(schema.rooms.archivedAt))).limit(1);
  return exp??null;
}
export async function getExpenseSupport(roomId:string,expenseId:string,actorId:string):Promise<ExpenseSupportDTO|null>{
  const access=await loadAccess(roomId,expenseId,actorId);
  if(!access)return null;
  const editor=isEditor(access.role,actorId,access);
  const reporter=alias(schema.user,"reporter"),resolver=alias(schema.user,"resolver");
  const [receipts,disputes]=await Promise.all([
    getDb().select({byteLength:schema.expenseReceipts.byteLength,uploader:schema.expenseReceipts.uploaderUserId,updatedAt:schema.expenseReceipts.updatedAt}).from(schema.expenseReceipts).where(eq(schema.expenseReceipts.expenseId,expenseId)).limit(1),
    getDb().select({id:schema.expenseDisputes.id,reporterName:reporter.name,reason:schema.expenseDisputes.reason,status:schema.expenseDisputes.status,resolution:schema.expenseDisputes.resolution,resolvedByName:resolver.name,createdAt:schema.expenseDisputes.createdAt,resolvedAt:schema.expenseDisputes.resolvedAt})
      .from(schema.expenseDisputes).leftJoin(reporter,eq(schema.expenseDisputes.reporterUserId,reporter.id)).leftJoin(resolver,eq(schema.expenseDisputes.resolvedByUserId,resolver.id)).where(eq(schema.expenseDisputes.expenseId,expenseId)).orderBy(desc(schema.expenseDisputes.createdAt)).limit(20)
  ]);
  const receipt=receipts[0];
  return {receipt:receipt?{byteLength:receipt.byteLength,updatedAt:receipt.updatedAt.toISOString(),canModify:editor||receipt.uploader===actorId}:null,canUpload:editor||receipt?.uploader===actorId,canResolve:editor,
    disputes:disputes.map(d=>({...d,reporterName:d.reporterName||"Former member",createdAt:d.createdAt.toISOString(),resolvedAt:d.resolvedAt?.toISOString()??null}))};
}
export async function getExpenseReceiptPhoto(roomId:string,expenseId:string,actorId:string){
  // Single membership + active expense query; no unscoped photo URL.
  const [photo]=await getDb().select({jpegBase64:schema.expenseReceipts.jpegBase64,updatedAt:schema.expenseReceipts.updatedAt}).from(schema.expenseReceipts)
    .innerJoin(schema.expenses,eq(schema.expenses.id,schema.expenseReceipts.expenseId)).innerJoin(schema.rooms,eq(schema.rooms.id,schema.expenses.roomId))
    .innerJoin(schema.roomMembers,and(eq(schema.roomMembers.roomId,schema.expenses.roomId),eq(schema.roomMembers.userId,actorId)))
    .where(and(eq(schema.expenses.id,expenseId),eq(schema.expenses.roomId,roomId),isNull(schema.expenses.deletedAt),isNull(schema.rooms.archivedAt))).limit(1);
  return photo?{jpegBase64:photo.jpegBase64,updatedAt:photo.updatedAt.toISOString()}:null;
}
export async function mutateExpenseSupport(roomId:string,expenseId:string,actorId:string,input:ExpenseSupportInput):Promise<{ok:boolean;message:string}>{
  const fail=(message:string)=>({ok:false,message}),success={ok:true,message:"Saved."};
  if(input.expectedActorUserId!==actorId)return fail("Sign in to the original account.");
  const initial=await loadAccess(roomId,expenseId,actorId);
  if(!initial)return fail("Expense not found or access denied.");
  let normalized:Awaited<ReturnType<typeof normalizeReceiptPhoto>>|undefined;
  if(input.action==="upload"){
    if(!isEditor(initial.role,actorId,initial)){
      const [existing]=await getDb().select({uploader:schema.expenseReceipts.uploaderUserId}).from(schema.expenseReceipts).where(eq(schema.expenseReceipts.expenseId,expenseId)).limit(1);
      if(existing?.uploader!==actorId)return fail("Only the payer, creator or room admin can attach a receipt.");
    }
    try{normalized=await normalizeReceiptPhoto(input.jpegBase64)}catch{return fail("Choose a valid compressed JPEG receipt (180 KB max).")}
  }
  return getDb().transaction(async tx=>{
    // Serialize receipt quota across rooms; all support mutations serialize on expense.
    if(input.action==="upload"||input.action==="remove")await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended('roomieflow-receipt-quota',0))`);
    const [member]=await tx.select({role:schema.roomMembers.role}).from(schema.roomMembers).innerJoin(schema.rooms,eq(schema.rooms.id,schema.roomMembers.roomId)).where(and(eq(schema.roomMembers.roomId,roomId),eq(schema.roomMembers.userId,actorId),isNull(schema.rooms.archivedAt))).for("update",{of:schema.roomMembers}).limit(1);
    if(!member)return fail("You are not a member of this room.");
    const [expense]=await tx.select({paidByUserId:schema.expenses.paidByUserId,createdByUserId:schema.expenses.createdByUserId}).from(schema.expenses).where(and(eq(schema.expenses.id,expenseId),eq(schema.expenses.roomId,roomId),isNull(schema.expenses.deletedAt))).for("update").limit(1);
    if(!expense)return fail("Expense not found or already deleted.");
    const editor=isEditor(member.role,actorId,expense);
    const log=async(action:string,summary:string)=>tx.insert(schema.activityLogs).values({id:randomUUID(),roomId,actorUserId:actorId,entityType:"EXPENSE",entityId:expenseId,action,summary});
    if(input.action==="upload"||input.action==="remove"){
      const [existing]=await tx.select().from(schema.expenseReceipts).where(eq(schema.expenseReceipts.expenseId,expenseId)).limit(1);
      if(!editor&&existing?.uploaderUserId!==actorId)return fail("You cannot modify this receipt.");
      if(input.action==="remove"){
        if(!existing)return success;
        if(existing.updatedAt.toISOString()!==input.expectedReceiptVersion)return fail("Receipt changed. Refresh before removing.");
        await tx.delete(schema.expenseReceipts).where(eq(schema.expenseReceipts.expenseId,expenseId));
        await log("RECEIPT_REMOVED","Receipt photo removed.");return success;
      }
      if(!normalized)return fail("Invalid photo.");
      // Retry the same normalized image after a lost response without touching it twice.
      if(existing?.jpegBase64===normalized.jpegBase64)return success;
      if((existing?.updatedAt.toISOString()??null)!==input.expectedReceiptVersion)return fail("Receipt changed. Refresh before replacing.");
      if(!existing){
        const [total]=await tx.select({count:sql<number>`count(*)`.mapWith(Number)}).from(schema.expenseReceipts);
        const [room]=await tx.select({count:sql<number>`count(*)`.mapWith(Number)}).from(schema.expenseReceipts).innerJoin(schema.expenses,eq(schema.expenseReceipts.expenseId,schema.expenses.id)).where(eq(schema.expenses.roomId,roomId));
        if(total.count>=GLOBAL_RECEIPT_LIMIT||room.count>=ROOM_RECEIPT_LIMIT)return fail("Free receipt storage is full. Remove a receipt you no longer need before uploading.");
      }
      await tx.insert(schema.expenseReceipts).values({expenseId,uploaderUserId:actorId,...normalized}).onConflictDoUpdate({target:schema.expenseReceipts.expenseId,set:{uploaderUserId:actorId,...normalized,updatedAt:new Date()}});
      await log("RECEIPT_SAVED","Receipt photo attached.");return success;
    }
    if(input.action==="dispute"){
      const id=createHash("sha256").update(JSON.stringify(["dispute",expenseId,actorId,input.requestKey])).digest("hex");
      const [old]=await tx.select().from(schema.expenseDisputes).where(eq(schema.expenseDisputes.id,id)).limit(1);
      if(old)return old.reason===input.reason?success:fail("This request was already recorded with a different reason.");
      const [open]=await tx.select({id:schema.expenseDisputes.id}).from(schema.expenseDisputes).where(and(eq(schema.expenseDisputes.expenseId,expenseId),eq(schema.expenseDisputes.status,"OPEN"))).limit(1);
      if(open)return fail("This expense already has an open concern. Discuss it with your roommates.");
      const [count]=await tx.select({count:sql<number>`count(*)`.mapWith(Number)}).from(schema.expenseDisputes).where(eq(schema.expenseDisputes.expenseId,expenseId));
      if(count.count>=20)return fail("Expense concern history is full.");
      await tx.insert(schema.expenseDisputes).values({id,expenseId,reporterUserId:actorId,reason:input.reason});
      await log("EXPENSE_DISPUTED","An expense concern was opened.");return success;
    }
    if(!editor)return fail("Only the expense payer, creator or room admin can resolve this concern.");
    const [dispute]=await tx.select().from(schema.expenseDisputes).where(and(eq(schema.expenseDisputes.expenseId,expenseId),eq(schema.expenseDisputes.id,input.disputeId))).limit(1);
    if(!dispute)return fail("Concern not found.");
    if(dispute.status==="RESOLVED")return dispute.resolution===input.resolution?success:fail("This concern is already resolved.");
    await tx.update(schema.expenseDisputes).set({status:"RESOLVED",resolvedByUserId:actorId,resolution:input.resolution,resolvedAt:new Date()}).where(eq(schema.expenseDisputes.id,dispute.id));
    await log("EXPENSE_DISPUTE_RESOLVED","Expense concern marked resolved.");return success;
  });
}
