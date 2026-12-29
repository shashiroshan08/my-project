import "server-only";
import { cache } from "react";
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { getCurrentSession } from "@/lib/dal/auth";
import { getRoomMembersForExpenses, type ExpenseMemberOptionDTO } from "@/lib/dal/expenses";
import { requireRoomMember } from "@/lib/dal/rooms";
import { isAuthConfigured } from "@/lib/env";
import { dateToYmdIST, getTodayDateIST } from "@/lib/bills/dates";
import type {
  ChoreFrequencyValue,
  ChoreRotationModeValue,
} from "@/lib/chores/rotation";
import {
  decodeTaskMeta,
  deriveTaskLifecycleStatus,
  getNowTimeIST,
  isTaskActionDateReached,
  type TaskCategoryValue,
  type TaskLifecycleStatusValue,
  type TaskPriorityValue,
} from "@/lib/chores/task-metadata";
import { syncRoomReminders } from "@/lib/reminders/engine";

export interface ChoreAssigneeDTO {
  userId: string;
  name: string;
  firstName: string;
}

export interface ChoreOccurrenceDTO {
  id: string;
  choreId: string;
  title: string;
  description: string;
  area: string;
  category: TaskCategoryValue;
  priority: TaskPriorityValue;
  frequency: ChoreFrequencyValue;
  isRecurring: boolean;
  rotationEnabled: boolean;
  rotationMode: ChoreRotationModeValue;
  rotationOrder: string[];
  assignedToUserId: string | null;
  assignedToName: string;
  assignees: ChoreAssigneeDTO[];
  dueDate: string; // YYYY-MM-DD
  dueTime: string | null; // HH:mm IST
  status: "PENDING" | "COMPLETED" | "SKIPPED";
  lifecycleStatus: TaskLifecycleStatusValue;
  isOverdue: boolean;
  inProgress: boolean;
  completedAt: string | null;
  completedByName: string | null;
  note: string;
  canComplete: boolean;
  canToggleProgress: boolean;
  canReopen: boolean;
  canManage: boolean;
}

export interface ChoreMemberStatsDTO {
  userId: string;
  name: string;
  firstName: string;
  completedCount: number;
  openCount: number;
  isCurrentUser: boolean;
}

export interface RoomChoresDTO {
  roomId: string;
  roomName: string;
  currentUserId: string;
  canManageChores: boolean;
  members: ExpenseMemberOptionDTO[];
  activeOccurrences: ChoreOccurrenceDTO[];
  historyOccurrences: ChoreOccurrenceDTO[];
  memberStats: ChoreMemberStatsDTO[];
  upcomingCount: number;
  pendingCount: number;
  inProgressCount: number;
  overdueCount: number;
  completedCount: number;
  myOpenCount: number;
}

export const getRoomChoresDTO = cache(
  async (roomId: string): Promise<RoomChoresDTO | null> => {
    if (!isAuthConfigured()) return null;
    const session = await getCurrentSession();
    if (!session) return null;

    const membership = await requireRoomMember(session.user.id, roomId);
    if (!membership) return null;

    await syncRoomReminders(roomId).catch(() => {});

    const db = getDb();
    const [members, activeRows, historyRows, completedCountRows] = await Promise.all([
      getRoomMembersForExpenses(roomId),
      db
        .select({
          id: schema.choreOccurrences.id,
          choreId: schema.chores.id,
          title: schema.chores.title,
          area: schema.chores.area,
          frequency: schema.chores.frequency,
          rotationEnabled: schema.chores.rotationEnabled,
          rotationMode: schema.chores.rotationMode,
          rotationOrderJson: schema.chores.rotationOrderJson,
          assignedToUserId: schema.choreOccurrences.assignedToUserId,
          dueDate: schema.choreOccurrences.dueDate,
          status: schema.choreOccurrences.status,
          completedAt: schema.choreOccurrences.completedAt,
          completedByUserId: schema.choreOccurrences.completedByUserId,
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
        )
        .orderBy(asc(schema.choreOccurrences.dueDate), asc(schema.chores.title)),
      db
        .select({
          id: schema.choreOccurrences.id,
          choreId: schema.chores.id,
          title: schema.chores.title,
          area: schema.chores.area,
          frequency: schema.chores.frequency,
          rotationEnabled: schema.chores.rotationEnabled,
          rotationMode: schema.chores.rotationMode,
          rotationOrderJson: schema.chores.rotationOrderJson,
          assignedToUserId: schema.choreOccurrences.assignedToUserId,
          dueDate: schema.choreOccurrences.dueDate,
          status: schema.choreOccurrences.status,
          completedAt: schema.choreOccurrences.completedAt,
          completedByUserId: schema.choreOccurrences.completedByUserId,
          note: schema.choreOccurrences.note,
        })
        .from(schema.choreOccurrences)
        .innerJoin(schema.chores, eq(schema.chores.id, schema.choreOccurrences.choreId))
        .where(
          and(
            eq(schema.choreOccurrences.roomId, roomId),
            eq(schema.choreOccurrences.status, "COMPLETED")
          )
        )
        .orderBy(desc(schema.choreOccurrences.completedAt))
        .limit(80),
      // Full completion counts across all history for accurate Fair Balance display
      db
        .select({
          userId: schema.choreOccurrences.completedByUserId,
          total: sql<number>`count(*)::int`,
        })
        .from(schema.choreOccurrences)
        .where(
          and(
            eq(schema.choreOccurrences.roomId, roomId),
            eq(schema.choreOccurrences.status, "COMPLETED")
          )
        )
        .groupBy(schema.choreOccurrences.completedByUserId),
    ]);

    const nameMap = new Map(members.map((m) => [m.userId, m.name]));
    const firstNameMap = new Map(members.map((m) => [m.userId, m.firstName]));
    const activeMemberSet = new Set(members.map((m) => m.userId));

    // Resolve former member names referenced in historical assignments/completions
    const unknownUserIds = new Set<string>();
    for (const row of [...activeRows, ...historyRows]) {
      if (row.assignedToUserId && !nameMap.has(row.assignedToUserId)) {
        unknownUserIds.add(row.assignedToUserId);
      }
      if (row.completedByUserId && !nameMap.has(row.completedByUserId)) {
        unknownUserIds.add(row.completedByUserId);
      }
    }
    if (unknownUserIds.size > 0) {
      const fallbackUsers = await db
        .select({ id: schema.user.id, name: schema.user.name })
        .from(schema.user)
        .where(inArray(schema.user.id, Array.from(unknownUserIds)));
      for (const u of fallbackUsers) {
        nameMap.set(u.id, u.name);
        firstNameMap.set(u.id, u.name.trim().split(/\s+/)[0] ?? u.name);
      }
    }

    const isPrivileged = membership.role === "OWNER" || membership.role === "ADMIN";
    const today = getTodayDateIST();
    const nowTime = getNowTimeIST();

    const completedCounts = new Map<string, number>();
    const openCounts = new Map<string, number>();
    for (const row of completedCountRows) {
      if (row.userId) completedCounts.set(row.userId, row.total);
    }

    const toDTO = (row: (typeof activeRows)[number]): ChoreOccurrenceDTO => {
      const dueYmd = dateToYmdIST(row.dueDate);
      const meta = decodeTaskMeta(row.note, row.area, row.assignedToUserId);

      // For active tasks, only keep active room members in assignee list
      const resolvedAssigneeIds =
        row.status === "PENDING"
          ? meta.assigneeIds.filter((id) => activeMemberSet.has(id))
          : meta.assigneeIds;

      const assignees: ChoreAssigneeDTO[] = resolvedAssigneeIds.map((uid) => ({
        userId: uid,
        name: nameMap.get(uid) ?? "Former member",
        firstName: firstNameMap.get(uid) ?? "Former",
      }));

      const lifecycleStatus = deriveTaskLifecycleStatus({
        dbStatus: row.status,
        dueDateYmd: dueYmd,
        dueTime: meta.dueTime,
        inProgress: meta.inProgress,
        todayYmd: today,
        nowTimeIST: nowTime,
      });
      const isOverdue = lifecycleStatus === "OVERDUE";

      const isAssignedToMe =
        row.assignedToUserId === session.user.id ||
        resolvedAssigneeIds.includes(session.user.id);
      const hasAnyAssignee =
        assignees.length > 0 || (row.assignedToUserId !== null && activeMemberSet.has(row.assignedToUserId));

      const canAct =
        row.status === "PENDING" &&
        isTaskActionDateReached(dueYmd, today) &&
        (isPrivileged || isAssignedToMe || !hasAnyAssignee);

      const primaryDisplay =
        assignees.length > 0
          ? assignees.map((a) => a.firstName).join(", ")
          : row.assignedToUserId
            ? nameMap.get(row.assignedToUserId) ?? "Former member"
            : "Unassigned";

      return {
        id: row.id,
        choreId: row.choreId,
        title: row.title,
        description: meta.description,
        area: row.area,
        category: meta.category,
        priority: meta.priority,
        frequency: row.frequency,
        isRecurring: meta.isRecurring,
        rotationEnabled: row.rotationEnabled,
        rotationMode: row.rotationMode,
        rotationOrder: Array.isArray(row.rotationOrderJson)
          ? row.rotationOrderJson
          : [],
        assignedToUserId: row.assignedToUserId,
        assignedToName: primaryDisplay,
        assignees,
        dueDate: dueYmd,
        dueTime: meta.dueTime,
        status: row.status,
        lifecycleStatus,
        isOverdue,
        inProgress: meta.inProgress,
        completedAt: row.completedAt ? row.completedAt.toISOString() : null,
        completedByName: row.completedByUserId
          ? nameMap.get(row.completedByUserId) ?? "Former member"
          : null,
        note: meta.completionNote,
        canComplete: canAct,
        canToggleProgress: canAct && row.status === "PENDING",
        canReopen: row.status === "COMPLETED" && isPrivileged,
        canManage: isPrivileged,
      };
    };

    const activeOccurrences = activeRows.map(toDTO);
    const historyOccurrences = historyRows.map(toDTO);

    for (const occ of activeOccurrences) {
      if (occ.assignees.length > 0) {
        for (const a of occ.assignees) {
          openCounts.set(a.userId, (openCounts.get(a.userId) ?? 0) + 1);
        }
      } else if (occ.assignedToUserId && activeMemberSet.has(occ.assignedToUserId)) {
        openCounts.set(
          occ.assignedToUserId,
          (openCounts.get(occ.assignedToUserId) ?? 0) + 1
        );
      }
    }

    const totalCompleted = Array.from(completedCounts.values()).reduce(
      (sum, c) => sum + c,
      0
    );

    return {
      roomId,
      roomName: membership.roomName,
      currentUserId: session.user.id,
      canManageChores: isPrivileged,
      members,
      activeOccurrences,
      historyOccurrences,
      memberStats: members.map((m) => ({
        userId: m.userId,
        name: m.name,
        firstName: m.firstName,
        completedCount: completedCounts.get(m.userId) ?? 0,
        openCount: openCounts.get(m.userId) ?? 0,
        isCurrentUser: m.isCurrentUser,
      })),
      upcomingCount: activeOccurrences.filter((o) => o.lifecycleStatus === "UPCOMING")
        .length,
      pendingCount: activeOccurrences.filter((o) => o.lifecycleStatus === "PENDING")
        .length,
      inProgressCount: activeOccurrences.filter(
        (o) => o.lifecycleStatus === "IN_PROGRESS"
      ).length,
      overdueCount: activeOccurrences.filter((o) => o.lifecycleStatus === "OVERDUE")
        .length,
      completedCount: totalCompleted,
      myOpenCount: activeOccurrences.filter(
        (o) =>
          o.assignedToUserId === session.user.id ||
          o.assignees.some((a) => a.userId === session.user.id)
      ).length,
    };
  }
);
