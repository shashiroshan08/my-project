const inrFormatter = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  maximumFractionDigits: 0,
});

const inrPreciseFormatter = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

/**
 * Formats integer paise into Indian Rupee display string (e.g., ₹12,500 or ₹12,500.50).
 */
export function formatINR(
  amountPaise: number,
  options?: { showDecimals?: boolean; showSign?: boolean }
): string {
  const showDecimals = options?.showDecimals ?? amountPaise % 100 !== 0;
  const absRupees = Math.abs(amountPaise) / 100;
  const formatted = showDecimals
    ? inrPreciseFormatter.format(absRupees)
    : inrFormatter.format(absRupees);

  if (amountPaise < 0) return `-${formatted}`;
  if (options?.showSign && amountPaise > 0) return `+${formatted}`;
  return formatted;
}

/**
 * Converts a rupee string/number input into integer paise safely.
 */
export function rupeesToPaise(rupees: number | string): number {
  const numeric = typeof rupees === "string" ? Number.parseFloat(rupees) : rupees;
  if (!Number.isFinite(numeric) || numeric < 0) return 0;
  return Math.round(numeric * 100);
}

/**
 * Deterministically splits integer paise equally across N participants.
 * Leftover 1-paise units are distributed starting at index 0 so sum(shares) === totalPaise.
 */
export function splitEquallyPaise(totalPaise: number, participantCount: number): number[] {
  if (participantCount <= 0 || !Number.isInteger(totalPaise) || totalPaise < 0) {
    return [];
  }
  const baseShare = Math.floor(totalPaise / participantCount);
  const remainder = totalPaise - baseShare * participantCount;
  return Array.from({ length: participantCount }, (_, index) =>
    index < remainder ? baseShare + 1 : baseShare
  );
}
