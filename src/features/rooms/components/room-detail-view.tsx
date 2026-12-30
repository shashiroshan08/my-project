"use client";

import { useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useDialogAccessibility } from "@/lib/hooks/use-dialog-accessibility";
import {
  AlertCircle,
  Archive,
  ArrowLeft,
  Check,
  Clock,
  Copy,
  Crown,
  KeyRound,
  Loader2,
  LogOut,
  Mail,
  MapPin,
  Pencil,
  Plus,
  Shield,
  Trash2,
  UserMinus,
  Wallet,
  X,
} from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Avatar } from "@/components/ui/avatar";
import { Button, buttonVariants } from "@/components/ui/button";
import { PickerInput } from "@/components/ui/picker-input";
import { Input, Label, Select } from "@/components/ui/input";
import { formatOrdinalDay } from "@/lib/bills/dates";
import {
  archiveRoomAction,
  createInviteAction,
  leaveRoomAction,
  removeMemberAction,
  revokeInviteAction,
  transferOwnershipAction,
  updateMemberRoleAction,
  updateRoomAction,
} from "@/features/rooms/actions";
import {
  INVITE_DEFAULT_EXPIRY_DAYS,
  INVITE_DEFAULT_MAX_USES,
  ROOM_TYPES,
  type RoomTypeValue,
} from "@/features/rooms/schemas";
import type { RoomDetailDTO } from "@/lib/dal/rooms";
import { formatINR } from "@/lib/money";
import { HouseholdTools } from "./household-tools";
import { HouseholdCalculators } from "./household-calculators";

function formatIST(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Asia/Kolkata",
  }).format(date);
}

export function RoomDetailView({ room }: { room: RoomDetailDTO }) {
  const router = useRouter();
  const isOwner = room.currentUserRole === "OWNER";
  const canManage = isOwner || room.currentUserRole === "ADMIN";

  const [feedback, setFeedback] = useState<{
    tone: "success" | "error";
    text: string;
  } | null>(null);
  const [isPending, startTransition] = useTransition();

  // Edit room modal state
  const [activitySearch,setActivitySearch]=useState("");
  const activityTerm=activitySearch.trim().toLowerCase();
  const filteredActivity=room.activity.filter(entry=>!activityTerm||[entry.summary,entry.actorName,entry.action].join(" ").toLowerCase().includes(activityTerm));
  const [editOpen, setEditOpen] = useState(false);
  const [editName, setEditName] = useState(room.name);
  const [editType, setEditType] = useState<RoomTypeValue>(room.type);
  const [editCity, setEditCity] = useState(room.city);
  const [editNeighborhood, setEditNeighborhood] = useState(room.neighborhood);
  const [editRentDay, setEditRentDay] = useState(String(room.rentCycleDay));
  const [editBillingStartDate, setEditBillingStartDate] = useState(room.billingStartDate);
  const [editBudget, setEditBudget] = useState(
    String(Math.round(room.monthlyBudgetPaise / 100))
  );
  const ruleIdSeqRef = useRef(0);
  const makeRuleEntry = (text: string) => ({
    id: `rule-${++ruleIdSeqRef.current}`,
    text,
  });
  const [editRules, setEditRules] = useState<{ id: string; text: string }[]>(() =>
    room.rules.map((text, idx) => ({ id: `rule-init-${idx}`, text }))
  );
  const [newRuleText, setNewRuleText] = useState("");

  // Invite creation state
  const [expiryDays, setExpiryDays] = useState(String(INVITE_DEFAULT_EXPIRY_DAYS));
  const [maxUses, setMaxUses] = useState(String(INVITE_DEFAULT_MAX_USES));
  const [createdInvite, setCreatedInvite] = useState<{
    code: string;
    shareUrl: string;
    expiresAt: string;
  } | null>(null);
  const [copiedKey, setCopiedKey] = useState<"code" | "link" | null>(null);

  // Explicit confirmation dialog state
  const [confirmState, setConfirmState] = useState<
    | { kind: "REMOVE"; userId: string; name: string }
    | { kind: "TRANSFER"; userId: string; name: string }
    | { kind: "LEAVE" }
    | { kind: "ARCHIVE" }
    | null
  >(null);

  const [editError, setEditError] = useState<string | null>(null);
  const [confirmError, setConfirmError] = useState<string | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const openEditModal = () => {
    setEditName(room.name);
    setEditType(room.type);
    setEditCity(room.city);
    setEditNeighborhood(room.neighborhood);
    setEditRentDay(String(room.rentCycleDay));
    setEditBillingStartDate(room.billingStartDate);
    setEditBudget(String(Math.round(room.monthlyBudgetPaise / 100)));
    setEditRules(room.rules.map((text) => makeRuleEntry(text)));
    setNewRuleText("");
    setEditError(null);
    setEditOpen(true);
  };

  const editDialogRef = useDialogAccessibility<HTMLDivElement>({
    open: editOpen,
    onClose: () => {
      setEditOpen(false);
      setEditError(null);
    },
    busy: isPending,
  });
  const confirmDialogRef = useDialogAccessibility<HTMLDivElement>({
    open: Boolean(confirmState),
    onClose: () => {
      setConfirmState(null);
      setConfirmError(null);
    },
    busy: isPending,
  });

  const copyText = async (value: string, key: "code" | "link") => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      setFeedback({ tone: "error", text: "Clipboard copy blocked. Select and copy manually." });
    }
  };

  const handleSaveRoom = (event: React.FormEvent) => {
    event.preventDefault();
    setFeedback(null);
    setEditError(null);
    setBusyKey("edit");
    const cleanRules = editRules.map((r) => r.text.trim()).filter(Boolean);

    startTransition(async () => {
      try {
        const result = await updateRoomAction({
          roomId: room.id,
          name: editName,
          type: editType,
          city: editCity,
          neighborhood: editNeighborhood,
          rentCycleDay: Number(editRentDay),
          billingStartDate: editBillingStartDate || undefined,
          monthlyBudgetRupees: Number(editBudget || 0),
          rules: cleanRules,
        });

        if (result.ok) {
          setFeedback({ tone: "success", text: result.message });
          setEditOpen(false);
          setEditError(null);
        } else {
          setEditError(result.message);
        }
      } finally {
        setBusyKey(null);
      }
    });
  };

  const handleCreateInvite = (event: React.FormEvent) => {
    event.preventDefault();
    setFeedback(null);
    setBusyKey("invite");
    startTransition(async () => {
      try {
        const result = await createInviteAction({
          roomId: room.id,
          expiryDays: Number(expiryDays),
          maxUses: Number(maxUses),
        });

        setFeedback({ tone: result.ok ? "success" : "error", text: result.message });
        if (result.ok && result.data) {
          setCreatedInvite({
            code: result.data.code,
            shareUrl: result.data.shareUrl,
            expiresAt: result.data.expiresAt,
          });
        }
      } finally {
        setBusyKey(null);
      }
    });
  };

  const handleRevokeInvite = (inviteId: string) => {
    setFeedback(null);
    setBusyKey(`revoke:${inviteId}`);
    startTransition(async () => {
      try {
        const result = await revokeInviteAction(room.id, inviteId);
        setFeedback({ tone: result.ok ? "success" : "error", text: result.message });
      } finally {
        setBusyKey(null);
      }
    });
  };

  const handleRoleChange = (targetUserId: string, role: "ADMIN" | "MEMBER") => {
    setFeedback(null);
    setBusyKey(`role:${targetUserId}`);
    startTransition(async () => {
      try {
        const result = await updateMemberRoleAction(room.id, targetUserId, role);
        setFeedback({ tone: result.ok ? "success" : "error", text: result.message });
      } finally {
        setBusyKey(null);
      }
    });
  };

  const handleConfirm = () => {
    if (!confirmState) return;
    const action = confirmState;
    setFeedback(null);
    setConfirmError(null);
    setBusyKey("confirm");

    startTransition(async () => {
      try {
        if (action.kind === "REMOVE") {
          const result = await removeMemberAction(room.id, action.userId);
          if (!result.ok) {
            setConfirmError(result.message);
            return;
          }
          setConfirmState(null);
          setFeedback({ tone: "success", text: result.message });
        } else if (action.kind === "TRANSFER") {
          const result = await transferOwnershipAction(room.id, action.userId);
          if (!result.ok) {
            setConfirmError(result.message);
            return;
          }
          setConfirmState(null);
          setFeedback({ tone: "success", text: result.message });
        } else if (action.kind === "LEAVE") {
          const result = await leaveRoomAction(room.id);
          if (!result.ok) {
            setConfirmError(result.message);
            return;
          }
          setConfirmState(null);
          router.push("/rooms");
        } else if (action.kind === "ARCHIVE") {
          const result = await archiveRoomAction(room.id);
          if (!result.ok) {
            setConfirmError(result.message);
            return;
          }
          setConfirmState(null);
          router.push("/rooms");
        }
      } finally {
        setBusyKey(null);
      }
    });
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title={room.name}
        description={`${room.neighborhood ? `${room.neighborhood}, ` : ""}${room.city} · ${room.type}`}
        badge={<Badge variant={isOwner ? "navy" : canManage ? "royal" : "muted"}>{room.currentUserRole}</Badge>}
        actions={
          <>
            <Link
              href="/rooms"
              className={buttonVariants({ variant: "outline", size: "sm" })}
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              All Rooms
            </Link>
            {canManage && (
              <Button variant="secondary" size="sm" onClick={openEditModal}>
                <Pencil className="h-3.5 w-3.5" />
                Edit Room
              </Button>
            )}
            {!isOwner ? (
              <Button
                variant="danger"
                size="sm"
                disabled={isPending}
                onClick={() => setConfirmState({ kind: "LEAVE" })}
              >
                <LogOut className="h-3.5 w-3.5" />
                Leave Flat
              </Button>
            ) : (
              <Button
                variant="danger"
                size="sm"
                disabled={isPending}
                onClick={() => setConfirmState({ kind: "ARCHIVE" })}
              >
                <Archive className="h-3.5 w-3.5" />
                Archive Flat
              </Button>
            )}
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

      {/* Summary Banner */}
      <Card className="border-accent-border bg-surface text-ink-900">
        <CardContent className="grid gap-4 p-5 sm:grid-cols-3 sm:p-6">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-accent-ink">
              Location
            </p>
            <p className="mt-1 flex items-center gap-1.5 text-sm font-bold">
              <MapPin className="h-4 w-4 text-accent-ink" />
              {room.neighborhood ? `${room.neighborhood}, ` : ""}
              {room.city}
            </p>
          </div>
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-accent-ink">
              Monthly Budget
            </p>
            <p className="mt-1 text-xl font-extrabold tabular-nums">
              {formatINR(room.monthlyBudgetPaise)}
            </p>
          </div>
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-accent-ink">
              Rent Cycle &amp; Members
            </p>
            <p className="mt-1 text-sm font-bold">
              {formatOrdinalDay(room.rentCycleDay)} of month · Billing starts{" "}
              {room.billingStartDate} · {room.members.length}{" "}
              {room.members.length === 1 ? "member" : "members"}
            </p>
          </div>
        </CardContent>
      </Card>

      <HouseholdCalculators key={room.id} members={room.members} />
      <HouseholdTools key={room.id+":"+room.members.find(m=>m.isCurrentUser)?.userId} room={room} />

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Members Roster */}
        <Card className="lg:col-span-7">
          <CardHeader>
            <div>
              <CardTitle>Members ({room.members.length})</CardTitle>
              <CardDescription>
                Strict role permissions govern invites, edits, and removals
              </CardDescription>
            </div>
            <Shield className="h-4 w-4 text-royal-700" />
          </CardHeader>
          <CardContent className="space-y-3">
            {room.members.map((member) => {
              const canRemove =
                !member.isCurrentUser &&
                member.role !== "OWNER" &&
                (isOwner || (room.currentUserRole === "ADMIN" && member.role === "MEMBER"));

              return (
                <div
                  key={member.id}
                  className="flex flex-col gap-3 rounded-xl border border-border bg-surface-muted/60 p-3.5 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <Avatar
                      name={member.name}
                      size="md"
                      colorClass={
                        member.role === "OWNER"
                          ? "bg-navy-900 text-sky-soft-100"
                          : member.role === "ADMIN"
                            ? "bg-royal-700 text-white"
                            : "bg-sky-soft-100 text-navy-900"
                      }
                    />
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-sm font-bold text-navy-900">{member.name}</p>
                        {member.isCurrentUser && <Badge variant="default">You</Badge>}
                        <Badge
                          variant={
                            member.role === "OWNER"
                              ? "navy"
                              : member.role === "ADMIN"
                                ? "royal"
                                : "muted"
                          }
                        >
                          {member.role}
                        </Badge>
                      </div>
                      <p className="mt-0.5 flex items-center gap-1.5 truncate text-xs text-ink-500">
                        <Mail className="h-3 w-3 shrink-0" />
                        <span className="truncate">{member.email}</span>
                      </p>
                      {(member.upiId || member.occupation) && (
                        <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-ink-500">
                          {member.occupation && <span>{member.occupation}</span>}
                          {member.upiId && (
                            <span className="inline-flex items-center gap-1 font-medium text-royal-700">
                              <Wallet className="h-3 w-3" />
                              {member.upiId}
                            </span>
                          )}
                        </p>
                      )}
                    </div>
                  </div>

                  {!member.isCurrentUser && (isOwner || canRemove) && (
                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      {isOwner && member.role !== "OWNER" && (
                        <>
                          <Button
                            variant="outline"
                            size="sm"
                            className="h-9 text-xs sm:h-8"
                            disabled={busyKey === `role:${member.userId}`}
                            onClick={() =>
                              handleRoleChange(
                                member.userId,
                                member.role === "ADMIN" ? "MEMBER" : "ADMIN"
                              )
                            }
                          >
                            {busyKey === `role:${member.userId}` ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : member.role === "ADMIN" ? (
                              "Make Member"
                            ) : (
                              "Make Admin"
                            )}
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-9 px-2.5 text-xs text-navy-900 sm:h-8"
                            disabled={isPending}
                            onClick={() => {
                              setConfirmError(null);
                              setConfirmState({
                                kind: "TRANSFER",
                                userId: member.userId,
                                name: member.name,
                              });
                            }}
                          >
                            <Crown className="h-3.5 w-3.5 text-warning-700" />
                            Transfer
                          </Button>
                        </>
                      )}
                      {canRemove && (
                        <Button
                          variant="danger"
                          size="sm"
                          className="h-9 px-2.5 text-xs sm:h-8"
                          disabled={isPending}
                          onClick={() => {
                            setConfirmError(null);
                            setConfirmState({
                              kind: "REMOVE",
                              userId: member.userId,
                              name: member.name,
                            });
                          }}
                        >
                          <UserMinus className="h-3.5 w-3.5" />
                          Remove
                        </Button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </CardContent>
        </Card>

        {/* Right Column: House Rules & Invites */}
        <div className="space-y-6 lg:col-span-5">
          {canManage && (
            <Card className="border-sky-soft-200">
              <CardHeader>
                <div>
                  <CardTitle className="flex items-center gap-2">
                    <KeyRound className="h-4 w-4 text-royal-700" />
                    Invite Roommates
                  </CardTitle>
                  <CardDescription>
                    Codes are SHA-256 hashed in the database and shown once on creation
                  </CardDescription>
                </div>
              </CardHeader>
              <CardContent className="space-y-4">
                <form onSubmit={handleCreateInvite} className="space-y-3">
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <Label htmlFor="inv-days">Expiry (1–30 days)</Label>
                      <Input
                        id="inv-days"
                        type="number"
                        min={1}
                        max={30}
                        value={expiryDays}
                        onChange={(e) => setExpiryDays(e.target.value)}
                        required
                      />
                    </div>
                    <div>
                      <Label htmlFor="inv-uses">Max Uses (1–20)</Label>
                      <Input
                        id="inv-uses"
                        type="number"
                        min={1}
                        max={20}
                        value={maxUses}
                        onChange={(e) => setMaxUses(e.target.value)}
                        required
                      />
                    </div>
                  </div>
                  <Button type="submit" size="sm" className="h-10 w-full" disabled={busyKey === "invite"}>
                    {busyKey === "invite" ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Plus className="h-4 w-4" />
                    )}
                    Generate Invite Code
                  </Button>
                </form>

                {createdInvite && (
                  <div className="space-y-2.5 rounded-2xl border border-royal-500/30 bg-sky-soft-50 p-3.5">
                    <p className="text-[11px] font-bold uppercase tracking-wider text-royal-800">
                      Copy Now — Shown Once
                    </p>
                    <div className="flex items-center justify-between gap-2 rounded-xl bg-white px-3 py-2 border border-sky-soft-200">
                      <code className="font-mono text-sm font-bold tracking-wider text-navy-900">
                        {createdInvite.code}
                      </code>
                      <Button
                        variant="secondary"
                        size="sm"
                        className="h-7 px-2.5 text-[11px]"
                        onClick={() => void copyText(createdInvite.code, "code")}
                      >
                        {copiedKey === "code" ? (
                          <Check className="h-3.5 w-3.5" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" />
                        )}
                        {copiedKey === "code" ? "Copied" : "Code"}
                      </Button>
                    </div>
                    <Button
                      variant="outline"
                      size="sm"
                      className="h-8 w-full text-xs"
                      onClick={() => void copyText(createdInvite.shareUrl, "link")}
                    >
                      {copiedKey === "link" ? (
                        <Check className="h-3.5 w-3.5" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                      {copiedKey === "link" ? "Invite Link Copied" : "Copy Shareable Link"}
                    </Button>
                  </div>
                )}

                {room.invites.length > 0 && (
                  <div className="space-y-2 pt-2 border-t border-border">
                    <p className="text-[11px] font-bold uppercase tracking-wider text-ink-500">
                      Invite History
                    </p>
                    {room.invites.map((inv) => {
                      const active = !inv.revokedAt && !inv.isExpired && !inv.isExhausted;
                      return (
                        <div
                          key={inv.id}
                          className="flex items-center justify-between gap-2 rounded-xl border border-border bg-surface-muted/60 px-3 py-2 text-xs"
                        >
                          <div className="min-w-0">
                            <p className="font-mono font-bold text-navy-900">
                              RF-••••-{inv.codeHint}
                            </p>
                            <p className="text-[11px] text-ink-500 tabular-nums">
                              {inv.useCount}/{inv.maxUses} used · Exp {formatIST(inv.expiresAt)}
                            </p>
                          </div>
                          {active ? (
                            <Button
                              variant="danger"
                              size="sm"
                              className="h-7 px-2 text-[11px]"
                              disabled={isPending}
                              onClick={() => handleRevokeInvite(inv.id)}
                            >
                              Revoke
                            </Button>
                          ) : (
                            <Badge variant="muted">
                              {inv.revokedAt
                                ? "Revoked"
                                : inv.isExpired
                                  ? "Expired"
                                  : "Full"}
                            </Badge>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </CardContent>
            </Card>
          )}

          <Card>
            <CardHeader>
              <div>
                <CardTitle>House Rules</CardTitle>
                <CardDescription>Shared flat guidelines visible to every member</CardDescription>
              </div>
            </CardHeader>
            <CardContent className="space-y-2.5">
              {room.rules.length === 0 ? (
                <p className="text-xs text-ink-500">
                  No house rules added yet.
                  {canManage ? " Use Edit Room to add shared guidelines." : ""}
                </p>
              ) : (
                room.rules.map((rule, idx) => (
                  <div
                    key={`${idx}-${rule}`}
                    className="flex items-start gap-3 rounded-xl border border-border bg-surface-muted/60 p-3"
                  >
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-sky-soft-100 font-mono text-xs font-bold text-royal-800">
                      {idx + 1}
                    </span>
                    <p className="text-xs leading-relaxed text-ink-700">{rule}</p>
                  </div>
                ))
              )}
            </CardContent>
          </Card>
        </div>
      </div>

      {/* Activity Log */}
      <Card>
        <CardHeader>
          <div>
            <CardTitle className="flex items-center gap-2">
              <Clock className="h-4 w-4 text-royal-700" />
              Recent Activity
            </CardTitle>
            <CardDescription>Latest 25 events, including expense, bill, task, settlement and room updates.</CardDescription>
          </div>
        </CardHeader>
        <CardContent className="space-y-2">
          <Input type="search" aria-label="Search activity" placeholder="Search action, member or detail..." value={activitySearch} onChange={e=>setActivitySearch(e.target.value)} />
          {filteredActivity.length === 0 ? (
            <p className="text-xs text-ink-500">{room.activity.length?"No matching activity.":"No activity recorded yet."}</p>
          ) : (
            filteredActivity.map((entry) => (
              <div
                key={entry.id}
                className="flex flex-col gap-1 rounded-xl border border-border/70 bg-surface-muted/40 px-3.5 py-2.5 sm:flex-row sm:items-center sm:justify-between"
              >
                <p className="text-xs font-medium text-navy-900">{entry.summary}</p>
                <span className="shrink-0 text-[11px] text-ink-400">
                  {formatIST(entry.createdAt)}
                </span>
              </div>
            ))
          )}
        </CardContent>
      </Card>

      {/* Edit Room Modal */}
      {editOpen && (
        <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4">
          <div
            className="fixed inset-0 bg-navy-950/60 backdrop-blur-[2px]"
            onClick={() => {
              if (!isPending) setEditOpen(false);
            }}
            aria-hidden="true"
          />
          <div
            ref={editDialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="edit-room-title"
            tabIndex={-1}
            className="relative z-10 max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-t-3xl border border-border bg-white p-5 shadow-2xl sm:rounded-3xl sm:p-6"
          >
            <div className="flex items-center justify-between border-b border-border pb-4">
              <h2 id="edit-room-title" className="text-lg font-extrabold text-navy-900">Edit Room &amp; House Rules</h2>
              <button
                type="button"
                onClick={() => {
                  if (!isPending) setEditOpen(false);
                }}
                aria-label="Close modal"
                className="flex h-10 w-10 items-center justify-center rounded-xl text-ink-500 hover:bg-surface-subtle"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {editError && (
              <div
                role="alert"
                className="mt-4 flex items-center gap-2 rounded-xl border border-danger-100 bg-danger-50 px-3 py-2.5 text-xs font-medium text-danger-700"
              >
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>{editError}</span>
              </div>
            )}

            <form onSubmit={handleSaveRoom} className="mt-4 space-y-4">
              <div>
                <Label htmlFor="edit-name">Flat Name</Label>
                <Input
                  id="edit-name"
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  required
                />
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <Label htmlFor="edit-type">Property Type</Label>
                  <Select
                    id="edit-type"
                    value={editType}
                    onChange={(e) => setEditType(e.target.value as RoomTypeValue)}
                  >
                    {ROOM_TYPES.map((option) => (
                      <option key={option} value={option}>
                        {option}
                      </option>
                    ))}
                  </Select>
                </div>
                <div>
                  <Label htmlFor="edit-city">City</Label>
                  <Input
                    id="edit-city"
                    value={editCity}
                    onChange={(e) => setEditCity(e.target.value)}
                    required
                  />
                </div>
              </div>
              <div>
                <Label htmlFor="edit-neighborhood">Neighborhood</Label>
                <Input
                  id="edit-neighborhood"
                  value={editNeighborhood}
                  onChange={(e) => setEditNeighborhood(e.target.value)}
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <Label htmlFor="edit-rent-day">Rent Cycle Day (1–28)</Label>
                  <Input
                    id="edit-rent-day"
                    type="number"
                    min={1}
                    max={28}
                    value={editRentDay}
                    onChange={(e) => setEditRentDay(e.target.value)}
                    required
                  />
                </div>
                <div>
                  <Label htmlFor="edit-budget">Monthly Budget (₹)</Label>
                  <Input
                    id="edit-budget"
                    type="number"
                    min={0}
                    value={editBudget}
                    onChange={(e) => setEditBudget(e.target.value)}
                  />
                </div>
              </div>
              <div>
                <Label htmlFor="edit-billing-start">Billing Start Date</Label>
                <PickerInput
                  id="edit-billing-start"
                  type="date"
                  value={editBillingStartDate}
                  onChange={(e) => setEditBillingStartDate(e.target.value)}
                  required
                />
                <p className="mt-1 text-[10px] text-ink-400">
                  Defaults to room creation date. Set an earlier date only if your rental
                  agreement began before joining RoomieFlow.
                </p>
              </div>

              <div className="space-y-2 border-t border-border pt-4">
                <Label>House Rules ({editRules.length}/15)</Label>
                {editRules.map((rule, idx) => (
                  <div key={rule.id} className="flex items-center gap-2">
                    <Input
                      aria-label={`House rule ${idx + 1}`}
                      value={rule.text}
                      onChange={(e) => {
                        const nextText = e.target.value;
                        setEditRules((prev) =>
                          prev.map((item) =>
                            item.id === rule.id ? { ...item, text: nextText } : item
                          )
                        );
                      }}
                    />
                    <button
                      type="button"
                      onClick={() =>
                        setEditRules((prev) => prev.filter((item) => item.id !== rule.id))
                      }
                      aria-label={`Remove rule ${idx + 1}`}
                      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-danger-600 hover:bg-danger-50"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                ))}
                {editRules.length < 15 && (
                  <div className="flex items-center gap-2">
                    <Input
                      aria-label="New house rule"
                      placeholder="Add a new house rule..."
                      value={newRuleText}
                      onChange={(e) => setNewRuleText(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          const trimmed = newRuleText.trim();
                          if (!trimmed) return;
                          setEditRules((prev) => [...prev, makeRuleEntry(trimmed)]);
                          setNewRuleText("");
                        }
                      }}
                    />
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      className="h-10 shrink-0"
                      onClick={() => {
                        const trimmed = newRuleText.trim();
                        if (!trimmed) return;
                        setEditRules((prev) => [...prev, makeRuleEntry(trimmed)]);
                        setNewRuleText("");
                      }}
                    >
                      Add
                    </Button>
                  </div>
                )}
              </div>

              <div className="flex gap-2.5 pt-2">
                <Button
                  variant="outline"
                  className="flex-1"
                  onClick={() => setEditOpen(false)}
                >
                  Cancel
                </Button>
                <Button type="submit" className="flex-1" disabled={isPending}>
                  {isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : "Save Changes"}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Confirmation Modal */}
      {confirmState && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="fixed inset-0 bg-navy-950/60 backdrop-blur-[2px]"
            onClick={() => {
              if (!isPending) setConfirmState(null);
            }}
            aria-hidden="true"
          />
          <div
            ref={confirmDialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="room-confirm-title"
            tabIndex={-1}
            className="relative z-10 max-h-[90dvh] w-full max-w-sm overflow-y-auto rounded-3xl border border-border bg-white p-6 shadow-2xl"
          >
            <h3 id="room-confirm-title" className="text-lg font-extrabold text-navy-900">
              {confirmState.kind === "REMOVE" && `Remove ${confirmState.name}?`}
              {confirmState.kind === "TRANSFER" && `Transfer ownership?`}
              {confirmState.kind === "LEAVE" && `Leave ${room.name}?`}
              {confirmState.kind === "ARCHIVE" && `Archive ${room.name}?`}
            </h3>
            <p className="mt-2 text-xs leading-relaxed text-ink-500">
              {confirmState.kind === "REMOVE" &&
                `${confirmState.name} will lose access to this room immediately and receive a notification.`}
              {confirmState.kind === "TRANSFER" &&
                `${confirmState.name} will become the Owner of ${room.name}, and your role will change to Admin.`}
              {confirmState.kind === "LEAVE" &&
                "You will lose access to this flat unless invited again."}
              {confirmState.kind === "ARCHIVE" &&
                "All active invite codes will be revoked and the room will be hidden from members."}
            </p>
            {confirmError && (
              <div
                role="alert"
                className="mt-3 flex items-center gap-2 rounded-xl border border-danger-100 bg-danger-50 px-3 py-2.5 text-xs font-medium text-danger-700"
              >
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>{confirmError}</span>
              </div>
            )}
            <div className="mt-5 flex gap-2.5">
              <Button
                variant="outline"
                className="flex-1"
                disabled={busyKey === "confirm"}
                onClick={() => {
                  setConfirmState(null);
                  setConfirmError(null);
                }}
              >
                Cancel
              </Button>
              <Button
                variant={confirmState.kind === "TRANSFER" ? "primary" : "danger"}
                className="flex-1"
                disabled={busyKey === "confirm"}
                onClick={handleConfirm}
              >
                {busyKey === "confirm" ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  "Confirm"
                )}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
