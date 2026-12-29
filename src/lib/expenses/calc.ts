/**
 * Pure, deterministic integer-paise expense splitting, balance calculation,
 * and minimum-transfer debt simplification engine.
 *
 * All money values are non-negative integers in paise (₹1 = 100 paise).
 * All percentages are non-negative integers in basis points (100% = 10,000 bps).
 */

export interface ComputedSplit {
  userId: string;
  sharePaise: number;
  percentageBps: number | null;
}

export interface ExactSplitEntry {
  userId: string;
  sharePaise: number;
}

export interface PercentageSplitEntry {
  userId: string;
  percentageBps: number;
}

export interface LedgerExpenseForBalance {
  paidByUserId: string;
  amountPaise: number;
  splits: { userId: string; sharePaise: number }[];
}

export interface ConfirmedSettlementForBalance {
  fromUserId: string;
  toUserId: string;
  amountPaise: number;
}

export interface TransferSuggestion {
  fromUserId: string;
  toUserId: string;
  amountPaise: number;
}

function assertPositiveInteger(value: number, label: string): void {
  if (!Number.isInteger(value) || value <= 0) {
    throw new Error(`${label} must be a positive integer.`);
  }
}

function assertUniqueUsers(userIds: string[]): void {
  const seen = new Set<string>();
  for (const id of userIds) {
    if (!id || seen.has(id)) {
      throw new Error("Duplicate or empty participant in split.");
    }
    seen.add(id);
  }
}

/**
 * Splits `totalPaise` equally across `participantIds` in deterministic sorted order.
 * Remainder 1-paise units are distributed starting at the first sorted user ID.
 */
export function computeEqualSplits(
  totalPaise: number,
  participantIds: string[]
): ComputedSplit[] {
  assertPositiveInteger(totalPaise, "Amount");
  if (participantIds.length === 0) {
    throw new Error("Select at least one participant.");
  }
  assertUniqueUsers(participantIds);

  const ordered = [...participantIds].sort((a, b) => a.localeCompare(b));
  const baseShare = Math.floor(totalPaise / ordered.length);
  const remainder = totalPaise - baseShare * ordered.length;

  return ordered.map((userId, idx) => ({
    userId,
    sharePaise: idx < remainder ? baseShare + 1 : baseShare,
    percentageBps: null,
  }));
}

/**
 * Validates exact integer-paise shares and ensures their sum matches `totalPaise`.
 */
export function computeExactSplits(
  totalPaise: number,
  entries: ExactSplitEntry[]
): ComputedSplit[] {
  assertPositiveInteger(totalPaise, "Amount");
  if (entries.length === 0) {
    throw new Error("Select at least one participant.");
  }
  assertUniqueUsers(entries.map((entry) => entry.userId));

  let sum = 0;
  for (const entry of entries) {
    if (!Number.isInteger(entry.sharePaise) || entry.sharePaise < 0) {
      throw new Error("Each custom share must be a non-negative amount.");
    }
    sum += entry.sharePaise;
  }

  if (sum !== totalPaise) {
    throw new Error("Custom split amounts must add up to the exact expense total.");
  }

  return entries
    .filter((entry) => entry.sharePaise > 0)
    .map((entry) => ({
      userId: entry.userId,
      sharePaise: entry.sharePaise,
      percentageBps: null,
    }));
}

/**
 * Splits `totalPaise` using integer basis points (`100.00% = 10,000 bps`).
 * Uses the largest-remainder method (tie-broken by userId) so `SUM(sharePaise) === totalPaise`.
 */
export function computePercentageSplits(
  totalPaise: number,
  entries: PercentageSplitEntry[]
): ComputedSplit[] {
  assertPositiveInteger(totalPaise, "Amount");
  if (entries.length === 0) {
    throw new Error("Select at least one participant.");
  }
  assertUniqueUsers(entries.map((entry) => entry.userId));

  let bpsSum = 0;
  for (const entry of entries) {
    if (!Number.isInteger(entry.percentageBps) || entry.percentageBps < 0) {
      throw new Error("Each percentage must be non-negative.");
    }
    bpsSum += entry.percentageBps;
  }

  if (bpsSum !== 10_000) {
    throw new Error("Split percentages must add up to exactly 100%.");
  }

  // Largest remainder using integer division only:
  // numerator = totalPaise * percentageBps; floor = numerator / 10000; rem = numerator % 10000
  const working = entries
    .filter((entry) => entry.percentageBps > 0)
    .map((entry) => {
      const numerator = totalPaise * entry.percentageBps;
      return {
        userId: entry.userId,
        percentageBps: entry.percentageBps,
        floorShare: Math.floor(numerator / 10_000),
        remainder: numerator % 10_000,
      };
    });

  const floorTotal = working.reduce((sum, item) => sum + item.floorShare, 0);
  const leftover = totalPaise - floorTotal;

  working.sort((a, b) => {
    if (b.remainder !== a.remainder) return b.remainder - a.remainder;
    return a.userId.localeCompare(b.userId);
  });

  const shares = working.map((item, idx) => ({
    userId: item.userId,
    sharePaise: item.floorShare + (idx < leftover ? 1 : 0),
    percentageBps: item.percentageBps,
  }));

  shares.sort((a, b) => a.userId.localeCompare(b.userId));
  return shares;
}

/**
 * Computes net balances in integer paise across all room expenses and CONFIRMED settlements.
 * Positive => owed money; Negative => owes money.
 * Always preserves SUM(balances) === 0 when every expense's splits sum to its amount.
 */
export function computeNetBalancesPaise(
  memberUserIds: string[],
  expenses: LedgerExpenseForBalance[],
  confirmedSettlements: ConfirmedSettlementForBalance[]
): Record<string, number> {
  const balances: Record<string, number> = {};
  for (const userId of memberUserIds) {
    balances[userId] = 0;
  }

  for (const expense of expenses) {
    balances[expense.paidByUserId] =
      (balances[expense.paidByUserId] ?? 0) + expense.amountPaise;
    for (const split of expense.splits) {
      balances[split.userId] = (balances[split.userId] ?? 0) - split.sharePaise;
    }
  }

  for (const settlement of confirmedSettlements) {
    balances[settlement.fromUserId] =
      (balances[settlement.fromUserId] ?? 0) + settlement.amountPaise;
    balances[settlement.toUserId] =
      (balances[settlement.toUserId] ?? 0) - settlement.amountPaise;
  }

  return balances;
}

/**
 * Greedy debt simplification producing minimal direct transfers to settle all balances to 0.
 */
export function simplifyDebtsPaise(
  balances: Record<string, number>
): TransferSuggestion[] {
  const debtors: { userId: string; amount: number }[] = [];
  const creditors: { userId: string; amount: number }[] = [];

  for (const [userId, balance] of Object.entries(balances)) {
    if (balance < 0) debtors.push({ userId, amount: -balance });
    else if (balance > 0) creditors.push({ userId, amount: balance });
  }

  debtors.sort((a, b) => b.amount - a.amount || a.userId.localeCompare(b.userId));
  creditors.sort((a, b) => b.amount - a.amount || a.userId.localeCompare(b.userId));

  const transfers: TransferSuggestion[] = [];
  let i = 0;
  let j = 0;

  while (i < debtors.length && j < creditors.length) {
    const debtor = debtors[i];
    const creditor = creditors[j];
    const amount = Math.min(debtor.amount, creditor.amount);

    if (amount > 0) {
      transfers.push({
        fromUserId: debtor.userId,
        toUserId: creditor.userId,
        amountPaise: amount,
      });
    }

    debtor.amount -= amount;
    creditor.amount -= amount;

    if (debtor.amount === 0) i++;
    if (creditor.amount === 0) j++;
  }

  return transfers;
}

/**
 * Converts a rupee decimal string/number strictly into integer paise using string parsing
 * to avoid IEEE 754 float errors (e.g., "19.99" -> 1999).
 */
export function parseRupeesToPaise(input: string | number): number | null {
  const raw = String(input).trim().replace(/,/g, "");
  if (!/^\d+(\.\d{1,2})?$/.test(raw)) return null;
  const [whole, frac = ""] = raw.split(".");
  const padded = (frac + "00").slice(0, 2);
  const paise = Number.parseInt(whole, 10) * 100 + Number.parseInt(padded, 10);
  if (!Number.isSafeInteger(paise)) return null;
  return paise;
}

/**
 * Converts a percentage string/number (e.g., "33.33") strictly into integer basis points (3333).
 */
export function parsePercentToBps(input: string | number): number | null {
  const raw = String(input).trim();
  if (!/^\d+(\.\d{1,2})?$/.test(raw)) return null;
  const [whole, frac = ""] = raw.split(".");
  const padded = (frac + "00").slice(0, 2);
  const bps = Number.parseInt(whole, 10) * 100 + Number.parseInt(padded, 10);
  if (!Number.isSafeInteger(bps) || bps < 0 || bps > 10_000) return null;
  return bps;
}
