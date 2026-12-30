import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  computeNextChoreDueDate,
  pickNextChoreAssignee,
} from "@/lib/chores/rotation";
import {
  decodeTaskMeta,
  deriveTaskLifecycleStatus,
  encodeTaskMeta,
  formatDueTime12h,
  inferTaskCategoryFromArea,
  isTaskActionDateReached,
  stripAssigneeFromEncodedNote,
} from "@/lib/chores/task-metadata";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
}));

const mockGetVerifiedSession = vi.fn();
const mockRequireRoomMember = vi.fn();
const mockIsAuthConfigured = vi.fn();
const mockGetDb = vi.fn();

vi.mock("@/lib/dal/auth", () => ({
  getVerifiedSessionForAction: (...args: unknown[]) => mockGetVerifiedSession(...args),
}));
vi.mock("@/lib/dal/rooms", () => ({
  requireRoomMember: (...args: unknown[]) => mockRequireRoomMember(...args),
}));
vi.mock("@/lib/env", () => ({
  isAuthConfigured: (...args: unknown[]) => mockIsAuthConfigured(...args),
}));
vi.mock("@/lib/db", async () => {
  const schema = await import("@/lib/db/schema");
  return {
    getDb: (...args: unknown[]) => mockGetDb(...args),
    schema,
  };
});

import {
  completeChoreOccurrenceAction,
  reassignChoreOccurrenceAction,
  reopenChoreOccurrenceAction,
  setChoreOccurrenceInProgressAction,
} from "@/features/chores/actions";
import { schema } from "@/lib/db";

describe("household tasks rotation, fairness, and recurring schedules", () => {
  it("computes next recurring due dates accurately including month-end clamping", () => {
    expect(computeNextChoreDueDate("2026-12-29", "DAILY")).toBe("2026-12-30");
    expect(computeNextChoreDueDate("2026-12-29", "ALTERNATE_DAYS")).toBe("2026-12-31");
    expect(computeNextChoreDueDate("2026-12-29", "WEEKLY")).toBe("2027-01-05");
    expect(computeNextChoreDueDate("2026-12-29", "BIWEEKLY")).toBe("2027-01-12");
    expect(computeNextChoreDueDate("2027-01-31", "MONTHLY")).toBe("2027-02-28");
    expect(computeNextChoreDueDate("2028-01-31", "MONTHLY")).toBe("2028-02-29");
  });

  it("rotates sequentially in ROUND_ROBIN mode and skips departed members", () => {
    const first = pickNextChoreAssignee({
      mode: "ROUND_ROBIN",
      rotationEnabled: true,
      rotationOrder: ["u1", "u2", "u3"],
      nextRotationIndex: 1,
      currentAssigneeId: "u1",
      activeMemberIds: ["u1", "u3"], // u2 left the room
      completionCounts: {},
    });
    expect(first.nextAssigneeId).toBe("u3");

    const manual = pickNextChoreAssignee({
      mode: "ROUND_ROBIN",
      rotationEnabled: false,
      rotationOrder: ["u1", "u2"],
      nextRotationIndex: 1,
      currentAssigneeId: "u1",
      activeMemberIds: ["u1", "u2"],
      completionCounts: {},
    });
    expect(manual.nextAssigneeId).toBe("u1");

    const manualDeparted = pickNextChoreAssignee({
      mode: "ROUND_ROBIN",
      rotationEnabled: false,
      rotationOrder: ["u1", "u2"],
      nextRotationIndex: 0,
      currentAssigneeId: "u1",
      activeMemberIds: ["u2"], // u1 left
      completionCounts: {},
    });
    expect(manualDeparted.nextAssigneeId).toBe("u2");
  });

  it("assigns the active member with fewest completions in FAIR_BALANCE mode", () => {
    const next = pickNextChoreAssignee({
      mode: "FAIR_BALANCE",
      rotationEnabled: true,
      rotationOrder: ["u1", "u2", "u3"],
      nextRotationIndex: 0,
      currentAssigneeId: "u1",
      activeMemberIds: ["u1", "u2", "u3"],
      completionCounts: { u1: 5, u2: 1, u3: 3 },
    });
    expect(next.nextAssigneeId).toBe("u2");

    // Skips departed member even if they had fewer completions
    const skipLeft = pickNextChoreAssignee({
      mode: "FAIR_BALANCE",
      rotationEnabled: true,
      rotationOrder: ["u1", "u2", "u3"],
      nextRotationIndex: 0,
      currentAssigneeId: "u1",
      activeMemberIds: ["u1", "u3"],
      completionCounts: { u1: 5, u2: 0, u3: 3 },
    });
    expect(skipLeft.nextAssigneeId).toBe("u3");
  });
});

describe("household task metadata and lifecycle status", () => {
  it("encodes and decodes structured metadata and falls back gracefully on legacy notes", () => {
    const encoded = encodeTaskMeta({
      description: "Buy milk, bread, and eggs",
      category: "GROCERY",
      priority: "HIGH",
      dueTime: "18:30",
      isRecurring: false,
      inProgress: true,
      assigneeIds: ["u1", "u2", "u1"],
      completionNote: "Done at BigBasket",
    });

    const decoded = decodeTaskMeta(encoded, "Other", "u1");
    expect(decoded).toEqual({
      description: "Buy milk, bread, and eggs",
      category: "GROCERY",
      priority: "HIGH",
      dueTime: "18:30",
      isRecurring: false,
      inProgress: true,
      assigneeIds: ["u1", "u2"],
      completionNote: "Done at BigBasket",
    });

    expect(formatDueTime12h("18:30")).toBe("6:30 PM");
    expect(formatDueTime12h("00:05")).toBe("12:05 AM");

    // Legacy free-text note fallback
    const legacy = decodeTaskMeta("Mopped floor", "Kitchen", "u3");
    expect(legacy.category).toBe("CLEANING");
    expect(legacy.priority).toBe("MEDIUM");
    expect(legacy.isRecurring).toBe(true);
    expect(legacy.assigneeIds).toEqual(["u3"]);
    expect(legacy.completionNote).toBe("Mopped floor");

    // Category inference
    expect(inferTaskCategoryFromArea("Garbage Bin")).toBe("GARBAGE");
    expect(inferTaskCategoryFromArea("AC Repair")).toBe("MAINTENANCE");
    expect(inferTaskCategoryFromArea("Dinner Prep")).toBe("COOKING");
  });

  it("strips departed assignees from encoded metadata without losing other fields", () => {
    const encoded = encodeTaskMeta({
      description: "Weekend deep clean",
      category: "CLEANING",
      priority: "HIGH",
      dueTime: "11:00",
      isRecurring: true,
      inProgress: true,
      assigneeIds: ["u1", "u2"],
      completionNote: "",
    });
    const updated = stripAssigneeFromEncodedNote(encoded, "Cleaning", "u1", "u2");
    expect(updated).not.toBeNull();
    expect(decodeTaskMeta(updated, "Cleaning", "u1")).toEqual({
      description: "Weekend deep clean",
      category: "CLEANING",
      priority: "HIGH",
      dueTime: "11:00",
      isRecurring: true,
      inProgress: true,
      assigneeIds: ["u1"],
      completionNote: "",
    });
  });

  it("derives UPCOMING, PENDING, IN_PROGRESS, COMPLETED, and OVERDUE states accurately", () => {
    expect(
      deriveTaskLifecycleStatus({
        dbStatus: "COMPLETED",
        dueDateYmd: "2026-12-01",
        dueTime: null,
        inProgress: false,
        todayYmd: "2026-12-29",
      })
    ).toBe("COMPLETED");

    expect(
      deriveTaskLifecycleStatus({
        dbStatus: "PENDING",
        dueDateYmd: "2026-12-28",
        dueTime: null,
        inProgress: true,
        todayYmd: "2026-12-29",
      })
    ).toBe("OVERDUE");

    // Same day past dueTime => OVERDUE
    expect(
      deriveTaskLifecycleStatus({
        dbStatus: "PENDING",
        dueDateYmd: "2026-12-29",
        dueTime: "09:00",
        inProgress: false,
        todayYmd: "2026-12-29",
        nowTimeIST: "10:30",
      })
    ).toBe("OVERDUE");

    // In progress before deadline
    expect(
      deriveTaskLifecycleStatus({
        dbStatus: "PENDING",
        dueDateYmd: "2026-12-30",
        dueTime: "18:00",
        inProgress: true,
        todayYmd: "2026-12-29",
        nowTimeIST: "10:30",
      })
    ).toBe("IN_PROGRESS");

    // Due tomorrow => PENDING
    expect(
      deriveTaskLifecycleStatus({
        dbStatus: "PENDING",
        dueDateYmd: "2026-12-30",
        dueTime: null,
        inProgress: false,
        todayYmd: "2026-12-29",
      })
    ).toBe("PENDING");

    // Due 5 days out => UPCOMING
    expect(
      deriveTaskLifecycleStatus({
        dbStatus: "PENDING",
        dueDateYmd: "2027-01-03",
        dueTime: null,
        inProgress: false,
        todayYmd: "2026-12-29",
      })
    ).toBe("UPCOMING");
  });
});

describe("household task server actions (lifecycle, RBAC, concurrency)", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-28T18:30:00Z")); // midnight IST Dec 29
    vi.clearAllMocks();
    mockIsAuthConfigured.mockReturnValue(true);
    mockGetVerifiedSession.mockResolvedValue({ user: { id: "u1", name: "Aarav" } });
    mockRequireRoomMember.mockResolvedValue({
      roomId: "room-1",
      roomName: "Indiranagar 3BHK",
      role: "MEMBER",
    });
  });

  afterEach(() => vi.useRealTimers());

  function makeTaskDb(opts?: {
    dueDate?: Date;
    isRecurring?: boolean;
    isActive?: boolean;
    status?: "PENDING" | "COMPLETED";
    assigneeIds?: string[];
    members?: { userId: string; name: string }[];
  }) {
    const assigneeIds = opts?.assigneeIds ?? ["u1", "u2"];
    const membersList = opts?.members ?? [
      { userId: "u1", name: "Aarav" },
      { userId: "u2", name: "Meera" },
      { userId: "u3", name: "Kabir" },
    ];
    const state = {
      occurrence: {
        id: "occ-1",
        choreId: "chore-1",
        roomId: "room-1",
        assignedToUserId: assigneeIds[0] ?? null,
        dueDate: opts?.dueDate ?? new Date("2026-12-29T06:30:00.000Z"),
        status: opts?.status ?? ("PENDING" as "PENDING" | "COMPLETED"),
        completedAt: opts?.status === "COMPLETED" ? new Date() : null,
        completedByUserId: opts?.status === "COMPLETED" ? "u1" : null,
        note: encodeTaskMeta({
          description: "Weekly kitchen deep clean",
          category: "CLEANING",
          priority: "HIGH",
          dueTime: "19:00",
          isRecurring: opts?.isRecurring ?? true,
          inProgress: false,
          assigneeIds,
          completionNote: "",
        }),
      },
      chore: {
        id: "chore-1",
        roomId: "room-1",
        title: "Kitchen Deep Clean",
        area: "Cleaning",
        frequency: "WEEKLY" as const,
        rotationEnabled: true,
        rotationMode: "ROUND_ROBIN" as const,
        rotationOrderJson: ["u1", "u2"],
        nextRotationIndex: 1,
        isActive: opts?.isActive ?? true,
      },
      spawned: [] as Record<string, unknown>[],
      notifications: [] as Record<string, unknown>[],
    };

    mockGetDb.mockReturnValue({
      transaction: async (fn: (tx: unknown) => Promise<unknown>) => {
        const tx = {
          select: () => ({
            from: (table: unknown) => {
              const query = {
                innerJoin: () => query,
                where: () => {
                  const rows =
                    table === schema.choreOccurrences
                      ? [
                          {
                            ...state.occurrence,
                            area: state.chore.area,
                            title: state.chore.title,
                            isActive: state.chore.isActive,
                          },
                        ]
                      : table === schema.chores
                        ? [state.chore]
                        : table === schema.roomMembers
                          ? membersList
                          : [];
                  return Object.assign(Promise.resolve(rows), {
                    limit: (n: number) => Object.assign(Promise.resolve(rows.slice(0, n)), { for: async () => rows.slice(0, n) }),
                    for: async () => rows,
                    orderBy: async () => rows,
                    groupBy: async () => [{ userId: "u1", total: 1 }],
                  });
                },
              };
              return query;
            },
          }),
          update: (table: unknown) => ({
            set: (patch: Record<string, unknown>) => ({
              where: () => {
                if (table === schema.choreOccurrences) {
                  if (patch.status === "COMPLETED") {
                    const ok = state.occurrence.status === "PENDING";
                    if (ok) Object.assign(state.occurrence, patch);
                    return { returning: async () => (ok ? [{ id: state.occurrence.id }] : []) };
                  }
                  if (patch.status === "PENDING") {
                    const ok = state.occurrence.status === "COMPLETED";
                    if (ok) Object.assign(state.occurrence, patch);
                    return { returning: async () => (ok ? [{ id: state.occurrence.id }] : []) };
                  }
                  Object.assign(state.occurrence, patch);
                  return { returning: async () => [{ id: state.occurrence.id }] };
                }
                return Promise.resolve([]);
              },
            }),
          }),
          insert: (table: unknown) => ({
            values: (vals: Record<string, unknown> | Record<string, unknown>[]) => {
              if (table === schema.choreOccurrences && !Array.isArray(vals)) {
                state.spawned.push(vals);
              } else if (table === schema.notifications) {
                if (Array.isArray(vals)) state.notifications.push(...vals);
                else state.notifications.push(vals);
              }
              return Object.assign(Promise.resolve(), {
                onConflictDoNothing: async () => undefined,
              });
            },
          }),
        };
        return fn(tx);
      },
    });
    return state;
  }

  it("blocks non-assigned member from completing or starting a task, allows co-assignee", async () => {
    const state = makeTaskDb({ assigneeIds: ["u1", "u2"] });

    // u3 is not assigned and not admin
    mockGetVerifiedSession.mockResolvedValue({ user: { id: "u3", name: "Kabir" } });
    const deniedProgress = await setChoreOccurrenceInProgressAction("room-1", "occ-1", true);
    expect(deniedProgress.ok).toBe(false);

    const deniedComplete = await completeChoreOccurrenceAction("room-1", "occ-1");
    expect(deniedComplete.ok).toBe(false);

    // u2 is a co-assignee -> allowed
    mockGetVerifiedSession.mockResolvedValue({ user: { id: "u2", name: "Meera" } });
    const started = await setChoreOccurrenceInProgressAction("room-1", "occ-1", true);
    expect(started.ok).toBe(true);
    expect(decodeTaskMeta(state.occurrence.note, "Cleaning", "u1").inProgress).toBe(true);

    const completed = await completeChoreOccurrenceAction("room-1", "occ-1", "All clean");
    expect(completed.ok).toBe(true);
    expect(state.occurrence.status).toBe("COMPLETED");
  });

  it("denies lifecycle actions to an owner who is not assigned, while retaining management", async () => {
    const state = makeTaskDb({ assigneeIds: ["u2"] });
    mockRequireRoomMember.mockResolvedValue({ roomId: "room-1", roomName: "Test", role: "OWNER" });
    mockGetVerifiedSession.mockResolvedValue({ user: { id: "u1", name: "Owner" } });
    expect((await setChoreOccurrenceInProgressAction("room-1","occ-1",true)).ok).toBe(false);
    expect((await completeChoreOccurrenceAction("room-1","occ-1")).ok).toBe(false);
    expect(state.occurrence.status).toBe("PENDING");
    // The existing reassign/reopen integration case covers management rights.
    expect(decodeTaskMeta(state.occurrence.note, "Cleaning", "u2").inProgress).toBe(false);
  });

  it("blocks early start and completion even for an owner; unlocks at midnight IST", async () => {
    const state = makeTaskDb({ dueDate: new Date("2026-12-30T06:30:00Z") });
    mockRequireRoomMember.mockResolvedValue({ roomId: "room-1", roomName: "Test", role: "OWNER" });
    expect((await setChoreOccurrenceInProgressAction("room-1", "occ-1", true)).ok).toBe(false);
    expect((await completeChoreOccurrenceAction("room-1", "occ-1")).ok).toBe(false);
    expect(state.occurrence.status).toBe("PENDING");
    vi.setSystemTime(new Date("2026-12-29T18:30:00Z"));
    expect((await setChoreOccurrenceInProgressAction("room-1", "occ-1", true)).ok).toBe(true);
    expect((await completeChoreOccurrenceAction("room-1", "occ-1")).ok).toBe(true);
  });

  it("uses calendar days, rejects invalid dates, and permits overdue actions", () => {
    expect(isTaskActionDateReached("2026-12-30", "2026-12-29")).toBe(false);
    expect(isTaskActionDateReached("2026-12-29", "2026-12-29")).toBe(true);
    expect(isTaskActionDateReached("2026-12-28", "2026-12-29")).toBe(true);
    expect(isTaskActionDateReached("2026-02-30", "2026-12-29")).toBe(false);
  });

  it("does not spawn a next occurrence for one-time tasks and blocks concurrent double completion", async () => {
    const oneTimeState = makeTaskDb({ isRecurring: false, assigneeIds: ["u1"] });
    const [r1, r2] = await Promise.all([
      completeChoreOccurrenceAction("room-1", "occ-1"),
      completeChoreOccurrenceAction("room-1", "occ-1"),
    ]);
    expect([r1.ok, r2.ok].filter(Boolean)).toHaveLength(1);
    expect(oneTimeState.spawned).toHaveLength(0);
  });

  it("restricts reopen and reassign to OWNER/ADMIN and preserves task metadata", async () => {
    const state = makeTaskDb({
      status: "COMPLETED",
      assigneeIds: ["u1"],
      members: [
        { userId: "u2", name: "Meera" },
        { userId: "u3", name: "Kabir" },
      ],
    });

    // Regular member blocked from reopening
    mockRequireRoomMember.mockResolvedValue(null);
    const denied = await reopenChoreOccurrenceAction("room-1", "occ-1");
    expect(denied.ok).toBe(false);
    expect(state.occurrence.status).toBe("COMPLETED");

    // Admin allowed to reopen and reassign while keeping metadata intact
    mockRequireRoomMember.mockResolvedValue({
      roomId: "room-1",
      roomName: "Indiranagar 3BHK",
      role: "ADMIN",
    });
    const reopened = await reopenChoreOccurrenceAction("room-1", "occ-1");
    expect(reopened.ok).toBe(true);
    expect(state.occurrence.status).toBe("PENDING");

    const reassigned = await reassignChoreOccurrenceAction("room-1", "occ-1", "u2", ["u2", "u3"]);
    expect(reassigned.ok).toBe(true);
    const metaAfter = decodeTaskMeta(state.occurrence.note, "Cleaning", "u2");
    expect(metaAfter.description).toBe("Weekly kitchen deep clean");
    expect(metaAfter.priority).toBe("HIGH");
    expect(metaAfter.dueTime).toBe("19:00");
    expect(metaAfter.assigneeIds).toEqual(["u2", "u3"]);
  });

  it("blocks reopening a completed occurrence whose parent schedule is archived", async () => {
    const archivedState = makeTaskDb({
      status: "COMPLETED",
      isActive: false,
      assigneeIds: ["u1"],
    });
    mockRequireRoomMember.mockResolvedValue({
      roomId: "room-1",
      roomName: "Indiranagar 3BHK",
      role: "OWNER",
    });
    const res = await reopenChoreOccurrenceAction("room-1", "occ-1");
    expect(res.ok).toBe(false);
    expect(res.message).toMatch(/archived household task schedule/i);
    expect(archivedState.occurrence.status).toBe("COMPLETED");
  });
});
