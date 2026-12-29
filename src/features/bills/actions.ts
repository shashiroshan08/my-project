"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { and, eq, gte, inArray, isNull, ne } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import type { BillSplitConfig } from "@/lib/db/schema";
import { getVerifiedSessionForAction } from "@/lib/dal/auth";
import {
  ensureMonthBillCycles,
  invalidateBillCycleCache,
} from "@/lib/dal/bills";
import { invalidateRoomReminderCache } from "@/lib/reminders/engine";
import { filterUsersByNotificationPref } from "@/lib/notifications/prefs";
import { requireRoomMember } from "@/lib/dal/rooms";
import { isAuthConfigured } from "@/lib/env";
import {
  buildDueDateString,
  dateToYmdIST,
  deriveBillCycleStatus,
  dueDateStringToUtc,
  formatOrdinalDay,
  getCurrentBillingMonthIST,
  getTodayDateIST,
} from "@/lib/bills/dates";
import {
  computeEqualSplits,
  computeExactSplits,
  computePercentageSplits,
  parsePercentToBps,
  parseRupeesToPaise,
  type ComputedSplit,
} from "@/lib/expenses/calc";
import { formatINR } from "@/lib/money";
import { buildBillPaidDedupeKey } from "@/lib/notifications/targets";
import {
  archiveRecurringBillSchema,
  MAX_BILL_RUPEES,
  payBillCycleSchema,
  reactivateRecurringBillSchema,
  recurringBillInputSchema,
  updateRecurringBillSchema,
  type PayBillCycleInput,
  type RecurringBillInput,
  type UpdateRecurringBillInput,
} from "@/features/bills/schemas";

export interface BillActionResult<T = undefined> {
  ok: boolean;
  message: string;
  fieldErrors?: Record<string, string>;
  data?: T;
}

function collectErrors(
  issues: { path: PropertyKey[]; message: string }[]
): Record<string, string> {
  const map: Record<string, string> = {};
  for (const issue of issues) {
    const key = String(issue.path[0] ?? "form");
    if (!map[key]) map[key] = issue.message;
  }
  return map;
}

function revalidateBillViews(
  roomId: string,
  expenseId?: string,
  refreshLayout = false
) {
  revalidatePath("/bills");
  revalidatePath("/expenses");
  revalidatePath("/expenses/balances");
  revalidatePath("/analytics");
  if (expenseId) revalidatePath(`/expenses/${expenseId}`);
  revalidatePath(`/rooms/${roomId}`);
  revalidatePath("/dashboard");
  if (refreshLayout) {
    revalidatePath("/notifications");
    revalidatePath("/", "layout");
  }
}

function buildSplitConfigFromInput(
  amountPaise: number,
  input: {
    splitType: "EQUAL" | "EXACT" | "PERCENTAGE";
    participantIds?: string[];
    exactSplits?: { userId: string; amountRupees: string }[];
    percentageSplits?: { userId: string; percentage: string }[];
  }
):
  | { ok: true; config: BillSplitConfig; involvedUserIds: string[] }
  | { ok: false; message: string } {
  try {
    if (input.splitType === "EQUAL") {
      const ids = input.participantIds ?? [];
      const computed = computeEqualSplits(amountPaise, ids);
      return {
        ok: true,
        config: { participantIds: computed.map((s) => s.userId) },
        involvedUserIds: computed.map((s) => s.userId),
      };
    }

    if (input.splitType === "EXACT") {
      const entries = (input.exactSplits ?? []).map((entry) => {
        const paise = parseRupeesToPaise(entry.amountRupees);
        if (paise === null) {
          throw new Error("Each custom share must be a valid INR amount.");
        }
        return { userId: entry.userId, sharePaise: paise };
      });
      const computed = computeExactSplits(amountPaise, entries);
      return {
        ok: true,
        config: {
          exactShares: computed.map((s) => ({
            userId: s.userId,
            sharePaise: s.sharePaise,
          })),
        },
        involvedUserIds: computed.map((s) => s.userId),
      };
    }

    const entries = (input.percentageSplits ?? []).map((entry) => {
      const bps = parsePercentToBps(entry.percentage);
      if (bps === null) {
        throw new Error("Each percentage must be between 0 and 100.");
      }
      return { userId: entry.userId, percentageBps: bps };
    });
    const computed = computePercentageSplits(amountPaise, entries);
    return {
      ok: true,
      config: {
        percentageShares: computed.map((s) => ({
          userId: s.userId,
          percentageBps: s.percentageBps ?? 0,
        })),
      },
      involvedUserIds: computed.map((s) => s.userId),
    };
  } catch (error) {
    return {
      ok: false,
      message: error instanceof Error ? error.message : "Invalid bill split setup.",
    };
  }
}

function resolveBillPaymentSplits(
  actualAmountPaise: number,
  splitType: "EQUAL" | "EXACT" | "PERCENTAGE",
  config: BillSplitConfig,
  activeMemberIds: string[]
): ComputedSplit[] {
  const activeSet = new Set(activeMemberIds);

  if (splitType === "EXACT" && config.exactShares && config.exactShares.length > 0) {
    const valid = config.exactShares.filter((s) => activeSet.has(s.userId));
    const sum = valid.reduce((acc, s) => acc + s.sharePaise, 0);
    if (valid.length > 0 && sum === actualAmountPaise) {
      return computeExactSplits(actualAmountPaise, valid);
    }
    // If bill amount changed or a member departed, fall back to equal split across remaining active participants
    const pool = valid.length > 0 ? valid.map((s) => s.userId) : activeMemberIds;
    return computeEqualSplits(actualAmountPaise, pool);
  }

  if (
    splitType === "PERCENTAGE" &&
    config.percentageShares &&
    config.percentageShares.length > 0
  ) {
    const valid = config.percentageShares.filter((s) => activeSet.has(s.userId));
    const bpsSum = valid.reduce((acc, s) => acc + s.percentageBps, 0);
    if (valid.length > 0 && bpsSum === 10_000) {
      return computePercentageSplits(actualAmountPaise, valid);
    }
    const pool = valid.length > 0 ? valid.map((s) => s.userId) : activeMemberIds;
    return computeEqualSplits(actualAmountPaise, pool);
  }

  const configured = (config.participantIds ?? []).filter((id) => activeSet.has(id));
  const pool = configured.length > 0 ? configured : activeMemberIds;
  return computeEqualSplits(actualAmountPaise, pool);
}

export async function createRecurringBillAction(
  input: RecurringBillInput
): Promise<BillActionResult<{ billId: string }>> {
  if (!isAuthConfigured()) {
    return { ok: false, message: "Database is not configured." };
  }

  const session = await getVerifiedSessionForAction();
  if (!session) {
    return { ok: false, message: "Your session has expired. Please sign in again." };
  }

  const parsed = recurringBillInputSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      message: "Please fix the highlighted fields.",
      fieldErrors: collectErrors(parsed.error.issues),
    };
  }

  const data = parsed.data;
  const auth = await requireRoomMember(session.user.id, data.roomId, ["OWNER", "ADMIN"]);
  if (!auth) {
    return { ok: false, message: "Only room Owners or Admins can add recurring bills." };
  }

  const defaultAmountPaise = parseRupeesToPaise(data.defaultAmountRupees);
  if (
    defaultAmountPaise === null ||
    defaultAmountPaise <= 0 ||
    defaultAmountPaise > MAX_BILL_RUPEES * 100
  ) {
    return {
      ok: false,
      message: "Enter a valid positive bill amount up to ₹10,00,000.",
      fieldErrors: { defaultAmountRupees: "Invalid amount." },
    };
  }

  const splitResult = buildSplitConfigFromInput(defaultAmountPaise, data);
  if (!splitResult.ok) {
    return { ok: false, message: splitResult.message };
  }

  const billId = randomUUID();
  const now = new Date();
  const todayIst = getTodayDateIST();
  const billingMonth = todayIst.slice(0, 7);

  try {
    const db = getDb();
    const outcome = await db.transaction(async (tx) => {
      const [roomRows, validMembers] = await Promise.all([
        tx
          .select({
            billingStartDate: schema.rooms.billingStartDate,
            createdAt: schema.rooms.createdAt,
          })
          .from(schema.rooms)
          .where(eq(schema.rooms.id, data.roomId))
          .limit(1),
        tx
          .select({ userId: schema.roomMembers.userId })
          .from(schema.roomMembers)
          .where(
            and(
              eq(schema.roomMembers.roomId, data.roomId),
              inArray(schema.roomMembers.userId, splitResult.involvedUserIds)
            )
          ),
      ]);

      const roomRow = roomRows[0];
      if (!roomRow) return { error: "Room not found." };

      const roomStartDate = roomRow.billingStartDate ?? dateToYmdIST(roomRow.createdAt);
      const effectiveStartDate =
        data.effectiveStartDate ?? (todayIst >= roomStartDate ? todayIst : roomStartDate);

      if (validMembers.length !== splitResult.involvedUserIds.length) {
        return { error: "All selected bill participants must be active room members." };
      }

      await tx.insert(schema.recurringBills).values({
        id: billId,
        roomId: data.roomId,
        createdByUserId: session.user.id,
        title: data.title,
        provider: data.provider || "",
        category: data.category,
        defaultAmountPaise,
        dueDay: data.dueDay,
        effectiveStartDate,
        splitType: data.splitType,
        splitConfigJson: splitResult.config,
        autoRemind: data.autoRemind,
        isActive: true,
        createdAt: now,
        updatedAt: now,
      });

      await tx.insert(schema.activityLogs).values({
        id: randomUUID(),
        roomId: data.roomId,
        actorUserId: session.user.id,
        entityType: "BILL",
        entityId: billId,
        action: "BILL_TEMPLATE_CREATED",
        summary: `${session.user.name} added recurring bill "${data.title}" (${formatINR(defaultAmountPaise)}, due ${formatOrdinalDay(data.dueDay)}).`,
        createdAt: now,
      });

      return { ok: true };
    });

    if ("error" in outcome && outcome.error) {
      return { ok: false, message: outcome.error };
    }

    invalidateBillCycleCache(data.roomId);
    invalidateRoomReminderCache(data.roomId);
    await ensureMonthBillCycles(data.roomId, billingMonth, { force: true });
    revalidateBillViews(data.roomId);

    return {
      ok: true,
      message: `Recurring bill "${data.title}" created.`,
      data: { billId },
    };
  } catch {
    return { ok: false, message: "Could not create recurring bill. Please try again." };
  }
}

export async function updateRecurringBillAction(
  input: UpdateRecurringBillInput
): Promise<BillActionResult> {
  if (!isAuthConfigured()) {
    return { ok: false, message: "Database is not configured." };
  }

  const session = await getVerifiedSessionForAction();
  if (!session) {
    return { ok: false, message: "Your session has expired. Please sign in again." };
  }

  const parsed = updateRecurringBillSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      message: "Please fix the highlighted fields.",
      fieldErrors: collectErrors(parsed.error.issues),
    };
  }

  const data = parsed.data;
  const auth = await requireRoomMember(session.user.id, data.roomId, ["OWNER", "ADMIN"]);
  if (!auth) {
    return { ok: false, message: "Only room Owners or Admins can edit recurring bills." };
  }

  const defaultAmountPaise = parseRupeesToPaise(data.defaultAmountRupees);
  if (
    defaultAmountPaise === null ||
    defaultAmountPaise <= 0 ||
    defaultAmountPaise > MAX_BILL_RUPEES * 100
  ) {
    return { ok: false, message: "Enter a valid positive bill amount up to ₹10,00,000." };
  }

  const splitResult = buildSplitConfigFromInput(defaultAmountPaise, data);
  if (!splitResult.ok) {
    return { ok: false, message: splitResult.message };
  }

  try {
    const db = getDb();
    const now = new Date();
    const currentMonth = getCurrentBillingMonthIST();

    const outcome = await db.transaction(async (tx) => {
      const [roomRows, validMembers] = await Promise.all([
        tx
          .select({
            billingStartDate: schema.rooms.billingStartDate,
            createdAt: schema.rooms.createdAt,
          })
          .from(schema.rooms)
          .where(eq(schema.rooms.id, data.roomId))
          .limit(1),
        tx
          .select({ userId: schema.roomMembers.userId })
          .from(schema.roomMembers)
          .where(
            and(
              eq(schema.roomMembers.roomId, data.roomId),
              inArray(schema.roomMembers.userId, splitResult.involvedUserIds)
            )
          ),
      ]);

      const roomRow = roomRows[0];
      if (!roomRow) return { error: "Room not found." };

      if (validMembers.length !== splitResult.involvedUserIds.length) {
        return { error: "All selected participants must be active room members." };
      }

      const updated = await tx
        .update(schema.recurringBills)
        .set({
          title: data.title,
          provider: data.provider || "",
          category: data.category,
          defaultAmountPaise,
          dueDay: data.dueDay,
          ...(data.effectiveStartDate
            ? { effectiveStartDate: data.effectiveStartDate }
            : {}),
          splitType: data.splitType,
          splitConfigJson: splitResult.config,
          autoRemind: data.autoRemind,
          updatedAt: now,
        })
        .where(
          and(
            eq(schema.recurringBills.id, data.billId),
            eq(schema.recurringBills.roomId, data.roomId),
            eq(schema.recurringBills.isActive, true)
          )
        )
        .returning({ id: schema.recurringBills.id });

      if (updated.length === 0) {
        return { error: "Recurring bill not found." };
      }

      // Sync ONLY unpaid current & already-generated FUTURE cycles (>= currentMonth).
      // Never touch PAID cycles or historical (< currentMonth) cycles!
      const todayYmd = getTodayDateIST();
      const unpaidCurrentAndFuture = await tx
        .select({
          id: schema.billCycles.id,
          billingMonth: schema.billCycles.billingMonth,
        })
        .from(schema.billCycles)
        .where(
          and(
            eq(schema.billCycles.recurringBillId, data.billId),
            gte(schema.billCycles.billingMonth, currentMonth),
            isNull(schema.billCycles.paidAt)
          )
        );

      for (const cycle of unpaidCurrentAndFuture) {
        const dueYmd = buildDueDateString(cycle.billingMonth, data.dueDay);
        const nextStatus = deriveBillCycleStatus(false, dueYmd, todayYmd);
        await tx
          .update(schema.billCycles)
          .set({
            amountPaise: defaultAmountPaise,
            dueDate: dueDateStringToUtc(dueYmd),
            status: nextStatus,
            titleSnapshot: data.title,
            providerSnapshot: data.provider || "",
            categorySnapshot: data.category,
            dueDaySnapshot: data.dueDay,
            splitTypeSnapshot: data.splitType,
            splitConfigSnapshot: splitResult.config,
            updatedAt: now,
          })
          .where(
            and(
              eq(schema.billCycles.id, cycle.id),
              isNull(schema.billCycles.paidAt)
            )
          );
      }

      await tx.insert(schema.activityLogs).values({
        id: randomUUID(),
        roomId: data.roomId,
        actorUserId: session.user.id,
        entityType: "BILL",
        entityId: data.billId,
        action: "BILL_TEMPLATE_UPDATED",
        summary: `${session.user.name} updated recurring bill "${data.title}" (${formatINR(defaultAmountPaise)}, due ${formatOrdinalDay(data.dueDay)}).`,
        createdAt: now,
      });

      return { ok: true };
    });

    if ("error" in outcome && outcome.error) {
      return { ok: false, message: outcome.error };
    }

    invalidateBillCycleCache(data.roomId);
    invalidateRoomReminderCache(data.roomId);
    revalidateBillViews(data.roomId);
    return { ok: true, message: `Updated "${data.title}".` };
  } catch {
    return { ok: false, message: "Could not update recurring bill. Please try again." };
  }
}

export async function archiveRecurringBillAction(
  roomId: string,
  billId: string
): Promise<BillActionResult> {
  if (!isAuthConfigured()) {
    return { ok: false, message: "Database is not configured." };
  }

  const session = await getVerifiedSessionForAction();
  if (!session) {
    return { ok: false, message: "Your session has expired. Please sign in again." };
  }

  const parsed = archiveRecurringBillSchema.safeParse({ roomId, billId });
  if (!parsed.success) {
    return { ok: false, message: "Invalid archive request." };
  }

  const auth = await requireRoomMember(session.user.id, parsed.data.roomId, [
    "OWNER",
    "ADMIN",
  ]);
  if (!auth) {
    return { ok: false, message: "Only room Owners or Admins can archive bills." };
  }

  try {
    const db = getDb();
    const now = new Date();
    const updated = await db
      .update(schema.recurringBills)
      .set({ isActive: false, updatedAt: now })
      .where(
        and(
          eq(schema.recurringBills.id, parsed.data.billId),
          eq(schema.recurringBills.roomId, parsed.data.roomId),
          eq(schema.recurringBills.isActive, true)
        )
      )
      .returning({ title: schema.recurringBills.title });

    if (updated.length === 0) {
      return { ok: false, message: "Recurring bill not found or already archived." };
    }

    await db.insert(schema.activityLogs).values({
      id: randomUUID(),
      roomId: parsed.data.roomId,
      actorUserId: session.user.id,
      entityType: "BILL",
      entityId: parsed.data.billId,
      action: "BILL_TEMPLATE_ARCHIVED",
      summary: `${session.user.name} archived recurring bill "${updated[0].title}".`,
      createdAt: now,
    });

    revalidateBillViews(parsed.data.roomId);
    return { ok: true, message: `"${updated[0].title}" archived.` };
  } catch {
    return { ok: false, message: "Could not archive bill. Please try again." };
  }
}

export async function reactivateRecurringBillAction(
  roomId: string,
  billId: string
): Promise<BillActionResult> {
  if (!isAuthConfigured()) {
    return { ok: false, message: "Database is not configured." };
  }

  const session = await getVerifiedSessionForAction();
  if (!session) {
    return { ok: false, message: "Your session has expired. Please sign in again." };
  }

  const parsed = reactivateRecurringBillSchema.safeParse({ roomId, billId });
  if (!parsed.success) {
    return { ok: false, message: "Invalid reactivate request." };
  }

  const auth = await requireRoomMember(session.user.id, parsed.data.roomId, [
    "OWNER",
    "ADMIN",
  ]);
  if (!auth) {
    return { ok: false, message: "Only room Owners or Admins can reactivate bills." };
  }

  try {
    const db = getDb();
    const now = new Date();
    const updated = await db
      .update(schema.recurringBills)
      .set({ isActive: true, updatedAt: now })
      .where(
        and(
          eq(schema.recurringBills.id, parsed.data.billId),
          eq(schema.recurringBills.roomId, parsed.data.roomId),
          eq(schema.recurringBills.isActive, false)
        )
      )
      .returning({ title: schema.recurringBills.title });

    if (updated.length === 0) {
      return { ok: false, message: "Archived bill not found or already active." };
    }

    await db.insert(schema.activityLogs).values({
      id: randomUUID(),
      roomId: parsed.data.roomId,
      actorUserId: session.user.id,
      entityType: "BILL",
      entityId: parsed.data.billId,
      action: "BILL_TEMPLATE_REACTIVATED",
      summary: `${session.user.name} reactivated recurring bill "${updated[0].title}".`,
      createdAt: now,
    });

    invalidateBillCycleCache(parsed.data.roomId);
    invalidateRoomReminderCache(parsed.data.roomId);
    await ensureMonthBillCycles(parsed.data.roomId, getCurrentBillingMonthIST(), {
      force: true,
    });
    revalidateBillViews(parsed.data.roomId);
    return { ok: true, message: `"${updated[0].title}" reactivated.` };
  } catch {
    return { ok: false, message: "Could not reactivate bill. Please try again." };
  }
}

/**
 * Any room member can pay and log a monthly bill cycle into the Expense ledger.
 * Atomic conditional update prevents duplicate payment logging / race conditions.
 */
export async function payBillCycleAction(
  input: PayBillCycleInput
): Promise<BillActionResult<{ expenseId: string }>> {
  if (!isAuthConfigured()) {
    return { ok: false, message: "Database is not configured." };
  }

  const session = await getVerifiedSessionForAction();
  if (!session) {
    return { ok: false, message: "Your session has expired. Please sign in again." };
  }

  const parsed = payBillCycleSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      message: "Please fix the highlighted fields.",
      fieldErrors: collectErrors(parsed.error.issues),
    };
  }

  const data = parsed.data;
  const auth = await requireRoomMember(session.user.id, data.roomId);
  if (!auth) {
    return { ok: false, message: "You are not a member of this room." };
  }

  const actualPaise = parseRupeesToPaise(data.actualAmountRupees);
  if (
    actualPaise === null ||
    actualPaise <= 0 ||
    actualPaise > MAX_BILL_RUPEES * 100
  ) {
    return {
      ok: false,
      message: "Enter a valid positive payment amount up to ₹10,00,000.",
      fieldErrors: { actualAmountRupees: "Invalid amount." },
    };
  }

  const now = new Date();
  const expenseId = randomUUID();
  const paidAt = dueDateStringToUtc(data.paidDate);

  try {
    const db = getDb();
    const outcome = await db.transaction(async (tx) => {
      // Atomic conditional claim: ONLY one concurrent request can transition unpaid -> PAID
      const claimed = await tx
        .update(schema.billCycles)
        .set({
          status: "PAID",
          amountPaise: actualPaise,
          paidByUserId: data.paidByUserId,
          paidAt,
          linkedExpenseId: null, // populated below inside the same transaction
          updatedAt: now,
        })
        .where(
          and(
            eq(schema.billCycles.id, data.cycleId),
            eq(schema.billCycles.roomId, data.roomId),
            ne(schema.billCycles.status, "PAID"),
            isNull(schema.billCycles.linkedExpenseId)
          )
        )
        .returning({
          id: schema.billCycles.id,
          recurringBillId: schema.billCycles.recurringBillId,
          billingMonth: schema.billCycles.billingMonth,
          titleSnapshot: schema.billCycles.titleSnapshot,
          providerSnapshot: schema.billCycles.providerSnapshot,
          categorySnapshot: schema.billCycles.categorySnapshot,
          dueDaySnapshot: schema.billCycles.dueDaySnapshot,
          splitTypeSnapshot: schema.billCycles.splitTypeSnapshot,
          splitConfigSnapshot: schema.billCycles.splitConfigSnapshot,
        });

      if (claimed.length === 0) {
        return { error: "This bill cycle has already been paid and logged." };
      }

      const cycle = claimed[0];

      // Always prefer frozen cycle snapshot columns; only query live template as fallback
      // for legacy pre-snapshot rows where individual snapshot fields are null.
      const needsTemplateFallback =
        cycle.titleSnapshot === null ||
        cycle.categorySnapshot === null ||
        cycle.dueDaySnapshot === null ||
        cycle.splitTypeSnapshot === null ||
        cycle.splitConfigSnapshot === null;

      const [templateRows, memberRows] = await Promise.all([
        needsTemplateFallback
          ? tx
              .select({
                title: schema.recurringBills.title,
                provider: schema.recurringBills.provider,
                category: schema.recurringBills.category,
                dueDay: schema.recurringBills.dueDay,
                splitType: schema.recurringBills.splitType,
                splitConfigJson: schema.recurringBills.splitConfigJson,
              })
              .from(schema.recurringBills)
              .where(eq(schema.recurringBills.id, cycle.recurringBillId))
              .limit(1)
          : Promise.resolve([]),
        tx
          .select({ userId: schema.roomMembers.userId })
          .from(schema.roomMembers)
          .where(eq(schema.roomMembers.roomId, data.roomId)),
      ]);

      const template = templateRows[0] ?? null;
      const activeMemberIds = memberRows.map((m) => m.userId);
      if ((needsTemplateFallback && !template) || !activeMemberIds.includes(data.paidByUserId)) {
        throw new Error("Invalid bill template or payer.");
      }

      const resolvedTitle = cycle.titleSnapshot ?? template!.title;
      const resolvedProvider =
        cycle.titleSnapshot !== null ? cycle.providerSnapshot : (template?.provider ?? null);
      const resolvedCategory = cycle.categorySnapshot ?? template!.category;
      const resolvedDueDay = cycle.dueDaySnapshot ?? template!.dueDay;
      const resolvedSplitType = cycle.splitTypeSnapshot ?? template!.splitType;
      const resolvedSplitConfig =
        cycle.splitConfigSnapshot ?? template?.splitConfigJson ?? {};

      // Freeze snapshot columns on payment ONLY when not already captured, so historical
      // unpaid cycles NEVER have their frozen snapshot overwritten by later template edits.
      const splits = resolveBillPaymentSplits(
        actualPaise,
        resolvedSplitType,
        resolvedSplitConfig,
        activeMemberIds
      );

      const expenseTitle = `${resolvedTitle} (${cycle.billingMonth})`;
      await tx.insert(schema.expenses).values({
        id: expenseId,
        roomId: data.roomId,
        paidByUserId: data.paidByUserId,
        createdByUserId: session.user.id,
        title: expenseTitle,
        category: resolvedCategory,
        amountPaise: actualPaise,
        splitType: resolvedSplitType,
        incurredAt: paidAt,
        note: data.note || `Logged from Rent & Utilities (${cycle.billingMonth})`,
        createdAt: now,
        updatedAt: now,
      });

      await tx.insert(schema.expenseSplits).values(
        splits.map((s) => ({
          id: randomUUID(),
          expenseId,
          userId: s.userId,
          sharePaise: s.sharePaise,
          percentageBps: s.percentageBps,
          createdAt: now,
        }))
      );

      await tx
        .update(schema.billCycles)
        .set({
          linkedExpenseId: expenseId,
          titleSnapshot: resolvedTitle,
          providerSnapshot: resolvedProvider,
          categorySnapshot: resolvedCategory,
          dueDaySnapshot: resolvedDueDay,
          splitTypeSnapshot: resolvedSplitType,
          splitConfigSnapshot: resolvedSplitConfig,
          updatedAt: now,
        })
        .where(eq(schema.billCycles.id, cycle.id));

      await tx.insert(schema.activityLogs).values({
        id: randomUUID(),
        roomId: data.roomId,
        actorUserId: session.user.id,
        entityType: "BILL",
        entityId: cycle.id,
        action: "BILL_CYCLE_PAID",
        summary: `${session.user.name} marked "${expenseTitle}" paid (${formatINR(actualPaise)}) and logged it to Expenses.`,
        createdAt: now,
      });

      const candidateTargets = splits.filter((s) => s.userId !== session.user.id);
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
              type: "BILL" as const,
              title: `Bill paid: ${resolvedTitle}`,
              body: `${session.user.name} logged ${formatINR(actualPaise)} for ${cycle.billingMonth} in ${auth.roomName}. Your share: ${formatINR(target.sharePaise)}.`,
              dedupeKey: buildBillPaidDedupeKey(cycle.id, expenseId, target.userId),
              createdAt: now,
            }))
          );
        }
      }

      return { expenseId, title: resolvedTitle };
    });

    if ("error" in outcome && outcome.error) {
      return { ok: false, message: outcome.error };
    }

    revalidateBillViews(data.roomId, expenseId, true);
    return {
      ok: true,
      message: `Marked paid and logged ${formatINR(actualPaise)} to Shared Expenses.`,
      data: { expenseId },
    };
  } catch {
    return {
      ok: false,
      message: "Could not log bill payment. Please verify details and try again.",
    };
  }
}
