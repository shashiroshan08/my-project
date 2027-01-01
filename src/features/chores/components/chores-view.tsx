"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { webMutation, requestJson, mutationMessage, stageLabel, type WriteStage } from "@/lib/client/web-write";
import { taskEditFingerprint } from "@/lib/client/task-edit-fingerprint";
import {
  AlertCircle,
  Archive,
  CalendarDays,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  ExternalLink,
  Filter,
  Home,
  IndianRupee,
  LayoutGrid,
  Loader2,
  Pause,
  Pencil,
  Play,
  Plus,
  RotateCcw,
  RotateCw,
  Scale,
  X,
} from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { Card, CardContent } from "@/components/ui/card";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { PickerInput } from "@/components/ui/picker-input";
import { Input, Label, Select } from "@/components/ui/input";
import { useDialogAccessibility } from "@/lib/hooks/use-dialog-accessibility";
import {
  archiveChoreAction,
  reassignChoreOccurrenceAction,
  reopenChoreOccurrenceAction,
  setChoreOccurrenceInProgressAction,
} from "@/features/chores/actions";
import { CHORE_FREQUENCIES } from "@/features/chores/schemas";
import type { ChoreOccurrenceDTO, RoomChoresDTO } from "@/lib/dal/chores";
import { formatDateShortIST, getTodayDateIST } from "@/lib/bills/dates";
import {
  CHORE_FREQUENCY_LABELS,
  type ChoreFrequencyValue,
  type ChoreRotationModeValue,
} from "@/lib/chores/rotation";
import {
  formatDueTime12h,
  TASK_CATEGORIES,
  TASK_CATEGORY_META,
  TASK_PRIORITIES,
  TASK_PRIORITY_META,
  TASK_STATUS_META,
  type TaskCategoryValue,
  type TaskLifecycleStatusValue,
  type TaskPriorityValue,
} from "@/lib/chores/task-metadata";
import {
  EXPENSE_CATEGORIES,
  EXPENSE_CATEGORY_META,
  type ExpenseCategoryValue,
} from "@/lib/expenses/categories";
import { cn } from "@/lib/utils";

type TabId = "ACTIVE" | "MINE" | "HISTORY";
type ViewMode = "CARDS" | "SCHEDULE";
type AssignmentMode = "MANUAL" | "ROUND_ROBIN" | "FAIR_BALANCE";

interface ChoresViewProps {
  chores: RoomChoresDTO | null;
  authConfigured: boolean;
  highlightOccurrenceId?: string | null;
  initialTab?: TabId;
}

function formatCompletedIST(iso: string | null): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("en-IN", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Asia/Kolkata",
  }).format(date);
}

export function ChoresView({
  chores,
  authConfigured,
  highlightOccurrenceId = null,
  initialTab = "ACTIVE",
}: ChoresViewProps) {
  const [tab, setTab] = useState<TabId>(initialTab);
  const [viewMode, setViewMode] = useState<ViewMode>("CARDS");
  const [statusFilter, setStatusFilter] = useState<"ALL" | TaskLifecycleStatusValue>("ALL");
  const [categoryFilter, setCategoryFilter] = useState<"ALL" | TaskCategoryValue>("ALL");
  const [assigneeFilter, setAssigneeFilter] = useState<string>("ALL");
  const [dateFilter, setDateFilter] = useState<string>("");
  const [searchText, setSearchText] = useState("");

  const [feedback, setFeedback] = useState<{
    tone: "success" | "error";
    text: string;
    expenseId?: string;
  } | null>(null);
  const [modalError, setModalError] = useState<string | null>(null);

  // Create task modal state
  const [createOpen, setCreateOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [category, setCategory] = useState<TaskCategoryValue>("CLEANING");
  const [priority, setPriority] = useState<TaskPriorityValue>("MEDIUM");
  const [dueDate, setDueDate] = useState(getTodayDateIST());
  const [dueTime, setDueTime] = useState("");
  const [isRecurring, setIsRecurring] = useState(true);
  const [frequency, setFrequency] = useState<ChoreFrequencyValue>("WEEKLY");
  const [assignmentMode, setAssignmentMode] = useState<AssignmentMode>("ROUND_ROBIN");
  const [selectedAssignees, setSelectedAssignees] = useState<string[]>(
    chores?.members[0] ? [chores.members[0].userId] : []
  );
  const [rotationOrder, setRotationOrder] = useState<string[]>(
    chores?.members.map((m) => m.userId) ?? []
  );

  // Complete task modal state
  const [completeTarget, setCompleteTarget] = useState<ChoreOccurrenceDTO | null>(null);
  const [completeNote, setCompleteNote] = useState("");
  const [logExpenseEnabled, setLogExpenseEnabled] = useState(false);
  const [expenseTitle, setExpenseTitle] = useState("");
  const [expenseAmount, setExpenseAmount] = useState("");
  const [expenseCategory, setExpenseCategory] =
    useState<ExpenseCategoryValue>("GROCERIES");
  const [expensePayerId, setExpensePayerId] = useState(
    chores?.currentUserId ?? chores?.members[0]?.userId ?? ""
  );
  const [expenseParticipantIds, setExpenseParticipantIds] = useState<string[]>(
    chores?.members.map((m) => m.userId) ?? []
  );

  // Archive confirmation modal state
  const [archiveTarget, setArchiveTarget] = useState<{
    choreId: string;
    title: string;
  } | null>(null);

  // Edit task template modal state
  const [editTarget, setEditTarget] = useState<ChoreOccurrenceDTO | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [editCategory, setEditCategory] = useState<TaskCategoryValue>("CLEANING");
  const [editFrequency, setEditFrequency] = useState<ChoreFrequencyValue>("WEEKLY");
  const [editRotationEnabled, setEditRotationEnabled] = useState(true);
  const [editRotationMode, setEditRotationMode] =
    useState<ChoreRotationModeValue>("ROUND_ROBIN");
  const [editRotationOrder, setEditRotationOrder] = useState<string[]>([]);

  const router = useRouter();
  const [transitionPending, startTransition] = useTransition();
  const [writeStage, setWriteStage] = useState<WriteStage | null>(null);
  const [uncertain, setUncertain] = useState(false);
  const isPending = transitionPending || writeStage !== null;
  const finishUncertain = () => {
    setEditTarget(null);
    setCreateOpen(false);
    setCompleteTarget(null);
    setUncertain(false);
    setModalError(null);
    startTransition(() => router.refresh());
  };
  const actionInFlightRef = useRef(false);

  useEffect(() => {
    if (!highlightOccurrenceId) return;
    const el = document.getElementById(`chore-${highlightOccurrenceId}`);
    if (el) el.scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "center" });
  }, [highlightOccurrenceId]);

  const openEditTask = (occ: ChoreOccurrenceDTO) => {
    if (isPending || uncertain || actionInFlightRef.current) return;
    setEditTitle(occ.title);
    setEditCategory(occ.category);
    setEditFrequency(occ.frequency);
    setEditRotationEnabled(occ.rotationEnabled);
    setEditRotationMode(occ.rotationMode);
    setEditRotationOrder(
      occ.rotationOrder.length > 0
        ? occ.rotationOrder
        : chores?.members.map((m) => m.userId) ?? []
    );
    setModalError(null);
    setEditTarget(occ);
  };

  const archiveDialogRef = useDialogAccessibility<HTMLDivElement>({
    open: Boolean(archiveTarget),
    onClose: () => {
      setArchiveTarget(null);
      setModalError(null);
    },
    busy: isPending,
  });
  const editDialogRef = useDialogAccessibility<HTMLDivElement>({
    open: Boolean(editTarget),
    onClose: () => {
      setEditTarget(null);
      setModalError(null);
    },
    busy: isPending,
  });

  const completeDialogRef = useDialogAccessibility<HTMLDivElement>({
    open: Boolean(completeTarget),
    onClose: () => {
      setCompleteTarget(null);
      setModalError(null);
    },
    busy: isPending,
  });
  const createDialogRef = useDialogAccessibility<HTMLDivElement>({
    open: createOpen,
    onClose: () => {
      setCreateOpen(false);
      setModalError(null);
    },
    busy: isPending,
  });

  const visibleList = useMemo(() => {
    if (!chores) return [];
    const base =
      tab === "HISTORY"
        ? chores.historyOccurrences
        : tab === "MINE"
          ? chores.activeOccurrences.filter(
              (o) =>
                o.assignedToUserId === chores.currentUserId ||
                o.assignees.some((a) => a.userId === chores.currentUserId)
            )
          : chores.activeOccurrences;

    return base.filter((item) => {
      const query = searchText.trim().toLocaleLowerCase();
      if (query && ![item.title, item.description, item.assignedToName, TASK_CATEGORY_META[item.category].label].join(" ").toLocaleLowerCase().includes(query)) return false;
      if (tab !== "HISTORY" && statusFilter !== "ALL" && item.lifecycleStatus !== statusFilter) {
        return false;
      }
      if (categoryFilter !== "ALL" && item.category !== categoryFilter) {
        return false;
      }
      if (assigneeFilter === "UNASSIGNED") {
        if (item.assignees.length > 0 || item.assignedToUserId !== null) return false;
      } else if (assigneeFilter !== "ALL") {
        const matches =
          item.assignedToUserId === assigneeFilter ||
          item.assignees.some((a) => a.userId === assigneeFilter);
        if (!matches) return false;
      }
      if (dateFilter && item.dueDate !== dateFilter) {
        return false;
      }
      return true;
    });
  }, [chores, tab, statusFilter, categoryFilter, assigneeFilter, dateFilter, searchText]);

  const scheduleGroups = useMemo(() => {
    const groups = new Map<string, ChoreOccurrenceDTO[]>();
    for (const item of visibleList) {
      const list = groups.get(item.dueDate) ?? [];
      list.push(item);
      groups.set(item.dueDate, list);
    }
    return Array.from(groups.entries()).sort(([a], [b]) =>
      tab === "HISTORY" ? b.localeCompare(a) : a.localeCompare(b)
    );
  }, [visibleList, tab]);

  if (!authConfigured || !chores) {
    return (
      <div className="space-y-6">
        <PageHeader
          title="Household Tasks"
          description="Plan, assign, rotate, and track shared living tasks with optional expense logging."
        />
        <EmptyState
          icon={Home}
          title={authConfigured ? "Create or join a flat first" : "Database setup required"}
          description={
            authConfigured
              ? "Household tasks belong to a shared room. Create or join a flat to assign and rotate tasks."
              : "Configure DATABASE_URL and BETTER_AUTH_SECRET in .env.local."
          }
          action={
            authConfigured ? (
              <Link href="/rooms" className={buttonVariants({ variant: "primary", size: "sm" })}>
                Go to Rooms &amp; Members
              </Link>
            ) : undefined
          }
        />
      </div>
    );
  }

  const hasFilters =
    statusFilter !== "ALL" ||
    categoryFilter !== "ALL" ||
    assigneeFilter !== "ALL" ||
    Boolean(dateFilter) || Boolean(searchText.trim());

  const clearFilters = () => {
    setStatusFilter("ALL");
    setCategoryFilter("ALL");
    setAssigneeFilter("ALL");
    setDateFilter("");
    setSearchText("");
  };

  const openCreate = () => {
    if (isPending || uncertain || actionInFlightRef.current) return;
    setTitle("");
    setDescription("");
    setCategory("CLEANING");
    setPriority("MEDIUM");
    setDueDate(getTodayDateIST());
    setDueTime("");
    setIsRecurring(true);
    setFrequency("WEEKLY");
    setAssignmentMode("ROUND_ROBIN");
    setSelectedAssignees(chores.members[0] ? [chores.members[0].userId] : []);
    setRotationOrder(chores.members.map((m) => m.userId));
    setCreateOpen(true);
  };

  const openCompleteModal = (occ: ChoreOccurrenceDTO) => {
    if (!occ.canComplete || occ.dueDate > getTodayDateIST() || isPending || uncertain) return;
    setCompleteTarget(occ);
    setCompleteNote("");
    setLogExpenseEnabled(false);
    setExpenseTitle(
      occ.category === "GROCERY"
        ? occ.title
        : `${occ.title} supplies`
    );
    setExpenseAmount("");
    setExpenseCategory(
      occ.category === "GROCERY"
        ? "GROCERIES"
        : occ.category === "MAINTENANCE"
          ? "MAINTENANCE"
          : "OTHER"
    );
  };

  const handleCreate = (event: React.FormEvent) => {
    event.preventDefault();
    if (actionInFlightRef.current || isPending || uncertain) return;
    const assignees =
      selectedAssignees.length > 0
        ? selectedAssignees
        : chores.members[0]
          ? [chores.members[0].userId]
          : [];
    if (assignees.length === 0) return;

    actionInFlightRef.current = true;
    setFeedback(null);
    setModalError(null);

    const rotationEnabled = isRecurring && assignmentMode !== "MANUAL";
    const rotationMode: ChoreRotationModeValue =
      assignmentMode === "FAIR_BALANCE" ? "FAIR_BALANCE" : "ROUND_ROBIN";

    void (async () => {
      try {
        const result = await webMutation({ path: `/api/v1/rooms/${encodeURIComponent(chores.roomId)}/chores`, method: "POST", onStage: setWriteStage, payload: {
          roomId: chores.roomId,
          title,
          description: description.trim() || undefined,
          category,
          priority,
          area: TASK_CATEGORY_META[category].label,
          frequency,
          isRecurring,
          dueDate,
          dueTime: dueTime.trim() || undefined,
          rotationEnabled,
          rotationMode,
          rotationOrder: rotationEnabled ? rotationOrder : assignees,
          initialAssigneeUserId: assignees[0],
          assigneeIds: assignees,
        }});
        if (result.ok) {
          setModalError(null);
          setFeedback({ tone: "success", text: result.message });
          setCreateOpen(false);
          router.refresh();
        } else {
          setModalError(mutationMessage(result));
        }
      } catch {
        setUncertain(true);
        setModalError("Could not confirm this task was created. Refresh before trying again.");
      } finally {
        actionInFlightRef.current = false;
        setWriteStage(null);
      }
    })();
  };

  const handleConfirmComplete = (event: React.FormEvent) => {
    event.preventDefault();
    if (!completeTarget || completeTarget.dueDate > getTodayDateIST() || actionInFlightRef.current || isPending || uncertain) return;
    const occurrenceId = completeTarget.id;
    actionInFlightRef.current = true;
    setFeedback(null);
    setModalError(null);

    const optionalExpense = logExpenseEnabled
      ? {
          title: expenseTitle.trim() || `${completeTarget.title} supplies`,
          amountRupees: expenseAmount.trim(),
          category: expenseCategory,
          paidByUserId: expensePayerId || chores.currentUserId,
          participantIds:
            expenseParticipantIds.length > 0
              ? expenseParticipantIds
              : chores.members.map((m) => m.userId),
        }
      : undefined;

    void (async () => {
      try {
        const result = await webMutation({
          path: `/api/v1/chore-occurrences/${encodeURIComponent(occurrenceId)}`, method: "POST", onStage: setWriteStage,
          payload: { action: "complete", roomId: chores.roomId, note: completeNote.trim() || undefined, optionalExpense },
          verify: async () => {
            const { status, data } = await requestJson<{ chores: RoomChoresDTO }>(`/api/v1/rooms/${encodeURIComponent(chores.roomId)}/chores`);
            if (status !== 200 || !data.chores) return "unknown";
            if (data.chores.historyOccurrences.some(item => item.id === occurrenceId && item.status === "COMPLETED")) return "applied";
            return data.chores.activeOccurrences.some(item => item.id === occurrenceId) ? "unchanged" : "unknown";
          },
        });
        if (result.ok) {
          setModalError(null);
          setFeedback({
            tone: "success",
            text: result.message,
            expenseId: result.data?.expenseId,
          });
          setCompleteTarget(null);
          router.refresh();
        } else {
          setModalError(mutationMessage(result));
        }
      } catch {
        setUncertain(true);
        setModalError("Could not confirm task completion. Refresh before attempting completion again.");
      } finally {
        actionInFlightRef.current = false;
        setWriteStage(null);
      }
    })();
  };

  const handleToggleProgress = (occ: ChoreOccurrenceDTO) => {
    if (actionInFlightRef.current || isPending) return;
    actionInFlightRef.current = true;
    setFeedback(null);
    startTransition(async () => {
      try {
        const result = await setChoreOccurrenceInProgressAction(
          chores.roomId,
          occ.id,
          !occ.inProgress
        );
        setFeedback({ tone: result.ok ? "success" : "error", text: result.message });
      } catch {
        setModalError("Connection interrupted. Refresh before trying again.");
        setFeedback({ tone: "error", text: "Connection interrupted. Refresh to check the task status." });
      } finally {
        actionInFlightRef.current = false;
      }
    });
  };

  const handleReopen = (occurrenceId: string) => {
    if (actionInFlightRef.current || isPending) return;
    actionInFlightRef.current = true;
    setFeedback(null);
    startTransition(async () => {
      try {
        const result = await reopenChoreOccurrenceAction(chores.roomId, occurrenceId);
        setFeedback({ tone: result.ok ? "success" : "error", text: result.message });
      } catch {
        setModalError("Connection interrupted. Refresh before trying again.");
        setFeedback({ tone: "error", text: "Connection interrupted. Refresh to check the task status." });
      } finally {
        actionInFlightRef.current = false;
      }
    });
  };

  const handleReassign = (occ: ChoreOccurrenceDTO, assigneeUserId: string) => {
    if (!assigneeUserId || actionInFlightRef.current || isPending) return;
    actionInFlightRef.current = true;
    setFeedback(null);
    // Preserve existing co-assignees on multi-assigned tasks while setting the chosen primary assignee
    const nextIds =
      occ.assignees.length > 1
        ? Array.from(new Set([assigneeUserId, ...occ.assignees.map((a) => a.userId)]))
        : [assigneeUserId];
    startTransition(async () => {
      try {
        const result = await reassignChoreOccurrenceAction(
          chores.roomId,
          occ.id,
          assigneeUserId,
          nextIds
        );
        setFeedback({ tone: result.ok ? "success" : "error", text: result.message });
      } catch {
        setModalError("Connection interrupted. Refresh before trying again.");
        setFeedback({ tone: "error", text: "Connection interrupted. Refresh to check the task status." });
      } finally {
        actionInFlightRef.current = false;
      }
    });
  };

  // Same updateChoreAction backend is exposed by the existing authenticated REST API.
  const handleSaveEdit = (event: React.FormEvent) => {
    event.preventDefault();
    if (!editTarget || actionInFlightRef.current || isPending || uncertain) return;
    if (editRotationOrder.length === 0) {
      setModalError("Select at least one roommate for this task.");
      return;
    }
    const target = editTarget;
    const payload = {
      roomId: chores.roomId, title: editTitle.trim(), area: TASK_CATEGORY_META[editCategory].label,
      frequency: editFrequency, rotationEnabled: editRotationEnabled, rotationMode: editRotationMode,
      rotationOrder: editRotationOrder,
    };
    actionInFlightRef.current = true;
    setModalError(null);
    setFeedback(null);
    void (async () => {
      try {
        const desired = taskEditFingerprint(payload);
        const initial = taskEditFingerprint(target);
        const result = await webMutation({
          path: `/api/v1/chores/${encodeURIComponent(target.choreId)}`,
          method: "PATCH", payload, onStage: setWriteStage,
          verify: async () => {
            const { status, data } = await requestJson<{ chores: RoomChoresDTO }>(`/api/v1/rooms/${encodeURIComponent(chores.roomId)}/chores`);
            if (status !== 200 || !data.chores) return "unknown";
            const fresh = data.chores.activeOccurrences.find(item => item.choreId === target.choreId);
            const actual = fresh ? taskEditFingerprint(fresh) : null;
            return actual && desired && actual === desired ? "applied" : actual && initial && actual === initial ? "unchanged" : "unknown";
          },
        });
        if (result.ok) {
          setEditTarget(null);
          setFeedback({ tone: "success", text: result.message });
          router.refresh();
        } else setModalError(mutationMessage(result));
      } catch {
        setUncertain(true);
        setModalError("Could not verify whether the task was saved. Refresh before trying again.");
      } finally {
        actionInFlightRef.current = false;
        setWriteStage(null);
      }
    })();
  };

  const handleArchive = (choreId: string) => {
    if (actionInFlightRef.current || isPending) return;
    actionInFlightRef.current = true;
    setFeedback(null);
    setModalError(null);
    startTransition(async () => {
      try {
        const result = await archiveChoreAction(chores.roomId, choreId);
        if (result.ok) {
          setArchiveTarget(null);
          setModalError(null);
          setFeedback({ tone: "success", text: result.message });
        } else {
          setModalError(result.message);
        }
      } catch {
        setModalError("Connection interrupted. Refresh before trying again.");
        setFeedback({ tone: "error", text: "Connection interrupted. Refresh to check the task status." });
      } finally {
        actionInFlightRef.current = false;
      }
    });
  };

  const renderTaskCard = (occ: ChoreOccurrenceDTO) => {
    const isDone = occ.status === "COMPLETED";
    const futureTask = !isDone && occ.dueDate > getTodayDateIST();
    const isHighlighted = highlightOccurrenceId === occ.id;
    const catMeta = TASK_CATEGORY_META[occ.category];
    const priMeta = TASK_PRIORITY_META[occ.priority];
    const stMeta = TASK_STATUS_META[occ.lifecycleStatus];
    const timeLabel = formatDueTime12h(occ.dueTime);

    return (
      <Card
        key={occ.id}
        id={`chore-${occ.id}`}
        className={cn(
          "transition-colors",
          isDone && "border-success-100 bg-success-50/25",
          occ.lifecycleStatus === "OVERDUE" && !isDone && "border-danger-100",
          isHighlighted && "border-royal-600 ring-2 ring-royal-500/25"
        )}
      >
        <CardContent className="space-y-3 p-4 sm:p-5">
          <div className="flex items-start justify-between gap-3">
            <div className="flex min-w-0 items-start gap-3">
              {futureTask ? <span aria-label="Scheduled for later" className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-lg border border-border text-ink-500"><CalendarDays className="h-3.5 w-3.5" /></span> : <button
                type="button"
                disabled={!occ.canComplete || isPending}
                onClick={() => openCompleteModal(occ)}
                aria-label={isDone ? "Completed" : `Complete ${occ.title}`}
                className={cn(
                  "mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-lg border transition-colors",
                  isDone
                    ? "border-success-600 bg-success-600 text-white"
                    : occ.canComplete
                      ? "border-border-strong bg-white text-transparent hover:border-royal-600 cursor-pointer"
                      : "border-border bg-surface-subtle text-transparent opacity-60"
                )}
              >
                <Check className="h-3.5 w-3.5" />
              </button>}
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span
                    className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${catMeta.badgeClass}`}
                  >
                    {catMeta.label}
                  </span>
                  <Badge variant={priMeta.variant}>{priMeta.label}</Badge>
                </div>
                <p
                  className={cn(
                    "mt-1.5 text-sm font-bold text-navy-900",
                    isDone && "line-through text-ink-500"
                  )}
                >
                  {occ.title}
                </p>
                {occ.description && (
                  <p className="mt-0.5 text-xs leading-relaxed text-ink-500 line-clamp-2">
                    {occ.description}
                  </p>
                )}
                <p className="mt-1 inline-flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-ink-500">
                  <Clock className="h-3 w-3 shrink-0" />
                  <span>
                    Due {occ.dueDate}
                    {timeLabel ? ` · ${timeLabel}` : ""}
                  </span>
                  {occ.isRecurring ? (
                    <span>· {CHORE_FREQUENCY_LABELS[occ.frequency]}</span>
                  ) : (
                    <span>· One-time</span>
                  )}
                </p>
              </div>
            </div>

            <div className="flex shrink-0 flex-col items-end gap-1.5">
              <Badge variant={stMeta.variant}>
                {isDone && <CheckCircle2 className="h-3 w-3" />}
                {stMeta.label}
              </Badge>
              {!isDone && occ.canManage && (
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    disabled={isPending}
                    onClick={() => openEditTask(occ)}
                    aria-label={`Edit ${occ.title}`}
                    className="flex h-8 w-8 items-center justify-center rounded-lg text-ink-600 hover:bg-surface-subtle hover:text-navy-900 cursor-pointer"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={isPending}
                    onClick={() => {
                      setModalError(null);
                      setArchiveTarget({ choreId: occ.choreId, title: occ.title });
                    }}
                    aria-label={`Archive ${occ.title}`}
                    className="flex h-8 w-8 items-center justify-center rounded-lg text-danger-600 hover:bg-danger-50 cursor-pointer"
                  >
                    <Archive className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}
            </div>
          </div>

          {isDone && (occ.note || occ.completedAt) && (
            <div className="rounded-xl bg-white/80 px-3 py-2 text-[11px] text-ink-600 border border-success-100/80">
              {occ.completedByName && (
                <span className="font-semibold text-navy-900">
                  Completed by {occ.completedByName}
                </span>
              )}
              {occ.completedAt && (
                <span className="text-ink-500"> · {formatCompletedIST(occ.completedAt)}</span>
              )}
              {occ.note && <p className="mt-0.5 text-ink-600">{occ.note}</p>}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-2.5 text-xs">
            <div className="flex items-center gap-2">
              {occ.assignees.length > 0 ? (
                <div className="flex items-center gap-1.5">
                  <div className="flex -space-x-1.5">
                    {occ.assignees.slice(0, 3).map((a) => (
                      <Avatar
                        key={a.userId}
                        name={a.name}
                        size="sm"
                        colorClass="h-6 w-6 text-[10px] bg-navy-900 text-sky-soft-100 ring-2 ring-white"
                      />
                    ))}
                  </div>
                  <span className="font-semibold text-navy-900">{occ.assignedToName}</span>
                </div>
              ) : (
                <Badge variant="muted">{occ.assignedToName}</Badge>
              )}
              {!isDone && (
                <span className="hidden sm:inline-flex items-center gap-1 text-[11px] text-ink-500">
                  {occ.rotationMode === "FAIR_BALANCE" ? (
                    <Scale className="h-3 w-3 text-royal-700" />
                  ) : (
                    <RotateCw className="h-3 w-3 text-royal-700" />
                  )}
                  {occ.rotationEnabled
                    ? occ.rotationMode === "FAIR_BALANCE"
                      ? "Fair Balance"
                      : "Round-Robin"
                    : "Manual"}
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {futureTask && <span className="text-[11px] font-medium text-ink-500">Available on {formatDateShortIST(occ.dueDate)}</span>}
              {!isDone && !futureTask && occ.canToggleProgress && (
                <Button
                  variant="outline"
                  size="sm"
                  className="h-7 px-2 text-[11px]"
                  disabled={isPending}
                  onClick={() => handleToggleProgress(occ)}
                >
                  {occ.inProgress ? (
                    <>
                      <Pause className="h-3 w-3" />
                      Pause
                    </>
                  ) : (
                    <>
                      <Play className="h-3 w-3" />
                      Start
                    </>
                  )}
                </Button>
              )}
              {!isDone && !futureTask && occ.canComplete && (
                <Button
                  size="sm"
                  className="h-7 px-2.5 text-[11px]"
                  disabled={isPending}
                  onClick={() => openCompleteModal(occ)}
                >
                  <Check className="h-3 w-3" />
                  Complete
                </Button>
              )}
              {!isDone && occ.canManage && (
                <Select
                  aria-label={`Reassign ${occ.title}`}
                  className="h-7 w-28 text-[11px]"
                  value={occ.assignedToUserId ?? ""}
                  onChange={(e) => handleReassign(occ, e.target.value)}
                >
                  <option value="" disabled>
                    Assign...
                  </option>
                  {chores.members.map((m) => (
                    <option key={m.userId} value={m.userId}>
                      {m.firstName}
                    </option>
                  ))}
                </Select>
              )}
              {isDone && occ.canReopen && (
                <Button
                  variant="outline"
                  size="sm"
                  className="h-7 px-2.5 text-[11px]"
                  disabled={isPending}
                  onClick={() => handleReopen(occ.id)}
                >
                  <RotateCcw className="h-3 w-3" />
                  Reopen
                </Button>
              )}
            </div>
          </div>
        </CardContent>
      </Card>
    );
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Household Tasks"
        description={`${chores.roomName} · Coordinate cleaning, cooking, groceries, maintenance, and shared duties.`}
        badge={
          chores.overdueCount > 0 ? (
            <Badge variant="danger">{chores.overdueCount} overdue</Badge>
          ) : (
            <Badge variant="success">{chores.activeOccurrences.length} open</Badge>
          )
        }
        actions={
          chores.canManageChores ? (
            <Button size="sm" onClick={openCreate}>
              <Plus className="h-4 w-4" />
              Add Task
            </Button>
          ) : undefined
        }
      />

      {uncertain && !editTarget && !createOpen && !completeTarget && <div role="alert" className="flex flex-wrap items-center gap-2 rounded-xl border border-warning-100 bg-warning-50 p-3 text-xs text-warning-700">A previous change could not be verified. <Button variant="outline" size="sm" onClick={finishUncertain}>Refresh status</Button></div>}
      {feedback && (
        <div
          role={feedback.tone === "error" ? "alert" : "status"}
          className={`flex flex-wrap items-center gap-2.5 rounded-xl border px-4 py-2.5 text-xs font-medium ${
            feedback.tone === "success"
              ? "border-success-100 bg-success-50 text-success-600"
              : "border-danger-100 bg-danger-50 text-danger-600"
          }`}
        >
          {feedback.tone === "success" ? (
            <Check className="h-4 w-4 shrink-0" />
          ) : (
            <AlertCircle className="h-4 w-4 shrink-0" />
          )}
          <span>{feedback.text}</span>
          {feedback.expenseId && (
            <Link
              href={`/expenses/${encodeURIComponent(feedback.expenseId)}`}
              className="ml-auto inline-flex shrink-0 items-center gap-1 rounded-lg border border-success-200 bg-white px-2.5 py-1 text-[11px] font-bold text-success-700 hover:bg-success-50"
            >
              View Expense
              <ExternalLink className="h-3 w-3" />
            </Link>
          )}
        </div>
      )}

      {/* Lifecycle Status Summary */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        {(
          [
            { id: "OVERDUE" as const, label: "Overdue", count: chores.overdueCount, tone: "text-danger-600" },
            { id: "PENDING" as const, label: "Pending", count: chores.pendingCount, tone: "text-royal-700" },
            { id: "IN_PROGRESS" as const, label: "In Progress", count: chores.inProgressCount, tone: "text-royal-900" },
            { id: "UPCOMING" as const, label: "Upcoming", count: chores.upcomingCount, tone: "text-ink-700" },
            { id: "COMPLETED" as const, label: "Completed", count: chores.completedCount, tone: "text-success-600" },
          ] as const
        ).map((stat) => (
          <button
            key={stat.id}
            type="button"
            onClick={() => {
              if (stat.id === "COMPLETED") {
                setTab("HISTORY");
                setStatusFilter("ALL");
              } else {
                setTab("ACTIVE");
                setStatusFilter((prev) => (prev === stat.id ? "ALL" : stat.id));
              }
            }}
            className={cn(
              "rounded-2xl border bg-white p-3.5 text-left transition-colors hover:border-sky-soft-200 cursor-pointer",
              (stat.id === "COMPLETED" && tab === "HISTORY") ||
                (stat.id !== "COMPLETED" && tab !== "HISTORY" && statusFilter === stat.id)
                ? "border-royal-600 ring-2 ring-royal-500/20"
                : "border-border"
            )}
          >
            <p className="text-[11px] font-semibold text-ink-500">{stat.label}</p>
            <p className={cn("mt-1 text-2xl font-extrabold tabular-nums", stat.tone)}>
              {stat.count}
            </p>
          </button>
        ))}
      </div>

      {/* Roommate Fairness Summary */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {chores.memberStats.map((stat) => (
          <Card key={stat.userId}>
            <CardContent className="flex items-center justify-between gap-3 p-4">
              <div className="flex min-w-0 items-center gap-2.5">
                <Avatar
                  name={stat.name}
                  size="sm"
                  colorClass={
                    stat.isCurrentUser ? "bg-royal-700 text-white" : "bg-navy-900 text-sky-soft-100"
                  }
                />
                <div className="min-w-0">
                  <p className="truncate text-sm font-bold text-navy-900">
                    {stat.firstName} {stat.isCurrentUser ? "(You)" : ""}
                  </p>
                  <p className="text-[11px] text-ink-500">{stat.openCount} open</p>
                </div>
              </div>
              <Badge variant="default" className="tabular-nums">
                {stat.completedCount} done
              </Badge>
            </CardContent>
          </Card>
        ))}
      </div>

      {/* Tabs + View Switcher + Filters */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div role="tablist" aria-label="Task views" className="rf-neu-segment inline-flex rounded-xl border border-border bg-surface p-1">
            {(
              [
                { id: "ACTIVE", label: `All Open (${chores.activeOccurrences.length})` },
                { id: "MINE", label: `My Tasks (${chores.myOpenCount})` },
                { id: "HISTORY", label: `History (${chores.historyOccurrences.length})` },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={tab === item.id}
                onClick={() => setTab(item.id)}
                className={cn(
                  "rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer",
                  tab === item.id ? "bg-royal-700 text-white" : "text-ink-500 hover:text-navy-900"
                )}
              >
                {item.label}
              </button>
            ))}
          </div>

          <div className="rf-neu-segment inline-flex rounded-xl border border-border bg-surface p-1">
            <button
              type="button"
              aria-pressed={viewMode === "CARDS"}
              onClick={() => setViewMode("CARDS")}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold cursor-pointer",
                viewMode === "CARDS" ? "bg-navy-900 text-white" : "text-ink-500 hover:text-navy-900"
              )}
            >
              <LayoutGrid className="h-3.5 w-3.5" />
              Cards
            </button>
            <button
              type="button"
              aria-pressed={viewMode === "SCHEDULE"}
              onClick={() => setViewMode("SCHEDULE")}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold cursor-pointer",
                viewMode === "SCHEDULE"
                  ? "bg-navy-900 text-white"
                  : "text-ink-500 hover:text-navy-900"
              )}
            >
              <CalendarDays className="h-3.5 w-3.5" />
              Schedule
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 items-center gap-2 rounded-2xl border border-border bg-white p-3 sm:flex sm:flex-wrap">
          <Filter className="hidden h-3.5 w-3.5 shrink-0 text-ink-400 sm:block" />
          <Input type="search" aria-label="Search household tasks" placeholder="Search tasks…" className="col-span-2 h-9 w-full text-xs sm:h-8 sm:w-48" value={searchText} onChange={event => setSearchText(event.target.value)} />
          {tab !== "HISTORY" && (
            <Select
              aria-label="Filter by status"
              className="h-9 w-full text-xs sm:h-8 sm:w-36"
              value={statusFilter}
              onChange={(e) =>
                setStatusFilter(e.target.value as "ALL" | TaskLifecycleStatusValue)
              }
            >
              <option value="ALL">All Statuses</option>
              <option value="OVERDUE">Overdue</option>
              <option value="PENDING">Pending</option>
              <option value="IN_PROGRESS">In Progress</option>
              <option value="UPCOMING">Upcoming</option>
            </Select>
          )}
          <Select
            aria-label="Filter by category"
            className="h-9 w-full text-xs sm:h-8 sm:w-36"
            value={categoryFilter}
            onChange={(e) =>
              setCategoryFilter(e.target.value as "ALL" | TaskCategoryValue)
            }
          >
            <option value="ALL">All Categories</option>
            {TASK_CATEGORIES.map((cat) => (
              <option key={cat} value={cat}>
                {TASK_CATEGORY_META[cat].label}
              </option>
            ))}
          </Select>
          <Select
            aria-label="Filter by assignee"
            className="h-9 w-full text-xs sm:h-8 sm:w-36"
            value={assigneeFilter}
            onChange={(e) => setAssigneeFilter(e.target.value)}
          >
            <option value="ALL">All Members</option>
            <option value="UNASSIGNED">Unassigned</option>
            {chores.members.map((m) => (
              <option key={m.userId} value={m.userId}>
                {m.name}
              </option>
            ))}
          </Select>
          <PickerInput
            type="date"
            aria-label="Filter by due date"
            className="h-9 w-full text-xs sm:h-8 sm:w-40"
            value={dateFilter}
            onChange={(e) => setDateFilter(e.target.value)}
          />
          {hasFilters && (
            <Button variant="ghost" size="sm" className="col-span-2 h-8 text-xs sm:col-span-1" onClick={clearFilters}>
              Clear
            </Button>
          )}
        </div>
      </div>

      {/* Empty State or Tasks View */}
      {visibleList.length === 0 ? (
        <EmptyState
          icon={ClipboardCheck}
          title={
            hasFilters
              ? "No tasks match your filters"
              : tab === "HISTORY"
                ? "No completed tasks yet"
                : tab === "MINE"
                  ? "Nothing assigned to you"
                  : "No household tasks scheduled yet"
          }
          description={
            hasFilters
              ? "Adjust or clear the filters to see more household tasks."
              : "Create shared tasks like cleaning, cooking, grocery runs, garbage duty, or maintenance with flexible rotation."
          }
          action={
            hasFilters ? (
              <Button variant="outline" size="sm" onClick={clearFilters}>
                Clear Filters
              </Button>
            ) : tab === "ACTIVE" && chores.canManageChores ? (
              <Button size="sm" onClick={openCreate}>
                <Plus className="h-4 w-4" />
                Add First Task
              </Button>
            ) : undefined
          }
        />
      ) : viewMode === "SCHEDULE" ? (
        <div className="space-y-5">
          {scheduleGroups.map(([dateKey, items]) => (
            <div key={dateKey} className="space-y-2.5">
              <div className="flex items-center gap-2">
                <CalendarDays className="h-4 w-4 text-royal-700" />
                <h3 className="text-xs font-extrabold uppercase tracking-wider text-navy-900">
                  {formatDateShortIST(`${dateKey}T06:30:00.000Z`)} ({dateKey})
                </h3>
                <Badge variant="muted">{items.length}</Badge>
              </div>
              <div className="grid gap-3.5 md:grid-cols-2">
                {items.map(renderTaskCard)}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="grid gap-3.5 md:grid-cols-2">
          {visibleList.map(renderTaskCard)}
        </div>
      )}

      {/* Complete Task Modal (with optional expense logging) */}
      {completeTarget && (
        <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4">
          <div
            className="fixed inset-0 bg-navy-950/60 backdrop-blur-[2px]"
            onClick={() => {
              if (!isPending) {
                setCompleteTarget(null);
                setModalError(null);
              }
            }}
            aria-hidden="true"
          />
          <div
            ref={completeDialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="complete-task-modal-title"
            tabIndex={-1}
            className="relative z-10 max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-t-3xl border border-border bg-white p-5 shadow-2xl sm:rounded-3xl sm:p-6"
          >
            <div className="flex items-center justify-between border-b border-border pb-4">
              <div>
                <h2 id="complete-task-modal-title" className="text-lg font-extrabold text-navy-900">Complete Task</h2>
                <p className="text-xs text-ink-500">
                  {completeTarget.title} · {TASK_CATEGORY_META[completeTarget.category].label}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  if (!isPending) {
                    setCompleteTarget(null);
                    setModalError(null);
                  }
                }}
                aria-label="Close"
                className="flex h-8 w-8 items-center justify-center rounded-xl text-ink-500 hover:bg-surface-subtle"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {modalError && (
              <div
                role="alert"
                className="mt-4 flex items-center gap-2 rounded-xl border border-danger-100 bg-danger-50 px-3 py-2.5 text-xs font-medium text-danger-700"
              >
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>{modalError}</span>
              </div>
            )}

            <form onSubmit={handleConfirmComplete} className="mt-4 space-y-4">
              <div>
                <Label htmlFor="complete-note">Completion Note (optional)</Label>
                <Input
                  id="complete-note"
                  placeholder="e.g., Bought dish soap and replaced garbage bags"
                  maxLength={200}
                  value={completeNote}
                  onChange={(e) => setCompleteNote(e.target.value)}
                />
              </div>

              <label className="flex items-start gap-2.5 rounded-xl border border-border bg-surface-muted/60 p-3 text-xs font-semibold text-navy-900 cursor-pointer">
                <input
                  type="checkbox"
                  checked={logExpenseEnabled}
                  onChange={(e) => setLogExpenseEnabled(e.target.checked)}
                  className="mt-0.5 h-4 w-4 accent-royal-700"
                />
                <span>
                  Also log a related shared expense
                  <span className="mt-0.5 block font-normal text-ink-500">
                    Optional — off by default. Splits equally across active roommates in{" "}
                    {chores.roomName}.
                  </span>
                </span>
              </label>

              {logExpenseEnabled && (
                <div className="space-y-3 rounded-xl border border-sky-soft-200 bg-sky-soft-50/40 p-3.5">
                  <div>
                    <Label htmlFor="task-exp-title">Expense Title</Label>
                    <Input
                      id="task-exp-title"
                      maxLength={100}
                      value={expenseTitle}
                      onChange={(e) => setExpenseTitle(e.target.value)}
                      required
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <Label htmlFor="task-exp-amount">Amount (₹)</Label>
                      <div className="relative">
                        <IndianRupee className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-400" />
                        <Input
                          id="task-exp-amount"
                          type="number"
                          min="0.01"
                          step="0.01"
                          className="pl-8 tabular-nums"
                          placeholder="0.00"
                          value={expenseAmount}
                          onChange={(e) => setExpenseAmount(e.target.value)}
                          required
                        />
                      </div>
                    </div>
                    <div>
                      <Label htmlFor="task-exp-cat">Category</Label>
                      <Select
                        id="task-exp-cat"
                        value={expenseCategory}
                        onChange={(e) =>
                          setExpenseCategory(e.target.value as ExpenseCategoryValue)
                        }
                      >
                        {EXPENSE_CATEGORIES.map((cat) => (
                          <option key={cat} value={cat}>
                            {EXPENSE_CATEGORY_META[cat].label}
                          </option>
                        ))}
                      </Select>
                    </div>
                  </div>
                  <div>
                    <Label htmlFor="task-exp-payer">Paid By</Label>
                    <Select
                      id="task-exp-payer"
                      value={expensePayerId}
                      onChange={(e) => setExpensePayerId(e.target.value)}
                    >
                      {chores.members.map((m) => (
                        <option key={m.userId} value={m.userId}>
                          {m.name} {m.isCurrentUser ? "(You)" : ""}
                        </option>
                      ))}
                    </Select>
                  </div>
                  <div>
                    <Label>Split Equally Among</Label>
                    <div className="grid grid-cols-2 gap-2">
                      {chores.members.map((m) => {
                        const active = expenseParticipantIds.includes(m.userId);
                        return (
                          <button
                            key={m.userId}
                            type="button"
                            aria-pressed={active}
                            onClick={() =>
                              setExpenseParticipantIds((prev) =>
                                prev.includes(m.userId)
                                  ? prev.length > 1
                                    ? prev.filter((id) => id !== m.userId)
                                    : prev
                                  : [...prev, m.userId]
                              )
                            }
                            className={cn(
                              "flex min-h-[36px] items-center justify-between rounded-lg border px-2.5 py-1.5 text-xs font-semibold cursor-pointer",
                              active
                                ? "border-royal-600 bg-white text-royal-900"
                                : "border-border bg-white/60 text-ink-500"
                            )}
                          >
                            <span className="truncate">{m.firstName}</span>
                            {active && <Check className="h-3.5 w-3.5 shrink-0 text-royal-700" />}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}

              <div className="flex gap-2.5 pt-1">
                <Button
                  variant="outline"
                  className="flex-1"
                  disabled={isPending}
                  onClick={() => setCompleteTarget(null)}
                >
                  Cancel
                </Button>
                {uncertain && <Button variant="outline" type="button" onClick={finishUncertain}>Refresh status</Button>}
                <Button type="submit" className="flex-1" disabled={isPending || uncertain}>
                  {isPending && <Loader2 className="h-4 w-4 animate-spin" />} {stageLabel(writeStage, logExpenseEnabled ? "Complete & Log Expense" : "Mark Complete")}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Add Household Task Modal */}
      {createOpen && (
        <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4">
          <div
            className="fixed inset-0 bg-navy-950/60 backdrop-blur-[2px]"
            onClick={() => {
              if (!isPending) {
                setCreateOpen(false);
                setModalError(null);
              }
            }}
            aria-hidden="true"
          />
          <div
            ref={createDialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="create-task-modal-title"
            tabIndex={-1}
            className="relative z-10 max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-t-3xl border border-border bg-white p-5 shadow-2xl sm:rounded-3xl sm:p-6"
          >
            <div className="flex items-center justify-between border-b border-border pb-4">
              <h2 id="create-task-modal-title" className="text-lg font-extrabold text-navy-900">Add Household Task</h2>
              <button
                type="button"
                onClick={() => {
                  if (!isPending) {
                    setCreateOpen(false);
                    setModalError(null);
                  }
                }}
                aria-label="Close"
                className="flex h-8 w-8 items-center justify-center rounded-xl text-ink-500 hover:bg-surface-subtle"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {modalError && (
              <div
                role="alert"
                className="mt-4 flex items-center gap-2 rounded-xl border border-danger-100 bg-danger-50 px-3 py-2.5 text-xs font-medium text-danger-700"
              >
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>{modalError}</span>
              </div>
            )}
            <form onSubmit={handleCreate} className="mt-4 space-y-4">
              <div>
                <Label htmlFor="task-title">Task Title</Label>
                <Input
                  id="task-title"
                  placeholder="e.g., Restock groceries, Take out garbage, Clean kitchen"
                  maxLength={80}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  required
                />
              </div>

              <div>
                <Label htmlFor="task-desc">Description (optional)</Label>
                <Input
                  id="task-desc"
                  placeholder="Short instructions, items to buy, or reminders"
                  maxLength={400}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <Label htmlFor="task-category">Category</Label>
                  <Select
                    id="task-category"
                    value={category}
                    onChange={(e) => setCategory(e.target.value as TaskCategoryValue)}
                  >
                    {TASK_CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>
                        {TASK_CATEGORY_META[cat].label}
                      </option>
                    ))}
                  </Select>
                </div>
                <div>
                  <Label htmlFor="task-priority">Priority</Label>
                  <Select
                    id="task-priority"
                    value={priority}
                    onChange={(e) => setPriority(e.target.value as TaskPriorityValue)}
                  >
                    {TASK_PRIORITIES.map((p) => (
                      <option key={p} value={p}>
                        {TASK_PRIORITY_META[p].label}
                      </option>
                    ))}
                  </Select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <Label htmlFor="task-due">Due Date</Label>
                  <PickerInput
                    id="task-due"
                    type="date"
                    value={dueDate}
                    onChange={(e) => setDueDate(e.target.value)}
                    required
                  />
                </div>
                <div>
                  <Label htmlFor="task-time">Due Time (optional, IST)</Label>
                  <PickerInput
                    id="task-time"
                    type="time"
                    value={dueTime}
                    onChange={(e) => setDueTime(e.target.value)}
                  />
                </div>
              </div>

              <div>
                <Label>Assign To ({selectedAssignees.length})</Label>
                <div className="grid grid-cols-2 gap-2">
                  {chores.members.map((m) => {
                    const active = selectedAssignees.includes(m.userId);
                    return (
                      <button
                        key={m.userId}
                        type="button"
                        onClick={() =>
                          setSelectedAssignees((prev) =>
                            prev.includes(m.userId)
                              ? prev.length > 1
                                ? prev.filter((id) => id !== m.userId)
                                : prev
                              : [...prev, m.userId]
                          )
                        }
                        className={cn(
                          "flex items-center justify-between rounded-xl border px-3 py-2 text-xs font-semibold cursor-pointer",
                          active
                            ? "border-royal-600 bg-sky-soft-50 text-royal-900"
                            : "border-border text-ink-500"
                        )}
                      >
                        <span className="truncate">{m.name}</span>
                        {active && <Check className="h-3.5 w-3.5 text-royal-700" />}
                      </button>
                    );
                  })}
                </div>
              </div>

              <label className="flex items-center gap-2 text-xs font-semibold text-navy-900 cursor-pointer">
                <input
                  type="checkbox"
                  checked={isRecurring}
                  onChange={(e) => setIsRecurring(e.target.checked)}
                  className="h-4 w-4 accent-royal-700"
                />
                Recurring household task
              </label>

              {isRecurring && (
                <div className="space-y-3 rounded-xl border border-border bg-surface-muted/50 p-3.5">
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <Label htmlFor="task-freq">Frequency</Label>
                      <Select
                        id="task-freq"
                        value={frequency}
                        onChange={(e) =>
                          setFrequency(e.target.value as ChoreFrequencyValue)
                        }
                      >
                        {CHORE_FREQUENCIES.map((f) => (
                          <option key={f} value={f}>
                            {CHORE_FREQUENCY_LABELS[f]}
                          </option>
                        ))}
                      </Select>
                    </div>
                    <div>
                      <Label htmlFor="task-mode">Assignment Method</Label>
                      <Select
                        id="task-mode"
                        value={assignmentMode}
                        onChange={(e) =>
                          setAssignmentMode(e.target.value as AssignmentMode)
                        }
                      >
                        <option value="ROUND_ROBIN">Round-Robin</option>
                        <option value="FAIR_BALANCE">Fair Balance</option>
                        <option value="MANUAL">Manual (Keep Same)</option>
                      </Select>
                    </div>
                  </div>

                  {assignmentMode !== "MANUAL" && (
                    <div>
                      <Label>Rotation Pool ({rotationOrder.length})</Label>
                      <div className="grid grid-cols-2 gap-2">
                        {chores.members.map((m) => {
                          const active = rotationOrder.includes(m.userId);
                          return (
                            <button
                              key={m.userId}
                              type="button"
                              onClick={() =>
                                setRotationOrder((prev) =>
                                  prev.includes(m.userId)
                                    ? prev.length > 1
                                      ? prev.filter((id) => id !== m.userId)
                                      : prev
                                    : [...prev, m.userId]
                                )
                              }
                              className={cn(
                                "flex items-center justify-between rounded-xl border bg-white px-3 py-1.5 text-xs font-semibold cursor-pointer",
                                active
                                  ? "border-royal-600 text-royal-900"
                                  : "border-border text-ink-500"
                              )}
                            >
                              <span className="truncate">{m.firstName}</span>
                              {active && <Check className="h-3.5 w-3.5 text-royal-700" />}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              )}

              <div className="flex gap-2.5 pt-2">
                <Button
                  variant="outline"
                  className="flex-1"
                  disabled={isPending}
                  onClick={() => setCreateOpen(false)}
                >
                  Cancel
                </Button>
                {uncertain && <Button variant="outline" type="button" onClick={finishUncertain}>Refresh status</Button>}
                <Button type="submit" className="flex-1" disabled={isPending || uncertain}>
                  {isPending && <Loader2 className="h-4 w-4 animate-spin" />} {stageLabel(writeStage, "Create Task")}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Archive Task Confirmation Modal */}
      {archiveTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="fixed inset-0 bg-navy-950/60 backdrop-blur-[2px]"
            onClick={() => {
              if (!isPending) {
                setArchiveTarget(null);
                setModalError(null);
              }
            }}
            aria-hidden="true"
          />
          <div
            ref={archiveDialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="archive-task-title"
            tabIndex={-1}
            className="relative z-10 max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-3xl border border-border bg-white p-6 shadow-2xl"
          >
            <h2 id="archive-task-title" className="text-lg font-extrabold text-navy-900">
              Archive household task?
            </h2>
            <p className="mt-2 text-xs leading-relaxed text-ink-500">
              Stops future scheduled runs for <strong>{archiveTarget.title}</strong>. Completed
              task history stays preserved.
            </p>
            {modalError && (
              <div
                role="alert"
                className="mt-3 flex items-center gap-2 rounded-xl border border-danger-100 bg-danger-50 px-3 py-2.5 text-xs font-medium text-danger-700"
              >
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>{modalError}</span>
              </div>
            )}
            <div className="mt-5 flex justify-end gap-2.5">
              <Button
                variant="outline"
                size="sm"
                disabled={isPending}
                onClick={() => {
                  setArchiveTarget(null);
                  setModalError(null);
                }}
              >
                Cancel
              </Button>
              <Button
                variant="danger"
                size="sm"
                disabled={isPending}
                onClick={() => handleArchive(archiveTarget.choreId)}
              >
                {isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : "Archive Task"}
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Edit Household Task Modal */}
      {editTarget && (
        <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4">
          <div
            className="fixed inset-0 bg-navy-950/60 backdrop-blur-[2px]"
            onClick={() => {
              if (!isPending) {
                setEditTarget(null);
                setModalError(null);
              }
            }}
            aria-hidden="true"
          />
          <div
            ref={editDialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="edit-task-title"
            tabIndex={-1}
            className="relative z-10 max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-t-3xl border border-border bg-white p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] shadow-2xl sm:rounded-3xl sm:p-6"
          >
            <div className="flex items-center justify-between border-b border-border pb-4">
              <h2 id="edit-task-title" className="text-lg font-extrabold text-navy-900">
                Edit Household Task
              </h2>
              <button
                type="button"
                disabled={isPending}
                onClick={() => {
                  setEditTarget(null);
                  setModalError(null);
                }}
                aria-label="Close"
                className="flex h-10 w-10 items-center justify-center rounded-xl text-ink-500 hover:bg-surface-subtle"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {modalError && (
              <div
                role="alert"
                className="mt-4 flex items-center gap-2 rounded-xl border border-danger-100 bg-danger-50 px-3 py-2.5 text-xs font-medium text-danger-700"
              >
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>{modalError}</span>
              </div>
            )}

            <form onSubmit={handleSaveEdit} className="mt-4 space-y-4">
              <div>
                <Label htmlFor="edit-task-name">Task Title</Label>
                <Input
                  id="edit-task-name"
                  maxLength={80}
                  value={editTitle}
                  onChange={(e) => setEditTitle(e.target.value)}
                  required
                />
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <Label htmlFor="edit-task-cat">Category</Label>
                  <Select
                    id="edit-task-cat"
                    value={editCategory}
                    onChange={(e) => setEditCategory(e.target.value as TaskCategoryValue)}
                  >
                    {TASK_CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>
                        {TASK_CATEGORY_META[cat].label}
                      </option>
                    ))}
                  </Select>
                </div>
                <div>
                  <Label htmlFor="edit-task-freq">Frequency</Label>
                  <Select
                    id="edit-task-freq"
                    value={editFrequency}
                    onChange={(e) => setEditFrequency(e.target.value as ChoreFrequencyValue)}
                  >
                    {CHORE_FREQUENCIES.map((freq) => (
                      <option key={freq} value={freq}>
                        {CHORE_FREQUENCY_LABELS[freq]}
                      </option>
                    ))}
                  </Select>
                </div>
              </div>
              <div className="space-y-2">
                <label className="flex items-center gap-2 text-xs font-semibold text-navy-900">
                  <input
                    type="checkbox"
                    checked={editRotationEnabled}
                    onChange={(e) => setEditRotationEnabled(e.target.checked)}
                    className="h-4 w-4 accent-royal-700"
                  />
                  Enable automatic rotation
                </label>
                {editRotationEnabled && (
                  <Select
                    aria-label="Rotation mode"
                    value={editRotationMode}
                    onChange={(e) =>
                      setEditRotationMode(e.target.value as ChoreRotationModeValue)
                    }
                  >
                    <option value="ROUND_ROBIN">Round-Robin</option>
                    <option value="FAIR_BALANCE">Fair Balance</option>
                  </Select>
                )}
              </div>
              <div>
                <Label>Rotation / Assigned Members</Label>
                <div className="grid grid-cols-2 gap-2">
                  {chores.members.map((m) => {
                    const active = editRotationOrder.includes(m.userId);
                    return (
                      <button
                        key={m.userId}
                        type="button"
                        aria-pressed={active}
                        onClick={() =>
                          setEditRotationOrder((prev) =>
                            prev.includes(m.userId)
                              ? prev.length > 1
                                ? prev.filter((id) => id !== m.userId)
                                : prev
                              : [...prev, m.userId]
                          )
                        }
                        className={cn(
                          "flex min-h-[38px] items-center justify-between rounded-xl border px-3 py-1.5 text-xs font-semibold cursor-pointer",
                          active
                            ? "border-royal-600 bg-sky-soft-50 text-royal-900"
                            : "border-border bg-white text-ink-500"
                        )}
                      >
                        <span className="truncate">{m.firstName}</span>
                        {active && <Check className="h-3.5 w-3.5 shrink-0 text-royal-700" />}
                      </button>
                    );
                  })}
                </div>
              </div>
              <div className="flex gap-2.5 pt-2">
                <Button
                  variant="outline"
                  className="flex-1"
                  disabled={isPending}
                  onClick={() => {
                    setEditTarget(null);
                    setModalError(null);
                  }}
                >
                  Cancel
                </Button>
                {uncertain && <Button variant="outline" type="button" onClick={finishUncertain}>Refresh status</Button>}
                <Button type="submit" className="flex-1" disabled={isPending || uncertain}>
                  {isPending && <Loader2 className="h-4 w-4 animate-spin" />} {stageLabel(writeStage, "Save Changes")}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
