import type {
  AssistantMessage,
  ChoreItem,
  ExpenseCategory,
  ExpenseRecord,
  MemberProfile,
  MonthlySpendPoint,
  RecurringBill,
  RoomSummary,
  SettlementSuggestion,
  SmartInsight,
} from "@/types/domain";

export const CATEGORY_META: Record<
  ExpenseCategory,
  { label: string; shortLabel: string; badgeClass: string; barClass: string }
> = {
  RENT: {
    label: "Rent",
    shortLabel: "Rent",
    badgeClass: "bg-navy-900/10 text-navy-900 border-navy-900/15",
    barClass: "bg-navy-900",
  },
  ELECTRICITY: {
    label: "Electricity",
    shortLabel: "Power",
    badgeClass: "bg-warning-50 text-warning-600 border-warning-100",
    barClass: "bg-amber-500",
  },
  WIFI: {
    label: "Wi-Fi & Fiber",
    shortLabel: "Wi-Fi",
    badgeClass: "bg-sky-soft-50 text-royal-700 border-sky-soft-200",
    barClass: "bg-royal-600",
  },
  MAID_COOK: {
    label: "Maid & Cook",
    shortLabel: "Help",
    badgeClass: "bg-indigo-50 text-indigo-700 border-indigo-200",
    barClass: "bg-indigo-600",
  },
  GROCERIES: {
    label: "Groceries",
    shortLabel: "Groceries",
    badgeClass: "bg-success-50 text-success-600 border-success-100",
    barClass: "bg-emerald-600",
  },
  WATER: {
    label: "Water",
    shortLabel: "Water",
    badgeClass: "bg-sky-50 text-sky-700 border-sky-200",
    barClass: "bg-sky-500",
  },
  GAS: {
    label: "Gas / LPG",
    shortLabel: "Gas",
    badgeClass: "bg-orange-50 text-orange-700 border-orange-200",
    barClass: "bg-orange-500",
  },
  MAINTENANCE: {
    label: "Maintenance",
    shortLabel: "Society",
    badgeClass: "bg-slate-100 text-slate-700 border-slate-200",
    barClass: "bg-slate-500",
  },
  OTHER: {
    label: "Other",
    shortLabel: "Other",
    badgeClass: "bg-slate-100 text-slate-600 border-slate-200",
    barClass: "bg-slate-400",
  },
};

export const SAMPLE_MEMBERS: MemberProfile[] = [
  {
    id: "m-arjun",
    name: "Arjun Mehta",
    firstName: "Arjun",
    email: "arjun.mehta@example.in",
    phone: "+91 98450 21490",
    upiId: "arjun.mehta@okaxis",
    role: "OWNER",
    avatarColor: "bg-royal-700 text-white",
    joinedLabel: "Jul 2025",
    occupation: "Product Analyst",
    isCurrentUser: true,
  },
  {
    id: "m-priya",
    name: "Priya Nair",
    firstName: "Priya",
    email: "priya.nair@example.in",
    phone: "+91 98861 30218",
    upiId: "priyanair@okicici",
    role: "ADMIN",
    avatarColor: "bg-navy-800 text-sky-soft-100",
    joinedLabel: "Jul 2025",
    occupation: "UX Designer",
  },
  {
    id: "m-kabir",
    name: "Kabir Verma",
    firstName: "Kabir",
    email: "kabir.verma@example.in",
    phone: "+91 99002 74165",
    upiId: "kabirv@ybl",
    role: "MEMBER",
    avatarColor: "bg-sky-soft-100 text-navy-900",
    joinedLabel: "Aug 2025",
    occupation: "Software Engineer",
  },
  {
    id: "m-sneha",
    name: "Sneha Iyer",
    firstName: "Sneha",
    email: "sneha.iyer@example.in",
    phone: "+91 97411 65083",
    upiId: "snehaiyer@okhdfcbank",
    role: "MEMBER",
    avatarColor: "bg-royal-500 text-white",
    joinedLabel: "Sep 2025",
    occupation: "Final-year MBA",
  },
];

export const SAMPLE_ROOMS: RoomSummary[] = [
  {
    id: "room-koramangala",
    name: "Koramangala 3BHK",
    type: "3BHK Apartment",
    city: "Bengaluru",
    neighborhood: "4th Block, Koramangala",
    rentCycleDay: 5,
    inviteCode: "RF-KRM-4829",
    memberCount: 4,
    monthlyBudgetPaise: 7800000, // ₹78,000
    rules: [
      "Log shared expenses within 48 hours of payment.",
      "Rent & society maintenance are cleared by the 5th of every month.",
      "Quiet hours after 11:00 PM on weekdays.",
      "Rotate water can refill and trash duty every Sunday night.",
    ],
  },
  {
    id: "room-new-flat",
    name: "New Flat (Empty State)",
    type: "2BHK Apartment",
    city: "Pune",
    neighborhood: "Viman Nagar",
    rentCycleDay: 1,
    inviteCode: "RF-PNQ-1024",
    memberCount: 1,
    monthlyBudgetPaise: 0,
    rules: [],
    isEmptySample: true,
  },
];

export const SAMPLE_EXPENSES: ExpenseRecord[] = [
  {
    id: "exp-1",
    roomId: "room-koramangala",
    title: "December Flat Rent",
    category: "RENT",
    amountPaise: 5200000, // ₹52,000
    paidById: "m-arjun",
    participantIds: ["m-arjun", "m-priya", "m-kabir", "m-sneha"],
    splitType: "EQUAL",
    dateLabel: "05 Dec 2026",
    note: "Transferred to landlord via NEFT",
  },
  {
    id: "exp-2",
    roomId: "room-koramangala",
    title: "Cook & Maid Monthly Salary",
    category: "MAID_COOK",
    amountPaise: 1000000, // ₹10,000
    paidById: "m-priya",
    participantIds: ["m-arjun", "m-priya", "m-kabir", "m-sneha"],
    splitType: "EQUAL",
    dateLabel: "07 Dec 2026",
    note: "Sunita didi (morning & evening)",
  },
  {
    id: "exp-3",
    roomId: "room-koramangala",
    title: "Blinkit Weekly Groceries",
    category: "GROCERIES",
    amountPaise: 248000, // ₹2,480
    paidById: "m-kabir",
    participantIds: ["m-arjun", "m-priya", "m-kabir", "m-sneha"],
    splitType: "EQUAL",
    dateLabel: "18 Dec 2026",
    note: "Milk, veggies, atta, coffee & snacks",
  },
  {
    id: "exp-4",
    roomId: "room-koramangala",
    title: "BESCOM Electricity Bill",
    category: "ELECTRICITY",
    amountPaise: 364000, // ₹3,640
    paidById: "m-arjun",
    participantIds: ["m-arjun", "m-priya", "m-kabir", "m-sneha"],
    splitType: "EQUAL",
    dateLabel: "21 Dec 2026",
    note: "Includes living room AC usage",
  },
  {
    id: "exp-5",
    roomId: "room-koramangala",
    title: "ACT Fibernet 300 Mbps",
    category: "WIFI",
    amountPaise: 117900, // ₹1,179
    paidById: "m-sneha",
    participantIds: ["m-arjun", "m-priya", "m-kabir", "m-sneha"],
    splitType: "EQUAL",
    dateLabel: "23 Dec 2026",
  },
  {
    id: "exp-6",
    roomId: "room-koramangala",
    title: "Bisleri 20L Water Cans (×4)",
    category: "WATER",
    amountPaise: 38000, // ₹380
    paidById: "m-kabir",
    participantIds: ["m-arjun", "m-priya", "m-kabir", "m-sneha"],
    splitType: "EQUAL",
    dateLabel: "26 Dec 2026",
  },
  {
    id: "exp-7",
    roomId: "room-koramangala",
    title: "HP Gas Cylinder Refill",
    category: "GAS",
    amountPaise: 91000, // ₹910
    paidById: "m-priya",
    participantIds: ["m-arjun", "m-priya", "m-kabir"],
    splitType: "EXACT",
    dateLabel: "27 Dec 2026",
    note: "Shared among kitchen users",
  },
];

export const SAMPLE_SETTLEMENTS: SettlementSuggestion[] = [
  {
    id: "set-1",
    fromMemberId: "m-sneha",
    toMemberId: "m-arjun",
    amountPaise: 1624075,
    status: "RECOMMENDED",
    method: "UPI",
  },
  {
    id: "set-2",
    fromMemberId: "m-kabir",
    toMemberId: "m-arjun",
    amountPaise: 1486308,
    status: "PENDING_CONFIRMATION",
    method: "UPI",
  },
  {
    id: "set-3",
    fromMemberId: "m-priya",
    toMemberId: "m-arjun",
    amountPaise: 681308,
    status: "RECOMMENDED",
    method: "UPI",
  },
];

export const SAMPLE_BILLS: RecurringBill[] = [
  {
    id: "bill-1",
    title: "Monthly Flat Rent",
    provider: "Landlord · NEFT / UPI",
    category: "RENT",
    amountPaise: 5200000,
    dueDateLabel: "05 Jan 2027",
    dueDay: 5,
    status: "UPCOMING",
    splitLabel: "Equal (4 members)",
    autoRemind: true,
  },
  {
    id: "bill-2",
    title: "Electricity Bill",
    provider: "BESCOM Postpaid",
    category: "ELECTRICITY",
    amountPaise: 364000,
    dueDateLabel: "29 Dec 2026",
    dueDay: 29,
    status: "DUE_SOON",
    splitLabel: "Equal (4 members)",
    autoRemind: true,
  },
  {
    id: "bill-3",
    title: "Society Maintenance",
    provider: "Greenview RWA",
    category: "MAINTENANCE",
    amountPaise: 320000,
    dueDateLabel: "02 Jan 2027",
    dueDay: 2,
    status: "DUE_SOON",
    splitLabel: "Equal (4 members)",
    autoRemind: true,
  },
  {
    id: "bill-4",
    title: "Broadband Wi-Fi",
    provider: "ACT Fibernet",
    category: "WIFI",
    amountPaise: 117900,
    dueDateLabel: "23 Dec 2026",
    dueDay: 23,
    status: "PAID",
    splitLabel: "Equal (4 members)",
    autoRemind: true,
  },
  {
    id: "bill-5",
    title: "Cook & Maid Salary",
    provider: "Direct UPI",
    category: "MAID_COOK",
    amountPaise: 1000000,
    dueDateLabel: "07 Dec 2026",
    dueDay: 7,
    status: "PAID",
    splitLabel: "Equal (4 members)",
    autoRemind: true,
  },
  {
    id: "bill-6",
    title: "Piped Gas / LPG Reserve",
    provider: "HP Gas",
    category: "GAS",
    amountPaise: 91000,
    dueDateLabel: "27 Dec 2026",
    dueDay: 27,
    status: "PAID",
    splitLabel: "Custom (3 members)",
    autoRemind: false,
  },
];

export const SAMPLE_CHORES: ChoreItem[] = [
  {
    id: "ch-1",
    title: "Kitchen Counter & Sink Wipe",
    area: "Kitchen",
    frequency: "Daily",
    assignedToId: "m-arjun",
    dueLabel: "Today, 9:00 PM",
    status: "PENDING",
    streakCount: 5,
  },
  {
    id: "ch-2",
    title: "Dry & Wet Trash Segregation",
    area: "Utility Balcony",
    frequency: "Alternate Days",
    assignedToId: "m-priya",
    dueLabel: "Today, 8:30 PM",
    status: "COMPLETED",
    streakCount: 8,
  },
  {
    id: "ch-3",
    title: "Order 20L Water Cans",
    area: "Dining",
    frequency: "Weekly",
    assignedToId: "m-kabir",
    dueLabel: "Tomorrow",
    status: "PENDING",
    streakCount: 4,
  },
  {
    id: "ch-4",
    title: "Living Room Vacuum & Dusting",
    area: "Living Room",
    frequency: "Weekly",
    assignedToId: "m-sneha",
    dueLabel: "Yesterday",
    status: "OVERDUE",
    streakCount: 2,
  },
  {
    id: "ch-5",
    title: "Fridge Cleanup & Expiry Check",
    area: "Kitchen",
    frequency: "Bi-weekly",
    assignedToId: "m-arjun",
    dueLabel: "Sunday, 6:00 PM",
    status: "PENDING",
    streakCount: 3,
  },
];

export const SAMPLE_ASSISTANT_MESSAGES: AssistantMessage[] = [
  {
    id: "msg-1",
    role: "user",
    content: "How is our December spending looking compared to our ₹78,000 budget?",
    timestamp: "10:12 AM",
  },
  {
    id: "msg-2",
    role: "assistant",
    content:
      "Your flat has logged ₹70,589 across 7 shared expenses so far this month — that's 90.5% of your ₹78,000 budget with 3 days remaining.\n\nElectricity (₹3,640) is 18% higher than last month's average, while groceries are right on track.",
    timestamp: "10:12 AM",
    suggestionCard: {
      title: "Draft Reminder · Electricity & Maintenance",
      detail: "Send a friendly summary to Kabir, Priya, and Sneha before the 29 Dec & 02 Jan due dates.",
      actionLabel: "Review Reminder Draft",
    },
  },
  {
    id: "msg-3",
    role: "user",
    content: "Who should pay whom to settle everything in the fewest UPI transfers?",
    timestamp: "10:14 AM",
  },
  {
    id: "msg-4",
    role: "assistant",
    content:
      "Because you paid both the rent (₹52,000) and electricity (₹3,640), all three flatmates can settle directly with you in just 3 UPI transfers — zero circular payments.",
    timestamp: "10:14 AM",
  },
];

export const SAMPLE_MONTHLY_SPEND: MonthlySpendPoint[] = [
  { month: "Jul", totalPaise: 6640000, utilitiesPaise: 710000 },
  { month: "Aug", totalPaise: 6980000, utilitiesPaise: 785000 },
  { month: "Sep", totalPaise: 6720000, utilitiesPaise: 740000 },
  { month: "Oct", totalPaise: 7410000, utilitiesPaise: 890000 },
  { month: "Nov", totalPaise: 6890000, utilitiesPaise: 765000 },
  { month: "Dec", totalPaise: 7058900, utilitiesPaise: 930900 },
];

export const SAMPLE_INSIGHTS: SmartInsight[] = [
  {
    id: "ins-1",
    title: "Fewest transfers ready",
    summary: "3 direct UPI transfers will clear all December balances across the 4-member flat.",
    tone: "positive",
    metric: "3 transfers",
  },
  {
    id: "ins-2",
    title: "Electricity running warm",
    summary: "Power usage is up 18% vs. last month's baseline. Check AC timer settings.",
    tone: "warning",
    metric: "+18% MoM",
  },
  {
    id: "ins-3",
    title: "Rent cycle approaching",
    summary: "January rent (₹52,000) is due in 8 days. Auto-reminders are enabled.",
    tone: "info",
    metric: "₹13,000 / each",
  },
];

export function getMemberById(memberId: string): MemberProfile {
  return SAMPLE_MEMBERS.find((member) => member.id === memberId) ?? SAMPLE_MEMBERS[0];
}

export function getCurrentUser(): MemberProfile {
  return SAMPLE_MEMBERS.find((member) => member.isCurrentUser) ?? SAMPLE_MEMBERS[0];
}

/**
 * Computes net balance in integer paise for each member from the sample ledger.
 * Positive => owed money; Negative => owes money.
 */
export function computeSampleBalances(expenses: ExpenseRecord[]): Record<string, number> {
  const balances: Record<string, number> = {};
  for (const member of SAMPLE_MEMBERS) {
    balances[member.id] = 0;
  }

  for (const expense of expenses) {
    balances[expense.paidById] = (balances[expense.paidById] ?? 0) + expense.amountPaise;
    const count = expense.participantIds.length;
    if (count === 0) continue;
    const base = Math.floor(expense.amountPaise / count);
    let remainder = expense.amountPaise - base * count;
    for (const participantId of expense.participantIds) {
      const share = base + (remainder > 0 ? 1 : 0);
      if (remainder > 0) remainder -= 1;
      balances[participantId] = (balances[participantId] ?? 0) - share;
    }
  }

  return balances;
}
