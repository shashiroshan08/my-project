import "server-only";
import { inArray } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";

type DbLike = ReturnType<typeof getDb>;
type TxLike = Parameters<Parameters<DbLike["transaction"]>[0]>[0];

export type NotificationPrefKey =
  | "rentReminders"
  | "expenseAlerts"
  | "choreDigest"
  | "weeklySummary";

/**
 * Filters recipient user IDs by a boolean notification preference stored on `user_profile`.
 * Defaults to `true` when no profile row exists yet so new users receive alerts until opted out.
 */
export async function filterUsersByNotificationPref(
  dbOrTx: DbLike | TxLike,
  userIds: string[],
  prefKey: NotificationPrefKey
): Promise<string[]> {
  if (userIds.length === 0) return [];
  const uniqueIds = Array.from(new Set(userIds));

  const rows = await dbOrTx
    .select({
      userId: schema.userProfile.userId,
      rentReminders: schema.userProfile.rentReminders,
      expenseAlerts: schema.userProfile.expenseAlerts,
      choreDigest: schema.userProfile.choreDigest,
      weeklySummary: schema.userProfile.weeklySummary,
    })
    .from(schema.userProfile)
    .where(inArray(schema.userProfile.userId, uniqueIds));

  const prefMap = new Map(rows.map((row) => [row.userId, row[prefKey]]));
  return uniqueIds.filter((uid) => prefMap.get(uid) ?? true);
}
