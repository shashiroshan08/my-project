import { z } from "zod";
import { EXPENSE_CATEGORIES, SPLIT_TYPES } from "@/lib/expenses/categories";

export const SETTLEMENT_METHODS = ["UPI", "BANK", "CASH"] as const;
export type SettlementMethodValue = (typeof SETTLEMENT_METHODS)[number];

export const MAX_EXPENSE_RUPEES = 1_000_000; // ₹10,00,000 safety ceiling per expense

const exactEntrySchema = z.object({
  userId: z.string().trim().min(1).max(100),
  amountRupees: z.string().trim().min(1, "Enter an amount"),
});

const percentageEntrySchema = z.object({
  userId: z.string().trim().min(1).max(100),
  percentage: z.string().trim().min(1, "Enter a percentage"),
});

export const expenseInputSchema = z.object({
  roomId: z.string().trim().min(1, "Active room is required").max(100),
  requestKey: z.string().regex(/^[A-Za-z0-9_-]{20,100}$/, "Invalid expense request key").optional(),
  groceryItemId: z.string().trim().min(1).max(100).optional(),
  expectedCreatorUserId: z.string().trim().min(1).max(100).optional(),
  title: z
    .string()
    .trim()
    .min(2, "Description must be at least 2 characters")
    .max(100, "Description must be 100 characters or fewer"),
  category: z.enum(EXPENSE_CATEGORIES),
  amountRupees: z.string().trim().min(1, "Amount is required"),
  paidByUserId: z.string().trim().min(1, "Choose who paid").max(100),
  splitType: z.enum(SPLIT_TYPES),
  incurredDate: z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Choose a valid date"),
  note: z.string().trim().max(240, "Note must be 240 characters or fewer").optional(),
  participantIds: z.array(z.string().trim().min(1).max(100)).optional(),
  exactSplits: z.array(exactEntrySchema).optional(),
  percentageSplits: z.array(percentageEntrySchema).optional(),
});

export const updateExpenseSchema = expenseInputSchema.extend({
  expenseId: z.string().trim().min(1).max(100),
});

export const deleteExpenseSchema = z.object({
  roomId: z.string().trim().min(1).max(100),
  expenseId: z.string().trim().min(1).max(100),
});

export const createSettlementSchema = z.object({
  roomId: z.string().trim().min(1).max(100),
  toUserId: z.string().trim().min(1, "Choose the roommate you paid").max(100),
  amountRupees: z.string().trim().min(1, "Enter the settled amount"),
  method: z.enum(SETTLEMENT_METHODS).default("UPI"),
  referenceNote: z
    .string()
    .trim()
    .max(140, "Reference note must be 140 characters or fewer")
    .optional(),
});

export const settlementDecisionSchema = z.object({
  roomId: z.string().trim().min(1).max(100),
  settlementId: z.string().trim().min(1).max(100),
  decisionNote: z
    .string()
    .trim()
    .max(140, "Note must be 140 characters or fewer")
    .optional(),
});

export type ExpenseInput = z.input<typeof expenseInputSchema>;
export type UpdateExpenseInput = z.input<typeof updateExpenseSchema>;
export type CreateSettlementInput = z.input<typeof createSettlementSchema>;
