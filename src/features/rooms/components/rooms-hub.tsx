"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useDialogAccessibility } from "@/lib/hooks/use-dialog-accessibility";
import {
  AlertCircle,
  ArrowRight,
  Check,
  Home,
  Loader2,
  MapPin,
  Plus,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Input, Label, Select } from "@/components/ui/input";
import { LinkPendingArrow } from "@/components/ui/link-pending-indicator";
import { formatOrdinalDay } from "@/lib/bills/dates";
import {
  createRoomAction,
  joinRoomByInviteAction,
  setActiveRoomAction,
} from "@/features/rooms/actions";
import { ROOM_TYPES, type RoomTypeValue } from "@/features/rooms/schemas";
import type { UserRoomSummaryDTO } from "@/lib/dal/rooms";
import { formatINR } from "@/lib/money";

interface RoomsHubProps {
  rooms: UserRoomSummaryDTO[];
  activeRoomId: string | null;
  authConfigured: boolean;
}

export function RoomsHub({ rooms, activeRoomId, authConfigured }: RoomsHubProps) {
  const router = useRouter();
  const [createOpen, setCreateOpen] = useState(false);
  const [joinOpen, setJoinOpen] = useState(false);
  const [feedback, setFeedback] = useState<{
    tone: "success" | "error";
    text: string;
  } | null>(null);

  // Create form state
  const [name, setName] = useState("");
  const [type, setType] = useState<RoomTypeValue>("3BHK Apartment");
  const [city, setCity] = useState("Bengaluru");
  const [neighborhood, setNeighborhood] = useState("");
  const [rentCycleDay, setRentCycleDay] = useState("5");
  const [budgetRupees, setBudgetRupees] = useState("60000");
  const [createErrors, setCreateErrors] = useState<Record<string, string>>({});
  const [createFormError, setCreateFormError] = useState<string | null>(null);

  // Join form state
  const [inviteCode, setInviteCode] = useState("");
  const [joinError, setJoinError] = useState<string | null>(null);
  const [activatingRoomId, setActivatingRoomId] = useState<string | null>(null);

  const [isPending, startTransition] = useTransition();

  const resetCreateForm = () => {
    setName("");
    setType("3BHK Apartment");
    setCity("Bengaluru");
    setNeighborhood("");
    setRentCycleDay("5");
    setBudgetRupees("60000");
    setCreateErrors({});
    setCreateFormError(null);
  };

  const openCreateModal = () => {
    resetCreateForm();
    setCreateOpen(true);
  };

  const closeCreateModal = () => {
    setCreateOpen(false);
    resetCreateForm();
  };

  const openJoinModal = () => {
    setInviteCode("");
    setJoinError(null);
    setJoinOpen(true);
  };

  const closeJoinModal = () => {
    setJoinOpen(false);
    setInviteCode("");
    setJoinError(null);
  };

  const createDialogRef = useDialogAccessibility<HTMLDivElement>({
    open: createOpen,
    onClose: closeCreateModal,
    busy: isPending,
  });
  const joinDialogRef = useDialogAccessibility<HTMLDivElement>({
    open: joinOpen,
    onClose: closeJoinModal,
    busy: isPending,
  });

  const handleCreate = (event: React.FormEvent) => {
    event.preventDefault();
    setCreateErrors({});
    setCreateFormError(null);

    startTransition(async () => {
      const result = await createRoomAction({
        name,
        type,
        city,
        neighborhood,
        rentCycleDay: Number(rentCycleDay),
        monthlyBudgetRupees: Number(budgetRupees || 0),
      });

      if (!result.ok) {
        setCreateErrors(result.fieldErrors ?? {});
        setCreateFormError(result.message);
        return;
      }

      setCreateOpen(false);
      setName("");
      setNeighborhood("");
      setFeedback({ tone: "success", text: result.message });
      if (result.data?.roomId) {
        router.push(`/rooms/${result.data.roomId}`);
      }
    });
  };

  const handleJoin = (event: React.FormEvent) => {
    event.preventDefault();
    setJoinError(null);

    startTransition(async () => {
      const result = await joinRoomByInviteAction(inviteCode);
      if (!result.ok) {
        setJoinError(result.message);
        return;
      }

      setJoinOpen(false);
      setInviteCode("");
      setFeedback({ tone: "success", text: result.message });
      if (result.data?.roomId) {
        router.push(`/rooms/${result.data.roomId}`);
      }
    });
  };

  const handleSetActive = (roomId: string) => {
    setFeedback(null);
    setActivatingRoomId(roomId);
    startTransition(async () => {
      try {
        const result = await setActiveRoomAction(roomId);
        setFeedback({
          tone: result.ok ? "success" : "error",
          text: result.message,
        });
      } finally {
        setActivatingRoomId(null);
      }
    });
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Rooms & Members"
        description="Create your flat, PG, or hostel room, invite flatmates securely, and manage roles and house rules."
        badge={
          <Badge variant="default" className="tabular-nums">
            {rooms.length} {rooms.length === 1 ? "room" : "rooms"}
          </Badge>
        }
        actions={
          <>
            <Button
              variant="outline"
              size="sm"
              disabled={!authConfigured}
              onClick={() => {
                setJoinError(null);
                setJoinOpen(true);
              }}
            >
              <UserPlus className="h-4 w-4" />
              Join with Code
            </Button>
            <Button
              size="sm"
              disabled={!authConfigured}
              onClick={() => {
                setCreateFormError(null);
                setCreateErrors({});
                setCreateOpen(true);
              }}
            >
              <Plus className="h-4 w-4" />
              Create New Flat
            </Button>
          </>
        }
      />

      {feedback && (
        <div
          role={feedback.tone === "error" ? "alert" : "status"}
          className={`flex items-center gap-2.5 rounded-xl border px-4 py-2.5 text-xs font-medium ${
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
        </div>
      )}

      {rooms.length === 0 ? (
        <EmptyState
          icon={Home}
          title={
            authConfigured
              ? "Create or join your first flat"
              : "Database configuration required"
          }
          description={
            authConfigured
              ? "Set up a 2BHK, 3BHK, PG, or hostel room in seconds, or paste an invite code from your roommate to get started."
              : "Add DATABASE_URL and BETTER_AUTH_SECRET in .env.local to manage rooms."
          }
          action={
            authConfigured ? (
              <>
                <Button size="sm" onClick={openCreateModal}>
                  <Plus className="h-4 w-4" />
                  Create Flat
                </Button>
                <Button variant="outline" size="sm" onClick={openJoinModal}>
                  <UserPlus className="h-4 w-4" />
                  Join with Invite Code
                </Button>
              </>
            ) : undefined
          }
        />
      ) : (
        <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
          {rooms.map((room) => {
            const isActive = room.id === activeRoomId;
            return (
              <Card
                key={room.id}
                className={`flex flex-col justify-between transition-all hover:shadow-[var(--shadow-elevated)] ${
                  isActive
                    ? "border-royal-600 ring-1 ring-royal-600/20"
                    : "hover:border-sky-soft-300"
                }`}
              >
                <CardContent className="p-5 space-y-4">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge variant={isActive ? "royal" : "default"}>
                        {isActive ? "Active Flat" : room.type}
                      </Badge>
                      <Badge
                        variant={
                          room.role === "OWNER"
                            ? "navy"
                            : room.role === "ADMIN"
                              ? "default"
                              : "muted"
                        }
                      >
                        {room.role}
                      </Badge>
                    </div>
                  </div>

                  <div>
                    <h2 className="text-lg font-extrabold tracking-tight text-navy-900">
                      {room.name}
                    </h2>
                    <p className="mt-1 flex items-center gap-1.5 text-xs text-ink-500">
                      <MapPin className="h-3.5 w-3.5 shrink-0 text-royal-700" />
                      <span>
                        {room.neighborhood ? `${room.neighborhood}, ` : ""}
                        {room.city}
                      </span>
                    </p>
                  </div>

                  <div className="grid grid-cols-2 gap-3 rounded-xl bg-surface-muted p-3">
                    <div>
                      <p className="text-[11px] font-medium text-ink-500">Members</p>
                      <p className="mt-0.5 flex items-center gap-1.5 text-sm font-bold text-navy-900 tabular-nums">
                        <Users className="h-3.5 w-3.5 text-royal-700" />
                        {room.memberCount}
                      </p>
                    </div>
                    <div>
                      <p className="text-[11px] font-medium text-ink-500">Monthly Budget</p>
                      <p className="mt-0.5 text-sm font-bold text-navy-900 tabular-nums">
                        {formatINR(room.monthlyBudgetPaise)}
                      </p>
                    </div>
                  </div>

                  <p className="text-[11px] text-ink-500">
                    Rent cycle day:{" "}
                    <strong className="text-navy-900">
                      {formatOrdinalDay(room.rentCycleDay)}
                    </strong>{" "}
                    of each month
                  </p>

                  <div className="flex items-center gap-2 pt-1">
                    <Link
                      href={`/rooms/${encodeURIComponent(room.id)}`}
                      className="inline-flex h-10 flex-1 items-center justify-center gap-1.5 rounded-xl bg-navy-900 px-3 text-xs font-semibold text-white transition-colors hover:bg-navy-800"
                    >
                      Manage Room
                      <LinkPendingArrow>
                        <ArrowRight className="h-3.5 w-3.5" />
                      </LinkPendingArrow>
                    </Link>
                    {!isActive && (
                      <Button
                        variant="outline"
                        size="sm"
                        className="h-10"
                        disabled={activatingRoomId === room.id}
                        onClick={() => handleSetActive(room.id)}
                      >
                        {activatingRoomId === room.id ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          "Set Active"
                        )}
                      </Button>
                    )}
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      {/* Create Room Modal */}
      {createOpen && (
        <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4">
          <div
            className="fixed inset-0 bg-navy-950/60 backdrop-blur-[2px]"
            onClick={() => {
              if (!isPending) closeCreateModal();
            }}
            aria-hidden="true"
          />
          <div
            ref={createDialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="create-room-title"
            tabIndex={-1}
            className="relative z-10 max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-t-3xl border border-border bg-white p-5 shadow-2xl sm:rounded-3xl sm:p-6"
          >
            <div className="flex items-center justify-between border-b border-border pb-4">
              <div>
                <h2 id="create-room-title" className="text-lg font-extrabold text-navy-900">
                  Create a New Flat
                </h2>
                <p className="text-xs text-ink-500">
                  You&apos;ll be assigned as the Owner and can invite flatmates anytime.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  if (!isPending) closeCreateModal();
                }}
                aria-label="Close modal"
                className="flex h-10 w-10 items-center justify-center rounded-xl text-ink-500 hover:bg-surface-subtle"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {createFormError && (
              <div
                role="alert"
                className="mt-4 flex items-center gap-2 rounded-xl border border-danger-100 bg-danger-50 px-3 py-2 text-xs font-medium text-danger-600"
              >
                <AlertCircle className="h-4 w-4 shrink-0" />
                {createFormError}
              </div>
            )}

            <form onSubmit={handleCreate} className="mt-4 space-y-4">
              <div>
                <Label htmlFor="room-name">Flat / Room Name</Label>
                <Input
                  id="room-name"
                  placeholder="e.g., Indiranagar 3BHK"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  required
                />
                {createErrors.name && (
                  <p className="mt-1 text-xs text-danger-600">{createErrors.name}</p>
                )}
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <Label htmlFor="room-type">Property Type</Label>
                  <Select
                    id="room-type"
                    value={type}
                    onChange={(e) => setType(e.target.value as RoomTypeValue)}
                  >
                    {ROOM_TYPES.map((option) => (
                      <option key={option} value={option}>
                        {option}
                      </option>
                    ))}
                  </Select>
                </div>
                <div>
                  <Label htmlFor="room-city">City</Label>
                  <Input
                    id="room-city"
                    placeholder="Bengaluru"
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    required
                  />
                  {createErrors.city && (
                    <p className="mt-1 text-xs text-danger-600">{createErrors.city}</p>
                  )}
                </div>
              </div>

              <div>
                <Label htmlFor="room-neighborhood">Neighborhood / Area (optional)</Label>
                <Input
                  id="room-neighborhood"
                  placeholder="e.g., 4th Block, Koramangala"
                  value={neighborhood}
                  onChange={(e) => setNeighborhood(e.target.value)}
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <Label htmlFor="room-rent-day">Rent Cycle Day (1–28)</Label>
                  <Input
                    id="room-rent-day"
                    type="number"
                    min={1}
                    max={28}
                    value={rentCycleDay}
                    onChange={(e) => setRentCycleDay(e.target.value)}
                    required
                  />
                  {createErrors.rentCycleDay && (
                    <p className="mt-1 text-xs text-danger-600">{createErrors.rentCycleDay}</p>
                  )}
                </div>
                <div>
                  <Label htmlFor="room-budget">Monthly Budget (₹)</Label>
                  <Input
                    id="room-budget"
                    type="number"
                    min={0}
                    step="1"
                    className="tabular-nums"
                    value={budgetRupees}
                    onChange={(e) => setBudgetRupees(e.target.value)}
                  />
                  {createErrors.monthlyBudgetRupees && (
                    <p className="mt-1 text-xs text-danger-600">
                      {createErrors.monthlyBudgetRupees}
                    </p>
                  )}
                </div>
              </div>

              <div className="flex gap-2.5 pt-2">
                <Button
                  variant="outline"
                  className="flex-1"
                  disabled={isPending}
                  onClick={closeCreateModal}
                >
                  Cancel
                </Button>
                <Button type="submit" className="flex-1" disabled={isPending}>
                  {isPending ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Creating...
                    </>
                  ) : (
                    <>
                      <Plus className="h-4 w-4" />
                      Create Flat
                    </>
                  )}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Join Room Modal */}
      {joinOpen && (
        <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4">
          <div
            className="fixed inset-0 bg-navy-950/60 backdrop-blur-[2px]"
            onClick={() => {
              if (!isPending) closeJoinModal();
            }}
            aria-hidden="true"
          />
          <div
            ref={joinDialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="join-room-title"
            tabIndex={-1}
            className="relative z-10 max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-t-3xl border border-border bg-white p-5 shadow-2xl sm:rounded-3xl sm:p-6"
          >
            <div className="flex items-center justify-between border-b border-border pb-4">
              <div>
                <h2 id="join-room-title" className="text-lg font-extrabold text-navy-900">
                  Join with Invite Code
                </h2>
                <p className="text-xs text-ink-500">
                  Ask your flat&apos;s Owner or Admin for an active invite code.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  if (!isPending) closeJoinModal();
                }}
                aria-label="Close modal"
                className="flex h-10 w-10 items-center justify-center rounded-xl text-ink-500 hover:bg-surface-subtle"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {joinError && (
              <div
                role="alert"
                className="mt-4 flex items-center gap-2 rounded-xl border border-danger-100 bg-danger-50 px-3 py-2 text-xs font-medium text-danger-600"
              >
                <AlertCircle className="h-4 w-4 shrink-0" />
                {joinError}
              </div>
            )}

            <form onSubmit={handleJoin} className="mt-4 space-y-4">
              <div>
                <Label htmlFor="invite-code-input">Invite Code</Label>
                <Input
                  id="invite-code-input"
                  placeholder="RF-XXXX-XXXX"
                  className="font-mono uppercase tracking-wider"
                  value={inviteCode}
                  onChange={(e) => setInviteCode(e.target.value)}
                  required
                />
              </div>

              <div className="flex gap-2.5">
                <Button
                  variant="outline"
                  className="flex-1"
                  disabled={isPending}
                  onClick={closeJoinModal}
                >
                  Cancel
                </Button>
                <Button type="submit" className="flex-1" disabled={isPending}>
                  {isPending ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Joining...
                    </>
                  ) : (
                    "Join Flat"
                  )}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
