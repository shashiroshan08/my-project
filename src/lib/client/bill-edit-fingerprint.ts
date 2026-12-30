import type { BillCycleDTO } from "@/lib/dal/bills";
import { parseRupeesToPaise, parsePercentToBps } from "@/lib/expenses/calc";
interface BillEditFields {
  title: string; provider: string; category: string; defaultAmountRupees: string;
  dueDay: number; effectiveStartDate?: string; splitType: string; autoRemind: boolean;
  participantIds?: string[];
  exactSplits?: {userId: string; amountRupees: string}[];
  percentageSplits?: {userId: string; percentage: string}[];
}
const sortIds = (ids: string[]) => [...ids].sort();
const sortShares = (rows: {userId: string; value: number | null}[]) => rows.filter(r => (r.value ?? 0) > 0).sort((a,b)=>a.userId.localeCompare(b.userId));
export function billCycleFingerprint(c: BillCycleDTO) {
  if (c.status === "PAID") return null; // Paid snapshots are immutable.
  return JSON.stringify([c.title,c.provider,c.category,c.defaultAmountPaise,c.dueDay,c.effectiveStartDate,c.splitType,c.autoRemind,
    c.splitType === "EQUAL" ? sortIds(c.splitConfig.participantIds ?? []) : [],
    c.splitType === "EXACT" ? sortShares((c.splitConfig.exactShares ?? []).map(s=>({userId:s.userId,value:s.sharePaise}))) : [],
    c.splitType === "PERCENTAGE" ? sortShares((c.splitConfig.percentageShares ?? []).map(s=>({userId:s.userId,value:s.percentageBps}))) : []]);
}
export function billIntentFingerprint(p: BillEditFields) {
  if (!p.effectiveStartDate) return null;
  return JSON.stringify([p.title.trim(),p.provider.trim(),p.category,parseRupeesToPaise(p.defaultAmountRupees),p.dueDay,p.effectiveStartDate,p.splitType,p.autoRemind,
    p.splitType === "EQUAL" ? sortIds(p.participantIds ?? []) : [],
    p.splitType === "EXACT" ? sortShares((p.exactSplits ?? []).map(s=>({userId:s.userId,value:parseRupeesToPaise(s.amountRupees)}))) : [],
    p.splitType === "PERCENTAGE" ? sortShares((p.percentageSplits ?? []).map(s=>({userId:s.userId,value:parsePercentToBps(s.percentage)}))) : []]);
}
