import "server-only";
import { cache } from "react";
import { and, desc, eq, gte, inArray, isNull, lt, sql } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { getCurrentSession } from "@/lib/dal/auth";
import { requireRoomMember } from "@/lib/dal/rooms";
import { isAuthConfigured } from "@/lib/env";
import { getBillingMonthBoundsIST } from "@/lib/bills/dates";
import {
  computeNetBalancesPaise,
  simplifyDebtsPaise,
  type TransferSuggestion,
} from "@/lib/expenses/calc";
import {
  findPendingSettlementForPair,
  resolveSettlementHistoryPermissions,
  resolveSuggestedTransferWorkflow,
} from "@/lib/expenses/settlement-workflow";
import type { ExpenseCategoryValue, SplitTypeValue } from "@/lib/expenses/categories";
import type { SettlementMethodValue } from "@/features/expenses/schemas";
import type { RoomRoleValue } from "@/features/rooms/schemas";

export interface ExpenseMemberOptionDTO {
  userId: string;
  name: string;
  firstName: string;
  email: string;
  upiId: string;
  role: RoomRoleValue;
  isCurrentUser: boolean;
}

export interface ExpenseListItemDTO {
  id: string;
  roomId: string;
  title: string;
  category: ExpenseCategoryValue;
  amountPaise: number;
  splitType: SplitTypeValue;
  paidByUserId: string;
  paidByName: string;
  participantCount: number;
  mySharePaise: number;
  incurredAt: string;
  note: string;
  canModify: boolean;
  hasReceipt?: boolean;
  hasOpenConcern?: boolean;
}

export interface ExpenseSplitDetailDTO {
  userId: string;
  name: string;
  sharePaise: number;
  percentageBps: number | null;
  isPayer: boolean;
  isCurrentUser: boolean;
}

export interface ExpenseLinkedBillDTO {
  cycleId: string;
  recurringBillId: string;
  title: string;
  billingMonth: string;
  dueDate: string;
  isArchived: boolean;
}

export interface ExpenseBalanceContextDTO {
  myRoomBalancePaise: number;
  myExpenseImpactPaise: number;
  payerRoomBalancePaise: number;
  suggestedTransfersCount: number;
  pendingSettlementsCount: number;
  directSuggestion: {
    fromName: string;
    toName: string;
    amountPaise: number;
    workflowStatus: "PENDING" | "AWAITING_CONFIRMATION";
    canMarkAsPaid: boolean;
    canConfirmReceived: boolean;
  } | null;
}

export interface ExpenseDetailDTO {
  id: string;
  roomId: string;
  roomName: string;
  title: string;
  category: ExpenseCategoryValue;
  amountPaise: number;
  splitType: SplitTypeValue;
  paidByUserId: string;
  paidByName: string;
  createdByUserId: string | null;
  createdByName: string;
  incurredAt: string;
  note: string;
  canModify: boolean;
  splits: ExpenseSplitDetailDTO[];
  members: ExpenseMemberOptionDTO[];
  updatedAt: string;
  linkedBill: ExpenseLinkedBillDTO | null;
  balanceContext: ExpenseBalanceContextDTO | null;
}

export interface SettlementRecordDTO {
  id: string;
  fromUserId: string;
  fromName: string;
  toUserId: string;
  toName: string;
  toUpiId: string;
  amountPaise: number;
  method: SettlementMethodValue;
  status: "PENDING_CONFIRMATION" | "CONFIRMED" | "REJECTED";
  workflowStatus: "AWAITING_CONFIRMATION" | "CONFIRMED" | "REJECTED";
  referenceNote: string;
  decisionNote: string;
  confirmedAt: string | null;
  createdAt: string;
  canMarkAsPaid: boolean;
  canConfirm: boolean;
  canRejectOrCancel: boolean;
}

export interface RoomBalancesDTO {
  roomId: string;
  roomName: string;
  currentUserId: string;
  members: (ExpenseMemberOptionDTO & { balancePaise: number })[];
  suggestions: (TransferSuggestion & {
    fromName: string;
    toName: string;
    toUpiId: string;
    isCurrentUserPayer: boolean;
    workflowStatus: "PENDING" | "AWAITING_CONFIRMATION";
    pendingSettlementId: string | null;
    pendingAmountPaise: number | null;
    canMarkAsPaid: boolean;
    canConfirmReceived: boolean;
    canRejectOrCancel: boolean;
  })[];
  settlements: SettlementRecordDTO[];
  totalExpensesPaise: number;
  expenseCount: number;
}

export const getRoomMembersForExpenses = cache(
  async (roomId: string): Promise<ExpenseMemberOptionDTO[]> => {
    if (!isAuthConfigured()) return [];
    const session = await getCurrentSession();
    if (!session) return [];

    const membership = await requireRoomMember(session.user.id, roomId);
    if (!membership) return [];

    const db = getDb();
    const rows = await db
      .select({
        userId: schema.user.id,
        name: schema.user.name,
        email: schema.user.email,
        upiId: schema.userProfile.upiId,
        role: schema.roomMembers.role,
      })
      .from(schema.roomMembers)
      .innerJoin(schema.user, eq(schema.user.id, schema.roomMembers.userId))
      .leftJoin(schema.userProfile, eq(schema.userProfile.userId, schema.user.id))
      .where(eq(schema.roomMembers.roomId, roomId))
      .orderBy(schema.roomMembers.joinedAt);

    return rows.map((row) => ({
      userId: row.userId,
      name: row.name,
      firstName: row.name.trim().split(/\s+/)[0] ?? row.name,
      email: row.email,
      upiId: row.upiId ?? "",
      role: row.role,
      isCurrentUser: row.userId === session.user.id,
    }));
  }
);

export const getRoomExpensesDTO = cache(
  async (roomId: string, recentLimit?: number): Promise<ExpenseListItemDTO[]> => {
    if (!isAuthConfigured()) return [];
    const session = await getCurrentSession();
    if (!session) return [];

    const membership = await requireRoomMember(session.user.id, roomId);
    if (!membership) return [];

    const db = getDb();
    const expenseQuery = db
      .select({
        id: schema.expenses.id,
        roomId: schema.expenses.roomId,
        title: schema.expenses.title,
        category: schema.expenses.category,
        amountPaise: schema.expenses.amountPaise,
        splitType: schema.expenses.splitType,
        paidByUserId: schema.expenses.paidByUserId,
        paidByName: schema.user.name,
        createdByUserId: schema.expenses.createdByUserId,
        incurredAt: schema.expenses.incurredAt,
        note: schema.expenses.note,
        hasReceipt: sql<boolean>`exists(select 1 from ${schema.expenseReceipts} where ${schema.expenseReceipts.expenseId} = ${schema.expenses.id})`,
        hasOpenConcern: sql<boolean>`exists(select 1 from ${schema.expenseDisputes} where ${schema.expenseDisputes.expenseId} = ${schema.expenses.id} and ${schema.expenseDisputes.status} = 'OPEN')`,
      })
      .from(schema.expenses)
      .innerJoin(schema.user, eq(schema.user.id, schema.expenses.paidByUserId))
      .where(
        and(eq(schema.expenses.roomId, roomId), isNull(schema.expenses.deletedAt))
      )
      .orderBy(desc(schema.expenses.incurredAt), desc(schema.expenses.createdAt));

    // Dashboard asks for five recent entries only; full expense list/API keeps its existing contract.
    const expenseRows = recentLimit === undefined
      ? await expenseQuery
      : await expenseQuery.limit(Math.min(100, Math.max(1, Math.trunc(recentLimit))));

    if (expenseRows.length === 0) return [];

    const expenseIds = expenseRows.map((row) => row.id);
    const splitRows = await db
      .select({
        expenseId: schema.expenseSplits.expenseId,
        userId: schema.expenseSplits.userId,
        sharePaise: schema.expenseSplits.sharePaise,
      })
      .from(schema.expenseSplits)
      .where(inArray(schema.expenseSplits.expenseId, expenseIds));

    const splitsByExpense = new Map<
      string,
      { count: number; mySharePaise: number }
    >();
    for (const split of splitRows) {
      const current = splitsByExpense.get(split.expenseId) ?? {
        count: 0,
        mySharePaise: 0,
      };
      current.count += 1;
      if (split.userId === session.user.id) {
        current.mySharePaise += split.sharePaise;
      }
      splitsByExpense.set(split.expenseId, current);
    }

    const isPrivileged = membership.role === "OWNER" || membership.role === "ADMIN";

    return expenseRows.map((row) => {
      const splitInfo = splitsByExpense.get(row.id) ?? {
        count: 0,
        mySharePaise: 0,
      };
      const canModify =
        isPrivileged ||
        row.paidByUserId === session.user.id ||
        row.createdByUserId === session.user.id;

      return {
        id: row.id,
        roomId: row.roomId,
        title: row.title,
        category: row.category,
        amountPaise: row.amountPaise,
        splitType: row.splitType,
        paidByUserId: row.paidByUserId,
        paidByName: row.paidByName,
        participantCount: splitInfo.count,
        mySharePaise: splitInfo.mySharePaise,
        incurredAt: row.incurredAt.toISOString(),
        note: row.note ?? "",
        hasReceipt: row.hasReceipt,
        hasOpenConcern: row.hasOpenConcern,
        canModify,
      };
    });
  }
);

/** Aggregate the complete monthly total directly in PostgreSQL, without returning all expenses. */
export const getRoomMonthlyExpenseSummary = cache(
  async (roomId: string, month: string): Promise<{ totalPaise: number; count: number }> => {
    const empty = { totalPaise: 0, count: 0 };
    if (!isAuthConfigured()) return empty;
    const session = await getCurrentSession();
    if (!session) return empty;
    const membership = await requireRoomMember(session.user.id, roomId);
    if (!membership) return empty;
    const { start, end } = getBillingMonthBoundsIST(month);
    const db = getDb();
    const [summary] = await db
      .select({
        totalPaise: sql<number>`coalesce(sum(${schema.expenses.amountPaise}), 0)`.mapWith(Number),
        count: sql<number>`count(*)`.mapWith(Number),
      })
      .from(schema.expenses)
      .where(and(
        eq(schema.expenses.roomId, roomId),
        isNull(schema.expenses.deletedAt),
        gte(schema.expenses.incurredAt, start),
        lt(schema.expenses.incurredAt, end)
      ));
    return summary ?? empty;
  }
);

export const getExpenseDetailDTO = cache(
  async (expenseId: string): Promise<ExpenseDetailDTO | null> => {
    if (!isAuthConfigured()) return null;
    const session = await getCurrentSession();
    if (!session) return null;

    const db = getDb();
    const rows = await db
      .select({
        id: schema.expenses.id,
        roomId: schema.expenses.roomId,
        roomName: schema.rooms.name,
        title: schema.expenses.title,
        category: schema.expenses.category,
        amountPaise: schema.expenses.amountPaise,
        splitType: schema.expenses.splitType,
        paidByUserId: schema.expenses.paidByUserId,
        createdByUserId: schema.expenses.createdByUserId,
        incurredAt: schema.expenses.incurredAt,
        note: schema.expenses.note,
        updatedAt: schema.expenses.updatedAt,
      })
      .from(schema.expenses)
      .innerJoin(schema.rooms, eq(schema.rooms.id, schema.expenses.roomId))
      .where(
        and(
          eq(schema.expenses.id, expenseId),
          isNull(schema.expenses.deletedAt),
          isNull(schema.rooms.archivedAt)
        )
      )
      .limit(1);

    const row = rows[0];
    if (!row) return null;

    const membership = await requireRoomMember(session.user.id, row.roomId);
    if (!membership) return null;

    const [splitRows, members, linkedBillRows, roomBalances] = await Promise.all([
      db
        .select({
          userId: schema.expenseSplits.userId,
          name: schema.user.name,
          sharePaise: schema.expenseSplits.sharePaise,
          percentageBps: schema.expenseSplits.percentageBps,
        })
        .from(schema.expenseSplits)
        .innerJoin(schema.user, eq(schema.user.id, schema.expenseSplits.userId))
        .where(eq(schema.expenseSplits.expenseId, row.id))
        .orderBy(schema.user.name),
      getRoomMembersForExpenses(row.roomId),
      db
        .select({
          cycleId: schema.billCycles.id,
          recurringBillId: schema.billCycles.recurringBillId,
          titleSnapshot: schema.billCycles.titleSnapshot,
          templateTitle: schema.recurringBills.title,
          billingMonth: schema.billCycles.billingMonth,
          dueDate: schema.billCycles.dueDate,
          isActive: schema.recurringBills.isActive,
        })
        .from(schema.billCycles)
        .innerJoin(
          schema.recurringBills,
          eq(schema.recurringBills.id, schema.billCycles.recurringBillId)
        )
        .where(eq(schema.billCycles.linkedExpenseId, row.id))
        .limit(1),
      getRoomBalancesDTO(row.roomId),
    ]);

    const memberMap = new Map(members.map((m) => [m.userId, m]));
    const paidByName =
      memberMap.get(row.paidByUserId)?.name ??
      splitRows.find((s) => s.userId === row.paidByUserId)?.name ??
      "Former member";
    const createdByName = row.createdByUserId
      ? memberMap.get(row.createdByUserId)?.name ?? paidByName
      : "System";

    const isPrivileged = membership.role === "OWNER" || membership.role === "ADMIN";
    const canModify =
      isPrivileged ||
      row.paidByUserId === session.user.id ||
      row.createdByUserId === session.user.id;

    const linkedBillRow = linkedBillRows[0];
    const linkedBill: ExpenseLinkedBillDTO | null = linkedBillRow
      ? {
          cycleId: linkedBillRow.cycleId,
          recurringBillId: linkedBillRow.recurringBillId,
          title: linkedBillRow.titleSnapshot ?? linkedBillRow.templateTitle,
          billingMonth: linkedBillRow.billingMonth,
          dueDate: new Intl.DateTimeFormat("en-CA", {
            timeZone: "Asia/Kolkata",
            year: "numeric",
            month: "2-digit",
            day: "2-digit",
          }).format(linkedBillRow.dueDate),
          isArchived: !linkedBillRow.isActive,
        }
      : null;

    const mySharePaise =
      splitRows.find((s) => s.userId === session.user.id)?.sharePaise ?? 0;
    const myExpenseImpactPaise =
      (row.paidByUserId === session.user.id ? row.amountPaise : 0) - mySharePaise;

    const balanceContext: ExpenseBalanceContextDTO | null = roomBalances
      ? (() => {
          const myMember = roomBalances.members.find((m) => m.isCurrentUser);
          const payerMember = roomBalances.members.find(
            (m) => m.userId === row.paidByUserId
          );
          const relevantSuggestion =
            roomBalances.suggestions.find(
              (s) =>
                (s.fromUserId === session.user.id && s.toUserId === row.paidByUserId) ||
                (s.toUserId === session.user.id && s.fromUserId === row.paidByUserId)
            ) ??
            roomBalances.suggestions.find(
              (s) =>
                s.fromUserId === session.user.id || s.toUserId === session.user.id
            ) ??
            null;

          return {
            myRoomBalancePaise: myMember?.balancePaise ?? 0,
            myExpenseImpactPaise,
            payerRoomBalancePaise: payerMember?.balancePaise ?? 0,
            suggestedTransfersCount: roomBalances.suggestions.length,
            pendingSettlementsCount: roomBalances.settlements.filter(
              (s) => s.status === "PENDING_CONFIRMATION"
            ).length,
            directSuggestion: relevantSuggestion
              ? {
                  fromName: relevantSuggestion.fromName,
                  toName: relevantSuggestion.toName,
                  amountPaise: relevantSuggestion.amountPaise,
                  workflowStatus: relevantSuggestion.workflowStatus,
                  canMarkAsPaid: relevantSuggestion.canMarkAsPaid,
                  canConfirmReceived: relevantSuggestion.canConfirmReceived,
                }
              : null,
          };
        })()
      : null;

    return {
      id: row.id,
      roomId: row.roomId,
      roomName: row.roomName,
      title: row.title,
      category: row.category,
      amountPaise: row.amountPaise,
      splitType: row.splitType,
      paidByUserId: row.paidByUserId,
      paidByName,
      createdByUserId: row.createdByUserId,
      createdByName,
      incurredAt: row.incurredAt.toISOString(),
      note: row.note ?? "",
      canModify,
      updatedAt: row.updatedAt.toISOString(),
      members,
      linkedBill,
      balanceContext,
      splits: splitRows.map((split) => ({
        userId: split.userId,
        name: split.name,
        sharePaise: split.sharePaise,
        percentageBps: split.percentageBps,
        isPayer: split.userId === row.paidByUserId,
        isCurrentUser: split.userId === session.user.id,
      })),
    };
  }
);

export const getRoomBalancesDTO = cache(
  async (roomId: string): Promise<RoomBalancesDTO | null> => {
    if (!isAuthConfigured()) return null;
    const session = await getCurrentSession();
    if (!session) return null;

    const membership = await requireRoomMember(session.user.id, roomId);
    if (!membership) return null;

    const db = getDb();
    const [members, expenseRows, settlementHistoryRows, activeSettlementRows] =
      await Promise.all([
        getRoomMembersForExpenses(roomId),
        db
          .select({
            id: schema.expenses.id,
            paidByUserId: schema.expenses.paidByUserId,
            amountPaise: schema.expenses.amountPaise,
          })
          .from(schema.expenses)
          .where(
            and(eq(schema.expenses.roomId, roomId), isNull(schema.expenses.deletedAt))
          ),
        db
          .select({
            id: schema.settlements.id,
            fromUserId: schema.settlements.fromUserId,
            toUserId: schema.settlements.toUserId,
            amountPaise: schema.settlements.amountPaise,
            method: schema.settlements.method,
            status: schema.settlements.status,
            referenceNote: schema.settlements.referenceNote,
            decisionNote: schema.settlements.decisionNote,
            confirmedAt: schema.settlements.confirmedAt,
            createdAt: schema.settlements.createdAt,
          })
          .from(schema.settlements)
          .where(eq(schema.settlements.roomId, roomId))
          .orderBy(desc(schema.settlements.createdAt))
          .limit(40),
        db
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
              eq(schema.settlements.roomId, roomId),
              inArray(schema.settlements.status, [
                "PENDING_CONFIRMATION",
                "CONFIRMED",
              ])
            )
          ),
      ]);

    const historyIds = new Set(settlementHistoryRows.map((row) => row.id));
    const missingPendingIds = activeSettlementRows
      .filter((row) => row.status === "PENDING_CONFIRMATION" && !historyIds.has(row.id))
      .map((row) => row.id);

    const extraPendingRows =
      missingPendingIds.length > 0
        ? await db
            .select({
              id: schema.settlements.id,
              fromUserId: schema.settlements.fromUserId,
              toUserId: schema.settlements.toUserId,
              amountPaise: schema.settlements.amountPaise,
              method: schema.settlements.method,
              status: schema.settlements.status,
              referenceNote: schema.settlements.referenceNote,
              decisionNote: schema.settlements.decisionNote,
              confirmedAt: schema.settlements.confirmedAt,
              createdAt: schema.settlements.createdAt,
            })
            .from(schema.settlements)
            .where(inArray(schema.settlements.id, missingPendingIds))
        : [];

    const settlementRows = [...extraPendingRows, ...settlementHistoryRows].sort(
      (a, b) => b.createdAt.getTime() - a.createdAt.getTime()
    );

    const expenseIds = expenseRows.map((row) => row.id);
    const splitRows =
      expenseIds.length > 0
        ? await db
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

    // ONLY CONFIRMED settlements affect net balances (computed from full room history)
    const confirmedSettlements = activeSettlementRows
      .filter((s) => s.status === "CONFIRMED")
      .map((s) => ({
        fromUserId: s.fromUserId,
        toUserId: s.toUserId,
        amountPaise: s.amountPaise,
      }));

    // Collect every referenced user ID so former members still balance to zero
    const allUserIds = new Set(members.map((m) => m.userId));
    for (const exp of ledgerExpenses) {
      allUserIds.add(exp.paidByUserId);
      for (const s of exp.splits) allUserIds.add(s.userId);
    }
    for (const st of activeSettlementRows) {
      allUserIds.add(st.fromUserId);
      allUserIds.add(st.toUserId);
    }
    for (const st of settlementRows) {
      allUserIds.add(st.fromUserId);
      allUserIds.add(st.toUserId);
    }

    const balances = computeNetBalancesPaise(
      Array.from(allUserIds),
      ledgerExpenses,
      confirmedSettlements
    );
    const suggestions = simplifyDebtsPaise(balances);

    const memberById = new Map(members.map((m) => [m.userId, m]));

    // Ensure any former member names appearing in settlements are resolved cleanly
    const missingIds = Array.from(allUserIds).filter((id) => !memberById.has(id));
    const fallbackNames = new Map<string, string>();
    if (missingIds.length > 0) {
      const users = await db
        .select({ id: schema.user.id, name: schema.user.name })
        .from(schema.user)
        .where(inArray(schema.user.id, missingIds));
      for (const u of users) fallbackNames.set(u.id, u.name);
    }

    const resolveName = (userId: string) =>
      memberById.get(userId)?.name ?? fallbackNames.get(userId) ?? "Former Member";

    return {
      roomId,
      roomName: membership.roomName,
      currentUserId: session.user.id,
      members: members.map((member) => ({
        ...member,
        balancePaise: balances[member.userId] ?? 0,
      })),
      suggestions: suggestions.map((s) => {
        const pendingSettlement = findPendingSettlementForPair(
          activeSettlementRows,
          s.fromUserId,
          s.toUserId
        );
        const workflow = resolveSuggestedTransferWorkflow({
          currentUserId: session.user.id,
          fromUserId: s.fromUserId,
          toUserId: s.toUserId,
          pendingSettlement,
        });

        return {
          ...s,
          fromName: resolveName(s.fromUserId),
          toName: resolveName(s.toUserId),
          toUpiId: memberById.get(s.toUserId)?.upiId ?? "",
          isCurrentUserPayer: s.fromUserId === session.user.id,
          workflowStatus: workflow.workflowStatus,
          pendingSettlementId: workflow.pendingSettlementId,
          pendingAmountPaise: workflow.pendingAmountPaise,
          canMarkAsPaid: workflow.canMarkAsPaid,
          canConfirmReceived: workflow.canConfirmReceived,
          canRejectOrCancel: workflow.canRejectOrCancel,
        };
      }),
      settlements: settlementRows.map((s) => {
        const permissions = resolveSettlementHistoryPermissions({
          currentUserId: session.user.id,
          fromUserId: s.fromUserId,
          toUserId: s.toUserId,
          status: s.status,
        });

        return {
          id: s.id,
          fromUserId: s.fromUserId,
          fromName: resolveName(s.fromUserId),
          toUserId: s.toUserId,
          toName: resolveName(s.toUserId),
          toUpiId: memberById.get(s.toUserId)?.upiId ?? "",
          amountPaise: s.amountPaise,
          method: s.method,
          status: s.status,
          workflowStatus: permissions.workflowStatus,
          referenceNote: s.referenceNote ?? "",
          decisionNote: s.decisionNote ?? "",
          confirmedAt: s.confirmedAt ? s.confirmedAt.toISOString() : null,
          createdAt: s.createdAt.toISOString(),
          canMarkAsPaid: permissions.canMarkAsPaid,
          canConfirm: permissions.canConfirm,
          canRejectOrCancel: permissions.canRejectOrCancel,
        };
      }),
      totalExpensesPaise: expenseRows.reduce((sum, row) => sum + row.amountPaise, 0),
      expenseCount: expenseRows.length,
    };
  }
);
