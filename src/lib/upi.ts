const UPI_REGEX = /^[a-zA-Z0-9._-]{2,256}@[a-zA-Z]{2,64}$/;

/**
 * Builds a standards-compliant `upi://pay` deep link for peer-to-peer INR settlement.
 * Returns null if the recipient has no valid UPI ID.
 * Note: Deep links open the user's UPI app; RoomieFlow never verifies transfers automatically.
 */
export function buildUpiDeepLink(params: {
  payeeUpiId: string;
  payeeName: string;
  amountPaise: number;
  note?: string;
}): string | null {
  const cleanUpi = params.payeeUpiId.trim();
  if (!UPI_REGEX.test(cleanUpi)) return null;
  if (!Number.isInteger(params.amountPaise) || params.amountPaise <= 0) return null;

  const amountRupees = (params.amountPaise / 100).toFixed(2);
  const safeName = params.payeeName.trim().slice(0, 60) || "Roommate";
  const safeNote = (params.note ?? "RoomieFlow Settlement").trim().slice(0, 80);

  const query = new URLSearchParams({
    pa: cleanUpi,
    pn: safeName,
    am: amountRupees,
    cu: "INR",
    tn: safeNote,
  });

  return `upi://pay?${query.toString()}`;
}
