"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { and, eq, inArray, ne, or } from "drizzle-orm";
import { getAuth } from "@/lib/auth";
import { getDb, schema } from "@/lib/db";
import {
  checkAccountDeletionBlockers,
  type AccountDeletionBlockerStatus,
} from "@/lib/dal/account-deletion";
import { getVerifiedSessionForAction } from "@/lib/dal/auth";
import { getEmailProvider } from "@/lib/email/provider";
import { buildAccountDeletedEmail } from "@/lib/email/templates";
import { isAuthConfigured } from "@/lib/env";
import {
  buildAnonymizedEmail,
  stripUserFromBillSplitConfig,
  stripUserFromRotationOrder,
} from "@/lib/profile/deletion-helpers";
import { checkRateLimit, RATE_LIMIT_POLICIES } from "@/lib/security/rate-limit";
import {
  notificationPrefsSchema,
  updateProfileSchema,
  type NotificationPrefsInput,
  type UpdateProfileInput,
} from "@/features/auth/schemas";

export interface ActionResult {
  ok: boolean;
  message: string;
  fieldErrors?: Record<string, string>;
}

export async function updateProfileAction(input: UpdateProfileInput): Promise<ActionResult> {
  if (!isAuthConfigured()) {
    return {
      ok: false,
      message:
        "Database is not configured yet. Add DATABASE_URL and BETTER_AUTH_SECRET in .env.local.",
    };
  }

  const session = await getVerifiedSessionForAction();
  if (!session) {
    return { ok: false, message: "Your session has expired. Please sign in again." };
  }

  const parsed = updateProfileSchema.safeParse(input);
  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};
    for (const issue of parsed.error.issues) {
      const key = String(issue.path[0] ?? "form");
      if (!fieldErrors[key]) fieldErrors[key] = issue.message;
    }
    return {
      ok: false,
      message: "Please fix the highlighted fields.",
      fieldErrors,
    };
  }

  const data = parsed.data;
  const now = new Date();

  try {
    const db = getDb();
    await db.transaction(async (tx) => {
      await tx
        .update(schema.user)
        .set({
          name: data.name,
          updatedAt: now,
        })
        .where(eq(schema.user.id, session.user.id));

      await tx
        .insert(schema.userProfile)
        .values({
          userId: session.user.id,
          phone: data.phone || null,
          occupation: data.occupation || null,
          city: data.city || null,
          upiId: data.upiId || null,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: schema.userProfile.userId,
          set: {
            phone: data.phone || null,
            occupation: data.occupation || null,
            city: data.city || null,
            upiId: data.upiId || null,
            updatedAt: now,
          },
        });
    });

    revalidatePath("/settings");
    revalidatePath("/dashboard");
    revalidatePath("/", "layout");

    return { ok: true, message: "Profile and UPI settings saved." };
  } catch {
    return {
      ok: false,
      message: "Could not save your profile right now. Please try again in a moment.",
    };
  }
}

export async function updateNotificationPrefsAction(
  input: NotificationPrefsInput
): Promise<ActionResult> {
  if (!isAuthConfigured()) {
    return {
      ok: false,
      message:
        "Database is not configured yet. Add DATABASE_URL and BETTER_AUTH_SECRET in .env.local.",
    };
  }

  const session = await getVerifiedSessionForAction();
  if (!session) {
    return { ok: false, message: "Your session has expired. Please sign in again." };
  }

  const parsed = notificationPrefsSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, message: "Invalid notification preference values." };
  }

  const now = new Date();

  try {
    const db = getDb();
    await db
      .insert(schema.userProfile)
      .values({
        userId: session.user.id,
        ...parsed.data,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: schema.userProfile.userId,
        set: {
          ...parsed.data,
          updatedAt: now,
        },
      });

    revalidatePath("/settings");
    return { ok: true, message: "Notification preferences updated." };
  } catch {
    return {
      ok: false,
      message: "Could not update notification preferences. Please try again.",
    };
  }
}

/**
 * Revokes a specific non-current active session belonging strictly to the signed-in user.
 */
export async function revokeSessionAction(sessionId: string): Promise<ActionResult> {
  if (!isAuthConfigured()) {
    return { ok: false, message: "Database is not configured." };
  }

  const session = await getVerifiedSessionForAction();
  if (!session) {
    return { ok: false, message: "Your session has expired. Please sign in again." };
  }

  const trimmedId = typeof sessionId === "string" ? sessionId.trim() : "";
  if (!trimmedId) {
    return { ok: false, message: "Invalid session identifier." };
  }
  if (trimmedId === session.session.id) {
    return { ok: false, message: "Use Sign out to end your current session." };
  }

  try {
    const db = getDb();
    const deleted = await db
      .delete(schema.session)
      .where(
        and(
          eq(schema.session.id, trimmedId),
          eq(schema.session.userId, session.user.id),
          ne(schema.session.id, session.session.id)
        )
      )
      .returning({ id: schema.session.id });

    if (deleted.length === 0) {
      return { ok: false, message: "Session not found or already signed out." };
    }

    revalidatePath("/settings");
    return { ok: true, message: "Session signed out." };
  } catch {
    return { ok: false, message: "Could not revoke session. Please try again." };
  }
}

/**
 * Revokes every active session for the signed-in user except the current one.
 */
export async function revokeOtherSessionsAction(): Promise<ActionResult> {
  if (!isAuthConfigured()) {
    return { ok: false, message: "Database is not configured." };
  }

  const session = await getVerifiedSessionForAction();
  if (!session) {
    return { ok: false, message: "Your session has expired. Please sign in again." };
  }

  try {
    const db = getDb();
    const deleted = await db
      .delete(schema.session)
      .where(
        and(
          eq(schema.session.userId, session.user.id),
          ne(schema.session.id, session.session.id)
        )
      )
      .returning({ id: schema.session.id });

    revalidatePath("/settings");
    return {
      ok: true,
      message:
        deleted.length > 0
          ? `Signed out ${deleted.length} other session${deleted.length === 1 ? "" : "s"}.`
          : "No other active sessions found.",
    };
  } catch {
    return { ok: false, message: "Could not sign out other sessions. Please try again." };
  }
}

export async function getDeletionStatusAction(): Promise<{
  ok: boolean;
  status: AccountDeletionBlockerStatus | null;
}> {
  if (!isAuthConfigured()) {
    return { ok: false, status: null };
  }
  const session = await getVerifiedSessionForAction();
  if (!session) {
    return { ok: false, status: null };
  }
  try {
    const status = await checkAccountDeletionBlockers(session.user.id);
    return { ok: true, status };
  } catch {
    return { ok: false, status: null };
  }
}

export interface DeleteAccountInput {
  confirmText: string;
  currentPassword?: string;
}

/**
 * Ledger-safe, DPDP-friendly account deletion workflow.
 * - Blocks deletion if the user is a sole OWNER of a multi-member room, has unsettled
 *   balances, or has pending settlements awaiting confirmation.
 * - Purges sessions, auth accounts, verification tokens, profile, notifications, and
 *   assistant conversations.
 * - Strips user ID from active rooms' chore rotation & recurring bill split configs.
 * - Anonymizes the `user` row if financial history exists (preserving exact integer-paise
 *   `SUM(share_paise) === expenses.amount_paise` invariants), or hard-deletes otherwise.
 */
export async function deleteAccountAction(
  input: DeleteAccountInput
): Promise<ActionResult> {
  if (!isAuthConfigured()) {
    return { ok: false, message: "Database is not configured." };
  }

  const session = await getVerifiedSessionForAction();
  if (!session) {
    return { ok: false, message: "Your session has expired. Please sign in again." };
  }

  const limitResult = await checkRateLimit({
    namespace: "account:delete",
    identifier: session.user.id,
    rule: RATE_LIMIT_POLICIES.accountDelete,
  });
  if (!limitResult.allowed) {
    return {
      ok: false,
      message: limitResult.unavailable
        ? "Service temporarily unavailable. Please try again shortly."
        : "Too many account deletion attempts. Please wait and try again.",
    };
  }

  if (input.confirmText.trim() !== "DELETE") {
    return {
      ok: false,
      message: 'Type DELETE exactly to confirm account deletion.',
    };
  }

  const db = getDb();
  const userId = session.user.id;

  const accountRows = await db
    .select({
      providerId: schema.account.providerId,
      password: schema.account.password,
    })
    .from(schema.account)
    .where(eq(schema.account.userId, userId));

  const hasPassword = accountRows.some(
    (a) => a.providerId === "credential" && Boolean(a.password)
  );

  if (hasPassword) {
    const password = input.currentPassword ?? "";
    if (!password) {
      return { ok: false, message: "Enter your current password to confirm deletion." };
    }
    try {
      const requestHeaders = await headers();
      const verified = await getAuth().api.verifyPassword({
        body: { password },
        headers: requestHeaders,
      });
      if (!verified?.status) {
        return { ok: false, message: "Incorrect password. Account was not deleted." };
      }
    } catch {
      return { ok: false, message: "Incorrect password. Account was not deleted." };
    }
  } else {
    // OAuth-only account: require a fresh session (signed in within the last 15 minutes)
    const sessionAgeMs = Date.now() - new Date(session.session.createdAt).getTime();
    if (sessionAgeMs > 15 * 60 * 1000) {
      return {
        ok: false,
        message: "For your security, please sign out and sign back in before deleting your account.",
      };
    }
  }

  let originalEmail = "";
  let originalName = "";

  try {
    const txOutcome = await db.transaction(async (tx) => {
      const userRows = await tx
        .select({
          id: schema.user.id,
          name: schema.user.name,
          email: schema.user.email,
          deletedAt: schema.user.deletedAt,
        })
        .from(schema.user)
        .where(eq(schema.user.id, userId))
        .limit(1);

      const currentUser = userRows[0];
      if (!currentUser || currentUser.deletedAt !== null) {
        return { ok: false as const, message: "Account not found or already deleted." };
      }

      originalEmail = currentUser.email;
      originalName = currentUser.name;

      // Re-verify blockers atomically inside the transaction
      const blockers = await checkAccountDeletionBlockers(userId, tx);
      if (!blockers.canDelete) {
        if (blockers.soleOwnerRooms.length > 0) {
          return {
            ok: false as const,
            message: `Transfer ownership of "${blockers.soleOwnerRooms[0].name}" before deleting your account.`,
          };
        }
        if (blockers.pendingSettlementRooms.length > 0) {
          return {
            ok: false as const,
            message: `Resolve pending settlements in "${blockers.pendingSettlementRooms[0].name}" first.`,
          };
        }
        return {
          ok: false as const,
          message: `Settle your remaining balance in "${blockers.unsettledRooms[0]?.name ?? "your flat"}" first.`,
        };
      }

      // 1. Delete solo rooms (cascades their lone expenses, bills, chores, invites, logs)
      if (blockers.soloRoomIds.length > 0) {
        await tx
          .delete(schema.rooms)
          .where(inArray(schema.rooms.id, blockers.soloRoomIds));
      }

      // 2. Scrub user ID from remaining multi-member rooms
      const remainingMemberships = await tx
        .select({ roomId: schema.roomMembers.roomId })
        .from(schema.roomMembers)
        .where(eq(schema.roomMembers.userId, userId));

      const remainingRoomIds = remainingMemberships.map((m) => m.roomId);
      const now = new Date();

      if (remainingRoomIds.length > 0) {
        const roomChores = await tx
          .select({
            id: schema.chores.id,
            rotationOrderJson: schema.chores.rotationOrderJson,
            nextRotationIndex: schema.chores.nextRotationIndex,
          })
          .from(schema.chores)
          .where(inArray(schema.chores.roomId, remainingRoomIds));

        for (const chore of roomChores) {
          const order = Array.isArray(chore.rotationOrderJson)
            ? chore.rotationOrderJson
            : [];
          if (order.includes(userId)) {
            const updated = stripUserFromRotationOrder(
              order,
              chore.nextRotationIndex,
              userId
            );
            await tx
              .update(schema.chores)
              .set({
                rotationOrderJson: updated.rotationOrder,
                nextRotationIndex: updated.nextRotationIndex,
                updatedAt: now,
              })
              .where(eq(schema.chores.id, chore.id));
          }
        }

        await tx
          .update(schema.choreOccurrences)
          .set({ assignedToUserId: null, updatedAt: now })
          .where(
            and(
              inArray(schema.choreOccurrences.roomId, remainingRoomIds),
              eq(schema.choreOccurrences.assignedToUserId, userId),
              eq(schema.choreOccurrences.status, "PENDING")
            )
          );

        const roomBills = await tx
          .select({
            id: schema.recurringBills.id,
            splitConfigJson: schema.recurringBills.splitConfigJson,
          })
          .from(schema.recurringBills)
          .where(inArray(schema.recurringBills.roomId, remainingRoomIds));

        for (const bill of roomBills) {
          const cfg = bill.splitConfigJson ?? {};
          const updatedCfg = stripUserFromBillSplitConfig(cfg, userId);
          await tx
            .update(schema.recurringBills)
            .set({ splitConfigJson: updatedCfg, updatedAt: now })
            .where(eq(schema.recurringBills.id, bill.id));
        }

        await tx.delete(schema.roomMembers).where(eq(schema.roomMembers.userId, userId));

        await tx.insert(schema.activityLogs).values(
          remainingRoomIds.map((roomId) => ({
            id: randomUUID(),
            roomId,
            actorUserId: null,
            entityType: "MEMBER",
            entityId: userId,
            action: "ACCOUNT_DELETED",
            summary: "A former member deleted their account.",
            createdAt: now,
          }))
        );
      }

      // 3. Purge private/personal data
      await tx.delete(schema.session).where(eq(schema.session.userId, userId));
      await tx.delete(schema.account).where(eq(schema.account.userId, userId));
      await tx
        .delete(schema.verification)
        .where(eq(schema.verification.identifier, originalEmail));
      await tx.delete(schema.notifications).where(eq(schema.notifications.userId, userId));
      await tx
        .delete(schema.assistantThreads)
        .where(eq(schema.assistantThreads.userId, userId));
      await tx.delete(schema.userProfile).where(eq(schema.userProfile.userId, userId));

      // 4. Preserve ledger integrity: anonymize if financial history remains, else hard-delete
      const [paidExp, splitRow, settlementRow] = await Promise.all([
        tx
          .select({ id: schema.expenses.id })
          .from(schema.expenses)
          .where(eq(schema.expenses.paidByUserId, userId))
          .limit(1),
        tx
          .select({ id: schema.expenseSplits.id })
          .from(schema.expenseSplits)
          .where(eq(schema.expenseSplits.userId, userId))
          .limit(1),
        tx
          .select({ id: schema.settlements.id })
          .from(schema.settlements)
          .where(
            or(
              eq(schema.settlements.fromUserId, userId),
              eq(schema.settlements.toUserId, userId)
            )
          )
          .limit(1),
      ]);

      const hasFinancialHistory =
        paidExp.length > 0 || splitRow.length > 0 || settlementRow.length > 0;

      if (hasFinancialHistory) {
        await tx
          .update(schema.user)
          .set({
            name: "Deleted Member",
            email: buildAnonymizedEmail(userId),
            emailVerified: false,
            image: null,
            deletedAt: now,
            updatedAt: now,
          })
          .where(eq(schema.user.id, userId));
      } else {
        await tx.delete(schema.user).where(eq(schema.user.id, userId));
      }

      return { ok: true as const, message: "Your account has been deleted." };
    });

    if (!txOutcome.ok) {
      return txOutcome;
    }

    // Best-effort confirmation email (non-blocking — account deletion already committed)
    if (originalEmail) {
      const rendered = buildAccountDeletedEmail({ name: originalName || "there" });
      void getEmailProvider()
        .send({
          to: originalEmail,
          subject: rendered.subject,
          html: rendered.html,
          text: rendered.text,
        })
        .catch(() => {});
    }

    revalidatePath("/", "layout");
    return txOutcome;
  } catch {
    return {
      ok: false,
      message: "Could not delete your account right now. Please try again shortly.",
    };
  }
}
