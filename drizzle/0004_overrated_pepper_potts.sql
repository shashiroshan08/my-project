CREATE TYPE "public"."bill_cycle_status" AS ENUM('UPCOMING', 'DUE_SOON', 'OVERDUE', 'PAID');--> statement-breakpoint
CREATE TYPE "public"."chore_frequency" AS ENUM('DAILY', 'ALTERNATE_DAYS', 'WEEKLY', 'BIWEEKLY', 'MONTHLY');--> statement-breakpoint
CREATE TYPE "public"."chore_occurrence_status" AS ENUM('PENDING', 'COMPLETED', 'SKIPPED');--> statement-breakpoint
CREATE TYPE "public"."chore_rotation_mode" AS ENUM('ROUND_ROBIN', 'FAIR_BALANCE');--> statement-breakpoint
CREATE TABLE "bill_cycles" (
	"id" text PRIMARY KEY NOT NULL,
	"recurring_bill_id" text NOT NULL,
	"room_id" text NOT NULL,
	"billing_month" text NOT NULL,
	"due_date" timestamp with time zone NOT NULL,
	"amount_paise" integer NOT NULL,
	"status" "bill_cycle_status" DEFAULT 'UPCOMING' NOT NULL,
	"paid_by_user_id" text,
	"paid_at" timestamp with time zone,
	"linked_expense_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "chore_occurrences" (
	"id" text PRIMARY KEY NOT NULL,
	"chore_id" text NOT NULL,
	"room_id" text NOT NULL,
	"assigned_to_user_id" text,
	"due_date" timestamp with time zone NOT NULL,
	"status" "chore_occurrence_status" DEFAULT 'PENDING' NOT NULL,
	"completed_at" timestamp with time zone,
	"completed_by_user_id" text,
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "chores" (
	"id" text PRIMARY KEY NOT NULL,
	"room_id" text NOT NULL,
	"created_by_user_id" text,
	"title" text NOT NULL,
	"area" text DEFAULT 'Common Area' NOT NULL,
	"frequency" "chore_frequency" DEFAULT 'WEEKLY' NOT NULL,
	"rotation_enabled" boolean DEFAULT true NOT NULL,
	"rotation_mode" "chore_rotation_mode" DEFAULT 'ROUND_ROBIN' NOT NULL,
	"rotation_order_json" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"next_rotation_index" integer DEFAULT 0 NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "recurring_bills" (
	"id" text PRIMARY KEY NOT NULL,
	"room_id" text NOT NULL,
	"created_by_user_id" text,
	"title" text NOT NULL,
	"provider" text DEFAULT '' NOT NULL,
	"category" "expense_category" NOT NULL,
	"default_amount_paise" integer NOT NULL,
	"due_day" integer DEFAULT 5 NOT NULL,
	"split_type" "split_type" DEFAULT 'EQUAL' NOT NULL,
	"split_config_json" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"auto_remind" boolean DEFAULT true NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "bill_cycles" ADD CONSTRAINT "bill_cycles_recurring_bill_id_recurring_bills_id_fk" FOREIGN KEY ("recurring_bill_id") REFERENCES "public"."recurring_bills"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bill_cycles" ADD CONSTRAINT "bill_cycles_room_id_rooms_id_fk" FOREIGN KEY ("room_id") REFERENCES "public"."rooms"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bill_cycles" ADD CONSTRAINT "bill_cycles_paid_by_user_id_user_id_fk" FOREIGN KEY ("paid_by_user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bill_cycles" ADD CONSTRAINT "bill_cycles_linked_expense_id_expenses_id_fk" FOREIGN KEY ("linked_expense_id") REFERENCES "public"."expenses"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chore_occurrences" ADD CONSTRAINT "chore_occurrences_chore_id_chores_id_fk" FOREIGN KEY ("chore_id") REFERENCES "public"."chores"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chore_occurrences" ADD CONSTRAINT "chore_occurrences_room_id_rooms_id_fk" FOREIGN KEY ("room_id") REFERENCES "public"."rooms"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chore_occurrences" ADD CONSTRAINT "chore_occurrences_assigned_to_user_id_user_id_fk" FOREIGN KEY ("assigned_to_user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chore_occurrences" ADD CONSTRAINT "chore_occurrences_completed_by_user_id_user_id_fk" FOREIGN KEY ("completed_by_user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chores" ADD CONSTRAINT "chores_room_id_rooms_id_fk" FOREIGN KEY ("room_id") REFERENCES "public"."rooms"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chores" ADD CONSTRAINT "chores_created_by_user_id_user_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recurring_bills" ADD CONSTRAINT "recurring_bills_room_id_rooms_id_fk" FOREIGN KEY ("room_id") REFERENCES "public"."rooms"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recurring_bills" ADD CONSTRAINT "recurring_bills_created_by_user_id_user_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "bill_cycles_template_month_idx" ON "bill_cycles" USING btree ("recurring_bill_id","billing_month");--> statement-breakpoint
CREATE INDEX "bill_cycles_room_month_idx" ON "bill_cycles" USING btree ("room_id","billing_month");--> statement-breakpoint
CREATE INDEX "chore_occurrences_room_due_idx" ON "chore_occurrences" USING btree ("room_id","due_date");--> statement-breakpoint
CREATE INDEX "chore_occurrences_assignee_status_idx" ON "chore_occurrences" USING btree ("assigned_to_user_id","status");--> statement-breakpoint
CREATE INDEX "chores_room_active_idx" ON "chores" USING btree ("room_id","is_active");--> statement-breakpoint
CREATE INDEX "recurring_bills_room_active_idx" ON "recurring_bills" USING btree ("room_id","is_active");