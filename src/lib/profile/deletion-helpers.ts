import type { BillSplitConfig } from "@/lib/db/schema";

/**
 * Generates a unique, non-routable placeholder email for anonymized deleted accounts
 * so unique email indexes remain valid and the original email is released.
 */
export function buildAnonymizedEmail(userId: string): string {
  const safeId = userId.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 48) || "member";
  return `deleted+${safeId}@deleted.roomieflow.local`;
}

/**
 * Removes a departed user ID from a chore's rotation list and safely clamps `nextRotationIndex`.
 */
export function stripUserFromRotationOrder(
  rotationOrder: string[],
  nextRotationIndex: number,
  userId: string
): { rotationOrder: string[]; nextRotationIndex: number } {
  const filtered = rotationOrder.filter((id) => id !== userId);
  if (filtered.length === 0) {
    return { rotationOrder: [], nextRotationIndex: 0 };
  }
  const safeIndex =
    Number.isFinite(nextRotationIndex) && nextRotationIndex >= 0
      ? nextRotationIndex % filtered.length
      : 0;
  return { rotationOrder: filtered, nextRotationIndex: safeIndex };
}

/**
 * Removes a departed user ID from a recurring bill's split configuration JSON.
 * `previewSharesForCycle` already falls back safely to active room members if shares no longer sum to 100%.
 */
export function stripUserFromBillSplitConfig(
  config: BillSplitConfig,
  userId: string
): BillSplitConfig {
  const next: BillSplitConfig = {};
  if (Array.isArray(config.participantIds)) {
    next.participantIds = config.participantIds.filter((id) => id !== userId);
  }
  if (Array.isArray(config.exactShares)) {
    next.exactShares = config.exactShares.filter((entry) => entry.userId !== userId);
  }
  if (Array.isArray(config.percentageShares)) {
    next.percentageShares = config.percentageShares.filter(
      (entry) => entry.userId !== userId
    );
  }
  return next;
}
