import "server-only";
import { and, eq, inArray, isNull, or } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";

export interface AccountDeletionBlockerStatus {
  canDelete: boolean;
  soleOwnerRooms: { id: string; name: string }[];
  unsettledRooms: { id: string; name: string; netBalancePaise: number }[];
  pendingSettlementRooms: { id: string; name: string }[];
  soloRoomIds: string[];
}

type DbLike = ReturnType<typeof getDb>;
type TxLike = Parameters<Parameters<DbLike["transaction"]>[0]>[0];

export interface RoomMemberExitBlocker {
  hasPendingSettlement: boolean;
  netBalancePaise: number;
}

/**
 * Checks whether a member has pending settlements or a non-zero net balance
 * inside a specific room. Reused across account deletion, leave room, and member removal.
 */
export async function checkRoomMemberExitBlockers(
  roomId: string,
  userId: string,
  dbOrTx: DbLike | TxLike = getDb()
): Promise<RoomMemberExitBlocker> {
  const pendingRows = await dbOrTx
    .select({ id: schema.settlements.id })
    .from(schema.settlements)
    .where(
      and(
        eq(schema.settlements.roomId, roomId),
        eq(schema.settlements.status, "PENDING_CONFIRMATION"),
        or(
          eq(schema.settlements.fromUserId, userId),
          eq(schema.settlements.toUserId, userId)
        )
      )
    )
    .limit(1);

  const activeExpenses = await dbOrTx
    .select({
      id: schema.expenses.id,
      paidByUserId: schema.expenses.paidByUserId,
      amountPaise: schema.expenses.amountPaise,
    })
    .from(schema.expenses)
    .where(
      and(
        eq(schema.expenses.roomId, roomId),
        isNull(schema.expenses.deletedAt)
      )
    );

  let netBalancePaise = 0;
  const activeExpenseIds = activeExpenses.map((e) => e.id);
  for (const exp of activeExpenses) {
    if (exp.paidByUserId === userId) netBalancePaise += exp.amountPaise;
  }

  if (activeExpenseIds.length > 0) {
    const userSplits = await dbOrTx
      .select({ sharePaise: schema.expenseSplits.sharePaise })
      .from(schema.expenseSplits)
      .where(
        and(
          inArray(schema.expenseSplits.expenseId, activeExpenseIds),
          eq(schema.expenseSplits.userId, userId)
        )
      );
    for (const sp of userSplits) {
      netBalancePaise -= sp.sharePaise;
    }
  }

  const confirmedSettlements = await dbOrTx
    .select({
      fromUserId: schema.settlements.fromUserId,
      toUserId: schema.settlements.toUserId,
      amountPaise: schema.settlements.amountPaise,
    })
    .from(schema.settlements)
    .where(
      and(
        eq(schema.settlements.roomId, roomId),
        eq(schema.settlements.status, "CONFIRMED"),
        or(
          eq(schema.settlements.fromUserId, userId),
          eq(schema.settlements.toUserId, userId)
        )
      )
    );

  for (const st of confirmedSettlements) {
    if (st.fromUserId === userId) netBalancePaise += st.amountPaise;
    if (st.toUserId === userId) netBalancePaise -= st.amountPaise;
  }

  return {
    hasPendingSettlement: pendingRows.length > 0,
    netBalancePaise,
  };
}

/**
 * Computes live blockers before deleting or anonymizing an account.
 * Can run against either the root DB instance or inside a transaction (`tx`).
 */
export async function checkAccountDeletionBlockers(
  userId: string,
  dbOrTx: DbLike | TxLike = getDb()
): Promise<AccountDeletionBlockerStatus> {
  const memberships = await dbOrTx
    .select({
      roomId: schema.roomMembers.roomId,
      role: schema.roomMembers.role,
      roomName: schema.rooms.name,
      archivedAt: schema.rooms.archivedAt,
    })
    .from(schema.roomMembers)
    .innerJoin(schema.rooms, eq(schema.rooms.id, schema.roomMembers.roomId))
    .where(eq(schema.roomMembers.userId, userId));

  const soleOwnerRooms: { id: string; name: string }[] = [];
  const unsettledRooms: { id: string; name: string; netBalancePaise: number }[] = [];
  const pendingSettlementRooms: { id: string; name: string }[] = [];
  const soloRoomIds: string[] = [];

  if (memberships.length === 0) {
    return {
      canDelete: true,
      soleOwnerRooms,
      unsettledRooms,
      pendingSettlementRooms,
      soloRoomIds,
    };
  }

  for (const m of memberships) {
    const allMembers = await dbOrTx
      .select({
        userId: schema.roomMembers.userId,
        role: schema.roomMembers.role,
      })
      .from(schema.roomMembers)
      .where(eq(schema.roomMembers.roomId, m.roomId));

    const otherMembers = allMembers.filter((mem) => mem.userId !== userId);
    if (otherMembers.length === 0) {
      soloRoomIds.push(m.roomId);
      continue;
    }

    if (!m.archivedAt && m.role === "OWNER") {
      const hasOtherOwner = otherMembers.some((mem) => mem.role === "OWNER");
      if (!hasOtherOwner) {
        soleOwnerRooms.push({ id: m.roomId, name: m.roomName });
      }
    }

    const blockers = await checkRoomMemberExitBlockers(m.roomId, userId, dbOrTx);
    if (blockers.hasPendingSettlement) {
      pendingSettlementRooms.push({ id: m.roomId, name: m.roomName });
    }
    if (blockers.netBalancePaise !== 0) {
      unsettledRooms.push({
        id: m.roomId,
        name: m.roomName,
        netBalancePaise: blockers.netBalancePaise,
      });
    }
  }

  return {
    canDelete:
      soleOwnerRooms.length === 0 &&
      unsettledRooms.length === 0 &&
      pendingSettlementRooms.length === 0,
    soleOwnerRooms,
    unsettledRooms,
    pendingSettlementRooms,
    soloRoomIds,
  };
}
