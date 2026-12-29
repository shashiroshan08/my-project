export type RoomRole = "OWNER" | "ADMIN" | "MEMBER";

export type ExpenseCategory =
  | "RENT"
  | "ELECTRICITY"
  | "WIFI"
  | "MAID_COOK"
  | "GROCERIES"
  | "WATER"
  | "GAS"
  | "MAINTENANCE"
  | "OTHER";

export type SplitType = "EQUAL" | "EXACT" | "PERCENTAGE" | "SHARES";

export type BillStatus = "PAID" | "DUE_SOON" | "UPCOMING" | "OVERDUE";

export type ChoreStatus = "PENDING" | "COMPLETED" | "OVERDUE";

export type NotificationType =
  | "EXPENSE"
  | "BILL"
  | "CHORE"
  | "SETTLEMENT"
  | "ROOM"
  | "SYSTEM";

export interface MemberProfile {
  id: string;
  name: string;
  firstName: string;
  email: string;
  phone: string;
  upiId: string;
  role: RoomRole;
  avatarColor: string;
  joinedLabel: string;
  occupation: string;
  isCurrentUser?: boolean;
}

export interface RoomSummary {
  id: string;
  name: string;
  type: "3BHK Apartment" | "2BHK Apartment" | "PG Shared Room" | "Coliving Suite";
  city: string;
  neighborhood: string;
  rentCycleDay: number;
  inviteCode: string;
  memberCount: number;
  monthlyBudgetPaise: number;
  rules: string[];
  isEmptySample?: boolean;
}

export interface ExpenseRecord {
  id: string;
  roomId: string;
  title: string;
  category: ExpenseCategory;
  amountPaise: number;
  paidById: string;
  participantIds: string[];
  splitType: SplitType;
  dateLabel: string;
  note?: string;
}

export interface SettlementSuggestion {
  id: string;
  fromMemberId: string;
  toMemberId: string;
  amountPaise: number;
  status: "RECOMMENDED" | "PENDING_CONFIRMATION" | "SETTLED";
  method: "UPI" | "BANK" | "CASH";
}

export interface RecurringBill {
  id: string;
  title: string;
  provider: string;
  category: ExpenseCategory;
  amountPaise: number;
  dueDateLabel: string;
  dueDay: number;
  status: BillStatus;
  splitLabel: string;
  autoRemind: boolean;
}

export interface ChoreItem {
  id: string;
  title: string;
  area: string;
  frequency: "Daily" | "Alternate Days" | "Weekly" | "Bi-weekly";
  assignedToId: string;
  dueLabel: string;
  status: ChoreStatus;
  streakCount: number;
}

export interface AssistantMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  timestamp: string;
  suggestionCard?: {
    title: string;
    detail: string;
    actionLabel: string;
  };
}

export interface AppNotification {
  id: string;
  type: NotificationType;
  title: string;
  body: string;
  timeAgo: string;
  read: boolean;
}

export interface MonthlySpendPoint {
  month: string;
  totalPaise: number;
  utilitiesPaise: number;
}

export interface SmartInsight {
  id: string;
  title: string;
  summary: string;
  tone: "positive" | "warning" | "info";
  metric?: string;
}
