import { z } from "zod";

export const UPI_ID_REGEX = /^[a-zA-Z0-9._-]{2,256}@[a-zA-Z]{2,64}$/;
export const INDIAN_PHONE_REGEX = /^(\+91[\s-]?)?[6-9]\d{4}[\s-]?\d{5}$/;

export const loginSchema = z.object({
  email: z.string().trim().email("Enter a valid email address"),
  password: z.string().min(1, "Password is required"),
});

export const signupSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, "Name must be at least 2 characters")
    .max(80, "Name is too long"),
  email: z.string().trim().email("Enter a valid email address"),
  password: z
    .string()
    .min(8, "Password must be at least 8 characters")
    .max(128, "Password must be 128 characters or fewer"),
});

export const updateProfileSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, "Full name must be at least 2 characters")
    .max(80, "Full name must be 80 characters or fewer"),
  phone: z
    .string()
    .trim()
    .max(20, "Phone number is too long")
    .refine(
      (value) => value === "" || INDIAN_PHONE_REGEX.test(value),
      "Enter a valid Indian mobile number (e.g., +91 98450 21490)"
    ),
  occupation: z.string().trim().max(80, "Occupation must be 80 characters or fewer"),
  city: z.string().trim().max(60, "City must be 60 characters or fewer"),
  upiId: z
    .string()
    .trim()
    .toLowerCase()
    .max(100, "UPI ID is too long")
    .refine(
      (value) => value === "" || UPI_ID_REGEX.test(value),
      "Enter a valid UPI ID (e.g., name@okaxis or name@ybl)"
    ),
});

export const notificationPrefsSchema = z.object({
  rentReminders: z.boolean(),
  expenseAlerts: z.boolean(),
  choreDigest: z.boolean(),
  weeklySummary: z.boolean(),
});

export type UpdateProfileInput = z.infer<typeof updateProfileSchema>;
export type NotificationPrefsInput = z.infer<typeof notificationPrefsSchema>;
