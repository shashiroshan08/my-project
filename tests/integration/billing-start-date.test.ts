import crypto from "node:crypto";
import path from "node:path";
import dotenv from "dotenv";
import postgres from "postgres";
import { afterAll, describe, expect, it } from "vitest";
import {
  buildDueDateString,
  dueDateStringToUtc,
  isMonthEligibleForAutoGeneration,
} from "@/lib/bills/dates";

const runDbTests = process.env.RUN_DB_TESTS === "1";

dotenv.config({ path: path.resolve(process.cwd(), ".env.local") });

describe.skipIf(!runDbTests)("Billing start date & snapshot integration tests", () => {
  const sql = postgres(process.env.DATABASE_URL ?? "", {
    ssl: "require",
    max: 10,
    prepare: false,
  });

  const cleanupUsers: string[] = [];
  const cleanupRooms: string[] = [];

  afterAll(async () => {
    if (cleanupRooms.length > 0) {
      await sql`DELETE FROM "rooms" WHERE "id" = ANY(${cleanupRooms})`.catch(() => {});
    }
    if (cleanupUsers.length > 0) {
      await sql`DELETE FROM "user" WHERE "id" = ANY(${cleanupUsers})`.catch(() => {});
    }
    await sql.end({ timeout: 5 });
  });

  it("has all new billing start-date and snapshot columns plus fixed Jan 2027 due date", async () => {
    const cols = await sql`
      SELECT table_name, column_name
      FROM information_schema.columns
      WHERE table_schema = 'public'
        AND (
          (table_name = 'rooms' AND column_name = 'billing_start_date')
          OR (table_name = 'recurring_bills' AND column_name = 'effective_start_date')
          OR (table_name = 'bill_cycles' AND column_name IN (
            'title_snapshot','provider_snapshot','category_snapshot',
            'due_day_snapshot','split_type_snapshot','split_config_snapshot'
          ))
        )
    `;
    expect(cols.length).toBe(8);

    const [janRow] = await sql`
      SELECT to_char(due_date AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD') AS due_ist,
             due_day_snapshot
      FROM bill_cycles
      WHERE id = '413987ba-fbce-4534-9d7d-1080f93a54f8'
    `;
    if (janRow) {
      expect(janRow.due_ist).toBe("2027-01-31");
      expect(janRow.due_day_snapshot).toBe(31);
    }
  });

  it("prevents duplicate cycles under concurrent inserts and preserves paid snapshots on template edit/archive", async () => {
    const u1 = `billit-u1-${crypto.randomUUID()}`;
    const u2 = `billit-u2-${crypto.randomUUID()}`;
    const roomId = `billit-r-${crypto.randomUUID()}`;
    const tplId = `billit-t-${crypto.randomUUID()}`;
    const paidCycleId = `billit-cp-${crypto.randomUUID()}`;
    const futureCycleId = `billit-cf-${crypto.randomUUID()}`;
    const expId = `billit-e-${crypto.randomUUID()}`;

    cleanupUsers.push(u1, u2);
    cleanupRooms.push(roomId);

    await sql`
      INSERT INTO "user" ("id", "name", "email") VALUES
        (${u1}, 'Riya', ${`${u1}@example.in`}),
        (${u2}, 'Kabir', ${`${u2}@example.in`})
    `;
    await sql`
      INSERT INTO "rooms" ("id", "name", "type", "city", "billing_start_date", "created_by_user_id")
      VALUES (${roomId}, 'Billing Test Flat', '2BHK Apartment', 'Bengaluru', '2026-12-01', ${u1})
    `;
    await sql`
      INSERT INTO "room_members" ("id", "room_id", "user_id", "role") VALUES
        (${`m1-${crypto.randomUUID()}`}, ${roomId}, ${u1}, 'OWNER'),
        (${`m2-${crypto.randomUUID()}`}, ${roomId}, ${u2}, 'MEMBER')
    `;
    await sql`
      INSERT INTO "recurring_bills" ("id", "room_id", "created_by_user_id", "title", "category", "default_amount_paise", "due_day", "effective_start_date", "is_active")
      VALUES (${tplId}, ${roomId}, ${u1}, 'Old Flat Rent', 'RENT', 2000000, 5, '2026-12-01', true)
    `;

    // Verify pre-start month is ineligible
    expect(
      isMonthEligibleForAutoGeneration({
        billingMonth: "2026-11",
        currentMonth: "2026-12",
        roomStartDate: "2026-12-01",
        templateStartDate: "2026-12-01",
      })
    ).toBe(false);

    // Concurrent insert for the same (recurring_bill_id, billing_month) must create exactly 1 row
    const outcomes = await Promise.all(
      Array.from({ length: 10 }, () =>
        sql`
          INSERT INTO "bill_cycles" (
            "id", "recurring_bill_id", "room_id", "billing_month", "due_date",
            "amount_paise", "status", "title_snapshot", "category_snapshot", "due_day_snapshot"
          )
          VALUES (
            ${`race-${crypto.randomUUID()}`}, ${tplId}, ${roomId}, '2026-12',
            ${dueDateStringToUtc(buildDueDateString("2026-12", 5)).toISOString()}::timestamptz,
            2000000, 'UPCOMING', 'Old Flat Rent', 'RENT', 5
          )
          ON CONFLICT ("recurring_bill_id", "billing_month") DO NOTHING
          RETURNING "id"
        `
      )
    );
    expect(outcomes.filter((r) => r.length === 1)).toHaveLength(1);

    // Create a PAID historical cycle + linked frozen expense_splits AND an unpaid future cycle
    await sql`
      INSERT INTO "expenses" ("id", "room_id", "paid_by_user_id", "created_by_user_id", "title", "category", "amount_paise", "split_type", "incurred_at")
      VALUES (${expId}, ${roomId}, ${u1}, ${u1}, 'Old Flat Rent (2026-11)', 'RENT', 2000000, 'EQUAL', ${new Date().toISOString()}::timestamptz)
    `;
    await sql`
      INSERT INTO "expense_splits" ("id", "expense_id", "user_id", "share_paise") VALUES
        (${`sp1-${crypto.randomUUID()}`}, ${expId}, ${u1}, 1000000),
        (${`sp2-${crypto.randomUUID()}`}, ${expId}, ${u2}, 1000000)
    `;
    await sql`
      INSERT INTO "bill_cycles" (
        "id", "recurring_bill_id", "room_id", "billing_month", "due_date",
        "amount_paise", "status", "paid_by_user_id", "paid_at", "linked_expense_id",
        "title_snapshot", "category_snapshot", "due_day_snapshot", "split_type_snapshot"
      )
      VALUES (
        ${paidCycleId}, ${tplId}, ${roomId}, '2026-11',
        ${dueDateStringToUtc("2026-11-05").toISOString()}::timestamptz,
        2000000, 'PAID', ${u1}, NOW(), ${expId},
        'Old Flat Rent', 'RENT', 5, 'EQUAL'
      ), (
        ${futureCycleId}, ${tplId}, ${roomId}, '2027-01',
        ${dueDateStringToUtc("2027-01-05").toISOString()}::timestamptz,
        2000000, 'UPCOMING', NULL, NULL, NULL,
        'Old Flat Rent', 'RENT', 5, 'EQUAL'
      )
    `;

    // Edit template to new title & due_day 31; sync ONLY unpaid >= 2026-12; then archive
    await sql`UPDATE "recurring_bills" SET "title" = 'Renamed Rent', "due_day" = 31 WHERE "id" = ${tplId}`;
    await sql`
      UPDATE "bill_cycles"
      SET "due_date" = ${dueDateStringToUtc(buildDueDateString("2027-01", 31)).toISOString()}::timestamptz,
          "due_day_snapshot" = 31,
          "title_snapshot" = 'Renamed Rent'
      WHERE "recurring_bill_id" = ${tplId} AND "billing_month" >= '2026-12' AND "paid_at" IS NULL
    `;
    await sql`UPDATE "recurring_bills" SET "is_active" = false WHERE "id" = ${tplId}`;

    // Verify PAID cycle keeps original snapshot and stays visible via OR paid_at IS NOT NULL
    const [paidVisible] = await sql`
      SELECT bc.title_snapshot, bc.due_day_snapshot, bc.amount_paise, rb.is_active
      FROM "bill_cycles" bc
      INNER JOIN "recurring_bills" rb ON rb.id = bc.recurring_bill_id
      WHERE bc.id = ${paidCycleId}
        AND (rb.is_active = true OR bc.paid_at IS NOT NULL)
    `;
    expect(paidVisible.title_snapshot).toBe("Old Flat Rent");
    expect(paidVisible.due_day_snapshot).toBe(5);
    expect(paidVisible.is_active).toBe(false);

    // Verify future unpaid cycle synced to 2027-01-31
    const [futureRow] = await sql`
      SELECT to_char(due_date AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD') AS due_ist, title_snapshot
      FROM "bill_cycles" WHERE "id" = ${futureCycleId}
    `;
    expect(futureRow.due_ist).toBe("2027-01-31");
    expect(futureRow.title_snapshot).toBe("Renamed Rent");

    // Verify frozen expense_splits remain exact
    const [{ splitSum }] = await sql`
      SELECT SUM(share_paise)::int AS "splitSum" FROM "expense_splits" WHERE "expense_id" = ${expId}
    `;
    expect(splitSum).toBe(2000000);
  });
});
