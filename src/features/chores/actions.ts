"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { and, eq, inArray, sql } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { getVerifiedSessionForAction } from "@/lib/dal/auth";
import { requireRoomMember } from "@/lib/dal/rooms";
import { invalidateRoomReminderCache } from "@/lib/reminders/engine";
import { filterUsersByNotificationPref } from "@/lib/notifications/prefs";
import { isAuthConfigured } from "@/lib/env";
import { dateToYmdIST, dueDateStringToUtc } from "@/lib/bills/dates";
import {
  computeNextChoreDueDate,
  pickNextChoreAssignee,
} from "@/lib/chores/rotation";
import {
  decodeTaskMeta,
  encodeTaskMeta,
  formatDueTime12h,
  inferTaskCategoryFromArea,
  isValidDueTime,
  isTaskActionDateReached,
  TASK_CATEGORY_META,
} from "@/lib/chores/task-metadata";
import { isTaskAssignedTo } from "@/lib/chores/assignment-permission";
import { computeEqualSplits, parseRupeesToPaise } from "@/lib/expenses/calc";
import { MAX_EXPENSE_RUPEES } from "@/features/expenses/schemas";
import { formatINR } from "@/lib/money";
import {
  buildChoreReassignedDedupeKey,
  buildExpenseDedupeKey,
} from "@/lib/notifications/targets";
import {
  archiveChoreSchema,
  choreInputSchema,
  occurrenceActionSchema,
  occurrenceProgressSchema,
  reassignOccurrenceSchema,
  reopenOccurrenceSchema,
  updateChoreSchema,
  type ChoreCompletionExpenseInput,
  type ChoreInput,
  type UpdateChoreInput,
} from "@/features/chores/schemas";

export interface ChoreActionResult<T = undefined> {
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

function revalidateChoreViews(
  roomId: string,
  expenseId?: string,
  refreshLayout = false
) {
  invalidateRoomReminderCache(roomId);
  revalidatePath("/chores");
  revalidatePath("/analytics");
  if (expenseId) {
    revalidatePath("/expenses");
    revalidatePath("/expenses/balances");
    revalidatePath(`/expenses/${expenseId}`);
  }
  revalidatePath(`/rooms/${roomId}`);
  revalidatePath("/dashboard");
  if (refreshLayout) {
    revalidatePath("/notifications");
    revalidatePath("/", "layout");
  }
}

export async function createChoreAction(
  input: ChoreInput
): Promise<ChoreActionResult<{ choreId: string }>> {
  if (!isAuthConfigured()) {
    return { ok: false, message: "Database is not configured." };
  }

  const session = await getVerifiedSessionForAction();
  if (!session) {
    return { ok: false, message: "Your session has expired. Please sign in again." };
  }

  const parsed = choreInputSchema.safeParse(input);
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
    return {
      ok: false,
      message: "Only room Owners or Admins can create household tasks.",
    };
  }

  const category = data.category ?? inferTaskCategoryFromArea(data.area);
  const categoryLabel = TASK_CATEGORY_META[category].label;
  const priority = data.priority ?? "MEDIUM";
  const dueTime = isValidDueTime(data.dueTime) ? data.dueTime : null;
  const isRecurring = data.isRecurring ?? true;
  const rotationEnabled = isRecurring ? data.rotationEnabled : false;
  const initialAssigneeIds = Array.from(
    new Set(
      data.assigneeIds && data.assigneeIds.length > 0
        ? data.assigneeIds
        : [data.initialAssigneeUserId]
    )
  );
  const primaryAssigneeId = initialAssigneeIds[0] ?? data.initialAssigneeUserId;

  const uniqueOrder = Array.from(new Set(data.rotationOrder));
  const checkIds = Array.from(new Set([...uniqueOrder, ...initialAssigneeIds]));
  const choreId = randomUUID();
  const occurrenceId = randomUUID();
  const now = new Date();
  const initialIdx = uniqueOrder.indexOf(primaryAssigneeId);
  const nextRotationIndex =
    initialIdx >= 0 ? (initialIdx + 1) % uniqueOrder.length : 0;

  const encodedMeta = encodeTaskMeta({
    description: data.description ?? "",
    category,
    priority,
    dueTime,
    isRecurring,
    inProgress: false,
    assigneeIds: initialAssigneeIds,
    completionNote: "",
  });

  try {
    const db = getDb();
    const outcome = await db.transaction(async (tx) => {
      const validMembers = await tx
        .select({ userId: schema.roomMembers.userId })
        .from(schema.roomMembers)
        .where(
          and(
            eq(schema.roomMembers.roomId, data.roomId),
            inArray(schema.roomMembers.userId, checkIds)
          )
        );

      if (validMembers.length !== checkIds.length) {
        return { error: "Selected roommates must be active members of this room." };
      }

      await tx.insert(schema.chores).values({
        id: choreId,
        roomId: data.roomId,
        createdByUserId: session.user.id,
        title: data.title,
        area: data.area.trim() || categoryLabel,
        frequency: data.frequency,
        rotationEnabled,
        rotationMode: data.rotationMode,
        rotationOrderJson: uniqueOrder,
        nextRotationIndex,
        isActive: true,
        createdAt: now,
        updatedAt: now,
      });

      await tx.insert(schema.choreOccurrences).values({
        id: occurrenceId,
        choreId,
        roomId: data.roomId,
        assignedToUserId: primaryAssigneeId,
        dueDate: dueDateStringToUtc(data.dueDate),
        status: "PENDING",
        note: encodedMeta,
        createdAt: now,
        updatedAt: now,
      });

      await tx.insert(schema.activityLogs).values({
        id: randomUUID(),
        roomId: data.roomId,
        actorUserId: session.user.id,
        entityType: "CHORE",
        entityId: choreId,
        action: "CHORE_CREATED",
        summary: `${session.user.name} created household task "${data.title}" (${priority} priority${isRecurring ? `, ${data.rotationMode === "FAIR_BALANCE" ? "Fair Balance" : "Round-Robin"}` : ", one-time"}).`,
        createdAt: now,
      });

      const notifyTargets = initialAssigneeIds.filter((uid) => uid !== session.user.id);
      if (notifyTargets.length > 0) {
        const timeText = dueTime ? ` by ${formatDueTime12h(dueTime)}` : "";
        await tx
          .insert(schema.notifications)
          .values(
            notifyTargets.map((uid) => ({
              id: randomUUID(),
              userId: uid,
              type: "CHORE" as const,
              title: `New task assigned: ${data.title}`,
              body: `Assigned to you in ${auth.roomName}, due on ${data.dueDate}${timeText}.`,
              dedupeKey: `chore-assigned:${occurrenceId}:${uid}`,
              createdAt: now,
            }))
          )
          .onConflictDoNothing({
            target: [schema.notifications.userId, schema.notifications.dedupeKey],
          });
      }

      return { choreId };
    });

    if ("error" in outcome && outcome.error) {
      return { ok: false, message: outcome.error };
    }

    revalidateChoreViews(data.roomId, undefined, true);
    return {
      ok: true,
      message: `Household task "${data.title}" created.`,
      data: { choreId },
    };
  } catch {
    return { ok: false, message: "Could not create household task. Please try again." };
  }
}

export async function updateChoreAction(
  input: UpdateChoreInput
): Promise<ChoreActionResult> {
  if (!isAuthConfigured()) {
    return { ok: false, message: "Database is not configured." };
  }

  const session = await getVerifiedSessionForAction();
  if (!session) {
    return { ok: false, message: "Your session has expired. Please sign in again." };
  }

  const parsed = updateChoreSchema.safeParse(input);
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
    return { ok: false, message: "Only room Owners or Admins can edit household tasks." };
  }

  const uniqueOrder = Array.from(new Set(data.rotationOrder));

  try {
    const db = getDb();
    const now = new Date();
    const outcome = await db.transaction(async (tx) => {
      const validMembers = await tx
        .select({ userId: schema.roomMembers.userId })
        .from(schema.roomMembers)
        .where(
          and(
            eq(schema.roomMembers.roomId, data.roomId),
            inArray(schema.roomMembers.userId, uniqueOrder)
          )
        );

      if (validMembers.length !== uniqueOrder.length) {
        return { error: "Rotation members must belong to this room." };
      }

      // Lock pending occurrences first, consistent with lifecycle operations.
      const pending = data.category ? await tx.select({
        id: schema.choreOccurrences.id,
        note: schema.choreOccurrences.note,
        assignedToUserId: schema.choreOccurrences.assignedToUserId,
      }).from(schema.choreOccurrences).where(and(
        eq(schema.choreOccurrences.choreId, data.choreId),
        eq(schema.choreOccurrences.roomId, data.roomId),
        eq(schema.choreOccurrences.status, "PENDING"),
      )).for("update", { of: schema.choreOccurrences }) : [];

      const updated = await tx
        .update(schema.chores)
        .set({
          title: data.title,
          area: data.area,
          frequency: data.frequency,
          rotationEnabled: data.rotationEnabled,
          rotationMode: data.rotationMode,
          rotationOrderJson: uniqueOrder,
          updatedAt: now,
        })
        .where(
          and(
            eq(schema.chores.id, data.choreId),
            eq(schema.chores.roomId, data.roomId),
            eq(schema.chores.isActive, true)
          )
        )
        .returning({ id: schema.chores.id });

      if (updated.length === 0) return { error: "Household task not found." };

      // The displayed category is stored in occurrence metadata rather than the
      // template area alone. Preserve assignees, due time, notes and status.
      if (data.category) for (const occurrence of pending) {
        const meta = decodeTaskMeta(occurrence.note, data.area, occurrence.assignedToUserId);
        await tx.update(schema.choreOccurrences).set({
          note: encodeTaskMeta({ ...meta, category: data.category }),
          updatedAt: now,
        }).where(eq(schema.choreOccurrences.id, occurrence.id));
      }

      await tx.insert(schema.activityLogs).values({
        id: randomUUID(),
        roomId: data.roomId,
        actorUserId: session.user.id,
        entityType: "CHORE",
        entityId: data.choreId,
        action: "CHORE_UPDATED",
        summary: `${session.user.name} updated household task "${data.title}".`,
        createdAt: now,
      });

      return { ok: true };
    });

    if ("error" in outcome && outcome.error) {
      return { ok: false, message: outcome.error };
    }

    revalidateChoreViews(data.roomId);
    return { ok: true, message: `Updated "${data.title}".` };
  } catch {
    return { ok: false, message: "Could not update household task. Please try again." };
  }
}

/**
 * Completes a pending chore occurrence and atomically creates the next rotated occurrence.
 * Optionally logs a related shared expense ONLY when explicitly requested by the user.
 * Conditional `WHERE status = 'PENDING'` prevents double completion, duplicate rotations,
 * and duplicate expense creation under concurrent requests.
 */
export async function completeChoreOccurrenceAction(
  roomId: string,
  occurrenceId: string,
  note?: string,
  optionalExpense?: ChoreCompletionExpenseInput
): Promise<ChoreActionResult<{ expenseId?: string }>> {
  if (!isAuthConfigured()) {
    return { ok: false, message: "Database is not configured." };
  }

  const session = await getVerifiedSessionForAction();
  if (!session) {
    return { ok: false, message: "Your session has expired. Please sign in again." };
  }

  const parsed = occurrenceActionSchema.safeParse({
    roomId,
    occurrenceId,
    note,
    optionalExpense,
  });
  if (!parsed.success) {
    return {
      ok: false,
      message: parsed.error.issues[0]?.message ?? "Invalid household task action.",
      fieldErrors: collectErrors(parsed.error.issues),
    };
  }

  let expenseAmountPaise: number | null = null;
  if (parsed.data.optionalExpense) {
    const parsedPaise = parseRupeesToPaise(parsed.data.optionalExpense.amountRupees);
    if (
      parsedPaise === null ||
      parsedPaise <= 0 ||
      parsedPaise > MAX_EXPENSE_RUPEES * 100
    ) {
      return {
        ok: false,
        message: "Enter a valid positive expense amount up to ₹10,00,000.",
      };
    }
    expenseAmountPaise = parsedPaise;
  }

  const auth = await requireRoomMember(session.user.id, parsed.data.roomId);
  if (!auth) {
    return { ok: false, message: "You are not a member of this room." };
  }

  const now = new Date();

  try {
    const db = getDb();
    const outcome = await db.transaction(async (tx) => {
      const targetRows = await tx
        .select({
          id: schema.choreOccurrences.id,
          choreId: schema.choreOccurrences.choreId,
          assignedToUserId: schema.choreOccurrences.assignedToUserId,
          dueDate: schema.choreOccurrences.dueDate,
          status: schema.choreOccurrences.status,
          note: schema.choreOccurrences.note,
        })
        .from(schema.choreOccurrences)
        .where(
          and(
            eq(schema.choreOccurrences.id, parsed.data.occurrenceId),
            eq(schema.choreOccurrences.roomId, parsed.data.roomId)
          )
        )
        .limit(1).for("update", { of: schema.choreOccurrences });

      const target = targetRows[0];
      if (!target) return { error: "Task not found." };
      if (target.status !== "PENDING") {
        return { error: "This task was already completed or skipped." };
      }

      const [choreRows, activeMembers, countRows] = await Promise.all([
        tx
          .select()
          .from(schema.chores)
          .where(eq(schema.chores.id, target.choreId))
          .limit(1),
        tx
          .select({ userId: schema.roomMembers.userId })
          .from(schema.roomMembers)
          .where(eq(schema.roomMembers.roomId, parsed.data.roomId))
          .orderBy(schema.roomMembers.joinedAt),
        tx
          .select({
            userId: schema.choreOccurrences.completedByUserId,
            total: sql<number>`count(*)::int`,
          })
          .from(schema.choreOccurrences)
          .where(
            and(
              eq(schema.choreOccurrences.roomId, parsed.data.roomId),
              eq(schema.choreOccurrences.status, "COMPLETED")
            )
          )
          .groupBy(schema.choreOccurrences.completedByUserId),
      ]);

      const chore = choreRows[0];
      if (!chore) return { error: "Task template not found." };

      const activeMemberIds = activeMembers.map((m) => m.userId);
      const activeSet = new Set(activeMemberIds);
      const currentMeta = decodeTaskMeta(target.note, chore.area, target.assignedToUserId);
      const activeAssigneeIds = currentMeta.assigneeIds.filter((id) => activeSet.has(id));
      if (!isTaskAssignedTo(session.user.id, target.assignedToUserId, activeAssigneeIds)) {
        return { error: "Only the assigned roommate can complete this task. Ask an admin to reassign it if needed." };
      }

      if (!isTaskActionDateReached(dateToYmdIST(target.dueDate), dateToYmdIST(now))) {
        return { error: `Task is available from ${dateToYmdIST(target.dueDate)} (IST).` };
      }

      const completedMetaNote = encodeTaskMeta({
        ...currentMeta,
        inProgress: false,
        completionNote: parsed.data.note || currentMeta.completionNote,
      });

      // Atomic conditional claim prevents concurrent double completion and duplicate expenses
      const claimed = await tx
        .update(schema.choreOccurrences)
        .set({
          status: "COMPLETED",
          completedAt: now,
          completedByUserId: session.user.id,
          note: completedMetaNote,
          updatedAt: now,
        })
        .where(
          and(
            eq(schema.choreOccurrences.id, target.id),
            eq(schema.choreOccurrences.status, "PENDING")
          )
        )
        .returning({ id: schema.choreOccurrences.id });

      if (claimed.length === 0) {
        return { error: "This task was already completed." };
      }

      const completionCounts: Record<string, number> = {};
      for (const row of countRows) {
        if (row.userId) completionCounts[row.userId] = row.total;
      }

      let spawnedNext = false;
      if (chore.isActive && currentMeta.isRecurring) {
        // Guard against spawning a duplicate pending task (e.g., if a previous completion was reopened)
        const existingPendingRows = await tx
          .select({
            id: schema.choreOccurrences.id,
            status: schema.choreOccurrences.status,
          })
          .from(schema.choreOccurrences)
          .where(
            and(
              eq(schema.choreOccurrences.choreId, chore.id),
              eq(schema.choreOccurrences.roomId, parsed.data.roomId),
              eq(schema.choreOccurrences.status, "PENDING")
            )
          );
        const hasOtherPending = existingPendingRows.some(
          (row) => row.id !== target.id && row.status === "PENDING"
        );

        if (!hasOtherPending) {
          const currentDueYmd = dateToYmdIST(target.dueDate);
          const nextDueYmd = computeNextChoreDueDate(currentDueYmd, chore.frequency);
          const { nextAssigneeId, nextRotationIndex } = pickNextChoreAssignee({
            mode: chore.rotationMode,
            rotationEnabled: chore.rotationEnabled,
            rotationOrder: Array.isArray(chore.rotationOrderJson)
              ? chore.rotationOrderJson
              : [],
            nextRotationIndex: chore.nextRotationIndex,
            currentAssigneeId: target.assignedToUserId,
            activeMemberIds,
            completionCounts,
          });

          const nextOccId = randomUUID();
          const nextMetaNote = encodeTaskMeta({
            description: currentMeta.description,
            category: currentMeta.category,
            priority: currentMeta.priority,
            dueTime: currentMeta.dueTime,
            isRecurring: true,
            inProgress: false,
            assigneeIds: nextAssigneeId ? [nextAssigneeId] : [],
            completionNote: "",
          });

          await tx.insert(schema.choreOccurrences).values({
            id: nextOccId,
            choreId: chore.id,
            roomId: parsed.data.roomId,
            assignedToUserId: nextAssigneeId,
            dueDate: dueDateStringToUtc(nextDueYmd),
            status: "PENDING",
            note: nextMetaNote,
            createdAt: now,
            updatedAt: now,
          });
          spawnedNext = true;

          await tx
            .update(schema.chores)
            .set({ nextRotationIndex, updatedAt: now })
            .where(eq(schema.chores.id, chore.id));

          if (nextAssigneeId && nextAssigneeId !== session.user.id) {
            const timeText = currentMeta.dueTime
              ? ` by ${formatDueTime12h(currentMeta.dueTime)}`
              : "";
            await tx
              .insert(schema.notifications)
              .values({
                id: randomUUID(),
                userId: nextAssigneeId,
                type: "CHORE",
                title: `Your turn: ${chore.title}`,
                body: `${session.user.name} completed the previous round in ${auth.roomName}. Next due: ${nextDueYmd}${timeText}.`,
                dedupeKey: `chore-assigned:${nextOccId}:${nextAssigneeId}`,
                createdAt: now,
              })
              .onConflictDoNothing({
                target: [schema.notifications.userId, schema.notifications.dedupeKey],
              });
          }
        }
      }

      // Notify co-assignees when someone else completes the shared task
      const coAssignees = activeAssigneeIds.filter((uid) => uid !== session.user.id);
      if (coAssignees.length > 0) {
        await tx
          .insert(schema.notifications)
          .values(
            coAssignees.map((uid) => ({
              id: randomUUID(),
              userId: uid,
              type: "CHORE" as const,
              title: `Task completed: ${chore.title}`,
              body: `${session.user.name} marked "${chore.title}" as completed in ${auth.roomName}.`,
              dedupeKey: `chore-assigned:${target.id}:${uid}:done`,
              createdAt: now,
            }))
          )
          .onConflictDoNothing({
            target: [schema.notifications.userId, schema.notifications.dedupeKey],
          });
      }

      let createdExpenseId: string | undefined;
      if (parsed.data.optionalExpense && expenseAmountPaise !== null) {
        const requestedParticipants = Array.from(
          new Set(
            (parsed.data.optionalExpense.participantIds ?? activeMemberIds).filter((id) =>
              activeSet.has(id)
            )
          )
        );
        const participantIds =
          requestedParticipants.length > 0 ? requestedParticipants : activeMemberIds;

        const splits = computeEqualSplits(expenseAmountPaise, participantIds);
        const splitSum = splits.reduce((sum, s) => sum + s.sharePaise, 0);
        if (splitSum !== expenseAmountPaise) {
          throw new Error("Calculated shares do not match total amount.");
        }

        const requestedPayer = parsed.data.optionalExpense.paidByUserId;
        const resolvedPayerId =
          requestedPayer && activeSet.has(requestedPayer)
            ? requestedPayer
            : session.user.id;

        createdExpenseId = randomUUID();
        const expenseTitle =
          parsed.data.optionalExpense.title?.trim() || `${chore.title} supplies`;
        const expenseNote = parsed.data.note
          ? `${parsed.data.note} (From task: ${chore.title})`.slice(0, 240)
          : `Logged when completing household task "${chore.title}".`.slice(0, 240);

        await tx.insert(schema.expenses).values({
          id: createdExpenseId,
          roomId: parsed.data.roomId,
          paidByUserId: resolvedPayerId,
          createdByUserId: session.user.id,
          title: expenseTitle,
          category: parsed.data.optionalExpense.category,
          amountPaise: expenseAmountPaise,
          splitType: "EQUAL",
          incurredAt: now,
          note: expenseNote,
          createdAt: now,
          updatedAt: now,
        });

        await tx.insert(schema.expenseSplits).values(
          splits.map((s) => ({
            id: randomUUID(),
            expenseId: createdExpenseId!,
            userId: s.userId,
            sharePaise: s.sharePaise,
            percentageBps: s.percentageBps,
            createdAt: now,
          }))
        );

        await tx.insert(schema.activityLogs).values({
          id: randomUUID(),
          roomId: parsed.data.roomId,
          actorUserId: session.user.id,
          entityType: "EXPENSE",
          entityId: createdExpenseId,
          action: "EXPENSE_CREATED",
          summary: `${session.user.name} added "${expenseTitle}" (${formatINR(expenseAmountPaise)}) while completing task "${chore.title}".`,
          createdAt: now,
        });

        const candidateTargets = splits.filter(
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
              notifyTargets.map((t) => ({
                id: randomUUID(),
                userId: t.userId,
                type: "EXPENSE" as const,
                title: `New expense: ${expenseTitle}`,
                body: `${session.user.name} logged ${formatINR(expenseAmountPaise!)} from task "${chore.title}" in ${auth.roomName}. Your share: ${formatINR(t.sharePaise)}.`,
                dedupeKey: buildExpenseDedupeKey("created", createdExpenseId!, t.userId),
                createdAt: now,
              }))
            );
          }
        }
      }

      await tx.insert(schema.activityLogs).values({
        id: randomUUID(),
        roomId: parsed.data.roomId,
        actorUserId: session.user.id,
        entityType: "CHORE",
        entityId: target.id,
        action: "CHORE_COMPLETED",
        summary: `${session.user.name} completed task "${chore.title}".`,
        createdAt: now,
      });

      return { title: chore.title, expenseId: createdExpenseId, spawnedNext };
    });

    if ("error" in outcome && outcome.error) {
      return { ok: false, message: outcome.error };
    }

    revalidateChoreViews(parsed.data.roomId, outcome.expenseId, true);
    const nextSuffix = outcome.spawnedNext ? " and scheduled the next turn" : "";
    return {
      ok: true,
      message: outcome.expenseId
        ? `Completed "${outcome.title}"${nextSuffix}, and logged ${formatINR(expenseAmountPaise!)} to Expenses.`
        : `Completed "${outcome.title}"${nextSuffix}.`,
      data: outcome.expenseId ? { expenseId: outcome.expenseId } : undefined,
    };
  } catch {
    return { ok: false, message: "Could not complete task. Please try again." };
  }
}

export async function setChoreOccurrenceInProgressAction(
  roomId: string,
  occurrenceId: string,
  inProgress: boolean
): Promise<ChoreActionResult> {
  if (!isAuthConfigured()) {
    return { ok: false, message: "Database is not configured." };
  }

  const session = await getVerifiedSessionForAction();
  if (!session) {
    return { ok: false, message: "Your session has expired. Please sign in again." };
  }

  const parsed = occurrenceProgressSchema.safeParse({
    roomId,
    occurrenceId,
    inProgress,
  });
  if (!parsed.success) {
    return { ok: false, message: "Invalid task status update." };
  }

  const auth = await requireRoomMember(session.user.id, parsed.data.roomId);
  if (!auth) {
    return { ok: false, message: "You are not a member of this room." };
  }

  const now = new Date();

  try {
    const db = getDb();
    const outcome = await db.transaction(async (tx) => {
      const rows = await tx
        .select({
          id: schema.choreOccurrences.id,
          choreId: schema.choreOccurrences.choreId,
          assignedToUserId: schema.choreOccurrences.assignedToUserId,
          status: schema.choreOccurrences.status,
          dueDate: schema.choreOccurrences.dueDate,
          note: schema.choreOccurrences.note,
          area: schema.chores.area,
          title: schema.chores.title,
        })
        .from(schema.choreOccurrences)
        .innerJoin(schema.chores, eq(schema.chores.id, schema.choreOccurrences.choreId))
        .where(
          and(
            eq(schema.choreOccurrences.id, parsed.data.occurrenceId),
            eq(schema.choreOccurrences.roomId, parsed.data.roomId)
          )
        )
        .limit(1).for("update", { of: schema.choreOccurrences });

      const target = rows[0];
      if (!target) return { error: "Task not found." };
      if (target.status !== "PENDING") {
        return { error: "Only open tasks can be marked in progress." };
      }

      const meta = decodeTaskMeta(target.note, target.area, target.assignedToUserId);
      if (!isTaskAssignedTo(session.user.id, target.assignedToUserId, meta.assigneeIds)) {
        return { error: "Only the assigned roommate can update task status." };
      }

      if (!isTaskActionDateReached(dateToYmdIST(target.dueDate), dateToYmdIST(now))) {
        return { error: `Task is available from ${dateToYmdIST(target.dueDate)} (IST).` };
      }

      const nextNote = encodeTaskMeta({
        ...meta,
        inProgress: parsed.data.inProgress,
      });

      const updated = await tx
        .update(schema.choreOccurrences)
        .set({ note: nextNote, updatedAt: now })
        .where(
          and(
            eq(schema.choreOccurrences.id, target.id),
            eq(schema.choreOccurrences.status, "PENDING")
          )
        )
        .returning({ id: schema.choreOccurrences.id });

      if (updated.length === 0) return { error: "Task status changed concurrently." };

      return { title: target.title };
    });

    if ("error" in outcome && outcome.error) {
      return { ok: false, message: outcome.error };
    }

    revalidateChoreViews(parsed.data.roomId);
    return {
      ok: true,
      message: parsed.data.inProgress
        ? `Marked "${outcome.title}" as In Progress.`
        : `Moved "${outcome.title}" back to Pending.`,
    };
  } catch {
    return { ok: false, message: "Could not update task status. Please try again." };
  }
}

/**
 * Allows room Owners/Admins to reopen a completed household task while preserving history.
 */
export async function reopenChoreOccurrenceAction(
  roomId: string,
  occurrenceId: string
): Promise<ChoreActionResult> {
  if (!isAuthConfigured()) {
    return { ok: false, message: "Database is not configured." };
  }

  const session = await getVerifiedSessionForAction();
  if (!session) {
    return { ok: false, message: "Your session has expired. Please sign in again." };
  }

  const parsed = reopenOccurrenceSchema.safeParse({ roomId, occurrenceId });
  if (!parsed.success) {
    return { ok: false, message: "Invalid reopen request." };
  }

  const auth = await requireRoomMember(session.user.id, parsed.data.roomId, [
    "OWNER",
    "ADMIN",
  ]);
  if (!auth) {
    return { ok: false, message: "Only room Owners or Admins can reopen tasks." };
  }

  try {
    const db = getDb();
    const now = new Date();

    const outcome = await db.transaction(async (tx) => {
      const rows = await tx
        .select({
          id: schema.choreOccurrences.id,
          choreId: schema.choreOccurrences.choreId,
          assignedToUserId: schema.choreOccurrences.assignedToUserId,
          status: schema.choreOccurrences.status,
          note: schema.choreOccurrences.note,
          area: schema.chores.area,
          title: schema.chores.title,
          isActive: schema.chores.isActive,
        })
        .from(schema.choreOccurrences)
        .innerJoin(schema.chores, eq(schema.chores.id, schema.choreOccurrences.choreId))
        .where(
          and(
            eq(schema.choreOccurrences.id, parsed.data.occurrenceId),
            eq(schema.choreOccurrences.roomId, parsed.data.roomId)
          )
        )
        .limit(1);

      const target = rows[0];
      if (!target) return { error: "Task not found." };
      if (!target.isActive) {
        return {
          error:
            "Cannot reopen a task from an archived household task schedule. Create a new task instead.",
        };
      }
      if (target.status !== "COMPLETED") {
        return { error: "Only completed tasks can be reopened." };
      }

      const meta = decodeTaskMeta(target.note, target.area, target.assignedToUserId);
      const nextNote = encodeTaskMeta({
        ...meta,
        inProgress: false,
      });

      const updated = await tx
        .update(schema.choreOccurrences)
        .set({
          status: "PENDING",
          completedAt: null,
          completedByUserId: null,
          note: nextNote,
          updatedAt: now,
        })
        .where(
          and(
            eq(schema.choreOccurrences.id, target.id),
            eq(schema.choreOccurrences.roomId, parsed.data.roomId),
            eq(schema.choreOccurrences.status, "COMPLETED")
          )
        )
        .returning({ id: schema.choreOccurrences.id });

      if (updated.length === 0) {
        return { error: "Task was already reopened." };
      }

      await tx.insert(schema.activityLogs).values({
        id: randomUUID(),
        roomId: parsed.data.roomId,
        actorUserId: session.user.id,
        entityType: "CHORE",
        entityId: target.id,
        action: "CHORE_REOPENED",
        summary: `${session.user.name} reopened task "${target.title}".`,
        createdAt: now,
      });

      const notifyTargets = meta.assigneeIds.filter((uid) => uid !== session.user.id);
      if (notifyTargets.length > 0) {
        await tx
          .insert(schema.notifications)
          .values(
            notifyTargets.map((uid) => ({
              id: randomUUID(),
              userId: uid,
              type: "CHORE" as const,
              title: `Task reopened: ${target.title}`,
              body: `${session.user.name} reopened "${target.title}" in ${auth.roomName}.`,
              dedupeKey: `chore-reassigned:${target.id}:${uid}:${now.getTime()}`,
              createdAt: now,
            }))
          )
          .onConflictDoNothing({
            target: [schema.notifications.userId, schema.notifications.dedupeKey],
          });
      }

      return { title: target.title };
    });

    if ("error" in outcome && outcome.error) {
      return { ok: false, message: outcome.error };
    }

    revalidateChoreViews(parsed.data.roomId, undefined, true);
    return { ok: true, message: `Reopened "${outcome.title}".` };
  } catch {
    return { ok: false, message: "Could not reopen task. Please try again." };
  }
}

export async function reassignChoreOccurrenceAction(
  roomId: string,
  occurrenceId: string,
  assigneeUserId: string,
  assigneeIds?: string[]
): Promise<ChoreActionResult> {
  if (!isAuthConfigured()) {
    return { ok: false, message: "Database is not configured." };
  }

  const session = await getVerifiedSessionForAction();
  if (!session) {
    return { ok: false, message: "Your session has expired. Please sign in again." };
  }

  const parsed = reassignOccurrenceSchema.safeParse({
    roomId,
    occurrenceId,
    assigneeUserId,
    assigneeIds,
  });
  if (!parsed.success) {
    return { ok: false, message: "Invalid reassign request." };
  }

  const auth = await requireRoomMember(session.user.id, parsed.data.roomId, [
    "OWNER",
    "ADMIN",
  ]);
  if (!auth) {
    return {
      ok: false,
      message: "Only room Owners or Admins can reassign household tasks.",
    };
  }

  const nextAssigneeIds = Array.from(
    new Set(
      parsed.data.assigneeIds && parsed.data.assigneeIds.length > 0
        ? parsed.data.assigneeIds
        : [parsed.data.assigneeUserId]
    )
  );
  const primaryAssigneeId = nextAssigneeIds[0] ?? parsed.data.assigneeUserId;

  try {
    const db = getDb();
    const now = new Date();

    const outcome = await db.transaction(async (tx) => {
      const targetMembers = await tx
        .select({ userId: schema.roomMembers.userId, name: schema.user.name })
        .from(schema.roomMembers)
        .innerJoin(schema.user, eq(schema.user.id, schema.roomMembers.userId))
        .where(
          and(
            eq(schema.roomMembers.roomId, parsed.data.roomId),
            inArray(schema.roomMembers.userId, nextAssigneeIds)
          )
        );

      if (targetMembers.length !== nextAssigneeIds.length) {
        return { error: "Selected roommates must be active members of this room." };
      }

      const existingRows = await tx
        .select({
          id: schema.choreOccurrences.id,
          choreId: schema.choreOccurrences.choreId,
          assignedToUserId: schema.choreOccurrences.assignedToUserId,
          note: schema.choreOccurrences.note,
          area: schema.chores.area,
          title: schema.chores.title,
        })
        .from(schema.choreOccurrences)
        .innerJoin(schema.chores, eq(schema.chores.id, schema.choreOccurrences.choreId))
        .where(
          and(
            eq(schema.choreOccurrences.id, parsed.data.occurrenceId),
            eq(schema.choreOccurrences.roomId, parsed.data.roomId),
            eq(schema.choreOccurrences.status, "PENDING")
          )
        )
        .limit(1).for("update", { of: schema.choreOccurrences });

      const existing = existingRows[0];
      if (!existing) {
        return { error: "Open task not found." };
      }

      const currentMeta = decodeTaskMeta(
        existing.note,
        existing.area,
        existing.assignedToUserId
      );
      const nextNote = encodeTaskMeta({
        ...currentMeta,
        assigneeIds: nextAssigneeIds,
      });

      await tx
        .update(schema.choreOccurrences)
        .set({
          assignedToUserId: primaryAssigneeId,
          note: nextNote,
          updatedAt: now,
        })
        .where(
          and(
            eq(schema.choreOccurrences.id, existing.id),
            eq(schema.choreOccurrences.status, "PENDING")
          )
        );

      const assigneeNames = targetMembers.map((m) => m.name).join(", ");
      const title = existing.title;

      await tx.insert(schema.activityLogs).values({
        id: randomUUID(),
        roomId: parsed.data.roomId,
        actorUserId: session.user.id,
        entityType: "CHORE",
        entityId: parsed.data.occurrenceId,
        action: "CHORE_REASSIGNED",
        summary: `${session.user.name} assigned task "${title}" to ${assigneeNames}.`,
        createdAt: now,
      });

      const notifyTargets = nextAssigneeIds.filter((uid) => uid !== session.user.id);
      if (notifyTargets.length > 0) {
        await tx.insert(schema.notifications).values(
          notifyTargets.map((uid) => ({
            id: randomUUID(),
            userId: uid,
            type: "CHORE" as const,
            title: `Task assigned: ${title}`,
            body: `${session.user.name} reassigned "${title}" to you in ${auth.roomName}.`,
            dedupeKey: buildChoreReassignedDedupeKey(
              parsed.data.occurrenceId,
              uid,
              now.getTime()
            ),
            createdAt: now,
          }))
        );
      }

      return { assigneeName: assigneeNames };
    });

    if ("error" in outcome && outcome.error) {
      return { ok: false, message: outcome.error };
    }

    revalidateChoreViews(parsed.data.roomId, undefined, true);
    return { ok: true, message: `Reassigned to ${outcome.assigneeName}.` };
  } catch {
    return { ok: false, message: "Could not reassign task. Please try again." };
  }
}

export async function archiveChoreAction(
  roomId: string,
  choreId: string
): Promise<ChoreActionResult> {
  if (!isAuthConfigured()) {
    return { ok: false, message: "Database is not configured." };
  }

  const session = await getVerifiedSessionForAction();
  if (!session) {
    return { ok: false, message: "Your session has expired. Please sign in again." };
  }

  const parsed = archiveChoreSchema.safeParse({ roomId, choreId });
  if (!parsed.success) {
    return { ok: false, message: "Invalid archive request." };
  }

  const auth = await requireRoomMember(session.user.id, parsed.data.roomId, [
    "OWNER",
    "ADMIN",
  ]);
  if (!auth) {
    return { ok: false, message: "Only room Owners or Admins can archive household tasks." };
  }

  try {
    const db = getDb();
    const now = new Date();
    const updated = await db
      .update(schema.chores)
      .set({ isActive: false, updatedAt: now })
      .where(
        and(
          eq(schema.chores.id, parsed.data.choreId),
          eq(schema.chores.roomId, parsed.data.roomId),
          eq(schema.chores.isActive, true)
        )
      )
      .returning({ title: schema.chores.title });

    if (updated.length === 0) {
      return { ok: false, message: "Household task not found or already archived." };
    }

    await db.insert(schema.activityLogs).values({
      id: randomUUID(),
      roomId: parsed.data.roomId,
      actorUserId: session.user.id,
      entityType: "CHORE",
      entityId: parsed.data.choreId,
      action: "CHORE_ARCHIVED",
      summary: `${session.user.name} archived chore "${updated[0].title}".`,
      createdAt: now,
    });

    revalidateChoreViews(parsed.data.roomId);
    return { ok: true, message: `"${updated[0].title}" archived (history preserved).` };
  } catch {
    return { ok: false, message: "Could not archive household task. Please try again." };
  }
}
