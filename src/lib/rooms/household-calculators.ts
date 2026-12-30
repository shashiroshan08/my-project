/** Calendar-day arithmetic independent of device timezone and floating point currency. */
const DAY_MS = 86400000;
function dateDay(value: string): number {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Error("Choose a valid date.");
  const millis = Date.parse(value + "T00:00:00Z");
  if (!Number.isFinite(millis) || new Date(millis).toISOString().slice(0, 10) !== value) throw new Error("Choose a valid date.");
  return millis / DAY_MS;
}
export function monthBounds(month: string): { start: string; end: string } {
  if (!/^20\d{2}-(0[1-9]|1[0-2])$/.test(month)) throw new Error("Choose a valid month.");
  const start = month + "-01";
  const next = new Date(start + "T00:00:00Z");
  next.setUTCMonth(next.getUTCMonth() + 1);
  return { start, end: new Date(next.getTime() - DAY_MS).toISOString().slice(0, 10) };
}
function decimalInteger(raw: string, decimals: number, maximum: number, label: string): number {
  const pattern = new RegExp("^\\d+(?:\\.\\d{1," + decimals + "})?$");
  if (!pattern.test(raw.trim())) throw new Error(label + " must be a valid non-negative number.");
  const [whole, fraction = ""] = raw.trim().split(".");
  const n = Number(whole) * 10 ** decimals + Number(fraction.padEnd(decimals, "0"));
  if (!Number.isSafeInteger(n) || n > maximum) throw new Error(label + " is too large.");
  return n;
}
export function moneyPaise(raw: string): number { return decimalInteger(raw, 2, 100000000, "Amount"); }
export type Occupant = { id: string; name: string; start: string; end: string };
export type RentShare = { id: string; name: string; days: number; paise: number };
export function prorateRent(month: string, rent: string, occupants: Occupant[]) {
  const bounds = monthBounds(month);
  const first = dateDay(bounds.start), last = dateDay(bounds.end), days = last - first + 1;
  const totalPaise = moneyPaise(rent);
  if (!totalPaise || !occupants.length || occupants.length > 50) throw new Error("Enter rent and 1–50 occupants.");
  if (new Set(occupants.map(o => o.id)).size !== occupants.length) throw new Error("Each occupant needs a unique row.");
  const entries = occupants.map(o => {
    const start = dateDay(o.start), end = dateDay(o.end);
    if (!o.name.trim() || start > end) throw new Error("Every occupant needs a name and valid date range.");
    return { ...o, startDay: start, endDay: end, days: 0, paise: 0 };
  });
  let vacantPaise = 0, vacantDays = 0;
  // Allocate the exact monthly total to days, then each day to inhabitants.
  const baseDay = Math.floor(totalPaise / days), dayRemainder = totalPaise % days;
  for (let d = first; d <= last; d++) {
    const dayMoney = baseDay + (d - first < dayRemainder ? 1 : 0);
    const present = entries.filter(o => o.startDay <= d && o.endDay >= d);
    if (!present.length) { vacantPaise += dayMoney; vacantDays++; continue; }
    const base = Math.floor(dayMoney / present.length), remainder = dayMoney % present.length;
    // Rotate any indivisible paise each day rather than favoring one member.
    present.forEach((o, i) => {
      o.days++;
      o.paise += base + ((i + d - first) % present.length < remainder ? 1 : 0);
    });
  }
  const shares: RentShare[] = entries.map(({id, name, days, paise}) => ({id,name,days,paise}));
  return { totalPaise, shares, days, vacantPaise, vacantDays };
}
export function calculateMeter(previous: string, current: string, tariff: string, fixed: string) {
  const previousMilli = decimalInteger(previous, 3, 1000000000, "Previous reading");
  const currentMilli = decimalInteger(current, 3, 1000000000, "Current reading");
  const tariffPaise = decimalInteger(tariff, 2, 100000, "Rate per unit");
  const fixedPaise = moneyPaise(fixed.trim() || "0");
  if (currentMilli < previousMilli) throw new Error("Current reading cannot be below the previous reading. Check for meter replacement/reset.");
  const unitsMilli = currentMilli - previousMilli;
  const energyPaise = Math.round(unitsMilli * tariffPaise / 1000);
  const totalPaise = energyPaise + fixedPaise;
  if (totalPaise > 100000000) throw new Error("Estimated bill is too large.");
  return { previousMilli, currentMilli, tariffPaise, fixedPaise, unitsMilli, energyPaise, totalPaise };
}
