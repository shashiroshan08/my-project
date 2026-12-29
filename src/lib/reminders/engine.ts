import "server-only";
import { randomUUID } from "node:crypto";
import { and, eq, inArray, isNull } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import {
  dateToYmdIST,
  deriveBillCycleStatus,
  diffDaysYmd,
  getTodayDateIST,
} from "@/lib/bills/dates";
import {
  decodeTaskMeta,
  formatDueTime12h,
  getNowTimeIST,
  isValidDueTime,
} from "@/lib/chores/task-metadata";
import { formatINR } from "@/lib/money";

/**
 * Generates idempotent in-app reminders for upcoming/due-today/overdue bills and chores.
 * Respects per-user notification preferences (`rentReminders`, `choreDigest`).
 * Uses the unique `(user_id, dedupe_key)` index so repeated runs NEVER duplicate or reset `read_at`.
 */
export async function syncRoomReminders(roomId: string): Promise<number> {
  const db = getDb();
  const today = getTodayDateIST();
  const now = new Date();

  const [roomRows, memberRows, billRows, choreRows] = await Promise.all([
    db
      .select({ name: schema.rooms.name })
      .from(schema.rooms)
      .where(and(eq(schema.rooms.id, roomId), isNull(schema.rooms.archivedAt)))
      .limit(1),
    db
      .select({ userId: schema.roomMembers.userId })
      .from(schema.roomMembers)
      .where(eq(schema.roomMembers.roomId, roomId)),
    db
      .select({
        cycleId: schema.billCycles.id,
        title: schema.recurringBills.title,
        autoRemind: schema.recurringBills.autoRemind,
        amountPaise: schema.billCycles.amountPaise,
        dueDate: schema.billCycles.dueDate,
        paidAt: schema.billCycles.paidAt,
      })
      .from(schema.billCycles)
      .innerJoin(
        schema.recurringBills,
        eq(schema.recurringBills.id, schema.billCycles.recurringBillId)
      )
      .where(
        and(
          eq(schema.billCycles.roomId, roomId),
          isNull(schema.billCycles.paidAt),
          eq(schema.recurringBills.isActive, true)
        )
      ),
    db
      .select({
        occurrenceId: schema.choreOccurrences.id,
        title: schema.chores.title,
        area: schema.chores.area,
        assignedToUserId: schema.choreOccurrences.assignedToUserId,
        dueDate: schema.choreOccurrences.dueDate,
        note: schema.choreOccurrences.note,
      })
      .from(schema.choreOccurrences)
      .innerJoin(schema.chores, eq(schema.chores.id, schema.choreOccurrences.choreId))
      .where(
        and(
          eq(schema.choreOccurrences.roomId, roomId),
          eq(schema.choreOccurrences.status, "PENDING"),
          eq(schema.chores.isActive, true)
        )
      ),
  ]);

  const roomName = roomRows[0]?.name;
  if (!roomName || memberRows.length === 0) return 0;

  const memberIds = memberRows.map((m) => m.userId);
  const prefRows = await db
    .select({
      userId: schema.userProfile.userId,
      rentReminders: schema.userProfile.rentReminders,
      choreDigest: schema.userProfile.choreDigest,
    })
    .from(schema.userProfile)
    .where(inArray(schema.userProfile.userId, memberIds));

  const prefMap = new Map(prefRows.map((p) => [p.userId, p]));

  const toInsert: {
    id: string;
    userId: string;
    type: "BILL" | "CHORE";
    title: string;
    body: string;
    dedupeKey: string;
    createdAt: Date;
  }[] = [];

  for (const bill of billRows) {
    if (!bill.autoRemind) continue;
    const dueYmd = dateToYmdIST(bill.dueDate);
    const status = deriveBillCycleStatus(Boolean(bill.paidAt), dueYmd, today);
    if (status !== "DUE_SOON" && status !== "DUE_TODAY" && status !== "OVERDUE") {
      continue;
    }

    for (const member of memberRows) {
      const wantsBills = prefMap.get(member.userId)?.rentReminders ?? true;
      if (!wantsBills) continue;

      toInsert.push({
        id: randomUUID(),
        userId: member.userId,
        type: "BILL",
        title:
          status === "OVERDUE"
            ? `Overdue bill: ${bill.title}`
            : status === "DUE_TODAY"
              ? `Due today: ${bill.title}`
              : `Upcoming bill: ${bill.title}`,
        body:
          status === "OVERDUE"
            ? `${formatINR(bill.amountPaise)} in ${roomName} was due on ${dueYmd}. Pay and log it in Bills.`
            : status === "DUE_TODAY"
              ? `${formatINR(bill.amountPaise)} in ${roomName} is due today (${dueYmd}).`
              : `${formatINR(bill.amountPaise)} in ${roomName} is due on ${dueYmd}.`,
        dedupeKey: `bill-${status.toLowerCase()}:${bill.cycleId}:${member.userId}`,
        createdAt: now,
      });
    }
  }

  const activeMemberSet = new Set(memberIds);
  const nowTime = getNowTimeIST(now);

  for (const chore of choreRows) {
    const meta = decodeTaskMeta(chore.note, chore.area, chore.assignedToUserId);
    const targetUserIds = meta.assigneeIds.filter((uid) => activeMemberSet.has(uid));
    if (targetUserIds.length === 0) continue;

    const dueYmd = dateToYmdIST(chore.dueDate);
    const deltaDays = diffDaysYmd(dueYmd, today);
    const timeSuffix = isValidDueTime(meta.dueTime)
      ? ` by ${formatDueTime12h(meta.dueTime)}`
      : "";
    const isPastTimeToday =
      deltaDays === 0 && isValidDueTime(meta.dueTime) && meta.dueTime < nowTime;

    for (const userId of targetUserIds) {
      const wantsTasks = prefMap.get(userId)?.choreDigest ?? true;
      if (!wantsTasks) continue;

      if (deltaDays < 0 || isPastTimeToday) {
        toInsert.push({
          id: randomUUID(),
          userId,
          type: "CHORE",
          title: `Overdue task: ${chore.title}`,
          body: `Scheduled for ${dueYmd}${timeSuffix} in ${roomName}. Mark it done or reassign it in Household Tasks.`,
          dedupeKey: `chore-overdue:${chore.occurrenceId}:${userId}`,
          createdAt: now,
        });
      } else if (deltaDays === 0) {
        toInsert.push({
          id: randomUUID(),
          userId,
          type: "CHORE",
          title: `Task due today: ${chore.title}`,
          body: `It's your turn in ${roomName} today (${dueYmd}${timeSuffix}).`,
          dedupeKey: `chore-due-today:${chore.occurrenceId}:${userId}`,
          createdAt: now,
        });
      } else if (deltaDays === 1) {
        toInsert.push({
          id: randomUUID(),
          userId,
          type: "CHORE",
          title: `Task due tomorrow: ${chore.title}`,
          body: `Heads up — scheduled for ${dueYmd}${timeSuffix} in ${roomName}.`,
          dedupeKey: `chore-due-tomorrow:${chore.occurrenceId}:${userId}`,
          createdAt: now,
        });
      }
    }
  }

  if (toInsert.length === 0) return 0;

  const inserted = await db
    .insert(schema.notifications)
    .values(toInsert)
    .onConflictDoNothing({
      target: [schema.notifications.userId, schema.notifications.dedupeKey],
    })
    .returning({ id: schema.notifications.id });

  return inserted.length;
}
