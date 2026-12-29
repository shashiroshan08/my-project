import "server-only";
import { cache } from "react";
import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { getCurrentSession } from "@/lib/dal/auth";
import { dateToYmdIST } from "@/lib/bills/dates";
import { isAuthConfigured } from "@/lib/env";
import { hashInviteCode } from "@/lib/rooms/invites";
import type { RoomRoleValue, RoomTypeValue } from "@/features/rooms/schemas";

export interface UserRoomSummaryDTO {
  id: string;
  name: string;
  type: RoomTypeValue;
  city: string;
  neighborhood: string;
  rentCycleDay: number;
  monthlyBudgetPaise: number;
  role: RoomRoleValue;
  memberCount: number;
  joinedAt: string;
}

export interface RoomMemberDTO {
  id: string;
  userId: string;
  name: string;
  email: string;
  occupation: string;
  upiId: string;
  role: RoomRoleValue;
  joinedAt: string;
  isCurrentUser: boolean;
}

export interface RoomInviteDTO {
  id: string;
  codeHint: string;
  expiresAt: string;
  maxUses: number;
  useCount: number;
  revokedAt: string | null;
  createdAt: string;
  isExpired: boolean;
  isExhausted: boolean;
}

export interface RoomActivityDTO {
  id: string;
  actorName: string;
  action: string;
  summary: string;
  createdAt: string;
}

export interface RoomDetailDTO {
  id: string;
  name: string;
  type: RoomTypeValue;
  city: string;
  neighborhood: string;
  rentCycleDay: number;
  billingStartDate: string; // YYYY-MM-DD (IST)
  monthlyBudgetPaise: number;
  rules: string[];
  createdAt: string;
  currentUserRole: RoomRoleValue;
  members: RoomMemberDTO[];
  invites: RoomInviteDTO[];
  activity: RoomActivityDTO[];
}

export interface InvitePreviewDTO {
  valid: boolean;
  reason?: "NOT_FOUND" | "EXPIRED" | "REVOKED" | "EXHAUSTED" | "ARCHIVED";
  roomId?: string;
  roomName?: string;
  roomType?: RoomTypeValue;
  city?: string;
  memberCount?: number;
  expiresAt?: string;
  alreadyMember?: boolean;
}

/**
 * Verifies the user belongs to an active (non-archived) room and optionally holds one of `allowedRoles`.
 * Never leaks room existence or data to non-members.
 */
export async function requireRoomMember(
  userId: string,
  roomId: string,
  allowedRoles?: RoomRoleValue[]
): Promise<{ roomId: string; role: RoomRoleValue; roomName: string } | null> {
  const db = getDb();
  const rows = await db
    .select({
      roomId: schema.rooms.id,
      roomName: schema.rooms.name,
      role: schema.roomMembers.role,
    })
    .from(schema.roomMembers)
    .innerJoin(schema.rooms, eq(schema.rooms.id, schema.roomMembers.roomId))
    .where(
      and(
        eq(schema.roomMembers.roomId, roomId),
        eq(schema.roomMembers.userId, userId),
        isNull(schema.rooms.archivedAt)
      )
    )
    .limit(1);

  const row = rows[0];
  if (!row) return null;
  if (allowedRoles && !allowedRoles.includes(row.role)) return null;

  return row;
}

/**
 * Lists all active rooms the signed-in user belongs to, along with member counts and role.
 */
export const getUserRoomsDTO = cache(async (): Promise<UserRoomSummaryDTO[]> => {
  if (!isAuthConfigured()) return [];

  const session = await getCurrentSession();
  if (!session) return [];

  const db = getDb();
  const memberships = await db
    .select({
      id: schema.rooms.id,
      name: schema.rooms.name,
      type: schema.rooms.type,
      city: schema.rooms.city,
      neighborhood: schema.rooms.neighborhood,
      rentCycleDay: schema.rooms.rentCycleDay,
      monthlyBudgetPaise: schema.rooms.monthlyBudgetPaise,
      role: schema.roomMembers.role,
      joinedAt: schema.roomMembers.joinedAt,
    })
    .from(schema.roomMembers)
    .innerJoin(schema.rooms, eq(schema.rooms.id, schema.roomMembers.roomId))
    .where(
      and(
        eq(schema.roomMembers.userId, session.user.id),
        isNull(schema.rooms.archivedAt)
      )
    )
    .orderBy(desc(schema.roomMembers.joinedAt));

  if (memberships.length === 0) return [];

  const roomIds = memberships.map((item) => item.id);
  const countRows = await db
    .select({
      roomId: schema.roomMembers.roomId,
      total: sql<number>`count(*)::int`,
    })
    .from(schema.roomMembers)
    .where(inArray(schema.roomMembers.roomId, roomIds))
    .groupBy(schema.roomMembers.roomId);

  const countsByRoom = new Map<string, number>();
  for (const row of countRows) {
    countsByRoom.set(row.roomId, row.total);
  }

  return memberships.map((room) => ({
    id: room.id,
    name: room.name,
    type: room.type,
    city: room.city,
    neighborhood: room.neighborhood,
    rentCycleDay: room.rentCycleDay,
    monthlyBudgetPaise: room.monthlyBudgetPaise,
    role: room.role,
    memberCount: countsByRoom.get(room.id) ?? 1,
    joinedAt: room.joinedAt.toISOString(),
  }));
});

/**
 * Resolves the active room ID for the signed-in user.
 * Guarantees the returned room still belongs to the user and is not archived.
 */
export const getActiveRoomId = cache(async (): Promise<string | null> => {
  if (!isAuthConfigured()) return null;

  const session = await getCurrentSession();
  if (!session) return null;

  const roomsList = await getUserRoomsDTO();
  if (roomsList.length === 0) return null;

  const db = getDb();
  const profileRow = await db
    .select({ activeRoomId: schema.userProfile.activeRoomId })
    .from(schema.userProfile)
    .where(eq(schema.userProfile.userId, session.user.id))
    .limit(1);

  const savedId = profileRow[0]?.activeRoomId ?? null;
  if (savedId && roomsList.some((room) => room.id === savedId)) {
    return savedId;
  }

  return roomsList[0].id;
});

/**
 * Fetches full room detail strictly for authorized members.
 * Active invites list is only populated for OWNER / ADMIN roles (and never includes `codeHash`).
 */
export const getRoomDetailDTO = cache(
  async (roomId: string): Promise<RoomDetailDTO | null> => {
    if (!isAuthConfigured()) return null;

    const session = await getCurrentSession();
    if (!session) return null;

    const membership = await requireRoomMember(session.user.id, roomId);
    if (!membership) return null;

    const db = getDb();
    const roomRows = await db
      .select({
        id: schema.rooms.id,
        name: schema.rooms.name,
        type: schema.rooms.type,
        city: schema.rooms.city,
        neighborhood: schema.rooms.neighborhood,
        rentCycleDay: schema.rooms.rentCycleDay,
        billingStartDate: schema.rooms.billingStartDate,
        monthlyBudgetPaise: schema.rooms.monthlyBudgetPaise,
        rulesJson: schema.rooms.rulesJson,
        createdAt: schema.rooms.createdAt,
      })
      .from(schema.rooms)
      .where(and(eq(schema.rooms.id, roomId), isNull(schema.rooms.archivedAt)))
      .limit(1);

    const room = roomRows[0];
    if (!room) return null;

    const memberRows = await db
      .select({
        id: schema.roomMembers.id,
        userId: schema.user.id,
        name: schema.user.name,
        email: schema.user.email,
        occupation: schema.userProfile.occupation,
        upiId: schema.userProfile.upiId,
        role: schema.roomMembers.role,
        joinedAt: schema.roomMembers.joinedAt,
      })
      .from(schema.roomMembers)
      .innerJoin(schema.user, eq(schema.user.id, schema.roomMembers.userId))
      .leftJoin(schema.userProfile, eq(schema.userProfile.userId, schema.user.id))
      .where(eq(schema.roomMembers.roomId, roomId))
      .orderBy(schema.roomMembers.joinedAt);

    const canManageInvites =
      membership.role === "OWNER" || membership.role === "ADMIN";
    const now = Date.now();

    const inviteRows = canManageInvites
      ? await db
          .select({
            id: schema.roomInvites.id,
            codeHint: schema.roomInvites.codeHint,
            expiresAt: schema.roomInvites.expiresAt,
            maxUses: schema.roomInvites.maxUses,
            useCount: schema.roomInvites.useCount,
            revokedAt: schema.roomInvites.revokedAt,
            createdAt: schema.roomInvites.createdAt,
          })
          .from(schema.roomInvites)
          .where(eq(schema.roomInvites.roomId, roomId))
          .orderBy(desc(schema.roomInvites.createdAt))
          .limit(20)
      : [];

    const activityRows = await db
      .select({
        id: schema.activityLogs.id,
        actorName: schema.user.name,
        action: schema.activityLogs.action,
        summary: schema.activityLogs.summary,
        createdAt: schema.activityLogs.createdAt,
      })
      .from(schema.activityLogs)
      .leftJoin(schema.user, eq(schema.user.id, schema.activityLogs.actorUserId))
      .where(eq(schema.activityLogs.roomId, roomId))
      .orderBy(desc(schema.activityLogs.createdAt))
      .limit(25);

    const roleOrder: Record<RoomRoleValue, number> = {
      OWNER: 0,
      ADMIN: 1,
      MEMBER: 2,
    };

    return {
      id: room.id,
      name: room.name,
      type: room.type,
      city: room.city,
      neighborhood: room.neighborhood,
      rentCycleDay: room.rentCycleDay,
      billingStartDate: room.billingStartDate ?? dateToYmdIST(room.createdAt),
      monthlyBudgetPaise: room.monthlyBudgetPaise,
      rules: Array.isArray(room.rulesJson) ? room.rulesJson : [],
      createdAt: room.createdAt.toISOString(),
      currentUserRole: membership.role,
      members: memberRows
        .map((m) => ({
          id: m.id,
          userId: m.userId,
          name: m.name,
          email: m.email,
          occupation: m.occupation ?? "",
          upiId: m.upiId ?? "",
          role: m.role,
          joinedAt: m.joinedAt.toISOString(),
          isCurrentUser: m.userId === session.user.id,
        }))
        .sort((a, b) => roleOrder[a.role] - roleOrder[b.role]),
      invites: inviteRows.map((inv) => ({
        id: inv.id,
        codeHint: inv.codeHint,
        expiresAt: inv.expiresAt.toISOString(),
        maxUses: inv.maxUses,
        useCount: inv.useCount,
        revokedAt: inv.revokedAt ? inv.revokedAt.toISOString() : null,
        createdAt: inv.createdAt.toISOString(),
        isExpired: inv.expiresAt.getTime() < now,
        isExhausted: inv.useCount >= inv.maxUses,
      })),
      activity: activityRows.map((log) => ({
        id: log.id,
        actorName: log.actorName ?? "System",
        action: log.action,
        summary: log.summary,
        createdAt: log.createdAt.toISOString(),
      })),
    };
  }
);

/**
 * Returns a strictly minimized pre-join preview for `/invite/[code]`.
 * Exposes zero member emails, phones, UPI IDs, or rules before joining.
 */
export async function getInvitePreviewDTO(rawCode: string): Promise<InvitePreviewDTO> {
  if (!isAuthConfigured()) return { valid: false, reason: "NOT_FOUND" };

  const codeHash = hashInviteCode(rawCode);
  const db = getDb();

  const rows = await db
    .select({
      inviteId: schema.roomInvites.id,
      roomId: schema.rooms.id,
      roomName: schema.rooms.name,
      roomType: schema.rooms.type,
      city: schema.rooms.city,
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

  const row = rows[0];
  if (!row) return { valid: false, reason: "NOT_FOUND" };
  if (row.archivedAt) return { valid: false, reason: "ARCHIVED" };
  if (row.revokedAt) return { valid: false, reason: "REVOKED" };
  if (row.expiresAt.getTime() < Date.now()) return { valid: false, reason: "EXPIRED" };
  if (row.useCount >= row.maxUses) return { valid: false, reason: "EXHAUSTED" };

  const countRows = await db
    .select({ total: sql<number>`count(*)::int` })
    .from(schema.roomMembers)
    .where(eq(schema.roomMembers.roomId, row.roomId));

  const session = await getCurrentSession();
  let alreadyMember = false;
  if (session) {
    const existing = await requireRoomMember(session.user.id, row.roomId);
    alreadyMember = Boolean(existing);
  }

  return {
    valid: true,
    roomId: row.roomId,
    roomName: row.roomName,
    roomType: row.roomType,
    city: row.city,
    memberCount: countRows[0]?.total ?? 1,
    expiresAt: row.expiresAt.toISOString(),
    alreadyMember,
  };
}
