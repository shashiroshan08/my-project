"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { and, eq, inArray, isNull, lt, sql } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { getVerifiedSessionForAction } from "@/lib/dal/auth";
import { getTodayDateIST } from "@/lib/bills/dates";
import { checkRoomMemberExitBlockers } from "@/lib/dal/account-deletion";
import { requireRoomMember } from "@/lib/dal/rooms";
import { isAuthConfigured } from "@/lib/env";
import { formatINR, rupeesToPaise } from "@/lib/money";
import {
  stripUserFromBillSplitConfig,
  stripUserFromRotationOrder,
} from "@/lib/profile/deletion-helpers";
import { stripAssigneeFromEncodedNote } from "@/lib/chores/task-metadata";
import { buildRoomDedupeKey } from "@/lib/notifications/targets";
import { generateInviteCode, hashInviteCode } from "@/lib/rooms/invites";
import { checkRateLimit, RATE_LIMIT_POLICIES } from "@/lib/security/rate-limit";
import {
  createInviteSchema,
  createRoomSchema,
  joinRoomSchema,
  removeMemberSchema,
  revokeInviteSchema,
  roomIdSchema,
  transferOwnershipSchema,
  updateMemberRoleSchema,
  updateRoomSchema,
  type CreateInviteInput,
  type CreateRoomInput,
  type UpdateRoomInput,
} from "@/features/rooms/schemas";

export interface RoomActionResult<T = undefined> {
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

function revalidateRoomViews(roomId?: string, refreshLayout = true) {
  revalidatePath("/rooms");
  if (roomId) revalidatePath(`/rooms/${roomId}`);
  revalidatePath("/dashboard");
  revalidatePath("/expenses");
  revalidatePath("/expenses/balances");
  revalidatePath("/bills");
  revalidatePath("/chores");
  revalidatePath("/analytics");
  revalidatePath("/assistant");
  if (refreshLayout) {
    revalidatePath("/notifications");
    revalidatePath("/", "layout");
  }
}

function getBaseUrl(): string {
  const raw =
    process.env.NEXT_PUBLIC_APP_URL ??
    process.env.BETTER_AUTH_URL ??
    "http://localhost:3000";
  return raw.replace(/\/$/, "");
}

type DbTx = Parameters<Parameters<ReturnType<typeof getDb>["transaction"]>[0]>[0];

/**
 * Strips a departed member from future-facing room configs inside the removal transaction:
 *   1. Active chore rotation orders (safely clamping `nextRotationIndex`).
 *   2. Pending chore occurrences assigned to the departed member (set to unassigned).
 *   3. Active recurring bill split configs (`previewSharesForCycle` safely falls back if needed).
 *
 * Historical expenses, splits, settlements, paid bill cycles, and completed chores are NEVER altered.
 */
async function cleanupDepartedMemberFromFutureConfigs(
  tx: DbTx,
  roomId: string,
  departedUserId: string,
  now: Date
): Promise<void> {
  const [activeChores, activeBills] = await Promise.all([
    tx
      .select({
        id: schema.chores.id,
        rotationOrderJson: schema.chores.rotationOrderJson,
        nextRotationIndex: schema.chores.nextRotationIndex,
      })
      .from(schema.chores)
      .where(
        and(eq(schema.chores.roomId, roomId), eq(schema.chores.isActive, true))
      ),
    tx
      .select({
        id: schema.recurringBills.id,
        splitConfigJson: schema.recurringBills.splitConfigJson,
      })
      .from(schema.recurringBills)
      .where(
        and(
          eq(schema.recurringBills.roomId, roomId),
          eq(schema.recurringBills.isActive, true)
        )
      ),
  ]);

  for (const chore of activeChores) {
    const order = Array.isArray(chore.rotationOrderJson)
      ? chore.rotationOrderJson
      : [];
    if (!order.includes(departedUserId)) continue;
    const cleaned = stripUserFromRotationOrder(
      order,
      chore.nextRotationIndex,
      departedUserId
    );
    await tx
      .update(schema.chores)
      .set({
        rotationOrderJson: cleaned.rotationOrder,
        nextRotationIndex: cleaned.nextRotationIndex,
        updatedAt: now,
      })
      .where(eq(schema.chores.id, chore.id));
  }

  await tx
    .update(schema.choreOccurrences)
    .set({ assignedToUserId: null, updatedAt: now })
    .where(
      and(
        eq(schema.choreOccurrences.roomId, roomId),
        eq(schema.choreOccurrences.assignedToUserId, departedUserId),
        eq(schema.choreOccurrences.status, "PENDING")
      )
    );

  // Also strip departed user from multi-member encoded task metadata on pending occurrences
  const pendingOccRows = await tx
    .select({
      id: schema.choreOccurrences.id,
      note: schema.choreOccurrences.note,
      assignedToUserId: schema.choreOccurrences.assignedToUserId,
      area: schema.chores.area,
    })
    .from(schema.choreOccurrences)
    .innerJoin(schema.chores, eq(schema.chores.id, schema.choreOccurrences.choreId))
    .where(
      and(
        eq(schema.choreOccurrences.roomId, roomId),
        eq(schema.choreOccurrences.status, "PENDING")
      )
    );

  for (const occ of pendingOccRows) {
    const cleanedNote = stripAssigneeFromEncodedNote(
      occ.note,
      occ.area,
      occ.assignedToUserId,
      departedUserId
    );
    if (cleanedNote !== null) {
      await tx
        .update(schema.choreOccurrences)
        .set({ note: cleanedNote, updatedAt: now })
        .where(eq(schema.choreOccurrences.id, occ.id));
    }
  }

  for (const bill of activeBills) {
    const cfg = bill.splitConfigJson ?? {};
    const mentionsUser =
      (cfg.participantIds?.includes(departedUserId) ?? false) ||
      (cfg.exactShares?.some((s) => s.userId === departedUserId) ?? false) ||
      (cfg.percentageShares?.some((s) => s.userId === departedUserId) ?? false);
    if (!mentionsUser) continue;

    await tx
      .update(schema.recurringBills)
      .set({
        splitConfigJson: stripUserFromBillSplitConfig(cfg, departedUserId),
        updatedAt: now,
      })
      .where(eq(schema.recurringBills.id, bill.id));
  }
}

export async function createRoomAction(
  input: CreateRoomInput
): Promise<RoomActionResult<{ roomId: string }>> {
  if (!isAuthConfigured()) {
    return { ok: false, message: "Database is not configured." };
  }

  const session = await getVerifiedSessionForAction();
  if (!session) {
    return { ok: false, message: "Your session has expired. Please sign in again." };
  }

  const parsed = createRoomSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      message: "Please fix the highlighted fields.",
      fieldErrors: collectFieldErrors(parsed.error.issues),
    };
  }

  const data = parsed.data;
  const roomId = randomUUID();
  const membershipId = randomUUID();
  const budgetPaise = rupeesToPaise(data.monthlyBudgetRupees);
  const now = new Date();

  try {
    const db = getDb();
    await db.transaction(async (tx) => {
      await tx.insert(schema.rooms).values({
        id: roomId,
        name: data.name,
        type: data.type,
        city: data.city,
        neighborhood: data.neighborhood,
        rentCycleDay: data.rentCycleDay,
        billingStartDate: getTodayDateIST(),
        monthlyBudgetPaise: budgetPaise,
        rulesJson: [
          "Log shared expenses within 48 hours of payment.",
          `Clear rent and fixed utilities by the ${data.rentCycleDay}th of every month.`,
        ],
        createdByUserId: session.user.id,
        createdAt: now,
        updatedAt: now,
      });

      await tx.insert(schema.roomMembers).values({
        id: membershipId,
        roomId,
        userId: session.user.id,
        role: "OWNER",
        joinedAt: now,
        updatedAt: now,
      });

      await tx
        .insert(schema.userProfile)
        .values({
          userId: session.user.id,
          activeRoomId: roomId,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: schema.userProfile.userId,
          set: {
            activeRoomId: roomId,
            updatedAt: now,
          },
        });

      await tx.insert(schema.activityLogs).values({
        id: randomUUID(),
        roomId,
        actorUserId: session.user.id,
        entityType: "ROOM",
        entityId: roomId,
        action: "ROOM_CREATED",
        summary: `${session.user.name} created ${data.name}.`,
        createdAt: now,
      });
    });

    revalidateRoomViews(roomId);
    return {
      ok: true,
      message: `${data.name} created successfully.`,
      data: { roomId },
    };
  } catch {
    return { ok: false, message: "Could not create room. Please try again." };
  }
}

export async function updateRoomAction(input: UpdateRoomInput): Promise<RoomActionResult> {
  if (!isAuthConfigured()) {
    return { ok: false, message: "Database is not configured." };
  }

  const session = await getVerifiedSessionForAction();
  if (!session) {
    return { ok: false, message: "Your session has expired. Please sign in again." };
  }

  const parsed = updateRoomSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      message: "Please fix the highlighted fields.",
      fieldErrors: collectFieldErrors(parsed.error.issues),
    };
  }

  const data = parsed.data;
  const auth = await requireRoomMember(session.user.id, data.roomId, ["OWNER", "ADMIN"]);
  if (!auth) {
    return { ok: false, message: "Only room Owners or Admins can edit room settings." };
  }

  const now = new Date();
  const todayIst = getTodayDateIST();
  const budgetPaise = rupeesToPaise(data.monthlyBudgetRupees);

  if (data.billingStartDate && data.billingStartDate > todayIst) {
    return {
      ok: false,
      message: "Billing start date cannot be in the future.",
      fieldErrors: { billingStartDate: "Choose today or an earlier date." },
    };
  }

  try {
    const db = getDb();
    await db.transaction(async (tx) => {
      await tx
        .update(schema.rooms)
        .set({
          name: data.name,
          type: data.type,
          city: data.city,
          neighborhood: data.neighborhood,
          rentCycleDay: data.rentCycleDay,
          ...(data.billingStartDate ? { billingStartDate: data.billingStartDate } : {}),
          monthlyBudgetPaise: budgetPaise,
          rulesJson: data.rules,
          updatedAt: now,
        })
        .where(and(eq(schema.rooms.id, data.roomId), isNull(schema.rooms.archivedAt)));

      await tx.insert(schema.activityLogs).values({
        id: randomUUID(),
        roomId: data.roomId,
        actorUserId: session.user.id,
        entityType: "ROOM",
        entityId: data.roomId,
        action: "ROOM_UPDATED",
        summary: data.billingStartDate
          ? `${session.user.name} updated room details, house rules, and billing start date (${data.billingStartDate}).`
          : `${session.user.name} updated room details and house rules.`,
        createdAt: now,
      });
    });

    revalidateRoomViews(data.roomId, true);
    return { ok: true, message: "Room details and house rules saved." };
  } catch {
    return { ok: false, message: "Could not save room details. Please try again." };
  }
}

export async function setActiveRoomAction(roomId: string): Promise<RoomActionResult> {
  if (!isAuthConfigured()) {
    return { ok: false, message: "Database is not configured." };
  }

  const session = await getVerifiedSessionForAction();
  if (!session) {
    return { ok: false, message: "Your session has expired. Please sign in again." };
  }

  const parsed = roomIdSchema.safeParse({ roomId });
  if (!parsed.success) {
    return { ok: false, message: "Invalid room selected." };
  }

  const auth = await requireRoomMember(session.user.id, parsed.data.roomId);
  if (!auth) {
    return { ok: false, message: "You are not a member of that room." };
  }

  try {
    const db = getDb();
    await db
      .insert(schema.userProfile)
      .values({
        userId: session.user.id,
        activeRoomId: parsed.data.roomId,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: schema.userProfile.userId,
        set: {
          activeRoomId: parsed.data.roomId,
          updatedAt: new Date(),
        },
      });

    revalidateRoomViews(parsed.data.roomId);
    return { ok: true, message: `Switched active flat to ${auth.roomName}.` };
  } catch {
    return { ok: false, message: "Could not switch active room. Please try again." };
  }
}

export async function createInviteAction(
  input: CreateInviteInput
): Promise<
  RoomActionResult<{ inviteId: string; code: string; shareUrl: string; expiresAt: string }>
> {
  if (!isAuthConfigured()) {
    return { ok: false, message: "Database is not configured." };
  }

  const session = await getVerifiedSessionForAction();
  if (!session) {
    return { ok: false, message: "Your session has expired. Please sign in again." };
  }

  const limitResult = await checkRateLimit({
    namespace: "invite:create",
    identifier: session.user.id,
    rule: RATE_LIMIT_POLICIES.inviteCreate,
  });
  if (!limitResult.allowed) {
    return {
      ok: false,
      message: limitResult.unavailable
        ? "Service temporarily unavailable. Please try again shortly."
        : "Too many invite codes generated recently. Please wait and try again.",
    };
  }

  const parsed = createInviteSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      message: "Invalid invite configuration.",
      fieldErrors: collectFieldErrors(parsed.error.issues),
    };
  }

  const auth = await requireRoomMember(session.user.id, parsed.data.roomId, [
    "OWNER",
    "ADMIN",
  ]);
  if (!auth) {
    return { ok: false, message: "Only room Owners or Admins can generate invite codes." };
  }

  const { code, codeHash, codeHint } = generateInviteCode();
  const inviteId = randomUUID();
  const now = new Date();
  const expiresAt = new Date(now.getTime() + parsed.data.expiryDays * 24 * 60 * 60 * 1000);

  try {
    const db = getDb();
    await db.transaction(async (tx) => {
      await tx.insert(schema.roomInvites).values({
        id: inviteId,
        roomId: parsed.data.roomId,
        codeHash,
        codeHint,
        createdByUserId: session.user.id,
        expiresAt,
        maxUses: parsed.data.maxUses,
        useCount: 0,
        createdAt: now,
      });

      await tx.insert(schema.activityLogs).values({
        id: randomUUID(),
        roomId: parsed.data.roomId,
        actorUserId: session.user.id,
        entityType: "INVITE",
        entityId: inviteId,
        action: "INVITE_CREATED",
        summary: `${session.user.name} created an invite code ending in ${codeHint} (expires in ${parsed.data.expiryDays}d, max ${parsed.data.maxUses} uses).`,
        createdAt: now,
      });
    });

    revalidateRoomViews(parsed.data.roomId, false);
    return {
      ok: true,
      message: "Invite code generated. Copy it now — it will not be shown again.",
      data: {
        inviteId,
        code,
        shareUrl: `${getBaseUrl()}/invite/${code}`,
        expiresAt: expiresAt.toISOString(),
      },
    };
  } catch {
    return { ok: false, message: "Could not create invite code. Please try again." };
  }
}

export async function revokeInviteAction(
  roomId: string,
  inviteId: string
): Promise<RoomActionResult> {
  if (!isAuthConfigured()) {
    return { ok: false, message: "Database is not configured." };
  }

  const session = await getVerifiedSessionForAction();
  if (!session) {
    return { ok: false, message: "Your session has expired. Please sign in again." };
  }

  const parsed = revokeInviteSchema.safeParse({ roomId, inviteId });
  if (!parsed.success) {
    return { ok: false, message: "Invalid invite request." };
  }

  const auth = await requireRoomMember(session.user.id, parsed.data.roomId, [
    "OWNER",
    "ADMIN",
  ]);
  if (!auth) {
    return { ok: false, message: "Only room Owners or Admins can revoke invite codes." };
  }

  try {
    const db = getDb();
    const now = new Date();
    const updated = await db
      .update(schema.roomInvites)
      .set({ revokedAt: now })
      .where(
        and(
          eq(schema.roomInvites.id, parsed.data.inviteId),
          eq(schema.roomInvites.roomId, parsed.data.roomId),
          isNull(schema.roomInvites.revokedAt)
        )
      )
      .returning({ codeHint: schema.roomInvites.codeHint });

    if (updated.length === 0) {
      return { ok: false, message: "Invite not found or already revoked." };
    }

    await db.insert(schema.activityLogs).values({
      id: randomUUID(),
      roomId: parsed.data.roomId,
      actorUserId: session.user.id,
      entityType: "INVITE",
      entityId: parsed.data.inviteId,
      action: "INVITE_REVOKED",
      summary: `${session.user.name} revoked invite ending in ${updated[0].codeHint}.`,
      createdAt: now,
    });

    revalidateRoomViews(parsed.data.roomId, false);
    return { ok: true, message: "Invite code revoked." };
  } catch {
    return { ok: false, message: "Could not revoke invite code. Please try again." };
  }
}

export async function joinRoomByInviteAction(
  code: string
): Promise<RoomActionResult<{ roomId: string; roomName: string }>> {
  if (!isAuthConfigured()) {
    return { ok: false, message: "Database is not configured." };
  }

  const session = await getVerifiedSessionForAction();
  if (!session) {
    return { ok: false, message: "Please sign in to join a room." };
  }

  const limitResult = await checkRateLimit({
    namespace: "invite:join",
    identifier: session.user.id,
    rule: RATE_LIMIT_POLICIES.inviteJoin,
  });
  if (!limitResult.allowed) {
    return {
      ok: false,
      message: limitResult.unavailable
        ? "Service temporarily unavailable. Please try again shortly."
        : "Too many invite join attempts. Please wait a few minutes and try again.",
    };
  }

  const parsed = joinRoomSchema.safeParse({ code });
  if (!parsed.success) {
    return {
      ok: false,
      message: "Enter a valid invite code.",
      fieldErrors: collectFieldErrors(parsed.error.issues),
    };
  }

  const codeHash = hashInviteCode(parsed.data.code);
  const now = new Date();

  try {
    const db = getDb();
    const outcome = await db.transaction(async (tx) => {
      const inviteRows = await tx
        .select({
          id: schema.roomInvites.id,
          roomId: schema.roomInvites.roomId,
          roomName: schema.rooms.name,
          archivedAt: schema.rooms.archivedAt,
          expiresAt: schema.roomInvites.expiresAt,
          maxUses: schema.roomInvites.maxUses,
          useCount: schema.roomInvites.useCount,
          revokedAt: schema.roomInvites.revokedAt,
        })
        .from(schema.roomInvites)
        .innerJoin(schema.rooms, eq(schema.rooms.id, schema.roomInvites.roomId))
        .where(eq(schema.roomInvites.codeHash, codeHash))
        .limit(1);

      const invite = inviteRows[0];
      if (!invite) return { error: "Invite code not found. Double-check and try again." };
      if (invite.archivedAt) return { error: "This room is no longer active." };
      if (invite.revokedAt) return { error: "This invite code has been revoked." };
      if (invite.expiresAt.getTime() < now.getTime()) {
        return { error: "This invite code has expired. Ask a room admin for a new one." };
      }

      const existing = await tx
        .select({ id: schema.roomMembers.id })
        .from(schema.roomMembers)
        .where(
          and(
            eq(schema.roomMembers.roomId, invite.roomId),
            eq(schema.roomMembers.userId, session.user.id)
          )
        )
        .limit(1);

      if (existing.length > 0) {
        return { alreadyMember: true, roomId: invite.roomId, roomName: invite.roomName };
      }

      // Atomic conditional increment protects against race conditions on max_uses
      const incremented = await tx
        .update(schema.roomInvites)
        .set({ useCount: sql`${schema.roomInvites.useCount} + 1` })
        .where(
          and(
            eq(schema.roomInvites.id, invite.id),
            isNull(schema.roomInvites.revokedAt),
            lt(schema.roomInvites.useCount, schema.roomInvites.maxUses)
          )
        )
        .returning({ id: schema.roomInvites.id });

      if (incremented.length === 0) {
        return { error: "This invite code has reached its maximum number of uses." };
      }

      await tx.insert(schema.roomMembers).values({
        id: randomUUID(),
        roomId: invite.roomId,
        userId: session.user.id,
        role: "MEMBER",
        joinedAt: now,
        updatedAt: now,
      });

      await tx
        .insert(schema.userProfile)
        .values({
          userId: session.user.id,
          activeRoomId: invite.roomId,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: schema.userProfile.userId,
          set: {
            activeRoomId: invite.roomId,
            updatedAt: now,
          },
        });

      await tx.insert(schema.activityLogs).values({
        id: randomUUID(),
        roomId: invite.roomId,
        actorUserId: session.user.id,
        entityType: "MEMBER",
        entityId: session.user.id,
        action: "MEMBER_JOINED",
        summary: `${session.user.name} joined ${invite.roomName} via invite code.`,
        createdAt: now,
      });

      // Notify room Owners and Admins
      const managers = await tx
        .select({ userId: schema.roomMembers.userId })
        .from(schema.roomMembers)
        .where(
          and(
            eq(schema.roomMembers.roomId, invite.roomId),
            inArray(schema.roomMembers.role, ["OWNER", "ADMIN"])
          )
        );

      if (managers.length > 0) {
        await tx.insert(schema.notifications).values(
          managers.map((mgr) => ({
            id: randomUUID(),
            userId: mgr.userId,
            type: "ROOM" as const,
            title: `${session.user.name} joined ${invite.roomName}`,
            body: "A new roommate accepted your invite and is now listed as a Member.",
            dedupeKey: buildRoomDedupeKey("joined", invite.roomId, mgr.userId, now.getTime()),
            createdAt: now,
          }))
        );
      }

      return { roomId: invite.roomId, roomName: invite.roomName };
    });

    if ("error" in outcome && outcome.error) {
      return { ok: false, message: outcome.error };
    }

    const { roomId, roomName } = outcome as {
      roomId: string;
      roomName: string;
      alreadyMember?: boolean;
    };

    revalidateRoomViews(roomId);

    if ("alreadyMember" in outcome && outcome.alreadyMember) {
      return {
        ok: true,
        message: `You are already a member of ${roomName}.`,
        data: { roomId, roomName },
      };
    }

    return {
      ok: true,
      message: `Welcome to ${roomName}!`,
      data: { roomId, roomName },
    };
  } catch {
    return { ok: false, message: "Could not join room. Please try again." };
  }
}

export async function updateMemberRoleAction(
  roomId: string,
  targetUserId: string,
  role: "ADMIN" | "MEMBER"
): Promise<RoomActionResult> {
  if (!isAuthConfigured()) {
    return { ok: false, message: "Database is not configured." };
  }

  const session = await getVerifiedSessionForAction();
  if (!session) {
    return { ok: false, message: "Your session has expired. Please sign in again." };
  }

  const parsed = updateMemberRoleSchema.safeParse({ roomId, targetUserId, role });
  if (!parsed.success) {
    return { ok: false, message: "Invalid role update request." };
  }

  const auth = await requireRoomMember(session.user.id, parsed.data.roomId, ["OWNER"]);
  if (!auth) {
    return { ok: false, message: "Only the room Owner can change member roles." };
  }

  if (parsed.data.targetUserId === session.user.id) {
    return {
      ok: false,
      message: "Owners cannot demote themselves. Transfer ownership first.",
    };
  }

  try {
    const db = getDb();
    const now = new Date();

    const result = await db.transaction(async (tx) => {
      const targetRows = await tx
        .select({
          id: schema.roomMembers.id,
          role: schema.roomMembers.role,
          name: schema.user.name,
        })
        .from(schema.roomMembers)
        .innerJoin(schema.user, eq(schema.user.id, schema.roomMembers.userId))
        .where(
          and(
            eq(schema.roomMembers.roomId, parsed.data.roomId),
            eq(schema.roomMembers.userId, parsed.data.targetUserId)
          )
        )
        .limit(1);

      const target = targetRows[0];
      if (!target) return { error: "Member not found in this room." };
      if (target.role === "OWNER") {
        return { error: "Cannot change the role of the room Owner directly." };
      }

      await tx
        .update(schema.roomMembers)
        .set({ role: parsed.data.role, updatedAt: now })
        .where(eq(schema.roomMembers.id, target.id));

      await tx.insert(schema.activityLogs).values({
        id: randomUUID(),
        roomId: parsed.data.roomId,
        actorUserId: session.user.id,
        entityType: "MEMBER",
        entityId: parsed.data.targetUserId,
        action: "ROLE_UPDATED",
        summary: `${session.user.name} changed ${target.name}'s role to ${parsed.data.role}.`,
        createdAt: now,
      });

      await tx.insert(schema.notifications).values({
        id: randomUUID(),
        userId: parsed.data.targetUserId,
        type: "ROOM",
        title: `Role updated in ${auth.roomName}`,
        body: `${session.user.name} changed your role to ${parsed.data.role}.`,
        dedupeKey: buildRoomDedupeKey(
          "role",
          parsed.data.roomId,
          parsed.data.targetUserId,
          now.getTime()
        ),
        createdAt: now,
      });

      return { name: target.name };
    });

    if ("error" in result && result.error) {
      return { ok: false, message: result.error };
    }

    revalidateRoomViews(parsed.data.roomId);
    return {
      ok: true,
      message: `${result.name}'s role updated to ${parsed.data.role}.`,
    };
  } catch {
    return { ok: false, message: "Could not update member role. Please try again." };
  }
}

export async function transferOwnershipAction(
  roomId: string,
  targetUserId: string
): Promise<RoomActionResult> {
  if (!isAuthConfigured()) {
    return { ok: false, message: "Database is not configured." };
  }

  const session = await getVerifiedSessionForAction();
  if (!session) {
    return { ok: false, message: "Your session has expired. Please sign in again." };
  }

  const parsed = transferOwnershipSchema.safeParse({ roomId, targetUserId });
  if (!parsed.success) {
    return { ok: false, message: "Invalid ownership transfer request." };
  }

  const auth = await requireRoomMember(session.user.id, parsed.data.roomId, ["OWNER"]);
  if (!auth) {
    return { ok: false, message: "Only the room Owner can transfer ownership." };
  }

  if (parsed.data.targetUserId === session.user.id) {
    return { ok: false, message: "You are already the Owner of this room." };
  }

  try {
    const db = getDb();
    const now = new Date();

    const result = await db.transaction(async (tx) => {
      const targetRows = await tx
        .select({
          id: schema.roomMembers.id,
          name: schema.user.name,
        })
        .from(schema.roomMembers)
        .innerJoin(schema.user, eq(schema.user.id, schema.roomMembers.userId))
        .where(
          and(
            eq(schema.roomMembers.roomId, parsed.data.roomId),
            eq(schema.roomMembers.userId, parsed.data.targetUserId)
          )
        )
        .limit(1);

      const target = targetRows[0];
      if (!target) return { error: "Selected roommate is not a member of this room." };

      await tx
        .update(schema.roomMembers)
        .set({ role: "ADMIN", updatedAt: now })
        .where(
          and(
            eq(schema.roomMembers.roomId, parsed.data.roomId),
            eq(schema.roomMembers.userId, session.user.id)
          )
        );

      await tx
        .update(schema.roomMembers)
        .set({ role: "OWNER", updatedAt: now })
        .where(eq(schema.roomMembers.id, target.id));

      await tx.insert(schema.activityLogs).values({
        id: randomUUID(),
        roomId: parsed.data.roomId,
        actorUserId: session.user.id,
        entityType: "MEMBER",
        entityId: parsed.data.targetUserId,
        action: "OWNERSHIP_TRANSFERRED",
        summary: `${session.user.name} transferred ownership of ${auth.roomName} to ${target.name}.`,
        createdAt: now,
      });

      await tx.insert(schema.notifications).values({
        id: randomUUID(),
        userId: parsed.data.targetUserId,
        type: "ROOM",
        title: `You are now Owner of ${auth.roomName}`,
        body: `${session.user.name} transferred room ownership to you.`,
        dedupeKey: buildRoomDedupeKey(
          "owner",
          parsed.data.roomId,
          parsed.data.targetUserId,
          now.getTime()
        ),
        createdAt: now,
      });

      return { name: target.name };
    });

    if ("error" in result && result.error) {
      return { ok: false, message: result.error };
    }

    revalidateRoomViews(parsed.data.roomId);
    return {
      ok: true,
      message: `Ownership transferred to ${result.name}. You are now an Admin.`,
    };
  } catch {
    return { ok: false, message: "Could not transfer ownership. Please try again." };
  }
}

export async function removeMemberAction(
  roomId: string,
  targetUserId: string
): Promise<RoomActionResult> {
  if (!isAuthConfigured()) {
    return { ok: false, message: "Database is not configured." };
  }

  const session = await getVerifiedSessionForAction();
  if (!session) {
    return { ok: false, message: "Your session has expired. Please sign in again." };
  }

  const parsed = removeMemberSchema.safeParse({ roomId, targetUserId });
  if (!parsed.success) {
    return { ok: false, message: "Invalid member removal request." };
  }

  const auth = await requireRoomMember(session.user.id, parsed.data.roomId, [
    "OWNER",
    "ADMIN",
  ]);
  if (!auth) {
    return { ok: false, message: "Only Owners or Admins can remove members." };
  }

  if (parsed.data.targetUserId === session.user.id) {
    return { ok: false, message: "Use Leave Flat to remove yourself." };
  }

  try {
    const db = getDb();
    const now = new Date();

    const result = await db.transaction(async (tx) => {
      const targetRows = await tx
        .select({
          id: schema.roomMembers.id,
          role: schema.roomMembers.role,
          name: schema.user.name,
        })
        .from(schema.roomMembers)
        .innerJoin(schema.user, eq(schema.user.id, schema.roomMembers.userId))
        .where(
          and(
            eq(schema.roomMembers.roomId, parsed.data.roomId),
            eq(schema.roomMembers.userId, parsed.data.targetUserId)
          )
        )
        .limit(1);

      const target = targetRows[0];
      if (!target) return { error: "Member not found in this room." };
      if (target.role === "OWNER") {
        return { error: "The room Owner cannot be removed." };
      }
      if (auth.role === "ADMIN" && target.role === "ADMIN") {
        return { error: "Admins cannot remove other Admins." };
      }

      // Serialize against concurrent settlements/exits in this room before checking exit blockers
      await tx.execute(
        sql`SELECT pg_advisory_xact_lock(hashtextextended(${`settlement:${parsed.data.roomId}`}, 0))`
      );

      const blockers = await checkRoomMemberExitBlockers(
        parsed.data.roomId,
        parsed.data.targetUserId,
        tx
      );
      if (blockers.hasPendingSettlement) {
        return {
          error: `Cannot remove ${target.name} yet: they have a pending settlement awaiting confirmation in this room. Confirm or cancel it first.`,
        };
      }
      if (blockers.netBalancePaise !== 0) {
        return {
          error: `Cannot remove ${target.name} yet: they still have an unsettled balance of ${formatINR(Math.abs(blockers.netBalancePaise))} in this room. Settle all balances first.`,
        };
      }

      await tx.delete(schema.roomMembers).where(eq(schema.roomMembers.id, target.id));

      // Remove departed member from FUTURE chore rotations, pending assignments, and bill splits
      // while preserving ALL historical expenses, splits, settlements, paid bills, and completed chores.
      await cleanupDepartedMemberFromFutureConfigs(
        tx,
        parsed.data.roomId,
        parsed.data.targetUserId,
        now
      );

      // Clear active room pointer if it pointed to this room
      await tx
        .update(schema.userProfile)
        .set({ activeRoomId: null, updatedAt: now })
        .where(
          and(
            eq(schema.userProfile.userId, parsed.data.targetUserId),
            eq(schema.userProfile.activeRoomId, parsed.data.roomId)
          )
        );

      await tx.insert(schema.activityLogs).values({
        id: randomUUID(),
        roomId: parsed.data.roomId,
        actorUserId: session.user.id,
        entityType: "MEMBER",
        entityId: parsed.data.targetUserId,
        action: "MEMBER_REMOVED",
        summary: `${session.user.name} removed ${target.name} from ${auth.roomName}.`,
        createdAt: now,
      });

      await tx.insert(schema.notifications).values({
        id: randomUUID(),
        userId: parsed.data.targetUserId,
        type: "ROOM",
        title: `Removed from ${auth.roomName}`,
        body: `You were removed from ${auth.roomName} by ${session.user.name}.`,
        dedupeKey: buildRoomDedupeKey(
          "removed",
          parsed.data.roomId,
          parsed.data.targetUserId,
          now.getTime()
        ),
        createdAt: now,
      });

      return { name: target.name };
    });

    if ("error" in result && result.error) {
      return { ok: false, message: result.error };
    }

    revalidateRoomViews(parsed.data.roomId);
    return { ok: true, message: `${result.name} was removed from the flat.` };
  } catch {
    return { ok: false, message: "Could not remove member. Please try again." };
  }
}

export async function leaveRoomAction(roomId: string): Promise<RoomActionResult> {
  if (!isAuthConfigured()) {
    return { ok: false, message: "Database is not configured." };
  }

  const session = await getVerifiedSessionForAction();
  if (!session) {
    return { ok: false, message: "Your session has expired. Please sign in again." };
  }

  const parsed = roomIdSchema.safeParse({ roomId });
  if (!parsed.success) {
    return { ok: false, message: "Invalid room." };
  }

  const auth = await requireRoomMember(session.user.id, parsed.data.roomId);
  if (!auth) {
    return { ok: false, message: "You are not a member of this room." };
  }

  if (auth.role === "OWNER") {
    return {
      ok: false,
      message:
        "Owners must transfer ownership to another member before leaving, or archive the flat.",
    };
  }

  try {
    const db = getDb();
    const now = new Date();

    const leaveOutcome = await db.transaction(async (tx) => {
      // Serialize against concurrent settlements/exits in this room before checking exit blockers
      await tx.execute(
        sql`SELECT pg_advisory_xact_lock(hashtextextended(${`settlement:${parsed.data.roomId}`}, 0))`
      );

      const blockers = await checkRoomMemberExitBlockers(
        parsed.data.roomId,
        session.user.id,
        tx
      );
      if (blockers.hasPendingSettlement) {
        return {
          error:
            "Cannot leave this room yet: you have a pending settlement awaiting confirmation. Confirm or cancel it first.",
        };
      }
      if (blockers.netBalancePaise !== 0) {
        return {
          error: `Cannot leave this room yet: you still have an unsettled balance of ${formatINR(Math.abs(blockers.netBalancePaise))}. Settle your balance first.`,
        };
      }

      await tx
        .delete(schema.roomMembers)
        .where(
          and(
            eq(schema.roomMembers.roomId, parsed.data.roomId),
            eq(schema.roomMembers.userId, session.user.id)
          )
        );

      // Remove departed member from FUTURE chore rotations, pending assignments, and bill splits
      // while preserving ALL historical expenses, splits, settlements, paid bills, and completed chores.
      await cleanupDepartedMemberFromFutureConfigs(
        tx,
        parsed.data.roomId,
        session.user.id,
        now
      );

      await tx
        .update(schema.userProfile)
        .set({ activeRoomId: null, updatedAt: now })
        .where(
          and(
            eq(schema.userProfile.userId, session.user.id),
            eq(schema.userProfile.activeRoomId, parsed.data.roomId)
          )
        );

      await tx.insert(schema.activityLogs).values({
        id: randomUUID(),
        roomId: parsed.data.roomId,
        actorUserId: session.user.id,
        entityType: "MEMBER",
        entityId: session.user.id,
        action: "MEMBER_LEFT",
        summary: `${session.user.name} left ${auth.roomName}.`,
        createdAt: now,
      });

      return { ok: true as const };
    });

    if ("error" in leaveOutcome && leaveOutcome.error) {
      return { ok: false, message: leaveOutcome.error };
    }

    revalidateRoomViews(parsed.data.roomId);
    return { ok: true, message: `You left ${auth.roomName}.` };
  } catch {
    return { ok: false, message: "Could not leave room. Please try again." };
  }
}

export async function archiveRoomAction(roomId: string): Promise<RoomActionResult> {
  if (!isAuthConfigured()) {
    return { ok: false, message: "Database is not configured." };
  }

  const session = await getVerifiedSessionForAction();
  if (!session) {
    return { ok: false, message: "Your session has expired. Please sign in again." };
  }

  const parsed = roomIdSchema.safeParse({ roomId });
  if (!parsed.success) {
    return { ok: false, message: "Invalid room." };
  }

  const auth = await requireRoomMember(session.user.id, parsed.data.roomId, ["OWNER"]);
  if (!auth) {
    return { ok: false, message: "Only the room Owner can archive this flat." };
  }

  try {
    const db = getDb();
    const now = new Date();

    await db.transaction(async (tx) => {
      await tx
        .update(schema.rooms)
        .set({ archivedAt: now, updatedAt: now })
        .where(eq(schema.rooms.id, parsed.data.roomId));

      await tx
        .update(schema.roomInvites)
        .set({ revokedAt: now })
        .where(
          and(
            eq(schema.roomInvites.roomId, parsed.data.roomId),
            isNull(schema.roomInvites.revokedAt)
          )
        );

      await tx
        .update(schema.userProfile)
        .set({ activeRoomId: null, updatedAt: now })
        .where(eq(schema.userProfile.activeRoomId, parsed.data.roomId));

      await tx.insert(schema.activityLogs).values({
        id: randomUUID(),
        roomId: parsed.data.roomId,
        actorUserId: session.user.id,
        entityType: "ROOM",
        entityId: parsed.data.roomId,
        action: "ROOM_ARCHIVED",
        summary: `${session.user.name} archived ${auth.roomName}.`,
        createdAt: now,
      });
    });

    revalidateRoomViews(parsed.data.roomId);
    return { ok: true, message: `${auth.roomName} has been archived.` };
  } catch {
    return { ok: false, message: "Could not archive room. Please try again." };
  }
}
