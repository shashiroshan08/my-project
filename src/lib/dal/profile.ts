import "server-only";
import { cache } from "react";
import { and, desc, eq, gt } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { getCurrentSession } from "@/lib/dal/auth";
import { isAuthConfigured } from "@/lib/env";

/**
 * Safe minimal Data Transfer Object exposed to layouts and Client Components.
 * Never includes password hashes, session tokens, or internal auth columns.
 */
export interface UserProfileDTO {
  id: string;
  name: string;
  firstName: string;
  email: string;
  emailVerified: boolean;
  image: string | null;
  phone: string;
  occupation: string;
  city: string;
  upiId: string;
  rentReminders: boolean;
  expenseAlerts: boolean;
  choreDigest: boolean;
  weeklySummary: boolean;
  hasPassword: boolean;
  connectedProviders: string[];
}

/**
 * Safe active session summary for Account & Security.
 * NEVER exposes raw session tokens.
 */
export interface ActiveSessionDTO {
  id: string;
  ipAddress: string;
  userAgent: string;
  createdAt: string;
  updatedAt: string;
  expiresAt: string;
  isCurrent: boolean;
}

export const getCurrentProfileDTO = cache(async (): Promise<UserProfileDTO | null> => {
  if (!isAuthConfigured()) return null;

  const session = await getCurrentSession();
  if (!session) return null;

  const db = getDb();
  const [rows, accountRows] = await Promise.all([
    db
      .select({
        id: schema.user.id,
        name: schema.user.name,
        email: schema.user.email,
        emailVerified: schema.user.emailVerified,
        image: schema.user.image,
        phone: schema.userProfile.phone,
        occupation: schema.userProfile.occupation,
        city: schema.userProfile.city,
        upiId: schema.userProfile.upiId,
        rentReminders: schema.userProfile.rentReminders,
        expenseAlerts: schema.userProfile.expenseAlerts,
        choreDigest: schema.userProfile.choreDigest,
        weeklySummary: schema.userProfile.weeklySummary,
      })
      .from(schema.user)
      .leftJoin(schema.userProfile, eq(schema.userProfile.userId, schema.user.id))
      .where(eq(schema.user.id, session.user.id))
      .limit(1),
    db
      .select({
        providerId: schema.account.providerId,
        password: schema.account.password,
      })
      .from(schema.account)
      .where(eq(schema.account.userId, session.user.id)),
  ]);

  const row = rows[0];
  if (!row) return null;

  const firstName = row.name.trim().split(/\s+/)[0] ?? row.name;
  const connectedProviders = Array.from(new Set(accountRows.map((a) => a.providerId)));
  const hasPassword = accountRows.some(
    (a) => a.providerId === "credential" && Boolean(a.password)
  );

  return {
    id: row.id,
    name: row.name,
    firstName,
    email: row.email,
    emailVerified: row.emailVerified,
    image: row.image ?? null,
    phone: row.phone ?? "",
    occupation: row.occupation ?? "",
    city: row.city ?? "",
    upiId: row.upiId ?? "",
    rentReminders: row.rentReminders ?? true,
    expenseAlerts: row.expenseAlerts ?? true,
    choreDigest: row.choreDigest ?? true,
    weeklySummary: row.weeklySummary ?? false,
    hasPassword,
    connectedProviders,
  };
});

export const getActiveSessionsDTO = cache(async (): Promise<ActiveSessionDTO[]> => {
  if (!isAuthConfigured()) return [];

  const session = await getCurrentSession();
  if (!session) return [];

  const db = getDb();
  const now = new Date();
  const rows = await db
    .select({
      id: schema.session.id,
      ipAddress: schema.session.ipAddress,
      userAgent: schema.session.userAgent,
      createdAt: schema.session.createdAt,
      updatedAt: schema.session.updatedAt,
      expiresAt: schema.session.expiresAt,
    })
    .from(schema.session)
    .where(
      and(
        eq(schema.session.userId, session.user.id),
        gt(schema.session.expiresAt, now)
      )
    )
    .orderBy(desc(schema.session.updatedAt));

  return rows.map((row) => ({
    id: row.id,
    ipAddress: row.ipAddress ?? "",
    userAgent: row.userAgent ?? "",
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    expiresAt: row.expiresAt.toISOString(),
    isCurrent: row.id === session.session.id,
  }));
});
