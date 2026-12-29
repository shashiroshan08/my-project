/**
 * Pure, deterministic chore scheduling and fair rotation engine.
 * Handles member additions/removals safely without losing history or crashing.
 */

export type ChoreFrequencyValue =
  | "DAILY"
  | "ALTERNATE_DAYS"
  | "WEEKLY"
  | "BIWEEKLY"
  | "MONTHLY";

export type ChoreRotationModeValue = "ROUND_ROBIN" | "FAIR_BALANCE";

/**
 * Computes the next YYYY-MM-DD due date for a recurring chore.
 */
export function computeNextChoreDueDate(
  currentDueYmd: string,
  frequency: ChoreFrequencyValue
): string {
  const [yStr, mStr, dStr] = currentDueYmd.split("-");
  const date = new Date(Date.UTC(Number(yStr), Number(mStr) - 1, Number(dStr)));

  switch (frequency) {
    case "DAILY":
      date.setUTCDate(date.getUTCDate() + 1);
      break;
    case "ALTERNATE_DAYS":
      date.setUTCDate(date.getUTCDate() + 2);
      break;
    case "WEEKLY":
      date.setUTCDate(date.getUTCDate() + 7);
      break;
    case "BIWEEKLY":
      date.setUTCDate(date.getUTCDate() + 14);
      break;
    case "MONTHLY": {
      const targetDay = Number(dStr);
      const nextMonthDate = new Date(Date.UTC(Number(yStr), Number(mStr), 1));
      const maxDay = new Date(
        Date.UTC(nextMonthDate.getUTCFullYear(), nextMonthDate.getUTCMonth() + 1, 0)
      ).getUTCDate();
      date.setUTCFullYear(
        nextMonthDate.getUTCFullYear(),
        nextMonthDate.getUTCMonth(),
        Math.min(targetDay, maxDay)
      );
      break;
    }
  }

  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, "0");
  const d = String(date.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/**
 * Picks the next active assignee safely, filtering out departed members.
 * - ROUND_ROBIN (default): cycles sequentially through `rotationOrder` filtered to active members.
 * - FAIR_BALANCE: picks the active candidate with the fewest completed occurrences (tie-break by rotation order).
 */
export function pickNextChoreAssignee(params: {
  mode: ChoreRotationModeValue;
  rotationEnabled: boolean;
  rotationOrder: string[];
  nextRotationIndex: number;
  currentAssigneeId: string | null;
  activeMemberIds: string[];
  completionCounts: Record<string, number>;
}): { nextAssigneeId: string | null; nextRotationIndex: number } {
  const activeSet = new Set(params.activeMemberIds);

  // Build deduplicated pool of currently active participants
  const pool = params.rotationOrder.filter((id) => activeSet.has(id));
  const candidates = pool.length > 0 ? pool : params.activeMemberIds;

  if (candidates.length === 0) {
    return { nextAssigneeId: null, nextRotationIndex: 0 };
  }

  if (!params.rotationEnabled) {
    const keep =
      params.currentAssigneeId && activeSet.has(params.currentAssigneeId)
        ? params.currentAssigneeId
        : candidates[0];
    return { nextAssigneeId: keep, nextRotationIndex: params.nextRotationIndex };
  }

  if (params.mode === "FAIR_BALANCE") {
    let chosen = candidates[0];
    let minCount = params.completionCounts[chosen] ?? 0;

    for (let i = 1; i < candidates.length; i++) {
      const id = candidates[i];
      const count = params.completionCounts[id] ?? 0;
      if (count < minCount) {
        chosen = id;
        minCount = count;
      }
    }

    const chosenIdx = candidates.indexOf(chosen);
    return {
      nextAssigneeId: chosen,
      nextRotationIndex: (chosenIdx + 1) % candidates.length,
    };
  }

  // ROUND_ROBIN (default)
  const safeIndex =
    ((params.nextRotationIndex % candidates.length) + candidates.length) %
    candidates.length;
  const chosen = candidates[safeIndex];
  return {
    nextAssigneeId: chosen,
    nextRotationIndex: (safeIndex + 1) % candidates.length,
  };
}

export const CHORE_FREQUENCY_LABELS: Record<ChoreFrequencyValue, string> = {
  DAILY: "Daily",
  ALTERNATE_DAYS: "Alternate Days",
  WEEKLY: "Weekly",
  BIWEEKLY: "Bi-weekly",
  MONTHLY: "Monthly",
};
