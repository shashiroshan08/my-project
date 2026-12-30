import {
  bigint,
  boolean,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";

export const notificationTypeEnum = pgEnum("notification_type", [
  "EXPENSE",
  "BILL",
  "CHORE",
  "SETTLEMENT",
  "ROOM",
  "SYSTEM",
]);

export const roomTypeEnum = pgEnum("room_type", [
  "3BHK Apartment",
  "2BHK Apartment",
  "1BHK Apartment",
  "PG Shared Room",
  "Coliving Suite",
  "Hostel Room",
]);

export const roomRoleEnum = pgEnum("room_role", ["OWNER", "ADMIN", "MEMBER"]);

export const expenseCategoryEnum = pgEnum("expense_category", [
  "RENT",
  "ELECTRICITY",
  "WIFI",
  "MAID_COOK",
  "GROCERIES",
  "WATER",
  "GAS",
  "MAINTENANCE",
  "OTHER",
]);

export const splitTypeEnum = pgEnum("split_type", ["EQUAL", "EXACT", "PERCENTAGE"]);

export const settlementMethodEnum = pgEnum("settlement_method", ["UPI", "BANK", "CASH"]);

export const settlementStatusEnum = pgEnum("settlement_status", [
  "PENDING_CONFIRMATION",
  "CONFIRMED",
  "REJECTED",
]);

export const billCycleStatusEnum = pgEnum("bill_cycle_status", [
  "UPCOMING",
  "DUE_SOON",
  "DUE_TODAY",
  "OVERDUE",
  "PAID",
]);

export const choreFrequencyEnum = pgEnum("chore_frequency", [
  "DAILY",
  "ALTERNATE_DAYS",
  "WEEKLY",
  "BIWEEKLY",
  "MONTHLY",
]);

export const choreRotationModeEnum = pgEnum("chore_rotation_mode", [
  "ROUND_ROBIN",
  "FAIR_BALANCE",
]);

export const choreOccurrenceStatusEnum = pgEnum("chore_occurrence_status", [
  "PENDING",
  "COMPLETED",
  "SKIPPED",
]);

export const assistantMessageRoleEnum = pgEnum("assistant_message_role", [
  "user",
  "assistant",
]);

export const assistantMessageSourceEnum = pgEnum("assistant_message_source", [
  "deterministic-fallback",
  "remote",
]);

/**
 * Core authentication tables managed by Better Auth.
 * Using explicit singular/standard naming matching Better Auth Drizzle adapter defaults.
 */
export const user = pgTable(
  "user",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    email: text("email").notNull(),
    emailVerified: boolean("email_verified").notNull().default(false),
    image: text("image"),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("user_email_idx").on(table.email),
    index("user_deleted_at_idx").on(table.deletedAt),
  ]
);

export const session = pgTable(
  "session",
  {
    id: text("id").primaryKey(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    token: text("token").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
  },
  (table) => [
    uniqueIndex("session_token_idx").on(table.token),
    index("session_user_id_idx").on(table.userId),
  ]
);

export const account = pgTable(
  "account",
  {
    id: text("id").primaryKey(),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: timestamp("access_token_expires_at", { withTimezone: true }),
    refreshTokenExpiresAt: timestamp("refresh_token_expires_at", { withTimezone: true }),
    scope: text("scope"),
    password: text("password"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("account_user_id_idx").on(table.userId)]
);

export const verification = pgTable(
  "verification",
  {
    id: text("id").primaryKey(),
    identifier: text("identifier").notNull(),
    value: text("value").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("verification_identifier_idx").on(table.identifier)]
);

/**
 * Shared flats / rooms / PGs managed inside RoomieFlow.
 * Money is stored as integer paise (`monthlyBudgetPaise`).
 */
export const rooms = pgTable(
  "rooms",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    type: roomTypeEnum("type").notNull(),
    city: text("city").notNull(),
    neighborhood: text("neighborhood").notNull().default(""),
    rentCycleDay: integer("rent_cycle_day").notNull().default(5),
    billingStartDate: text("billing_start_date"), // YYYY-MM-DD (IST); defaults to creation date
    monthlyBudgetPaise: integer("monthly_budget_paise").notNull().default(0),
    rulesJson: jsonb("rules_json").$type<string[]>().notNull().default([]),
    createdByUserId: text("created_by_user_id").references(() => user.id, {
      onDelete: "set null",
    }),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("rooms_archived_at_idx").on(table.archivedAt)]
);

/**
 * Membership & role assignments scoped per room.
 */
export const roomMembers = pgTable(
  "room_members",
  {
    id: text("id").primaryKey(),
    roomId: text("room_id")
      .notNull()
      .references(() => rooms.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    role: roomRoleEnum("role").notNull().default("MEMBER"),
    joinedAt: timestamp("joined_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("room_members_room_user_idx").on(table.roomId, table.userId),
    index("room_members_user_id_idx").on(table.userId),
  ]
);

/**
 * Expiring, revocable invite tokens.
 * Only SHA-256 `codeHash` is persisted; plaintext code is shown once upon creation.
 */
export const roomInvites = pgTable(
  "room_invites",
  {
    id: text("id").primaryKey(),
    roomId: text("room_id")
      .notNull()
      .references(() => rooms.id, { onDelete: "cascade" }),
    codeHash: text("code_hash").notNull(),
    codeHint: text("code_hint").notNull(),
    createdByUserId: text("created_by_user_id").references(() => user.id, {
      onDelete: "set null",
    }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    maxUses: integer("max_uses").notNull().default(10),
    useCount: integer("use_count").notNull().default(0),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("room_invites_code_hash_idx").on(table.codeHash),
    index("room_invites_room_id_idx").on(table.roomId),
  ]
);

/**
 * Immutable room-level audit trail for membership, invite, and rule changes.
 */
export const activityLogs = pgTable(
  "activity_logs",
  {
    id: text("id").primaryKey(),
    roomId: text("room_id")
      .notNull()
      .references(() => rooms.id, { onDelete: "cascade" }),
    actorUserId: text("actor_user_id").references(() => user.id, {
      onDelete: "set null",
    }),
    entityType: text("entity_type").notNull(),
    entityId: text("entity_id").notNull(),
    action: text("action").notNull(),
    summary: text("summary").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("activity_logs_room_created_idx").on(table.roomId, table.createdAt)]
);

/**
 * RoomieFlow user profile & India-first settlement preferences.
 * Kept separate from auth identity fields for clean DPDP minimization and DTO scoping.
 */
export const userProfile = pgTable("user_profile", {
  userId: text("user_id")
    .primaryKey()
    .references(() => user.id, { onDelete: "cascade" }),
  phone: text("phone"),
  occupation: text("occupation"),
  city: text("city"),
  upiId: text("upi_id"),
  activeRoomId: text("active_room_id").references(() => rooms.id, {
    onDelete: "set null",
  }),
  rentReminders: boolean("rent_reminders").notNull().default(true),
  expenseAlerts: boolean("expense_alerts").notNull().default(true),
  choreDigest: boolean("chore_digest").notNull().default(true),
  weeklySummary: boolean("weekly_summary").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Persistent in-app notifications scoped strictly per user.
 * `readAt IS NULL` means unread; setting `readAt` marks read atomically.
 */
export const notifications = pgTable(
  "notifications",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    type: notificationTypeEnum("type").notNull(),
    title: text("title").notNull(),
    body: text("body").notNull(),
    readAt: timestamp("read_at", { withTimezone: true }),
    dedupeKey: text("dedupe_key"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("notifications_user_created_idx").on(table.userId, table.createdAt),
    index("notifications_user_read_idx").on(table.userId, table.readAt),
    uniqueIndex("notifications_user_dedupe_idx").on(table.userId, table.dedupeKey),
  ]
);

/**
 * Shared expenses recorded inside a room.
 * Money is stored strictly as integer paise (`amountPaise`).
 * Soft-deleted via `deletedAt` to preserve immutable financial history.
 */
export const expenses = pgTable(
  "expenses",
  {
    id: text("id").primaryKey(),
    roomId: text("room_id")
      .notNull()
      .references(() => rooms.id, { onDelete: "cascade" }),
    paidByUserId: text("paid_by_user_id")
      .notNull()
      .references(() => user.id, { onDelete: "restrict" }),
    createdByUserId: text("created_by_user_id").references(() => user.id, {
      onDelete: "set null",
    }),
    title: text("title").notNull(),
    category: expenseCategoryEnum("category").notNull(),
    amountPaise: integer("amount_paise").notNull(),
    splitType: splitTypeEnum("split_type").notNull(),
    incurredAt: timestamp("incurred_at", { withTimezone: true }).notNull(),
    note: text("note"),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("expenses_room_incurred_idx").on(table.roomId, table.incurredAt),
    index("expenses_room_category_deleted_idx").on(
      table.roomId,
      table.category,
      table.deletedAt
    ),
  ]
);

/**
 * Exact integer-paise share owed per participant for an expense.
 * Invariant enforced transactionally: SUM(share_paise) === expenses.amount_paise.
 */
export const expenseSplits = pgTable(
  "expense_splits",
  {
    id: text("id").primaryKey(),
    expenseId: text("expense_id")
      .notNull()
      .references(() => expenses.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    sharePaise: integer("share_paise").notNull(),
    percentageBps: integer("percentage_bps"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("expense_splits_expense_user_idx").on(table.expenseId, table.userId),
    index("expense_splits_user_id_idx").on(table.userId),
  ]
);

/**
 * Two-step peer-to-peer settlements:
 *   1. Payer creates as `PENDING_CONFIRMATION` (does NOT affect balances).
 *   2. Payee (`toUserId`) atomically confirms (`CONFIRMED`) or rejects (`REJECTED`).
 *   Only `CONFIRMED` rows affect room net balances.
 */
export const settlements = pgTable(
  "settlements",
  {
    id: text("id").primaryKey(),
    roomId: text("room_id")
      .notNull()
      .references(() => rooms.id, { onDelete: "cascade" }),
    fromUserId: text("from_user_id")
      .notNull()
      .references(() => user.id, { onDelete: "restrict" }),
    toUserId: text("to_user_id")
      .notNull()
      .references(() => user.id, { onDelete: "restrict" }),
    amountPaise: integer("amount_paise").notNull(),
    method: settlementMethodEnum("method").notNull().default("UPI"),
    status: settlementStatusEnum("status").notNull().default("PENDING_CONFIRMATION"),
    referenceNote: text("reference_note"),
    decisionNote: text("decision_note"),
    confirmedAt: timestamp("confirmed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("settlements_room_status_idx").on(table.roomId, table.status),
    index("settlements_room_created_idx").on(table.roomId, table.createdAt),
  ]
);

/**
 * Recurring monthly rent & utility bill templates.
 * Split config reuses RoomieFlow's integer-paise / bps rules and `expense_category` enum.
 */
export interface BillSplitConfig {
  participantIds?: string[];
  exactShares?: { userId: string; sharePaise: number }[];
  percentageShares?: { userId: string; percentageBps: number }[];
}

export const recurringBills = pgTable(
  "recurring_bills",
  {
    id: text("id").primaryKey(),
    roomId: text("room_id")
      .notNull()
      .references(() => rooms.id, { onDelete: "cascade" }),
    createdByUserId: text("created_by_user_id").references(() => user.id, {
      onDelete: "set null",
    }),
    title: text("title").notNull(),
    provider: text("provider").notNull().default(""),
    category: expenseCategoryEnum("category").notNull(),
    defaultAmountPaise: integer("default_amount_paise").notNull(),
    dueDay: integer("due_day").notNull().default(5),
    effectiveStartDate: text("effective_start_date"), // YYYY-MM-DD (IST); cycles never auto-generate earlier
    splitType: splitTypeEnum("split_type").notNull().default("EQUAL"),
    splitConfigJson: jsonb("split_config_json")
      .$type<BillSplitConfig>()
      .notNull()
      .default({}),
    autoRemind: boolean("auto_remind").notNull().default(true),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("recurring_bills_room_active_idx").on(table.roomId, table.isActive)]
);

/**
 * Concrete monthly bill cycle instances (one row per template per `YYYY-MM`).
 * Paying a cycle atomically creates a linked `expenses` + `expense_splits` record.
 */
export const billCycles = pgTable(
  "bill_cycles",
  {
    id: text("id").primaryKey(),
    recurringBillId: text("recurring_bill_id")
      .notNull()
      .references(() => recurringBills.id, { onDelete: "cascade" }),
    roomId: text("room_id")
      .notNull()
      .references(() => rooms.id, { onDelete: "cascade" }),
    billingMonth: text("billing_month").notNull(), // YYYY-MM
    dueDate: timestamp("due_date", { withTimezone: true }).notNull(),
    amountPaise: integer("amount_paise").notNull(),
    status: billCycleStatusEnum("status").notNull().default("UPCOMING"),
    paidByUserId: text("paid_by_user_id").references(() => user.id, {
      onDelete: "set null",
    }),
    paidAt: timestamp("paid_at", { withTimezone: true }),
    linkedExpenseId: text("linked_expense_id").references(() => expenses.id, {
      onDelete: "set null",
    }),
    // Immutable historical snapshots (populated on insert, frozen when paid)
    titleSnapshot: text("title_snapshot"),
    providerSnapshot: text("provider_snapshot"),
    categorySnapshot: expenseCategoryEnum("category_snapshot"),
    dueDaySnapshot: integer("due_day_snapshot"),
    splitTypeSnapshot: splitTypeEnum("split_type_snapshot"),
    splitConfigSnapshot: jsonb("split_config_snapshot").$type<BillSplitConfig>(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("bill_cycles_template_month_idx").on(
      table.recurringBillId,
      table.billingMonth
    ),
    index("bill_cycles_room_month_idx").on(table.roomId, table.billingMonth),
    index("bill_cycles_room_paid_idx").on(table.roomId, table.paidAt),
  ]
);

/**
 * Household chore templates with sequential Round-Robin (default) or Fair Balance rotation.
 */
export const chores = pgTable(
  "chores",
  {
    id: text("id").primaryKey(),
    roomId: text("room_id")
      .notNull()
      .references(() => rooms.id, { onDelete: "cascade" }),
    createdByUserId: text("created_by_user_id").references(() => user.id, {
      onDelete: "set null",
    }),
    title: text("title").notNull(),
    area: text("area").notNull().default("Common Area"),
    frequency: choreFrequencyEnum("frequency").notNull().default("WEEKLY"),
    rotationEnabled: boolean("rotation_enabled").notNull().default(true),
    rotationMode: choreRotationModeEnum("rotation_mode")
      .notNull()
      .default("ROUND_ROBIN"),
    rotationOrderJson: jsonb("rotation_order_json")
      .$type<string[]>()
      .notNull()
      .default([]),
    nextRotationIndex: integer("next_rotation_index").notNull().default(0),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("chores_room_active_idx").on(table.roomId, table.isActive)]
);

/**
 * Individual assigned chore occurrences & completion history.
 */
export const choreOccurrences = pgTable(
  "chore_occurrences",
  {
    id: text("id").primaryKey(),
    choreId: text("chore_id")
      .notNull()
      .references(() => chores.id, { onDelete: "cascade" }),
    roomId: text("room_id")
      .notNull()
      .references(() => rooms.id, { onDelete: "cascade" }),
    assignedToUserId: text("assigned_to_user_id").references(() => user.id, {
      onDelete: "set null",
    }),
    dueDate: timestamp("due_date", { withTimezone: true }).notNull(),
    status: choreOccurrenceStatusEnum("status").notNull().default("PENDING"),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    completedByUserId: text("completed_by_user_id").references(() => user.id, {
      onDelete: "set null",
    }),
    note: text("note"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("chore_occurrences_room_due_idx").on(table.roomId, table.dueDate),
    index("chore_occurrences_assignee_status_idx").on(
      table.assignedToUserId,
      table.status
    ),
  ]
);

/**
 * Persisted Smart Assistant conversations scoped strictly per user AND room.
 */
export const assistantThreads = pgTable(
  "assistant_threads",
  {
    id: text("id").primaryKey(),
    roomId: text("room_id")
      .notNull()
      .references(() => rooms.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    title: text("title").notNull().default("New conversation"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("assistant_threads_user_room_updated_idx").on(
      table.userId,
      table.roomId,
      table.updatedAt
    ),
  ]
);

export const assistantMessages = pgTable(
  "assistant_messages",
  {
    id: text("id").primaryKey(),
    threadId: text("thread_id")
      .notNull()
      .references(() => assistantThreads.id, { onDelete: "cascade" }),
    role: assistantMessageRoleEnum("role").notNull(),
    content: text("content").notNull(),
    source: assistantMessageSourceEnum("source")
      .notNull()
      .default("deterministic-fallback"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("assistant_messages_thread_created_idx").on(table.threadId, table.createdAt),
  ]
);

/**
 * Distributed PostgreSQL rate-limiting buckets (shared across instances).
 * Keys are SHA-256 hashed with a namespace prefix so raw IPs/emails are never stored.
 */
export const rateLimit = pgTable(
  "rate_limit",
  {
    id: text("id").primaryKey(),
    key: text("key").notNull(),
    count: integer("count").notNull().default(0),
    lastRequest: bigint("last_request", { mode: "number" }).notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("rate_limit_key_idx").on(table.key),
    index("rate_limit_expires_at_idx").on(table.expiresAt),
  ]
);

export const authSchema = {
  user,
  session,
  account,
  verification,
  rateLimit,
  rooms,
  roomMembers,
  roomInvites,
  activityLogs,
  expenses,
  expenseSplits,
  settlements,
  recurringBills,
  billCycles,
  chores,
  choreOccurrences,
  assistantThreads,
  assistantMessages,
  userProfile,
  notifications,
};

export type UserRow = typeof user.$inferSelect;
export type UserProfileRow = typeof userProfile.$inferSelect;
export type NotificationRow = typeof notifications.$inferSelect;
export type RoomRow = typeof rooms.$inferSelect;
export type RoomMemberRow = typeof roomMembers.$inferSelect;
export type RoomInviteRow = typeof roomInvites.$inferSelect;
export type ActivityLogRow = typeof activityLogs.$inferSelect;
export type ExpenseRow = typeof expenses.$inferSelect;
export type ExpenseSplitRow = typeof expenseSplits.$inferSelect;
export type SettlementRow = typeof settlements.$inferSelect;
export type RecurringBillRow = typeof recurringBills.$inferSelect;
export type BillCycleRow = typeof billCycles.$inferSelect;
export type ChoreRow = typeof chores.$inferSelect;
export type ChoreOccurrenceRow = typeof choreOccurrences.$inferSelect;
export type AssistantThreadRow = typeof assistantThreads.$inferSelect;
export type AssistantMessageRow = typeof assistantMessages.$inferSelect;
export type RateLimitRow = typeof rateLimit.$inferSelect;

// Optional household tools: independent records, never part of expense/settlement balances.
export const depositAccounts = pgTable("deposit_accounts", {
  id: text("id").primaryKey(),
  roomId: text("room_id").notNull().references(() => rooms.id, {onDelete:"cascade"}),
  memberUserId: text("member_user_id").references(() => user.id, {onDelete:"set null"}),
  createdAt: timestamp("created_at",{withTimezone:true}).notNull().defaultNow(),
}, t=>[uniqueIndex("deposit_room_member_idx").on(t.roomId,t.memberUserId)]);
export const depositEntries = pgTable("deposit_entries", {
  id: text("id").primaryKey(),
  accountId: text("account_id").notNull().references(()=>depositAccounts.id,{onDelete:"cascade"}),
  kind: text("kind").notNull().$type<"DEPOSIT"|"DEDUCTION"|"REFUND">(),
  amountPaise: integer("amount_paise").notNull(),
  note: text("note").notNull(),
  actorUserId: text("actor_user_id").references(()=>user.id,{onDelete:"set null"}),
  createdAt: timestamp("created_at",{withTimezone:true}).notNull().defaultNow(),
},t=>[index("deposit_entries_account_idx").on(t.accountId,t.createdAt)]);
export const groceryItems = pgTable("grocery_items", {
  id: text("id").primaryKey(),
  roomId: text("room_id").notNull().references(()=>rooms.id,{onDelete:"cascade"}),
  title: text("title").notNull(),
  quantity: text("quantity").notNull().default(""),
  status: text("status").notNull().$type<"OPEN"|"PURCHASED"|"CONVERTED"|"REMOVED">().default("OPEN"),
  convertedExpenseId: text("converted_expense_id").references(()=>expenses.id,{onDelete:"set null"}),
  createdByUserId: text("created_by_user_id").references(()=>user.id,{onDelete:"set null"}),
  createdAt: timestamp("created_at",{withTimezone:true}).notNull().defaultNow(),
  updatedAt: timestamp("updated_at",{withTimezone:true}).notNull().defaultNow(),
},t=>[index("grocery_room_status_idx").on(t.roomId,t.status,t.createdAt)]);
export const meterReadings = pgTable("meter_readings", {
  id: text("id").primaryKey(),
  roomId: text("room_id").notNull().references(()=>rooms.id,{onDelete:"cascade"}),
  readingDate: text("reading_date").notNull(),
  previousMilli: integer("previous_milli").notNull(),
  currentMilli: integer("current_milli").notNull(),
  tariffPaise: integer("tariff_paise").notNull(),
  fixedPaise: integer("fixed_paise").notNull(),
  totalPaise: integer("total_paise").notNull(),
  actorUserId: text("actor_user_id").references(()=>user.id,{onDelete:"set null"}),
  createdAt: timestamp("created_at",{withTimezone:true}).notNull().defaultNow(),
},t=>[index("meter_room_date_idx").on(t.roomId,t.readingDate,t.createdAt)]);

// Private proof photos and a separate audit trail for expense concerns.
export const expenseReceipts = pgTable("expense_receipts",{
  expenseId:text("expense_id").primaryKey().references(()=>expenses.id,{onDelete:"cascade"}),
  uploaderUserId:text("uploader_user_id").references(()=>user.id,{onDelete:"set null"}),
  jpegBase64:text("jpeg_base64").notNull(),
  byteLength:integer("byte_length").notNull(),
  createdAt:timestamp("created_at",{withTimezone:true}).notNull().defaultNow(),
  updatedAt:timestamp("updated_at",{withTimezone:true}).notNull().defaultNow(),
});
export const expenseDisputes = pgTable("expense_disputes",{
  id:text("id").primaryKey(),
  expenseId:text("expense_id").notNull().references(()=>expenses.id,{onDelete:"cascade"}),
  reporterUserId:text("reporter_user_id").references(()=>user.id,{onDelete:"set null"}),
  reason:text("reason").notNull(),
  status:text("status").notNull().$type<"OPEN"|"RESOLVED">().default("OPEN"),
  resolvedByUserId:text("resolved_by_user_id").references(()=>user.id,{onDelete:"set null"}),
  resolution:text("resolution"),
  createdAt:timestamp("created_at",{withTimezone:true}).notNull().defaultNow(),
  resolvedAt:timestamp("resolved_at",{withTimezone:true}),
}, t=>[index("expense_disputes_expense_idx").on(t.expenseId,t.createdAt)]);
