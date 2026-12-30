"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { and, desc, eq, gte, inArray, isNull, or, sql } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { getVerifiedSessionForAction } from "@/lib/dal/auth";
import { requireRoomMember } from "@/lib/dal/rooms";
import { isAuthConfigured } from "@/lib/env";
import { formatINR } from "@/lib/money";
import { expenseIdForRequest, sameExpenseRequest } from "@/lib/expenses/idempotency";
import { canRestoreExpense } from "@/lib/expenses/restore-policy";
import {
  computeEqualSplits,
  computeExactSplits,
  computeNetBalancesPaise,
  computePercentageSplits,
  parsePercentToBps,
  parseRupeesToPaise,
  type ComputedSplit,
} from "@/lib/expenses/calc";
import { validateNewSettlementSubmission } from "@/lib/expenses/settlement-workflow";
import {
  buildExpenseDedupeKey,
  buildSettlementDedupeKey,
} from "@/lib/notifications/targets";
import { filterUsersByNotificationPref } from "@/lib/notifications/prefs";
import {
  createSettlementSchema,
  deleteExpenseSchema,
  expenseInputSchema,
  MAX_EXPENSE_RUPEES,
  settlementDecisionSchema,
  updateExpenseSchema,
  type CreateSettlementInput,
  type ExpenseInput,
  type UpdateExpenseInput,
} from "@/features/expenses/schemas";

export interface ExpenseActionResult<T = undefined> {
  ok: boolean;
  message: string;
  fieldErrors?: Record<string, string>;
  data?: T;
}

function collectFieldErrors(
  issues: { path: PropertyKey[]; message: string }[]
): Record<string, string> {
  const errors: Record<string, string> = {};
  for (const issue of issues) {
    const key = String(issue.path[0] ?? "form");
    if (!errors[key]) errors[key] = issue.message;
  }
  return errors;
}

function revalidateExpenseViews(roomId: string, expenseId?: string) {
  revalidatePath("/expenses");
  revalidatePath("/expenses/balances");
  revalidatePath("/analytics");
  if (expenseId) revalidatePath(`/expenses/${expenseId}`);
  revalidatePath(`/rooms/${roomId}`);
  revalidatePath("/dashboard");
  revalidatePath("/notifications");
  revalidatePath("/", "layout");
}

function parseIncurredDate(dateStr: string): Date {
  // Store noon IST (06:30 UTC) so calendar date stays identical across timezones
  return new Date(`${dateStr}T06:30:00.000Z`);
}

function resolveSplitsFromInput(
  amountPaise: number,
  input: {
    splitType: "EQUAL" | "EXACT" | "PERCENTAGE";
    participantIds?: string[];
    exactSplits?: { userId: string; amountRupees: string }[];
    percentageSplits?: { userId: string; percentage: string }[];
  }
): { ok: true; splits: ComputedSplit[] } | { ok: false; message: string } {
  try {
    if (input.splitType === "EQUAL") {
      const ids = input.participantIds ?? [];
      return { ok: true, splits: computeEqualSplits(amountPaise, ids) };
    }

    if (input.splitType === "EXACT") {
      const entries = (input.exactSplits ?? []).map((entry) => {
        const paise = parseRupeesToPaise(entry.amountRupees);
        if (paise === null) {
          throw new Error("Each custom share must be a valid INR amount (up to 2 decimals).");
        }
        return { userId: entry.userId, sharePaise: paise };
      });
      return { ok: true, splits: computeExactSplits(amountPaise, entries) };
    }

    const entries = (input.percentageSplits ?? []).map((entry) => {
      const bps = parsePercentToBps(entry.percentage);
      if (bps === null) {
        throw new Error("Each percentage must be between 0 and 100 (up to 2 decimals).");
      }
      return { userId: entry.userId, percentageBps: bps };
    });
    return { ok: true, splits: computePercentageSplits(amountPaise, entries) };
  } catch (error) {
    return {
      ok: false,
      message: error instanceof Error ? error.message : "Invalid split configuration.",
    };
  }
}

export async function createExpenseAction(
  input: ExpenseInput
): Promise<ExpenseActionResult<{ expenseId: string }>> {
  if (!isAuthConfigured()) {
    return { ok: false, message: "Database is not configured." };
  }

  const session = await getVerifiedSessionForAction();
  if (!session) {
    return { ok: false, message: "Your session has expired. Please sign in again." };
  }

  const parsed = expenseInputSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      message: "Please fix the highlighted fields.",
      fieldErrors: collectFieldErrors(parsed.error.issues),
    };
  }

  const data = parsed.data;
  if (data.groceryItemId && (!data.requestKey || data.category !== "GROCERIES")) return {ok:false,message:"Grocery conversion requires a grocery expense and a stable request key."};
  // Reject a queued write if the device switched to another account mid-sync.
  if (data.expectedCreatorUserId && data.expectedCreatorUserId !== session.user.id) {
    return { ok: false, message: "This expense belongs to a different account. Sign in to the original account before syncing." };
  }
  const amountPaise = parseRupeesToPaise(data.amountRupees);
  if (amountPaise === null || amountPaise <= 0) {
    return {
      ok: false,
      message: "Enter a valid positive amount (up to 2 decimals).",
      fieldErrors: { amountRupees: "Enter a valid positive amount." },
    };
  }
  if (amountPaise > MAX_EXPENSE_RUPEES * 100) {
    return {
      ok: false,
      message: "Expense amount exceeds the ₹10,00,000 limit.",
      fieldErrors: { amountRupees: "Amount must be ₹10,00,000 or less." },
    };
  }

  const auth = await requireRoomMember(session.user.id, data.roomId);
  if (!auth) {
    return { ok: false, message: "You are not a member of this room." };
  }

  const computed = resolveSplitsFromInput(amountPaise, data);
  if (!computed.ok) {
    return { ok: false, message: computed.message };
  }

  // Final strict invariant check before touching the DB
  const splitSum = computed.splits.reduce((sum, s) => sum + s.sharePaise, 0);
  if (splitSum !== amountPaise) {
    return { ok: false, message: "Calculated shares do not match total amount." };
  }

  const involvedUserIds = Array.from(
    new Set([data.paidByUserId, ...computed.splits.map((s) => s.userId)])
  );

  const expenseId = data.requestKey ? expenseIdForRequest(session.user.id, data.roomId, data.requestKey) : randomUUID();
  const now = new Date();
  const incurredAt = parseIncurredDate(data.incurredDate);

  try {
    const db = getDb();
    const outcome = await db.transaction(async (tx) => {
      // Lock the checklist item until its linked expense and splits commit together.
      if (data.groceryItemId) {
        const [item] = await tx.select().from(schema.groceryItems).where(and(
          eq(schema.groceryItems.id, data.groceryItemId), eq(schema.groceryItems.roomId,data.roomId)
        )).for("update").limit(1);
        if (!item || (item.status !== "PURCHASED" && !(item.status === "CONVERTED" && item.convertedExpenseId === expenseId))) {
          return {error:"Grocery item is not purchased or was already converted."};
        }
      }
      // Verify payer and EVERY split participant actually belong to this room
      const validMembers = await tx
        .select({ userId: schema.roomMembers.userId })
        .from(schema.roomMembers)
        .where(
          and(
            eq(schema.roomMembers.roomId, data.roomId),
            inArray(schema.roomMembers.userId, involvedUserIds)
          )
        );

      if (validMembers.length !== involvedUserIds.length) {
        return { error: "Selected payer or split participants must belong to this room." };
      }

      const insertedExpense = await tx.insert(schema.expenses).values({
        id: expenseId,
        roomId: data.roomId,
        paidByUserId: data.paidByUserId,
        createdByUserId: session.user.id,
        title: data.title,
        category: data.category,
        amountPaise,
        splitType: data.splitType,
        incurredAt,
        note: data.note || null,
        createdAt: now,
        updatedAt: now,
      }).onConflictDoNothing({ target: schema.expenses.id }).returning({ id: schema.expenses.id });

      if (insertedExpense.length === 0) {
        // The same scoped request key can be safely replayed after a lost response.
        // Never replay side effects or silently accept a different/edited/deleted expense.
        if (!data.requestKey) return { error: "Could not confirm expense. Please try again." };
        const [existing] = await tx.select().from(schema.expenses).where(
          and(eq(schema.expenses.id, expenseId), eq(schema.expenses.roomId, data.roomId),
            eq(schema.expenses.createdByUserId, session.user.id))
        ).limit(1);
        if (!existing || existing.deletedAt) return { error: "This expense request was already used. Review your expense history." };
        const existingSplits = await tx.select({
          userId: schema.expenseSplits.userId,
          sharePaise: schema.expenseSplits.sharePaise,
          percentageBps: schema.expenseSplits.percentageBps,
        }).from(schema.expenseSplits).where(eq(schema.expenseSplits.expenseId, expenseId));
        const same = sameExpenseRequest({ ...existing, splits: existingSplits }, {
          title: data.title, category: data.category, amountPaise, paidByUserId: data.paidByUserId,
          splitType: data.splitType, incurredAt, note: data.note || null, splits: computed.splits,
        });
        if (!same) return { error: "This request was already saved with different details. Review expenses before adding another." };
        if(data.groceryItemId) {
          const [linked]=await tx.select({convertedExpenseId:schema.groceryItems.convertedExpenseId}).from(schema.groceryItems).where(eq(schema.groceryItems.id,data.groceryItemId)).limit(1);
          if(linked?.convertedExpenseId!==expenseId)return {error:"This request belongs to another expense."};
        }
        return { expenseId };
      }

      await tx.insert(schema.expenseSplits).values(
        computed.splits.map((split) => ({
          id: randomUUID(),
          expenseId,
          userId: split.userId,
          sharePaise: split.sharePaise,
          percentageBps: split.percentageBps,
          createdAt: now,
        }))
      );

      if(data.groceryItemId) {
        await tx.update(schema.groceryItems).set({status:"CONVERTED",convertedExpenseId:expenseId,updatedAt:now}).where(and(eq(schema.groceryItems.id,data.groceryItemId),eq(schema.groceryItems.roomId,data.roomId)));
      }
      await tx.insert(schema.activityLogs).values({
        id: randomUUID(),
        roomId: data.roomId,
        actorUserId: session.user.id,
        entityType: "EXPENSE",
        entityId: expenseId,
        action: "EXPENSE_CREATED",
        summary: `${session.user.name} added "${data.title}" (${formatINR(amountPaise)}, ${data.splitType.toLowerCase()} split).`,
        createdAt: now,
      });

      // Notify participants other than the actor who opted into expenseAlerts
      const candidateTargets = computed.splits.filter(
        (split) => split.userId !== session.user.id && split.sharePaise > 0
      );

      if (candidateTargets.length > 0) {
        const allowedIds = new Set(
          await filterUsersByNotificationPref(
            tx,
            candidateTargets.map((t) => t.userId),
            "expenseAlerts"
          )
        );
        const notifyTargets = candidateTargets.filter((t) => allowedIds.has(t.userId));
        if (notifyTargets.length > 0) {
          await tx.insert(schema.notifications).values(
            notifyTargets.map((target) => ({
              id: randomUUID(),
              userId: target.userId,
              type: "EXPENSE" as const,
              title: `New expense: ${data.title}`,
              body: `${session.user.name} logged ${formatINR(amountPaise)} in ${auth.roomName}. Your share: ${formatINR(target.sharePaise)}.`,
              dedupeKey: buildExpenseDedupeKey("created", expenseId, target.userId),
              createdAt: now,
            }))
          );
        }
      }

      return { expenseId };
    });

    if ("error" in outcome && outcome.error) {
      return { ok: false, message: outcome.error };
    }

    revalidateExpenseViews(data.roomId, expenseId);
    return {
      ok: true,
      message: `Added "${data.title}" (${formatINR(amountPaise)}).`,
      data: { expenseId },
    };
  } catch {
    return { ok: false, message: "Could not save expense. Please try again." };
  }
}

export async function updateExpenseAction(
  input: UpdateExpenseInput
): Promise<ExpenseActionResult> {
  if (!isAuthConfigured()) {
    return { ok: false, message: "Database is not configured." };
  }

  const session = await getVerifiedSessionForAction();
  if (!session) {
    return { ok: false, message: "Your session has expired. Please sign in again." };
  }

  const parsed = updateExpenseSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      message: "Please fix the highlighted fields.",
      fieldErrors: collectFieldErrors(parsed.error.issues),
    };
  }

  const data = parsed.data;
  const amountPaise = parseRupeesToPaise(data.amountRupees);
  if (amountPaise === null || amountPaise <= 0 || amountPaise > MAX_EXPENSE_RUPEES * 100) {
    return {
      ok: false,
      message: "Enter a valid positive amount up to ₹10,00,000.",
      fieldErrors: { amountRupees: "Invalid amount." },
    };
  }

  const auth = await requireRoomMember(session.user.id, data.roomId);
  if (!auth) {
    return { ok: false, message: "You are not a member of this room." };
  }

  const computed = resolveSplitsFromInput(amountPaise, data);
  if (!computed.ok) {
    return { ok: false, message: computed.message };
  }

  const involvedUserIds = Array.from(
    new Set([data.paidByUserId, ...computed.splits.map((s) => s.userId)])
  );
  const now = new Date();
  const incurredAt = parseIncurredDate(data.incurredDate);

  try {
    const db = getDb();
    const outcome = await db.transaction(async (tx) => {
      const existingRows = await tx
        .select({
          id: schema.expenses.id,
          title: schema.expenses.title,
          amountPaise: schema.expenses.amountPaise,
          paidByUserId: schema.expenses.paidByUserId,
          createdByUserId: schema.expenses.createdByUserId,
        })
        .from(schema.expenses)
        .where(
          and(
            eq(schema.expenses.id, data.expenseId),
            eq(schema.expenses.roomId, data.roomId),
            isNull(schema.expenses.deletedAt)
          )
        )
        .limit(1);

      const existing = existingRows[0];
      if (!existing) return { error: "Expense not found or already deleted." };

      const isPrivileged = auth.role === "OWNER" || auth.role === "ADMIN";
      const canModify =
        isPrivileged ||
        existing.paidByUserId === session.user.id ||
        existing.createdByUserId === session.user.id;

      if (!canModify) {
        return { error: "You can only edit expenses you created or paid for." };
      }

      const validMembers = await tx
        .select({ userId: schema.roomMembers.userId })
        .from(schema.roomMembers)
        .where(
          and(
            eq(schema.roomMembers.roomId, data.roomId),
            inArray(schema.roomMembers.userId, involvedUserIds)
          )
        );

      if (validMembers.length !== involvedUserIds.length) {
        return { error: "All participants must be active members of this room." };
      }

      await tx
        .update(schema.expenses)
        .set({
          title: data.title,
          category: data.category,
          amountPaise,
          paidByUserId: data.paidByUserId,
          splitType: data.splitType,
          incurredAt,
          note: data.note || null,
          updatedAt: now,
        })
        .where(eq(schema.expenses.id, existing.id));

      await tx
        .delete(schema.expenseSplits)
        .where(eq(schema.expenseSplits.expenseId, existing.id));

      await tx.insert(schema.expenseSplits).values(
        computed.splits.map((split) => ({
          id: randomUUID(),
          expenseId: existing.id,
          userId: split.userId,
          sharePaise: split.sharePaise,
          percentageBps: split.percentageBps,
          createdAt: now,
        }))
      );

      await tx.insert(schema.activityLogs).values({
        id: randomUUID(),
        roomId: data.roomId,
        actorUserId: session.user.id,
        entityType: "EXPENSE",
        entityId: existing.id,
        action: "EXPENSE_UPDATED",
        summary: `${session.user.name} edited "${existing.title}" (${formatINR(existing.amountPaise)} → ${formatINR(amountPaise)}).`,
        createdAt: now,
      });

      const candidateUserIds = Array.from(
        new Set([
          existing.paidByUserId,
          ...computed.splits.map((s) => s.userId),
        ])
      ).filter((uid) => uid !== session.user.id);

      if (candidateUserIds.length > 0) {
        const notifyUserIds = await filterUsersByNotificationPref(
          tx,
          candidateUserIds,
          "expenseAlerts"
        );
        if (notifyUserIds.length > 0) {
          await tx.insert(schema.notifications).values(
            notifyUserIds.map((uid) => ({
              id: randomUUID(),
              userId: uid,
              type: "EXPENSE" as const,
              title: `Expense updated: ${data.title}`,
              body: `${session.user.name} updated this expense in ${auth.roomName} to ${formatINR(amountPaise)}.`,
              dedupeKey: buildExpenseDedupeKey("updated", existing.id, uid, now.getTime()),
              createdAt: now,
            }))
          );
        }
      }

      return { ok: true };
    });

    if ("error" in outcome && outcome.error) {
      return { ok: false, message: outcome.error };
    }

    revalidateExpenseViews(data.roomId, data.expenseId);
    return { ok: true, message: "Expense updated successfully." };
  } catch {
    return { ok: false, message: "Could not update expense. Please try again." };
  }
}

export async function deleteExpenseAction(
  roomId: string,
  expenseId: string
): Promise<ExpenseActionResult> {
  if (!isAuthConfigured()) {
    return { ok: false, message: "Database is not configured." };
  }

  const session = await getVerifiedSessionForAction();
  if (!session) {
    return { ok: false, message: "Your session has expired. Please sign in again." };
  }

  const parsed = deleteExpenseSchema.safeParse({ roomId, expenseId });
  if (!parsed.success) {
    return { ok: false, message: "Invalid delete request." };
  }

  const auth = await requireRoomMember(session.user.id, parsed.data.roomId);
  if (!auth) {
    return { ok: false, message: "You are not a member of this room." };
  }

  try {
    const db = getDb();
    const now = new Date();

    const outcome = await db.transaction(async (tx) => {
      const existingRows = await tx
        .select({
          id: schema.expenses.id,
          title: schema.expenses.title,
          amountPaise: schema.expenses.amountPaise,
          paidByUserId: schema.expenses.paidByUserId,
          createdByUserId: schema.expenses.createdByUserId,
        })
        .from(schema.expenses)
        .where(
          and(
            eq(schema.expenses.id, parsed.data.expenseId),
            eq(schema.expenses.roomId, parsed.data.roomId),
            isNull(schema.expenses.deletedAt)
          )
        )
        .limit(1);

      const existing = existingRows[0];
      if (!existing) return { error: "Expense not found or already deleted." };

      const isPrivileged = auth.role === "OWNER" || auth.role === "ADMIN";
      const canModify =
        isPrivileged ||
        existing.paidByUserId === session.user.id ||
        existing.createdByUserId === session.user.id;

      if (!canModify) {
        return { error: "You can only delete expenses you created or paid for." };
      }

      const deleted = await tx
        .update(schema.expenses)
        .set({ deletedAt: now, updatedAt: now })
        .where(
          and(
            eq(schema.expenses.id, existing.id),
            isNull(schema.expenses.deletedAt)
          )
        )
        .returning({ id: schema.expenses.id });

      if (deleted.length === 0) {
        return { error: "Expense was already deleted." };
      }

      await tx.insert(schema.activityLogs).values({
        id: randomUUID(),
        roomId: parsed.data.roomId,
        actorUserId: session.user.id,
        entityType: "EXPENSE",
        entityId: existing.id,
        action: "EXPENSE_DELETED",
        summary: `${session.user.name} deleted "${existing.title}" (${formatINR(existing.amountPaise)}).`,
        createdAt: now,
      });

      const participants = await tx
        .select({ userId: schema.expenseSplits.userId })
        .from(schema.expenseSplits)
        .where(eq(schema.expenseSplits.expenseId, existing.id));

      const candidateUserIds = Array.from(
        new Set([existing.paidByUserId, ...participants.map((p) => p.userId)])
      ).filter((uid) => uid !== session.user.id);

      if (candidateUserIds.length > 0) {
        const notifyUserIds = await filterUsersByNotificationPref(
          tx,
          candidateUserIds,
          "expenseAlerts"
        );
        if (notifyUserIds.length > 0) {
          await tx.insert(schema.notifications).values(
            notifyUserIds.map((uid) => ({
              id: randomUUID(),
              userId: uid,
              type: "EXPENSE" as const,
              title: `Expense deleted: ${existing.title}`,
              body: `${session.user.name} removed ${formatINR(existing.amountPaise)} from ${auth.roomName}. Balances were recalculated.`,
              dedupeKey: buildExpenseDedupeKey("deleted", existing.id, uid, now.getTime()),
              createdAt: now,
            }))
          );
        }
      }

      return { title: existing.title };
    });

    if ("error" in outcome && outcome.error) {
      return { ok: false, message: outcome.error };
    }

    revalidateExpenseViews(parsed.data.roomId, parsed.data.expenseId);
    return { ok: true, message: "Expense deleted and balances updated." };
  } catch {
    return { ok: false, message: "Could not delete expense. Please try again." };
  }
}

/** Undo a recent ordinary expense deletion without touching paid bills or settlement history. */
export async function restoreExpenseAction(roomId: string, expenseId: string): Promise<ExpenseActionResult> {
  if(!isAuthConfigured())return {ok:false,message:"Database is not configured."};
  const session=await getVerifiedSessionForAction();
  if(!session)return {ok:false,message:"Please sign in again."};
  const parsed=deleteExpenseSchema.safeParse({roomId,expenseId});
  if(!parsed.success)return {ok:false,message:"Invalid undo request."};
  const auth=await requireRoomMember(session.user.id,parsed.data.roomId);
  if(!auth)return {ok:false,message:"You are not a member of this room."};
  try{
    const now=new Date();
    const db=getDb();
    const outcome=await db.transaction(async tx=>{
      // Coordinate with settlement submissions/decisions; the original ledger is never rewritten.
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${`settlement:${roomId}`}, 0))`);
      const [existing]=await tx.select().from(schema.expenses).where(and(eq(schema.expenses.id,expenseId),eq(schema.expenses.roomId,roomId))).limit(1).for("update");
      if(!existing)return {error:"Expense not found."};
      if(!existing.deletedAt)return {error:"This expense is already active."};
      const deletedAt=existing.deletedAt;
      const [lastDelete]=await tx.select({actor:schema.activityLogs.actorUserId}).from(schema.activityLogs)
        .where(and(eq(schema.activityLogs.roomId,roomId),eq(schema.activityLogs.entityType,"EXPENSE"),eq(schema.activityLogs.entityId,expenseId),eq(schema.activityLogs.action,"EXPENSE_DELETED")))
        .orderBy(desc(schema.activityLogs.createdAt)).limit(1);
      const authorized=auth.role==="OWNER"||auth.role==="ADMIN"||lastDelete?.actor===session.user.id;
      if(!authorized)return {error:"Only the person who deleted this expense or a room admin can undo it."};
      const [linkedBills,participants,settlementChanges]=await Promise.all([
        tx.select({id:schema.billCycles.id}).from(schema.billCycles).where(eq(schema.billCycles.linkedExpenseId,expenseId)).limit(1),
        tx.select({userId:schema.expenseSplits.userId}).from(schema.expenseSplits).where(eq(schema.expenseSplits.expenseId,expenseId)),
        tx.select({id:schema.settlements.id}).from(schema.settlements).where(and(eq(schema.settlements.roomId,roomId),
          inArray(schema.settlements.status,["PENDING_CONFIRMATION","CONFIRMED"]),gte(schema.settlements.updatedAt,deletedAt))).limit(1),
      ]);
      const involved=[...new Set([session.user.id,existing.paidByUserId,...participants.map(p=>p.userId)])];
      const currentMembers=await tx.select({id:schema.roomMembers.userId}).from(schema.roomMembers).where(and(eq(schema.roomMembers.roomId,roomId),inArray(schema.roomMembers.userId,involved)));
      const decision=canRestoreExpense({deletedAt,now,linkedBill:linkedBills.length>0,membershipIntact:currentMembers.length===involved.length,settlementChanged:settlementChanges.length>0,authorized});
      if(!decision.ok)return {error:decision.message};
      const changed=await tx.update(schema.expenses).set({deletedAt:null,updatedAt:now}).where(and(eq(schema.expenses.id,expenseId),eq(schema.expenses.roomId,roomId),eq(schema.expenses.deletedAt,deletedAt))).returning({id:schema.expenses.id});
      if(changed.length!==1)return {error:"Expense changed. Refresh and review its history."};
      await tx.insert(schema.activityLogs).values({id:randomUUID(),roomId,actorUserId:session.user.id,entityType:"EXPENSE",entityId:expenseId,action:"EXPENSE_RESTORED",summary:`${session.user.name} restored "${existing.title}" (${formatINR(existing.amountPaise)}).`,createdAt:now});
      const targets=await filterUsersByNotificationPref(tx,involved.filter(id=>id!==session.user.id),"expenseAlerts");
      if(targets.length)await tx.insert(schema.notifications).values(targets.map(id=>({id:randomUUID(),userId:id,type:"EXPENSE" as const,title:`Expense restored: ${existing.title}`,body:"A recently deleted expense was restored. Room balances were recalculated.",dedupeKey:buildExpenseDedupeKey("updated",expenseId,id,now.getTime()),createdAt:now})));
      return {ok:true};
    });
    if("error" in outcome)return {ok:false,message:outcome.error??"Could not undo."};
    revalidateExpenseViews(roomId,expenseId);
    return {ok:true,message:"Expense restored. Balances recalculated."};
  }catch{return {ok:false,message:"Could not restore expense. Review the expense history and try again."};}
}

/**
 * Step 1 of two-step settlement: Payer marks a payment as sent.
 * Creates `PENDING_CONFIRMATION` row — balances DO NOT update until payee confirms.
 */
export async function createSettlementAction(
  input: CreateSettlementInput
): Promise<ExpenseActionResult<{ settlementId: string }>> {
  if (!isAuthConfigured()) {
    return { ok: false, message: "Database is not configured." };
  }

  const session = await getVerifiedSessionForAction();
  if (!session) {
    return { ok: false, message: "Your session has expired. Please sign in again." };
  }

  const parsed = createSettlementSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      message: "Please fix the highlighted fields.",
      fieldErrors: collectFieldErrors(parsed.error.issues),
    };
  }

  const data = parsed.data;
  if (data.toUserId === session.user.id) {
    return { ok: false, message: "You cannot record a settlement to yourself." };
  }

  const amountPaise = parseRupeesToPaise(data.amountRupees);
  if (amountPaise === null || amountPaise <= 0 || amountPaise > MAX_EXPENSE_RUPEES * 100) {
    return { ok: false, message: "Enter a valid positive settlement amount." };
  }

  const auth = await requireRoomMember(session.user.id, data.roomId);
  if (!auth) {
    return { ok: false, message: "You are not a member of this room." };
  }

  const settlementId = randomUUID();
  const now = new Date();

  try {
    const db = getDb();
    const outcome = await db.transaction(async (tx) => {
      // Serialize concurrent settlement state transitions per room (safe on Neon PgBouncer)
      await tx.execute(
        sql`SELECT pg_advisory_xact_lock(hashtextextended(${`settlement:${data.roomId}`}, 0))`
      );

      const payeeRows = await tx
        .select({
          userId: schema.roomMembers.userId,
          name: schema.user.name,
        })
        .from(schema.roomMembers)
        .innerJoin(schema.user, eq(schema.user.id, schema.roomMembers.userId))
        .where(
          and(
            eq(schema.roomMembers.roomId, data.roomId),
            eq(schema.roomMembers.userId, data.toUserId)
          )
        )
        .limit(1);

      const payee = payeeRows[0];
      if (!payee) return { error: "Selected roommate is not a member of this room." };

      // Recompute live balances and active settlements inside the locked transaction
      const [expenseRows, activeSettlementRows] = await Promise.all([
        tx
          .select({
            id: schema.expenses.id,
            paidByUserId: schema.expenses.paidByUserId,
            amountPaise: schema.expenses.amountPaise,
          })
          .from(schema.expenses)
          .where(
            and(
              eq(schema.expenses.roomId, data.roomId),
              isNull(schema.expenses.deletedAt)
            )
          ),
        tx
          .select({
            id: schema.settlements.id,
            fromUserId: schema.settlements.fromUserId,
            toUserId: schema.settlements.toUserId,
            amountPaise: schema.settlements.amountPaise,
            status: schema.settlements.status,
            createdAt: schema.settlements.createdAt,
          })
          .from(schema.settlements)
          .where(
            and(
              eq(schema.settlements.roomId, data.roomId),
              inArray(schema.settlements.status, [
                "PENDING_CONFIRMATION",
                "CONFIRMED",
              ])
            )
          ),
      ]);

      const expenseIds = expenseRows.map((row) => row.id);
      const splitRows =
        expenseIds.length > 0
          ? await tx
              .select({
                expenseId: schema.expenseSplits.expenseId,
                userId: schema.expenseSplits.userId,
                sharePaise: schema.expenseSplits.sharePaise,
              })
              .from(schema.expenseSplits)
              .where(inArray(schema.expenseSplits.expenseId, expenseIds))
          : [];

      const splitsMap = new Map<string, { userId: string; sharePaise: number }[]>();
      for (const s of splitRows) {
        const list = splitsMap.get(s.expenseId) ?? [];
        list.push({ userId: s.userId, sharePaise: s.sharePaise });
        splitsMap.set(s.expenseId, list);
      }

      const ledgerExpenses = expenseRows.map((e) => ({
        paidByUserId: e.paidByUserId,
        amountPaise: e.amountPaise,
        splits: splitsMap.get(e.id) ?? [],
      }));

      const confirmedSettlements = activeSettlementRows
        .filter((s) => s.status === "CONFIRMED")
        .map((s) => ({
          fromUserId: s.fromUserId,
          toUserId: s.toUserId,
          amountPaise: s.amountPaise,
        }));

      const allUserIds = new Set<string>([session.user.id, data.toUserId]);
      for (const exp of ledgerExpenses) {
        allUserIds.add(exp.paidByUserId);
        for (const s of exp.splits) allUserIds.add(s.userId);
      }
      for (const st of activeSettlementRows) {
        allUserIds.add(st.fromUserId);
        allUserIds.add(st.toUserId);
      }

      const balances = computeNetBalancesPaise(
        Array.from(allUserIds),
        ledgerExpenses,
        confirmedSettlements
      );

      const validation = validateNewSettlementSubmission({
        fromUserId: session.user.id,
        toUserId: data.toUserId,
        amountPaise,
        balances,
        settlements: activeSettlementRows,
      });

      if (!validation.ok) {
        return {
          error:
            validation.code === "EXCEEDS_REMAINING_BALANCE" &&
            validation.maxSettleablePaise !== undefined
              ? `Settlement amount exceeds the remaining balance due (${formatINR(validation.maxSettleablePaise)}).`
              : validation.message,
        };
      }

      await tx.insert(schema.settlements).values({
        id: settlementId,
        roomId: data.roomId,
        fromUserId: session.user.id,
        toUserId: data.toUserId,
        amountPaise,
        method: data.method,
        status: "PENDING_CONFIRMATION",
        referenceNote: data.referenceNote || null,
        createdAt: now,
        updatedAt: now,
      });

      await tx.insert(schema.activityLogs).values({
        id: randomUUID(),
        roomId: data.roomId,
        actorUserId: session.user.id,
        entityType: "SETTLEMENT",
        entityId: settlementId,
        action: "SETTLEMENT_MARKED_PAID",
        summary: `${session.user.name} marked ${formatINR(amountPaise)} as paid to ${payee.name} (${data.method}) — awaiting confirmation.`,
        createdAt: now,
      });

      const allowedPayee = await filterUsersByNotificationPref(
        tx,
        [data.toUserId],
        "expenseAlerts"
      );
      if (allowedPayee.length > 0) {
        await tx.insert(schema.notifications).values({
          id: randomUUID(),
          userId: data.toUserId,
          type: "SETTLEMENT",
          title: `${session.user.name} marked ${formatINR(amountPaise)} as paid`,
          body: `Open Balances in ${auth.roomName} to confirm receipt after checking your ${data.method} account.`,
          dedupeKey: buildSettlementDedupeKey("marked", settlementId, data.toUserId),
          createdAt: now,
        });
      }

      return { payeeName: payee.name };
    });

    if ("error" in outcome && outcome.error) {
      return { ok: false, message: outcome.error };
    }

    revalidateExpenseViews(data.roomId);
    return {
      ok: true,
      message: `Marked ${formatINR(amountPaise)} as paid. Balances will update once ${outcome.payeeName} confirms receipt.`,
      data: { settlementId },
    };
  } catch {
    return { ok: false, message: "Could not record settlement. Please try again." };
  }
}

/**
 * Step 2 of two-step settlement: Payee confirms receipt atomically.
 * Conditional WHERE clause guarantees only `toUserId` can confirm ONCE (zero race conditions).
 */
export async function confirmSettlementAction(
  roomId: string,
  settlementId: string,
  decisionNote?: string
): Promise<ExpenseActionResult> {
  if (!isAuthConfigured()) {
    return { ok: false, message: "Database is not configured." };
  }

  const session = await getVerifiedSessionForAction();
  if (!session) {
    return { ok: false, message: "Your session has expired. Please sign in again." };
  }

  const parsed = settlementDecisionSchema.safeParse({
    roomId,
    settlementId,
    decisionNote,
  });
  if (!parsed.success) {
    return { ok: false, message: "Invalid confirmation request." };
  }

  const auth = await requireRoomMember(session.user.id, parsed.data.roomId);
  if (!auth) {
    return { ok: false, message: "You are not a member of this room." };
  }

  try {
    const db = getDb();
    const now = new Date();

    const outcome = await db.transaction(async (tx) => {
      // Serialize concurrent settlement state transitions per room
      await tx.execute(
        sql`SELECT pg_advisory_xact_lock(hashtextextended(${`settlement:${parsed.data.roomId}`}, 0))`
      );

      // Atomic state transition: only the payee can transition PENDING_CONFIRMATION -> CONFIRMED once
      const updated = await tx
        .update(schema.settlements)
        .set({
          status: "CONFIRMED",
          confirmedAt: now,
          decisionNote: parsed.data.decisionNote || null,
          updatedAt: now,
        })
        .where(
          and(
            eq(schema.settlements.id, parsed.data.settlementId),
            eq(schema.settlements.roomId, parsed.data.roomId),
            eq(schema.settlements.toUserId, session.user.id),
            eq(schema.settlements.status, "PENDING_CONFIRMATION")
          )
        )
        .returning({
          id: schema.settlements.id,
          fromUserId: schema.settlements.fromUserId,
          amountPaise: schema.settlements.amountPaise,
        });

      if (updated.length === 0) {
        return {
          error:
            "This settlement was already processed, or only the recipient can confirm receipt.",
        };
      }

      const row = updated[0];

      await tx.insert(schema.activityLogs).values({
        id: randomUUID(),
        roomId: parsed.data.roomId,
        actorUserId: session.user.id,
        entityType: "SETTLEMENT",
        entityId: row.id,
        action: "SETTLEMENT_CONFIRMED",
        summary: `${session.user.name} confirmed receipt of ${formatINR(row.amountPaise)}.`,
        createdAt: now,
      });

      const allowedPayer = await filterUsersByNotificationPref(
        tx,
        [row.fromUserId],
        "expenseAlerts"
      );
      if (allowedPayer.length > 0) {
        await tx.insert(schema.notifications).values({
          id: randomUUID(),
          userId: row.fromUserId,
          type: "SETTLEMENT",
          title: `Settlement confirmed (${formatINR(row.amountPaise)})`,
          body: `${session.user.name} confirmed your payment in ${auth.roomName}. Flat balances are updated.`,
          dedupeKey: buildSettlementDedupeKey("confirmed", row.id, row.fromUserId),
          createdAt: now,
        });
      }

      return { ok: true };
    });

    if ("error" in outcome && outcome.error) {
      return { ok: false, message: outcome.error };
    }

    revalidateExpenseViews(parsed.data.roomId);
    return { ok: true, message: "Payment confirmed and balances updated." };
  } catch {
    return { ok: false, message: "Could not confirm settlement. Please try again." };
  }
}

/**
 * Allows payee to reject or payer to cancel a `PENDING_CONFIRMATION` settlement atomically.
 */
export async function rejectSettlementAction(
  roomId: string,
  settlementId: string,
  decisionNote?: string
): Promise<ExpenseActionResult> {
  if (!isAuthConfigured()) {
    return { ok: false, message: "Database is not configured." };
  }

  const session = await getVerifiedSessionForAction();
  if (!session) {
    return { ok: false, message: "Your session has expired. Please sign in again." };
  }

  const parsed = settlementDecisionSchema.safeParse({
    roomId,
    settlementId,
    decisionNote,
  });
  if (!parsed.success) {
    return { ok: false, message: "Invalid request." };
  }

  const auth = await requireRoomMember(session.user.id, parsed.data.roomId);
  if (!auth) {
    return { ok: false, message: "You are not a member of this room." };
  }

  try {
    const db = getDb();
    const now = new Date();

    const outcome = await db.transaction(async (tx) => {
      // Serialize concurrent settlement state transitions per room
      await tx.execute(
        sql`SELECT pg_advisory_xact_lock(hashtextextended(${`settlement:${parsed.data.roomId}`}, 0))`
      );

      const existingRows = await tx
        .select({
          id: schema.settlements.id,
          fromUserId: schema.settlements.fromUserId,
          toUserId: schema.settlements.toUserId,
          amountPaise: schema.settlements.amountPaise,
        })
        .from(schema.settlements)
        .where(
          and(
            eq(schema.settlements.id, parsed.data.settlementId),
            eq(schema.settlements.roomId, parsed.data.roomId),
            eq(schema.settlements.status, "PENDING_CONFIRMATION")
          )
        )
        .limit(1);

      const existing = existingRows[0];
      if (!existing) {
        return { error: "Settlement not found or already finalized." };
      }

      const isPayee = existing.toUserId === session.user.id;
      const isPayer = existing.fromUserId === session.user.id;
      if (!isPayee && !isPayer) {
        return { error: "Only the payer or recipient can reject/cancel this settlement." };
      }

      const updated = await tx
        .update(schema.settlements)
        .set({
          status: "REJECTED",
          decisionNote: parsed.data.decisionNote || null,
          updatedAt: now,
        })
        .where(
          and(
            eq(schema.settlements.id, existing.id),
            eq(schema.settlements.roomId, parsed.data.roomId),
            eq(schema.settlements.status, "PENDING_CONFIRMATION"),
            or(
              eq(schema.settlements.toUserId, session.user.id),
              eq(schema.settlements.fromUserId, session.user.id)
            )
          )
        )
        .returning({ id: schema.settlements.id });

      if (updated.length === 0) {
        return { error: "Settlement was already processed." };
      }

      const label = isPayee ? "rejected" : "cancelled";
      await tx.insert(schema.activityLogs).values({
        id: randomUUID(),
        roomId: parsed.data.roomId,
        actorUserId: session.user.id,
        entityType: "SETTLEMENT",
        entityId: existing.id,
        action: isPayee ? "SETTLEMENT_REJECTED" : "SETTLEMENT_CANCELLED",
        summary: `${session.user.name} ${label} the ${formatINR(existing.amountPaise)} settlement.`,
        createdAt: now,
      });

      const notifyUserId = isPayee ? existing.fromUserId : existing.toUserId;
      const allowedRecipient = await filterUsersByNotificationPref(
        tx,
        [notifyUserId],
        "expenseAlerts"
      );
      if (allowedRecipient.length > 0) {
        await tx.insert(schema.notifications).values({
          id: randomUUID(),
          userId: notifyUserId,
          type: "SETTLEMENT",
          title: `Settlement ${label} (${formatINR(existing.amountPaise)})`,
          body: `${session.user.name} ${label} the pending settlement in ${auth.roomName}. Balances remain unchanged.`,
          dedupeKey: buildSettlementDedupeKey(
            isPayee ? "rejected" : "cancelled",
            existing.id,
            notifyUserId
          ),
          createdAt: now,
        });
      }

      return { label };
    });

    if ("error" in outcome && outcome.error) {
      return { ok: false, message: outcome.error };
    }

    revalidateExpenseViews(parsed.data.roomId);
    return {
      ok: true,
      message: `Settlement ${outcome.label}. Balances remain unchanged.`,
    };
  } catch {
    return { ok: false, message: "Could not update settlement. Please try again." };
  }
}
