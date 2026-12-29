CREATE TYPE "public"."expense_category" AS ENUM('RENT', 'ELECTRICITY', 'WIFI', 'MAID_COOK', 'GROCERIES', 'WATER', 'GAS', 'MAINTENANCE', 'OTHER');--> statement-breakpoint
CREATE TYPE "public"."settlement_method" AS ENUM('UPI', 'BANK', 'CASH');--> statement-breakpoint
CREATE TYPE "public"."settlement_status" AS ENUM('PENDING_CONFIRMATION', 'CONFIRMED', 'REJECTED');--> statement-breakpoint
CREATE TYPE "public"."split_type" AS ENUM('EQUAL', 'EXACT', 'PERCENTAGE');--> statement-breakpoint
CREATE TABLE "expense_splits" (
	"id" text PRIMARY KEY NOT NULL,
	"expense_id" text NOT NULL,
	"user_id" text NOT NULL,
	"share_paise" integer NOT NULL,
	"percentage_bps" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "expenses" (
	"id" text PRIMARY KEY NOT NULL,
	"room_id" text NOT NULL,
	"paid_by_user_id" text NOT NULL,
	"created_by_user_id" text,
	"title" text NOT NULL,
	"category" "expense_category" NOT NULL,
	"amount_paise" integer NOT NULL,
	"split_type" "split_type" NOT NULL,
	"incurred_at" timestamp with time zone NOT NULL,
	"note" text,
	"deleted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "settlements" (
	"id" text PRIMARY KEY NOT NULL,
	"room_id" text NOT NULL,
	"from_user_id" text NOT NULL,
	"to_user_id" text NOT NULL,
	"amount_paise" integer NOT NULL,
	"method" "settlement_method" DEFAULT 'UPI' NOT NULL,
	"status" "settlement_status" DEFAULT 'PENDING_CONFIRMATION' NOT NULL,
	"reference_note" text,
	"decision_note" text,
	"confirmed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "expense_splits" ADD CONSTRAINT "expense_splits_expense_id_expenses_id_fk" FOREIGN KEY ("expense_id") REFERENCES "public"."expenses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "expense_splits" ADD CONSTRAINT "expense_splits_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_room_id_rooms_id_fk" FOREIGN KEY ("room_id") REFERENCES "public"."rooms"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_paid_by_user_id_user_id_fk" FOREIGN KEY ("paid_by_user_id") REFERENCES "public"."user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_created_by_user_id_user_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "settlements" ADD CONSTRAINT "settlements_room_id_rooms_id_fk" FOREIGN KEY ("room_id") REFERENCES "public"."rooms"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "settlements" ADD CONSTRAINT "settlements_from_user_id_user_id_fk" FOREIGN KEY ("from_user_id") REFERENCES "public"."user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "settlements" ADD CONSTRAINT "settlements_to_user_id_user_id_fk" FOREIGN KEY ("to_user_id") REFERENCES "public"."user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "expense_splits_expense_user_idx" ON "expense_splits" USING btree ("expense_id","user_id");--> statement-breakpoint
CREATE INDEX "expense_splits_user_id_idx" ON "expense_splits" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "expenses_room_incurred_idx" ON "expenses" USING btree ("room_id","incurred_at");--> statement-breakpoint
CREATE INDEX "expenses_room_category_deleted_idx" ON "expenses" USING btree ("room_id","category","deleted_at");--> statement-breakpoint
CREATE INDEX "settlements_room_status_idx" ON "settlements" USING btree ("room_id","status");--> statement-breakpoint
CREATE INDEX "settlements_room_created_idx" ON "settlements" USING btree ("room_id","created_at");