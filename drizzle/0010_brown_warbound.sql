ALTER TABLE "bill_cycles" ADD COLUMN "title_snapshot" text;--> statement-breakpoint
ALTER TABLE "bill_cycles" ADD COLUMN "provider_snapshot" text;--> statement-breakpoint
ALTER TABLE "bill_cycles" ADD COLUMN "category_snapshot" "expense_category";--> statement-breakpoint
ALTER TABLE "bill_cycles" ADD COLUMN "due_day_snapshot" integer;--> statement-breakpoint
ALTER TABLE "bill_cycles" ADD COLUMN "split_type_snapshot" "split_type";--> statement-breakpoint
ALTER TABLE "bill_cycles" ADD COLUMN "split_config_snapshot" jsonb;--> statement-breakpoint
ALTER TABLE "recurring_bills" ADD COLUMN "effective_start_date" text;--> statement-breakpoint
ALTER TABLE "rooms" ADD COLUMN "billing_start_date" text;--> statement-breakpoint
UPDATE "rooms"
SET "billing_start_date" = to_char("created_at" AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD')
WHERE "billing_start_date" IS NULL;--> statement-breakpoint
UPDATE "recurring_bills" rb
SET "effective_start_date" = COALESCE(
  (
    SELECT LEAST(
      to_char(rb."created_at" AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD'),
      MIN(bc."billing_month") || '-01'
    )
    FROM "bill_cycles" bc
    WHERE bc."recurring_bill_id" = rb."id" AND bc."paid_at" IS NOT NULL
  ),
  to_char(rb."created_at" AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD')
)
WHERE rb."effective_start_date" IS NULL;--> statement-breakpoint
UPDATE "bill_cycles" bc
SET
  "title_snapshot" = rb."title",
  "provider_snapshot" = rb."provider",
  "category_snapshot" = rb."category",
  "due_day_snapshot" = rb."due_day",
  "split_type_snapshot" = rb."split_type",
  "split_config_snapshot" = rb."split_config_json"
FROM "recurring_bills" rb
WHERE bc."recurring_bill_id" = rb."id"
  AND bc."title_snapshot" IS NULL;