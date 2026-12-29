/**
 * Pure settlement workflow state machine shared across DAL, Server Actions, UI, and tests.
 *
 * Maps database settlement records (`PENDING_CONFIRMATION` | `CONFIRMED` | `REJECTED`)
 * to the three-state user workflow:
 *   1. PENDING               -> Payer sees "Mark as Paid"; payee cannot confirm.
 *   2. AWAITING_CONFIRMATION -> "Mark as Paid" hidden for everyone; only payee sees "Confirm Received".
 *   3. CONFIRMED             -> Both action buttons hidden; shows "Confirmed" status.
 */

export type SettlementDbStatus =
  | "PENDING_CONFIRMATION"
  | "CONFIRMED"
  | "REJECTED";

export type SettlementWorkflowStatus =
  | "PENDING"
  | "AWAITING_CONFIRMATION"
  | "CONFIRMED";

export interface SettlementRecordForWorkflow {
  id: string;
  fromUserId: string;
  toUserId: string;
  amountPaise: number;
  status: SettlementDbStatus;
  createdAt?: Date | string;
}

export interface SuggestedTransferWorkflowState {
  workflowStatus: "PENDING" | "AWAITING_CONFIRMATION";
  pendingSettlementId: string | null;
  pendingAmountPaise: number | null;
  canMarkAsPaid: boolean;
  canConfirmReceived: boolean;
  canRejectOrCancel: boolean;
}

export interface SettlementHistoryPermissions {
  workflowStatus: "AWAITING_CONFIRMATION" | "CONFIRMED" | "REJECTED";
  canMarkAsPaid: false;
  canConfirm: boolean;
  canRejectOrCancel: boolean;
}

export type SettlementValidationFailureCode =
  | "SELF_PAYMENT"
  | "INVALID_AMOUNT"
  | "ALREADY_AWAITING_CONFIRMATION"
  | "NO_PAYER_BALANCE"
  | "NO_PAYEE_BALANCE"
  | "EXCEEDS_REMAINING_BALANCE";

export type NewSettlementValidationResult =
  | { ok: true; maxSettleablePaise: number }
  | {
      ok: false;
      code: SettlementValidationFailureCode;
      message: string;
      maxSettleablePaise?: number;
    };

function toTimestamp(value?: Date | string): number {
  if (!value) return 0;
  const ms = value instanceof Date ? value.getTime() : new Date(value).getTime();
  return Number.isNaN(ms) ? 0 : ms;
}

/**
 * Returns the most recent `PENDING_CONFIRMATION` settlement for `(fromUserId, toUserId)`,
 * or `null` if none exists.
 */
export function findPendingSettlementForPair(
  settlements: SettlementRecordForWorkflow[],
  fromUserId: string,
  toUserId: string
): SettlementRecordForWorkflow | null {
  let latest: SettlementRecordForWorkflow | null = null;
  let latestTs = -1;

  for (const row of settlements) {
    if (
      row.status === "PENDING_CONFIRMATION" &&
      row.fromUserId === fromUserId &&
      row.toUserId === toUserId
    ) {
      const ts = toTimestamp(row.createdAt);
      if (latest === null || ts >= latestTs) {
        latest = row;
        latestTs = ts;
      }
    }
  }

  return latest;
}

/**
 * Determines the visible status and action permissions for a suggested balance transfer.
 */
export function resolveSuggestedTransferWorkflow(params: {
  currentUserId: string;
  fromUserId: string;
  toUserId: string;
  pendingSettlement: SettlementRecordForWorkflow | null;
}): SuggestedTransferWorkflowState {
  const { currentUserId, fromUserId, toUserId, pendingSettlement } = params;

  if (pendingSettlement && pendingSettlement.status === "PENDING_CONFIRMATION") {
    const isPayee = currentUserId === toUserId;
    const isPayer = currentUserId === fromUserId;
    return {
      workflowStatus: "AWAITING_CONFIRMATION",
      pendingSettlementId: pendingSettlement.id,
      pendingAmountPaise: pendingSettlement.amountPaise,
      canMarkAsPaid: false,
      canConfirmReceived: isPayee,
      canRejectOrCancel: isPayee || isPayer,
    };
  }

  return {
    workflowStatus: "PENDING",
    pendingSettlementId: null,
    pendingAmountPaise: null,
    canMarkAsPaid: currentUserId === fromUserId,
    canConfirmReceived: false,
    canRejectOrCancel: false,
  };
}

/**
 * Determines the visible status and action permissions for a persisted settlement record.
 */
export function resolveSettlementHistoryPermissions(params: {
  currentUserId: string;
  fromUserId: string;
  toUserId: string;
  status: SettlementDbStatus;
}): SettlementHistoryPermissions {
  const { currentUserId, fromUserId, toUserId, status } = params;

  if (status === "PENDING_CONFIRMATION") {
    const isPayee = currentUserId === toUserId;
    const isPayer = currentUserId === fromUserId;
    return {
      workflowStatus: "AWAITING_CONFIRMATION",
      canMarkAsPaid: false,
      canConfirm: isPayee,
      canRejectOrCancel: isPayee || isPayer,
    };
  }

  if (status === "CONFIRMED") {
    return {
      workflowStatus: "CONFIRMED",
      canMarkAsPaid: false,
      canConfirm: false,
      canRejectOrCancel: false,
    };
  }

  return {
    workflowStatus: "REJECTED",
    canMarkAsPaid: false,
    canConfirm: false,
    canRejectOrCancel: false,
  };
}

/**
 * Validates whether a payer may submit a new `PENDING_CONFIRMATION` settlement
 * against the current room net balances and existing settlements.
 *
 * Call this inside a locked transaction to prevent duplicate or concurrent submissions.
 */
export function validateNewSettlementSubmission(params: {
  fromUserId: string;
  toUserId: string;
  amountPaise: number;
  balances: Record<string, number>;
  settlements: SettlementRecordForWorkflow[];
}): NewSettlementValidationResult {
  const { fromUserId, toUserId, amountPaise, balances, settlements } = params;

  if (!fromUserId || !toUserId || fromUserId === toUserId) {
    return {
      ok: false,
      code: "SELF_PAYMENT",
      message: "You cannot record a settlement to yourself.",
    };
  }

  if (!Number.isInteger(amountPaise) || amountPaise <= 0) {
    return {
      ok: false,
      code: "INVALID_AMOUNT",
      message: "Enter a valid positive settlement amount.",
    };
  }

  const existingPending = findPendingSettlementForPair(
    settlements,
    fromUserId,
    toUserId
  );
  if (existingPending) {
    return {
      ok: false,
      code: "ALREADY_AWAITING_CONFIRMATION",
      message:
        "A settlement to this roommate is already awaiting confirmation.",
    };
  }

  let pendingOutgoingPaise = 0;
  let pendingIncomingPaise = 0;

  for (const row of settlements) {
    if (row.status !== "PENDING_CONFIRMATION") continue;
    if (row.fromUserId === fromUserId) {
      pendingOutgoingPaise += row.amountPaise;
    }
    if (row.toUserId === toUserId) {
      pendingIncomingPaise += row.amountPaise;
    }
  }

  const payerNetPaise = balances[fromUserId] ?? 0;
  const payeeNetPaise = balances[toUserId] ?? 0;

  const payerRemainingDebtPaise = Math.max(
    0,
    -payerNetPaise - pendingOutgoingPaise
  );
  if (payerRemainingDebtPaise <= 0) {
    return {
      ok: false,
      code: "NO_PAYER_BALANCE",
      message:
        "You have no remaining balance to pay — it may already be settled or awaiting confirmation.",
    };
  }

  const payeeRemainingReceivablePaise = Math.max(
    0,
    payeeNetPaise - pendingIncomingPaise
  );
  if (payeeRemainingReceivablePaise <= 0) {
    return {
      ok: false,
      code: "NO_PAYEE_BALANCE",
      message:
        "This roommate has no remaining balance to receive — it may already be settled or awaiting confirmation.",
    };
  }

  const maxSettleablePaise = Math.min(
    payerRemainingDebtPaise,
    payeeRemainingReceivablePaise
  );
  if (amountPaise > maxSettleablePaise) {
    return {
      ok: false,
      code: "EXCEEDS_REMAINING_BALANCE",
      maxSettleablePaise,
      message: "Settlement amount exceeds the remaining balance due.",
    };
  }

  return { ok: true, maxSettleablePaise };
}
