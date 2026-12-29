/**
 * Pure helper for encoding and decoding exact entity references inside the existing
 * `notifications.dedupe_key` column — zero extra tables or columns required.
 *
 * Supported formats (preserving existing reminder keys verbatim):
 *   - bill-(due_soon|due_today|overdue):<cycleId>:<userId>
 *   - bill-paid:<cycleId>:<expenseId>:<userId>
 *   - chore-(assigned|due-today|due-tomorrow|overdue):<occurrenceId>:<userId>
 *   - chore-reassigned:<occurrenceId>:<userId>:<ts>
 *   - expense-(created|updated|deleted):<expenseId>:<userId>[:<ts>]
 *   - settlement-(marked|confirmed|rejected|cancelled):<settlementId>:<userId>
 *   - room-(joined|role|owner|removed):<roomId>:<userId>[:<ts>]
 */

export type NotificationEntityRef =
  | { kind: "BILL_CYCLE"; id: string; linkedExpenseId?: string }
  | { kind: "CHORE_OCCURRENCE"; id: string }
  | { kind: "EXPENSE"; id: string; deletedEvent?: boolean }
  | { kind: "SETTLEMENT"; id: string }
  | { kind: "ROOM"; id: string; removedEvent?: boolean }
  | { kind: "STATIC"; href: string; label: string };

export function buildBillPaidDedupeKey(
  cycleId: string,
  expenseId: string,
  userId: string
): string {
  return `bill-paid:${cycleId}:${expenseId}:${userId}`;
}

export function buildChoreReassignedDedupeKey(
  occurrenceId: string,
  userId: string,
  timestampMs: number
): string {
  return `chore-reassigned:${occurrenceId}:${userId}:${timestampMs}`;
}

export function buildExpenseDedupeKey(
  action: "created" | "updated" | "deleted",
  expenseId: string,
  userId: string,
  timestampMs?: number
): string {
  return timestampMs !== undefined
    ? `expense-${action}:${expenseId}:${userId}:${timestampMs}`
    : `expense-${action}:${expenseId}:${userId}`;
}

export function buildSettlementDedupeKey(
  action: "marked" | "confirmed" | "rejected" | "cancelled",
  settlementId: string,
  userId: string
): string {
  return `settlement-${action}:${settlementId}:${userId}`;
}

export function buildRoomDedupeKey(
  action: "joined" | "role" | "owner" | "removed",
  roomId: string,
  userId: string,
  timestampMs: number
): string {
  return `room-${action}:${roomId}:${userId}:${timestampMs}`;
}

/**
 * Extracts a structured entity reference from `notifications.dedupe_key`.
 * Returns `null` for onboarding/system or legacy notifications without an encoded ID.
 */
export function parseNotificationDedupeKey(
  dedupeKey: string | null | undefined
): NotificationEntityRef | null {
  if (!dedupeKey || typeof dedupeKey !== "string") return null;

  if (dedupeKey === "onboarding-welcome") {
    return { kind: "STATIC", href: "/dashboard", label: "Open Dashboard" };
  }
  if (dedupeKey === "onboarding-upi") {
    return {
      kind: "STATIC",
      href: "/settings?section=profile",
      label: "Open Profile Settings",
    };
  }
  if (dedupeKey === "onboarding-notifications-live") {
    return { kind: "STATIC", href: "/rooms", label: "Open Rooms" };
  }

  const parts = dedupeKey.split(":");
  const prefix = parts[0];

  if (
    (prefix === "bill-due_soon" ||
      prefix === "bill-due_today" ||
      prefix === "bill-overdue") &&
    parts[1]
  ) {
    return { kind: "BILL_CYCLE", id: parts[1] };
  }

  if (prefix === "bill-paid" && parts[1]) {
    return {
      kind: "BILL_CYCLE",
      id: parts[1],
      linkedExpenseId: parts[2] || undefined,
    };
  }

  if (
    (prefix === "chore-assigned" ||
      prefix === "chore-due-today" ||
      prefix === "chore-due-tomorrow" ||
      prefix === "chore-overdue" ||
      prefix === "chore-reassigned") &&
    parts[1]
  ) {
    return { kind: "CHORE_OCCURRENCE", id: parts[1] };
  }

  if (
    (prefix === "expense-created" ||
      prefix === "expense-updated" ||
      prefix === "expense-deleted") &&
    parts[1]
  ) {
    return {
      kind: "EXPENSE",
      id: parts[1],
      deletedEvent: prefix === "expense-deleted",
    };
  }

  if (
    (prefix === "settlement-marked" ||
      prefix === "settlement-confirmed" ||
      prefix === "settlement-rejected" ||
      prefix === "settlement-cancelled") &&
    parts[1]
  ) {
    return { kind: "SETTLEMENT", id: parts[1] };
  }

  if (
    (prefix === "room-joined" ||
      prefix === "room-role" ||
      prefix === "room-owner" ||
      prefix === "room-removed") &&
    parts[1]
  ) {
    return {
      kind: "ROOM",
      id: parts[1],
      removedEvent: prefix === "room-removed",
    };
  }

  return null;
}

export function buildNotificationFallbackTarget(
  type: "EXPENSE" | "BILL" | "CHORE" | "SETTLEMENT" | "ROOM" | "SYSTEM"
): { href: string; label: string } | null {
  switch (type) {
    case "EXPENSE":
      return { href: "/expenses", label: "Open Expenses" };
    case "BILL":
      return { href: "/bills", label: "Open Bills" };
    case "CHORE":
      return { href: "/chores", label: "Open Household Tasks" };
    case "SETTLEMENT":
      return { href: "/expenses/balances", label: "Open Settlements" };
    case "ROOM":
      return { href: "/rooms", label: "Open Rooms" };
    case "SYSTEM":
      return { href: "/settings", label: "Open Settings" };
    default:
      return null;
  }
}
