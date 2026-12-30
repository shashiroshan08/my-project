import { z } from "zod";
import { TASK_CATEGORIES, TASK_PRIORITIES } from "@/lib/chores/task-metadata";
import { EXPENSE_CATEGORIES } from "@/lib/expenses/categories";

export const CHORE_FREQUENCIES = [
  "DAILY",
  "ALTERNATE_DAYS",
  "WEEKLY",
  "BIWEEKLY",
  "MONTHLY",
] as const;

export const CHORE_ROTATION_MODES = ["ROUND_ROBIN", "FAIR_BALANCE"] as const;

export const choreCompletionExpenseSchema = z.object({
  title: z
    .string()
    .trim()
    .min(2, "Expense title must be at least 2 characters")
    .max(100, "Expense title must be 100 characters or fewer")
    .optional(),
  amountRupees: z.string().trim().min(1, "Enter an expense amount"),
  category: z.enum(EXPENSE_CATEGORIES).default("OTHER"),
  paidByUserId: z.string().trim().min(1).max(100).optional(),
  participantIds: z.array(z.string().trim().min(1).max(100)).optional(),
});

export const choreInputSchema = z.object({
  roomId: z.string().trim().min(1).max(100),
  title: z
    .string()
    .trim()
    .min(2, "Task title must be at least 2 characters")
    .max(80, "Task title is too long"),
  description: z.string().trim().max(400, "Description must be 400 characters or fewer").optional(),
  category: z.enum(TASK_CATEGORIES).optional(),
  priority: z.enum(TASK_PRIORITIES).optional(),
  area: z
    .string()
    .trim()
    .min(1, "Category or area is required")
    .max(50, "Area name is too long"),
  frequency: z.enum(CHORE_FREQUENCIES),
  isRecurring: z.boolean().optional(),
  dueDate: z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Choose a valid due date"),
  dueTime: z
    .string()
    .trim()
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Choose a valid time (HH:mm)")
    .optional()
    .or(z.literal("")),
  rotationEnabled: z.boolean().default(true),
  rotationMode: z.enum(CHORE_ROTATION_MODES).default("ROUND_ROBIN"),
  rotationOrder: z
    .array(z.string().trim().min(1).max(100))
    .min(1, "Select at least one roommate"),
  initialAssigneeUserId: z.string().trim().min(1).max(100),
  assigneeIds: z.array(z.string().trim().min(1).max(100)).optional(),
});

export const updateChoreSchema = z.object({
  roomId: z.string().trim().min(1).max(100),
  choreId: z.string().trim().min(1).max(100),
  title: z.string().trim().min(2).max(80),
  area: z.string().trim().min(1).max(50),
  category: z.enum(TASK_CATEGORIES).optional(),
  frequency: z.enum(CHORE_FREQUENCIES),
  rotationEnabled: z.boolean(),
  rotationMode: z.enum(CHORE_ROTATION_MODES),
  rotationOrder: z.array(z.string().trim().min(1).max(100)).min(1),
});

export const occurrenceActionSchema = z.object({
  roomId: z.string().trim().min(1).max(100),
  occurrenceId: z.string().trim().min(1).max(100),
  note: z.string().trim().max(200).optional(),
  optionalExpense: choreCompletionExpenseSchema.optional(),
});

export const occurrenceProgressSchema = z.object({
  roomId: z.string().trim().min(1).max(100),
  occurrenceId: z.string().trim().min(1).max(100),
  inProgress: z.boolean(),
});

export const reopenOccurrenceSchema = z.object({
  roomId: z.string().trim().min(1).max(100),
  occurrenceId: z.string().trim().min(1).max(100),
});

export const reassignOccurrenceSchema = z.object({
  roomId: z.string().trim().min(1).max(100),
  occurrenceId: z.string().trim().min(1).max(100),
  assigneeUserId: z.string().trim().min(1).max(100),
  assigneeIds: z.array(z.string().trim().min(1).max(100)).optional(),
});

export const archiveChoreSchema = z.object({
  roomId: z.string().trim().min(1).max(100),
  choreId: z.string().trim().min(1).max(100),
});

export type ChoreInput = z.input<typeof choreInputSchema>;
export type UpdateChoreInput = z.input<typeof updateChoreSchema>;
export type ChoreCompletionExpenseInput = z.input<typeof choreCompletionExpenseSchema>;
