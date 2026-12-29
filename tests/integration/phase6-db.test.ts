import crypto from "node:crypto";
import path from "node:path";
import dotenv from "dotenv";
import postgres from "postgres";
import { afterAll, describe, expect, it } from "vitest";
import {
  buildAnonymizedEmail,
  stripUserFromBillSplitConfig,
  stripUserFromRotationOrder,
} from "@/lib/profile/deletion-helpers";
import { buildRateLimitKey, computeWindowExpiry } from "@/lib/security/rate-limit-core";

const runDbTests = process.env.RUN_DB_TESTS === "1";

dotenv.config({ path: path.resolve(process.cwd(), ".env.local") });

describe.skipIf(!runDbTests)("Phase 6 live Neon DB integration tests", () => {
  const sql = postgres(process.env.DATABASE_URL ?? "", {
    ssl: "require",
    max: 10,
    prepare: false,
  });

  const cleanupUsers: string[] = [];
  const cleanupRooms: string[] = [];
  const cleanupKeys: string[] = [];

  afterAll(async () => {
    if (cleanupRooms.length > 0) {
      await sql`DELETE FROM "rooms" WHERE "id" = ANY(${cleanupRooms})`.catch(() => {});
    }
    if (cleanupUsers.length > 0) {
      await sql`DELETE FROM "user" WHERE "id" = ANY(${cleanupUsers})`.catch(() => {});
    }
    if (cleanupKeys.length > 0) {
      await sql`DELETE FROM "rate_limit" WHERE "key" = ANY(${cleanupKeys})`.catch(() => {});
    }
    await sql.end({ timeout: 5 });
  });

  it("preserves all 20 tables and Phase 6 columns/indexes", async () => {
    const tables = await sql`
      SELECT table_name FROM information_schema.tables
      WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
    `;
    expect(tables.length).toBe(20);

    const cols = await sql`
      SELECT column_name FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'user' AND column_name = 'deleted_at'
    `;
    expect(cols.length).toBe(1);

    const indexes = await sql`
      SELECT indexname FROM pg_indexes
      WHERE schemaname = 'public'
        AND indexname IN ('rate_limit_key_idx', 'rate_limit_expires_at_idx', 'bill_cycles_room_paid_idx', 'user_deleted_at_idx')
    `;
    expect(indexes.length).toBe(4);
  });

  it("enforces atomic concurrency-safe rate limits", async () => {
    const key = buildRateLimitKey("vitest:race", crypto.randomUUID());
    cleanupKeys.push(key);

    const consume = async () => {
      const nowMs = Date.now();
      const nowIso = new Date(nowMs).toISOString();
      const expIso = computeWindowExpiry(nowMs, 60).toISOString();
      const rows = await sql`
        INSERT INTO "rate_limit" ("id", "key", "count", "last_request", "expires_at")
        VALUES (${crypto.randomUUID()}, ${key}, 1, ${nowMs}, ${expIso}::timestamptz)
        ON CONFLICT ("key") DO UPDATE
        SET
          "count" = CASE WHEN "rate_limit"."expires_at" <= ${nowIso}::timestamptz THEN 1 ELSE "rate_limit"."count" + 1 END,
          "last_request" = ${nowMs},
          "expires_at" = CASE WHEN "rate_limit"."expires_at" <= ${nowIso}::timestamptz THEN ${expIso}::timestamptz ELSE "rate_limit"."expires_at" END
        WHERE "rate_limit"."expires_at" <= ${nowIso}::timestamptz OR "rate_limit"."count" < 4
        RETURNING "count"
      `;
      return rows.length > 0;
    };

    const outcomes = await Promise.all(Array.from({ length: 20 }, consume));
    expect(outcomes.filter(Boolean)).toHaveLength(4);
    expect(outcomes.filter((x) => !x)).toHaveLength(16);
  });

  it("preserves financial split invariants when anonymizing a departed member", async () => {
    const uOwner = `p6it-own-${crypto.randomUUID()}`;
    const uLeaver = `p6it-lv-${crypto.randomUUID()}`;
    const roomId = `p6it-r-${crypto.randomUUID()}`;
    const expId = `p6it-e-${crypto.randomUUID()}`;
    const choreId = `p6it-c-${crypto.randomUUID()}`;
    const billId = `p6it-b-${crypto.randomUUID()}`;

    cleanupUsers.push(uOwner, uLeaver);
    cleanupRooms.push(roomId);

    await sql`
      INSERT INTO "user" ("id", "name", "email") VALUES
        (${uOwner}, 'Owner One', ${`${uOwner}@example.in`}),
        (${uLeaver}, 'Leaver Two', ${`${uLeaver}@example.in`})
    `;
    await sql`
      INSERT INTO "rooms" ("id", "name", "type", "city", "created_by_user_id")
      VALUES (${roomId}, 'P6 Test Flat', '2BHK Apartment', 'Mumbai', ${uOwner})
    `;
    await sql`
      INSERT INTO "room_members" ("id", "room_id", "user_id", "role") VALUES
        (${`m1-${crypto.randomUUID()}`}, ${roomId}, ${uOwner}, 'OWNER'),
        (${`m2-${crypto.randomUUID()}`}, ${roomId}, ${uLeaver}, 'MEMBER')
    `;
    await sql`
      INSERT INTO "expenses" ("id", "room_id", "paid_by_user_id", "created_by_user_id", "title", "category", "amount_paise", "split_type", "incurred_at")
      VALUES (${expId}, ${roomId}, ${uOwner}, ${uOwner}, 'Shared Wi-Fi', 'WIFI', 100000, 'EQUAL', ${new Date().toISOString()}::timestamptz)
    `;
    await sql`
      INSERT INTO "expense_splits" ("id", "expense_id", "user_id", "share_paise") VALUES
        (${`s1-${crypto.randomUUID()}`}, ${expId}, ${uOwner}, 50000),
        (${`s2-${crypto.randomUUID()}`}, ${expId}, ${uLeaver}, 50000)
    `;
    await sql`
      INSERT INTO "settlements" ("id", "room_id", "from_user_id", "to_user_id", "amount_paise", "method", "status", "confirmed_at")
      VALUES (${`st-${crypto.randomUUID()}`}, ${roomId}, ${uLeaver}, ${uOwner}, 50000, 'UPI', 'CONFIRMED', ${new Date().toISOString()}::timestamptz)
    `;
    await sql`
      INSERT INTO "chores" ("id", "room_id", "title", "rotation_order_json", "next_rotation_index")
      VALUES (${choreId}, ${roomId}, 'Trash', ${JSON.stringify([uOwner, uLeaver])}::jsonb, 1)
    `;
    await sql`
      INSERT INTO "recurring_bills" ("id", "room_id", "title", "category", "default_amount_paise", "split_config_json")
      VALUES (${billId}, ${roomId}, 'Fiber', 'WIFI', 100000, ${JSON.stringify({ participantIds: [uOwner, uLeaver] })}::jsonb)
    `;

    // Execute anonymize cleanup matching deleteAccountAction
    await sql.begin(async (tx) => {
      const updatedChore = stripUserFromRotationOrder([uOwner, uLeaver], 1, uLeaver);
      await tx`
        UPDATE "chores"
        SET "rotation_order_json" = ${JSON.stringify(updatedChore.rotationOrder)}::jsonb,
            "next_rotation_index" = ${updatedChore.nextRotationIndex}
        WHERE "id" = ${choreId}
      `;
      const updatedBill = stripUserFromBillSplitConfig(
        { participantIds: [uOwner, uLeaver] },
        uLeaver
      );
      await tx`
        UPDATE "recurring_bills"
        SET "split_config_json" = ${JSON.stringify(updatedBill)}::jsonb
        WHERE "id" = ${billId}
      `;
      await tx`DELETE FROM "room_members" WHERE "user_id" = ${uLeaver}`;
      await tx`
        UPDATE "user"
        SET "name" = 'Deleted Member',
            "email" = ${buildAnonymizedEmail(uLeaver)},
            "email_verified" = false,
            "image" = NULL,
            "deleted_at" = NOW()
        WHERE "id" = ${uLeaver}
      `;
    });

    const [{ sumPaise }] = await sql`
      SELECT SUM("share_paise")::int AS "sumPaise" FROM "expense_splits" WHERE "expense_id" = ${expId}
    `;
    expect(sumPaise).toBe(100000);

    const [leaverAfter] = await sql`
      SELECT "name", "email", "deleted_at" FROM "user" WHERE "id" = ${uLeaver}
    `;
    expect(leaverAfter.name).toBe("Deleted Member");
    expect(leaverAfter.email).toContain("@deleted.roomieflow.local");
    expect(leaverAfter.deleted_at).not.toBeNull();

    const [choreAfter] = await sql`
      SELECT "rotation_order_json", "next_rotation_index" FROM "chores" WHERE "id" = ${choreId}
    `;
    const parsedRotation =
      typeof choreAfter.rotation_order_json === "string"
        ? JSON.parse(choreAfter.rotation_order_json)
        : choreAfter.rotation_order_json;
    expect(parsedRotation).toEqual([uOwner]);
    expect(choreAfter.next_rotation_index).toBe(0);
  });
});
