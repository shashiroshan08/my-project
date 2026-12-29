/**
 * Pure metadata encoding, categorization, priority, and lifecycle derivation
 * for RoomieFlow's Household Tasks system.
 *
 * Reuses the existing `chores` and `chore_occurrences` tables with zero migrations:
 *   - Human-readable category label is stored in `chores.area`.
 *   - Structured task metadata (description, priority, optional dueTime, recurring flag,
 *     multi-member assignees, in-progress state, completion note) is stored cleanly
 *     inside `chore_occurrences.note` using a versioned envelope with graceful fallback
 *     for legacy plain-text notes.
 */

import { diffDaysYmd, isValidDateYmd } from "@/lib/bills/dates";

export const TASK_CATEGORIES = [
  "CLEANING",
  "COOKING",
  "GROCERY",
  "GARBAGE",
  "MAINTENANCE",
  "OTHER",
] as const;

export type TaskCategoryValue = (typeof TASK_CATEGORIES)[number];

export const TASK_PRIORITIES = ["LOW", "MEDIUM", "HIGH"] as const;
export type TaskPriorityValue = (typeof TASK_PRIORITIES)[number];

export const TASK_LIFECYCLE_STATUSES = [
  "UPCOMING",
  "PENDING",
  "IN_PROGRESS",
  "COMPLETED",
  "OVERDUE",
] as const;

export type TaskLifecycleStatusValue = (typeof TASK_LIFECYCLE_STATUSES)[number];

export interface TaskCategoryMeta {
  label: string;
  badgeClass: string;
}

export const TASK_CATEGORY_META: Record<TaskCategoryValue, TaskCategoryMeta> = {
  CLEANING: {
    label: "Cleaning",
    badgeClass: "bg-sky-soft-50 text-royal-800 border-sky-soft-200",
  },
  COOKING: {
    label: "Cooking",
    badgeClass: "bg-amber-50 text-amber-800 border-amber-200",
  },
  GROCERY: {
    label: "Grocery",
    badgeClass: "bg-emerald-50 text-emerald-700 border-emerald-200",
  },
  GARBAGE: {
    label: "Garbage",
    badgeClass: "bg-slate-100 text-slate-700 border-slate-200",
  },
  MAINTENANCE: {
    label: "Maintenance",
    badgeClass: "bg-indigo-50 text-indigo-700 border-indigo-200",
  },
  OTHER: {
    label: "Other",
    badgeClass: "bg-surface-subtle text-ink-600 border-border",
  },
};

export const TASK_PRIORITY_META: Record<
  TaskPriorityValue,
  { label: string; variant: "muted" | "default" | "danger" }
> = {
  LOW: { label: "Low", variant: "muted" },
  MEDIUM: { label: "Medium", variant: "default" },
  HIGH: { label: "High", variant: "danger" },
};

export const TASK_STATUS_META: Record<
  TaskLifecycleStatusValue,
  { label: string; variant: "muted" | "default" | "royal" | "success" | "danger" }
> = {
  UPCOMING: { label: "Upcoming", variant: "muted" },
  PENDING: { label: "Pending", variant: "default" },
  IN_PROGRESS: { label: "In Progress", variant: "royal" },
  COMPLETED: { label: "Completed", variant: "success" },
  OVERDUE: { label: "Overdue", variant: "danger" },
};

export interface DecodedTaskMeta {
  description: string;
  category: TaskCategoryValue;
  priority: TaskPriorityValue;
  dueTime: string | null; // "HH:mm" (24h IST)
  isRecurring: boolean;
  inProgress: boolean;
  assigneeIds: string[];
  completionNote: string;
}

interface EncodedTaskMetaPayload {
  d?: string; // description
  c?: TaskCategoryValue; // category
  p?: TaskPriorityValue; // priority
  t?: string; // dueTime HH:mm
  r?: boolean; // isRecurring (default true)
  ip?: boolean; // inProgress
  a?: string[]; // assigneeIds (multi-member)
  n?: string; // completionNote
}

const META_PREFIX = "[[rf-task:";
const META_SUFFIX = "]]";

const HH_MM_REGEX = /^([01]\d|2[0-3]):[0-5]\d$/;

export function isValidDueTime(value: string | null | undefined): value is string {
  return typeof value === "string" && HH_MM_REGEX.test(value);
}

/**
 * Infers a structured category from a legacy free-text `chores.area` string.
 */
export function inferTaskCategoryFromArea(area: string | null | undefined): TaskCategoryValue {
  const lower = (area ?? "").trim().toLowerCase();
  if (!lower) return "OTHER";
  if (/(clean|kitchen|bath|wash|mop|sweep|room|floor|common|living|balcony)/.test(lower)) {
    return "CLEANING";
  }
  if (/(cook|meal|dinner|lunch|breakfast|food|tiffin)/.test(lower)) {
    return "COOKING";
  }
  if (/(grocer|market|milk|veg|ration|shop|supplies|pantry|water)/.test(lower)) {
    return "GROCERY";
  }
  if (/(garbag|trash|bin|waste|dustbin|recycle)/.test(lower)) {
    return "GARBAGE";
  }
  if (/(maint|repair|plumb|electr|wifi|ac|filter|gas|cylinder|fix|bulb)/.test(lower)) {
    return "MAINTENANCE";
  }
  return "OTHER";
}

export function encodeTaskMeta(meta: DecodedTaskMeta): string {
  const payload: EncodedTaskMetaPayload = {};
  if (meta.description.trim()) payload.d = meta.description.trim().slice(0, 400);
  payload.c = meta.category;
  payload.p = meta.priority;
  if (isValidDueTime(meta.dueTime)) payload.t = meta.dueTime;
  payload.r = meta.isRecurring;
  if (meta.inProgress) payload.ip = true;
  const uniqueAssignees = Array.from(new Set(meta.assigneeIds.filter(Boolean)));
  if (uniqueAssignees.length > 0) payload.a = uniqueAssignees;
  if (meta.completionNote.trim()) payload.n = meta.completionNote.trim().slice(0, 200);

  return `${META_PREFIX}${JSON.stringify(payload)}${META_SUFFIX}`;
}

export function decodeTaskMeta(
  rawNote: string | null | undefined,
  fallbackArea: string | null | undefined,
  fallbackAssignedUserId: string | null | undefined
): DecodedTaskMeta {
  const fallbackCategory = inferTaskCategoryFromArea(fallbackArea);
  const fallbackAssignees = fallbackAssignedUserId ? [fallbackAssignedUserId] : [];

  if (typeof rawNote === "string" && rawNote.startsWith(META_PREFIX) && rawNote.endsWith(META_SUFFIX)) {
    const jsonSlice = rawNote.slice(META_PREFIX.length, -META_SUFFIX.length);
    try {
      const parsed = JSON.parse(jsonSlice) as EncodedTaskMetaPayload;
      const category = TASK_CATEGORIES.includes(parsed.c as TaskCategoryValue)
        ? (parsed.c as TaskCategoryValue)
        : fallbackCategory;
      const priority = TASK_PRIORITIES.includes(parsed.p as TaskPriorityValue)
        ? (parsed.p as TaskPriorityValue)
        : "MEDIUM";
      const dueTime = isValidDueTime(parsed.t) ? parsed.t : null;
      const assigneeIds = Array.isArray(parsed.a)
        ? Array.from(
            new Set(
              parsed.a.filter((id): id is string => typeof id === "string" && id.trim().length > 0)
            )
          )
        : fallbackAssignees;

      return {
        description: typeof parsed.d === "string" ? parsed.d : "",
        category,
        priority,
        dueTime,
        isRecurring: typeof parsed.r === "boolean" ? parsed.r : true,
        inProgress: Boolean(parsed.ip),
        assigneeIds: assigneeIds.length > 0 ? assigneeIds : fallbackAssignees,
        completionNote: typeof parsed.n === "string" ? parsed.n : "",
      };
    } catch {
      // Fall through to plain-text fallback
    }
  }

  return {
    description: "",
    category: fallbackCategory,
    priority: "MEDIUM",
    dueTime: null,
    isRecurring: true,
    inProgress: false,
    assigneeIds: fallbackAssignees,
    completionNote: typeof rawNote === "string" ? rawNote.trim() : "",
  };
}

/**
 * Removes a departed user ID from encoded task metadata assignees (preserving other fields).
 * Returns `null` if the raw note did not reference the departed user.
 */
export function stripAssigneeFromEncodedNote(
  rawNote: string | null | undefined,
  fallbackArea: string | null | undefined,
  fallbackAssignedUserId: string | null | undefined,
  departedUserId: string
): string | null {
  if (!rawNote || !rawNote.startsWith(META_PREFIX)) return null;
  const decoded = decodeTaskMeta(rawNote, fallbackArea, fallbackAssignedUserId);
  if (!decoded.assigneeIds.includes(departedUserId)) return null;
  return encodeTaskMeta({
    ...decoded,
    assigneeIds: decoded.assigneeIds.filter((id) => id !== departedUserId),
  });
}

/**
 * Returns the current 24-hour time string ("HH:mm") in Asia/Kolkata.
 */
export function getNowTimeIST(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(now);
  const hour = parts.find((p) => p.type === "hour")?.value ?? "00";
  const minute = parts.find((p) => p.type === "minute")?.value ?? "00";
  return `${hour === "24" ? "00" : hour}:${minute}`;
}

/**
 * Formats a 24h "HH:mm" string into a friendly 12h IST label (e.g. "18:30" -> "6:30 PM").
 */
export function formatDueTime12h(hhmm: string | null | undefined): string {
  if (!isValidDueTime(hhmm)) return "";
  const [hStr, mStr] = hhmm.split(":");
  const h = Number(hStr);
  const period = h >= 12 ? "PM" : "AM";
  const hour12 = h % 12 === 0 ? 12 : h % 12;
  return `${hour12}:${mStr} ${period}`;
}

/** Actions unlock on the scheduled IST calendar day, independent of due time. */
export function isTaskActionDateReached(dueDateYmd: string, todayYmd: string): boolean {
  return isValidDateYmd(dueDateYmd) && isValidDateYmd(todayYmd) && dueDateYmd <= todayYmd;
}

/**
 * Deterministically derives the user-facing lifecycle status for a household task.
 */
export function deriveTaskLifecycleStatus(params: {
  dbStatus: "PENDING" | "COMPLETED" | "SKIPPED";
  dueDateYmd: string;
  dueTime: string | null;
  inProgress: boolean;
  todayYmd: string;
  nowTimeIST?: string;
}): TaskLifecycleStatusValue {
  if (params.dbStatus === "COMPLETED") return "COMPLETED";

  const dayDelta = diffDaysYmd(params.dueDateYmd, params.todayYmd);
  if (
    dayDelta < 0 ||
    (dayDelta === 0 &&
      isValidDueTime(params.dueTime) &&
      isValidDueTime(params.nowTimeIST) &&
      params.dueTime < params.nowTimeIST)
  ) {
    return "OVERDUE";
  }

  if (params.inProgress) return "IN_PROGRESS";

  // Due today or tomorrow => Pending (actionable soon); further out => Upcoming
  if (dayDelta <= 1) return "PENDING";

  return "UPCOMING";
}
