import { z } from "zod";
import { isValidDateYmd } from "@/lib/bills/dates";

export const ROOM_TYPES = [
  "3BHK Apartment",
  "2BHK Apartment",
  "1BHK Apartment",
  "PG Shared Room",
  "Coliving Suite",
  "Hostel Room",
] as const;

export const ROOM_ROLES = ["OWNER", "ADMIN", "MEMBER"] as const;

export type RoomTypeValue = (typeof ROOM_TYPES)[number];
export type RoomRoleValue = (typeof ROOM_ROLES)[number];

export const INVITE_DEFAULT_EXPIRY_DAYS = 7;
export const INVITE_DEFAULT_MAX_USES = 10;

export const createRoomSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, "Flat name must be at least 2 characters")
    .max(60, "Flat name must be 60 characters or fewer"),
  type: z.enum(ROOM_TYPES),
  city: z
    .string()
    .trim()
    .min(2, "City is required")
    .max(50, "City name is too long"),
  neighborhood: z
    .string()
    .trim()
    .max(80, "Neighborhood must be 80 characters or fewer"),
  rentCycleDay: z
    .coerce
    .number()
    .int("Rent cycle day must be a whole number")
    .min(1, "Choose a day between 1 and 28")
    .max(28, "Choose a day between 1 and 28"),
  monthlyBudgetRupees: z
    .coerce
    .number()
    .min(0, "Budget cannot be negative")
    .max(10_000_000, "Budget is unusually high"),
});

export const updateRoomSchema = createRoomSchema.extend({
  roomId: z.string().trim().min(1).max(100),
  billingStartDate: z
    .string()
    .trim()
    .refine(isValidDateYmd, "Choose a valid billing start date (YYYY-MM-DD)")
    .optional(),
  rules: z
    .array(
      z
        .string()
        .trim()
        .min(1, "Rule cannot be empty")
        .max(200, "Each rule must be 200 characters or fewer")
    )
    .max(15, "Maximum 15 house rules allowed"),
});

export const createInviteSchema = z.object({
  roomId: z.string().trim().min(1).max(100),
  expiryDays: z
    .coerce
    .number()
    .int()
    .min(1, "Expiry must be between 1 and 30 days")
    .max(30, "Expiry must be between 1 and 30 days")
    .default(INVITE_DEFAULT_EXPIRY_DAYS),
  maxUses: z
    .coerce
    .number()
    .int()
    .min(1, "Max uses must be between 1 and 20")
    .max(20, "Max uses must be between 1 and 20")
    .default(INVITE_DEFAULT_MAX_USES),
});

export const revokeInviteSchema = z.object({
  roomId: z.string().trim().min(1).max(100),
  inviteId: z.string().trim().min(1).max(100),
});

export const joinRoomSchema = z.object({
  code: z
    .string()
    .trim()
    .min(8, "Enter a valid invite code (e.g., RF-ABCD-1234)")
    .max(32, "Invite code is too long"),
});

export const updateMemberRoleSchema = z.object({
  roomId: z.string().trim().min(1).max(100),
  targetUserId: z.string().trim().min(1).max(100),
  role: z.enum(["ADMIN", "MEMBER"]),
});

export const transferOwnershipSchema = z.object({
  roomId: z.string().trim().min(1).max(100),
  targetUserId: z.string().trim().min(1).max(100),
});

export const removeMemberSchema = z.object({
  roomId: z.string().trim().min(1).max(100),
  targetUserId: z.string().trim().min(1).max(100),
});

export const roomIdSchema = z.object({
  roomId: z.string().trim().min(1).max(100),
});

export type CreateRoomInput = z.input<typeof createRoomSchema>;
export type UpdateRoomInput = z.input<typeof updateRoomSchema>;
export type CreateInviteInput = z.input<typeof createInviteSchema>;
