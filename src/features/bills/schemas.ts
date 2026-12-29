import { z } from "zod";
import { isValidDateYmd } from "@/lib/bills/dates";
import { EXPENSE_CATEGORIES, SPLIT_TYPES } from "@/lib/expenses/categories";

export const MAX_BILL_RUPEES = 1_000_000;

export const recurringBillInputSchema = z.object({
  roomId: z.string().trim().min(1).max(100),
  title: z
    .string()
    .trim()
    .min(2, "Bill title must be at least 2 characters")
    .max(80, "Bill title is too long"),
  provider: z.string().trim().max(80, "Provider name is too long").optional(),
  category: z.enum(EXPENSE_CATEGORIES),
  defaultAmountRupees: z.string().trim().min(1, "Default amount is required"),
  dueDay: z.coerce
    .number()
    .int("Due day must be a whole number")
    .min(1, "Choose a day between 1 and 31")
    .max(31, "Choose a day between 1 and 31"),
  effectiveStartDate: z
    .string()
    .trim()
    .refine(isValidDateYmd, "Choose a valid effective start date (YYYY-MM-DD)")
    .optional(),
  splitType: z.enum(SPLIT_TYPES),
  participantIds: z.array(z.string().trim().min(1).max(100)).optional(),
  exactSplits: z
    .array(
      z.object({
        userId: z.string().trim().min(1).max(100),
        amountRupees: z.string().trim().min(1),
      })
    )
    .optional(),
  percentageSplits: z
    .array(
      z.object({
        userId: z.string().trim().min(1).max(100),
        percentage: z.string().trim().min(1),
      })
    )
    .optional(),
  autoRemind: z.boolean().default(true),
});

export const updateRecurringBillSchema = recurringBillInputSchema.extend({
  billId: z.string().trim().min(1).max(100),
});

export const archiveRecurringBillSchema = z.object({
  roomId: z.string().trim().min(1).max(100),
  billId: z.string().trim().min(1).max(100),
});

export const reactivateRecurringBillSchema = archiveRecurringBillSchema;

export const payBillCycleSchema = z.object({
  roomId: z.string().trim().min(1).max(100),
  cycleId: z.string().trim().min(1).max(100),
  paidByUserId: z.string().trim().min(1, "Choose who paid").max(100),
  actualAmountRupees: z.string().trim().min(1, "Amount is required"),
  paidDate: z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Choose a valid payment date"),
  note: z.string().trim().max(240).optional(),
});

export type RecurringBillInput = z.input<typeof recurringBillInputSchema>;
export type UpdateRecurringBillInput = z.input<typeof updateRecurringBillSchema>;
export type PayBillCycleInput = z.input<typeof payBillCycleSchema>;
