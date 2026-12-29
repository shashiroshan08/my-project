"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  ArrowRight,
  Bell,
  CalendarClock,
  Check,
  Home,
  KeyRound,
  Laptop,
  Loader2,
  Lock,
  LogOut,
  MailCheck,
  Palette,
  ShieldCheck,
  Smartphone,
  Trash2,
  User,
  Wallet,
} from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Input, Label } from "@/components/ui/input";
import { LinkPendingArrow } from "@/components/ui/link-pending-indicator";
import { authClient } from "@/lib/auth/client";
import type { AccountDeletionBlockerStatus } from "@/lib/dal/account-deletion";
import type { ActiveSessionDTO, UserProfileDTO } from "@/lib/dal/profile";
import type { UserRoomSummaryDTO } from "@/lib/dal/rooms";
import { formatINR } from "@/lib/money";
import {
  describeSessionDevice,
  hasProfileChanges,
  type SettingsSectionId,
} from "@/lib/profile/session-helpers";
import { updateProfileSchema } from "@/features/auth/schemas";
import {
  deleteAccountAction,
  getDeletionStatusAction,
  revokeOtherSessionsAction,
  revokeSessionAction,
  updateNotificationPrefsAction,
  updateProfileAction,
} from "@/features/profile/actions";
import { setActiveRoomAction } from "@/features/rooms/actions";
import { cn } from "@/lib/utils";

interface SettingsViewProps {
  profile: UserProfileDTO | null;
  authConfigured: boolean;
  deletionStatus?: AccountDeletionBlockerStatus | null;
  activeSessions?: ActiveSessionDTO[];
  rooms?: UserRoomSummaryDTO[];
  activeRoomId?: string | null;
  emailDeliveryConfigured?: boolean;
  initialSection?: SettingsSectionId;
}

const SECTION_ITEMS: {
  id: SettingsSectionId;
  label: string;
  description: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  { id: "profile", label: "Profile", description: "Identity & UPI", icon: User },
  {
    id: "security",
    label: "Account & Security",
    description: "Password & sessions",
    icon: ShieldCheck,
  },
  {
    id: "notifications",
    label: "Notifications",
    description: "Alerts & reminders",
    icon: Bell,
  },
  {
    id: "appearance",
    label: "Appearance",
    description: "Theme & display",
    icon: Palette,
  },
  {
    id: "room",
    label: "Room Preferences",
    description: "Active flat & role",
    icon: Home,
  },
  {
    id: "privacy",
    label: "Privacy & Data",
    description: "Data & deletion",
    icon: Lock,
  },
];

function formatISTDateTime(iso: string): string {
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

export function SettingsView({
  profile,
  authConfigured,
  deletionStatus = null,
  activeSessions = [],
  rooms = [],
  activeRoomId = null,
  emailDeliveryConfigured = false,
  initialSection = "profile",
}: SettingsViewProps) {
  if (!authConfigured || !profile) {
    return (
      <div className="space-y-6">
        <PageHeader
          title="Settings"
          description="Manage your profile, account security, reminders, room preferences, and data privacy."
        />
        <EmptyState
          icon={User}
          title={authConfigured ? "Sign in to manage your settings" : "Database setup required"}
          description={
            authConfigured
              ? "Your account profile and preferences could not be loaded right now."
              : "Configure DATABASE_URL and BETTER_AUTH_SECRET in .env.local to manage your settings."
          }
        />
      </div>
    );
  }

  return (
    <SettingsWorkspace
      profile={profile}
      deletionStatus={deletionStatus}
      initialSessions={activeSessions}
      rooms={rooms}
      activeRoomId={activeRoomId}
      emailDeliveryConfigured={emailDeliveryConfigured}
      initialSection={initialSection}
    />
  );
}

function SettingsWorkspace({
  profile,
  deletionStatus,
  initialSessions,
  rooms,
  activeRoomId,
  emailDeliveryConfigured,
  initialSection,
}: {
  profile: UserProfileDTO;
  deletionStatus: AccountDeletionBlockerStatus | null;
  initialSessions: ActiveSessionDTO[];
  rooms: UserRoomSummaryDTO[];
  activeRoomId: string | null;
  emailDeliveryConfigured: boolean;
  initialSection: SettingsSectionId;
}) {
  const router = useRouter();
  const [activeSection, setActiveSection] = useState<SettingsSectionId>(initialSection);

  // Saved snapshot for dirty detection
  const [savedProfile, setSavedProfile] = useState({
    name: profile.name,
    phone: profile.phone,
    occupation: profile.occupation,
    city: profile.city,
    upiId: profile.upiId,
  });

  // Profile form fields
  const [name, setName] = useState(profile.name);
  const [phone, setPhone] = useState(profile.phone);
  const [occupation, setOccupation] = useState(profile.occupation);
  const [city, setCity] = useState(profile.city);
  const [upiId, setUpiId] = useState(profile.upiId);
  const [avatarFailed, setAvatarFailed] = useState(false);

  const isProfileDirty = useMemo(
    () =>
      hasProfileChanges(savedProfile, {
        name,
        phone,
        occupation,
        city,
        upiId,
      }),
    [savedProfile, name, phone, occupation, city, upiId]
  );

  // Unsaved-changes browser navigation warning
  useEffect(() => {
    if (!isProfileDirty) return;
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [isProfileDirty]);

  // Notification preferences
  const [prefs, setPrefs] = useState({
    rentReminders: profile.rentReminders,
    expenseAlerts: profile.expenseAlerts,
    choreDigest: profile.choreDigest,
    weeklySummary: profile.weeklySummary,
  });
  const prefsRef = useRef(prefs);
  const [isPrefPending, setIsPrefPending] = useState(false);

  // Sessions state
  const [sessions, setSessions] = useState<ActiveSessionDTO[]>(initialSessions);
  const [sessionBusyId, setSessionBusyId] = useState<string | null>(null);
  const [revokeOthersConfirmOpen, setRevokeOthersConfirmOpen] = useState(false);

  // Feedback & transitions
  const [profileFeedback, setProfileFeedback] = useState<{
    tone: "success" | "error";
    text: string;
  } | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [sectionFeedback, setSectionFeedback] = useState<{
    tone: "success" | "error";
    text: string;
  } | null>(null);
  const [isPending, startTransition] = useTransition();

  // Security states
  const [signingOut, setSigningOut] = useState(false);
  const [resendingVerify, setResendingVerify] = useState(false);
  const [verifyFeedback, setVerifyFeedback] = useState<{
    tone: "success" | "error";
    text: string;
  } | null>(null);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmNewPassword, setConfirmNewPassword] = useState("");
  const [changingPassword, setChangingPassword] = useState(false);
  const [passwordFeedback, setPasswordFeedback] = useState<{
    tone: "success" | "error";
    text: string;
  } | null>(null);

  // Room switching
  const [switchingRoomId, setSwitchingRoomId] = useState<string | null>(null);

  const [liveDeletionStatus, setLiveDeletionStatus] =
    useState<AccountDeletionBlockerStatus | null>(deletionStatus);
  const [loadingDeletionStatus, setLoadingDeletionStatus] = useState(false);
  const [deletionStatusError, setDeletionStatusError] = useState<string | null>(null);
  const [pendingRevokeSession, setPendingRevokeSession] = useState<{
    id: string;
    label: string;
  } | null>(null);
  const deletionFetchStartedRef = useRef(Boolean(deletionStatus));
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState("");
  const [deletePassword, setDeletePassword] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const loadDeletionStatusIfNeeded = (force = false) => {
    if (!force && (deletionFetchStartedRef.current || liveDeletionStatus !== null)) return;
    deletionFetchStartedRef.current = true;
    setDeletionStatusError(null);
    setLoadingDeletionStatus(true);
    void getDeletionStatusAction()
      .then((res) => {
        if (res.ok && res.status) {
          setLiveDeletionStatus(res.status);
          setDeletionStatusError(null);
        } else {
          deletionFetchStartedRef.current = false;
          setDeletionStatusError(
            "Could not verify room ownership and balance status. Retry before deleting your account."
          );
        }
      })
      .catch(() => {
        deletionFetchStartedRef.current = false;
        setDeletionStatusError(
          "Network error while checking account deletion status. Please retry."
        );
      })
      .finally(() => {
        setLoadingDeletionStatus(false);
      });
  };

  // Escape key closes modals
  useEffect(() => {
    if (!deleteOpen && !revokeOthersConfirmOpen && !pendingRevokeSession) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        if (!deleting) setDeleteOpen(false);
        if (!sessionBusyId) {
          setRevokeOthersConfirmOpen(false);
          setPendingRevokeSession(null);
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [deleteOpen, revokeOthersConfirmOpen, pendingRevokeSession, deleting, sessionBusyId]);

  const selectSection = (nextSection: SettingsSectionId) => {
    if (nextSection === activeSection) return;
    setSectionFeedback(null);
    setActiveSection(nextSection);
    if (nextSection === "privacy") {
      loadDeletionStatusIfNeeded();
    }
    if (typeof window !== "undefined") {
      const url = new URL(window.location.href);
      url.searchParams.set("section", nextSection);
      window.history.replaceState({}, "", url.toString());
    }
  };

  const resetProfileForm = () => {
    setName(savedProfile.name);
    setPhone(savedProfile.phone);
    setOccupation(savedProfile.occupation);
    setCity(savedProfile.city);
    setUpiId(savedProfile.upiId);
    setFieldErrors({});
    setProfileFeedback(null);
  };

  const handleSaveProfile = (event: React.FormEvent) => {
    event.preventDefault();
    if (!isProfileDirty || isPending) return;
    setProfileFeedback(null);
    setFieldErrors({});

    const parsed = updateProfileSchema.safeParse({
      name,
      phone,
      occupation,
      city,
      upiId,
    });
    if (!parsed.success) {
      const nextErrors: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const key = String(issue.path[0] ?? "form");
        if (!nextErrors[key]) nextErrors[key] = issue.message;
      }
      setFieldErrors(nextErrors);
      setProfileFeedback({ tone: "error", text: "Please fix the highlighted fields." });
      return;
    }

    startTransition(async () => {
      const result = await updateProfileAction(parsed.data);
      if (!result.ok) {
        setFieldErrors(result.fieldErrors ?? {});
        setProfileFeedback({ tone: "error", text: result.message });
        return;
      }
      setSavedProfile({
        name: parsed.data.name,
        phone: parsed.data.phone,
        occupation: parsed.data.occupation,
        city: parsed.data.city,
        upiId: parsed.data.upiId,
      });
      setName(parsed.data.name);
      setPhone(parsed.data.phone);
      setOccupation(parsed.data.occupation);
      setCity(parsed.data.city);
      setUpiId(parsed.data.upiId);
      setProfileFeedback({ tone: "success", text: result.message });
    });
  };

  const togglePref = async (key: keyof typeof prefs) => {
    if (isPrefPending) return;
    setSectionFeedback(null);

    const previousPrefs = prefsRef.current;
    const nextPrefs = { ...previousPrefs, [key]: !previousPrefs[key] };
    setPrefs(nextPrefs);
    prefsRef.current = nextPrefs;

    setIsPrefPending(true);
    try {
      const result = await updateNotificationPrefsAction(nextPrefs);
      if (!result.ok) {
        setPrefs(previousPrefs);
        prefsRef.current = previousPrefs;
        setSectionFeedback({ tone: "error", text: result.message });
      } else {
        setSectionFeedback({ tone: "success", text: "Notification preferences saved." });
      }
    } catch {
      setPrefs(previousPrefs);
      prefsRef.current = previousPrefs;
      setSectionFeedback({
        tone: "error",
        text: "Could not save notification preference. Please try again.",
      });
    } finally {
      setIsPrefPending(false);
    }
  };

  const handleResendVerification = async () => {
    if (resendingVerify) return;
    setResendingVerify(true);
    setVerifyFeedback(null);
    try {
      const { error } = await authClient.sendVerificationEmail({
        email: profile.email,
        callbackURL: "/verify-email?verified=1",
      });
      setVerifyFeedback(
        error
          ? {
              tone: "error",
              text: "Could not send verification email right now. Try again shortly.",
            }
          : {
              tone: "success",
              text: "Verification link sent. Please check your inbox.",
            }
      );
    } catch {
      setVerifyFeedback({
        tone: "error",
        text: "Could not reach the authentication server. Please try again.",
      });
    } finally {
      setResendingVerify(false);
    }
  };

  const handleChangePassword = async (event: React.FormEvent) => {
    event.preventDefault();
    setPasswordFeedback(null);

    if (!currentPassword) {
      setPasswordFeedback({ tone: "error", text: "Enter your current password." });
      return;
    }
    if (newPassword.length < 8 || newPassword.length > 128) {
      setPasswordFeedback({
        tone: "error",
        text: "New password must be between 8 and 128 characters.",
      });
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setPasswordFeedback({ tone: "error", text: "New passwords do not match." });
      return;
    }

    setChangingPassword(true);
    try {
      const { error } = await authClient.changePassword({
        currentPassword,
        newPassword,
        revokeOtherSessions: true,
      });
      if (error) {
        setPasswordFeedback({
          tone: "error",
          text: "Could not update password. Verify your current password and try again.",
        });
        return;
      }
      setCurrentPassword("");
      setNewPassword("");
      setConfirmNewPassword("");
      setSessions((prev) => prev.filter((s) => s.isCurrent));
      setPasswordFeedback({
        tone: "success",
        text: "Password updated. Other active sessions have been signed out.",
      });
      router.refresh();
    } catch {
      setPasswordFeedback({
        tone: "error",
        text: "Could not reach the authentication server. Please try again.",
      });
    } finally {
      setChangingPassword(false);
    }
  };

  const handleRevokeSession = async (sessionId: string) => {
    if (sessionBusyId) return;
    setSessionBusyId(sessionId);
    setSectionFeedback(null);
    try {
      const result = await revokeSessionAction(sessionId);
      setSectionFeedback({ tone: result.ok ? "success" : "error", text: result.message });
      if (result.ok) {
        setSessions((prev) => prev.filter((s) => s.id !== sessionId));
      }
    } finally {
      setSessionBusyId(null);
    }
  };

  const handleRevokeOtherSessions = async () => {
    if (sessionBusyId) return;
    setSessionBusyId("ALL_OTHER");
    setSectionFeedback(null);
    try {
      const result = await revokeOtherSessionsAction();
      setSectionFeedback({ tone: result.ok ? "success" : "error", text: result.message });
      if (result.ok) {
        setSessions((prev) => prev.filter((s) => s.isCurrent));
        setRevokeOthersConfirmOpen(false);
      }
    } finally {
      setSessionBusyId(null);
    }
  };

  const handleSignOut = async () => {
    if (signingOut) return;
    setSigningOut(true);
    setSectionFeedback(null);
    try {
      const { error } = await authClient.signOut();
      if (error) {
        setSectionFeedback({
          tone: "error",
          text: "Could not sign out cleanly. Please try again.",
        });
        return;
      }
      router.push("/login");
      router.refresh();
    } catch {
      setSectionFeedback({
        tone: "error",
        text: "Could not reach the authentication server. Please try again.",
      });
    } finally {
      setSigningOut(false);
    }
  };

  const handleSwitchRoom = async (roomId: string) => {
    if (switchingRoomId || roomId === activeRoomId) return;
    setSwitchingRoomId(roomId);
    setSectionFeedback(null);
    try {
      const result = await setActiveRoomAction(roomId);
      setSectionFeedback({ tone: result.ok ? "success" : "error", text: result.message });
    } finally {
      setSwitchingRoomId(null);
    }
  };

  const handleDeleteAccount = async (event: React.FormEvent) => {
    event.preventDefault();
    if (deleting) return;
    setDeleteError(null);

    if (deleteConfirmText.trim() !== "DELETE") {
      setDeleteError("Type DELETE exactly to confirm.");
      return;
    }
    if (profile.hasPassword && !deletePassword) {
      setDeleteError("Enter your current password.");
      return;
    }

    setDeleting(true);
    try {
      const result = await deleteAccountAction({
        confirmText: deleteConfirmText,
        currentPassword: profile.hasPassword ? deletePassword : undefined,
      });
      if (!result.ok) {
        setDeleteError(result.message);
        return;
      }
      await authClient.signOut().catch(() => {});
      router.push("/?accountDeleted=1");
      router.refresh();
    } catch {
      setDeleteError("Could not delete your account right now. Please try again.");
    } finally {
      setDeleting(false);
    }
  };

  const activeRoom = rooms.find((r) => r.id === activeRoomId) ?? rooms[0] ?? null;
  const otherSessionsCount = sessions.filter((s) => !s.isCurrent).length;
  const showAvatarImage =
    Boolean(profile.image) &&
    /^https:\/\//i.test(profile.image ?? "") &&
    !avatarFailed;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Settings"
        description="Manage your profile, account security, notifications, appearance, room preferences, and privacy."
        badge={
          isProfileDirty ? (
            <Badge variant="warning">Unsaved changes</Badge>
          ) : (
            <Badge variant="success">Live Account</Badge>
          )
        }
      />

      {/* Mobile Section Navigation */}
      <div
        role="tablist"
        aria-label="Settings sections"
        className="scrollbar-subtle -mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1 lg:hidden"
      >
        {SECTION_ITEMS.map((item) => {
          const isActive = activeSection === item.id;
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => selectSection(item.id)}
              className={cn(
                "inline-flex shrink-0 items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition-colors cursor-pointer",
                isActive
                  ? "border-navy-900 bg-navy-900 text-white"
                  : "border-border bg-white text-ink-600 hover:text-navy-900"
              )}
            >
              <item.icon className="h-3.5 w-3.5" />
              {item.label}
              {item.id === "profile" && isProfileDirty && (
                <span className="h-1.5 w-1.5 rounded-full bg-amber-400" />
              )}
            </button>
          );
        })}
      </div>

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Desktop Sidebar Navigation */}
        <aside className="hidden lg:col-span-3 lg:block">
          <div className="sticky top-24 space-y-1 rounded-2xl border border-border bg-white p-2 shadow-2xs">
            <div role="tablist" aria-label="Settings sections" className="space-y-1">
              {SECTION_ITEMS.map((item) => {
                const isActive = activeSection === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    onClick={() => selectSection(item.id)}
                    className={cn(
                      "flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition-colors cursor-pointer",
                      isActive
                        ? "bg-navy-900 text-white shadow-sm"
                        : "text-ink-700 hover:bg-surface-muted hover:text-navy-900"
                    )}
                  >
                    <item.icon
                      className={cn(
                        "h-4 w-4 shrink-0",
                        isActive ? "text-sky-soft-300" : "text-ink-400"
                      )}
                    />
                    <div className="min-w-0 flex-1">
                      <p className="flex items-center gap-1.5 text-xs font-bold">
                        <span className="truncate">{item.label}</span>
                        {item.id === "profile" && isProfileDirty && (
                          <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-amber-400" />
                        )}
                      </p>
                      <p
                        className={cn(
                          "truncate text-[11px]",
                          isActive ? "text-sky-soft-200/80" : "text-ink-400"
                        )}
                      >
                        {item.description}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </aside>

        {/* Main Content Column */}
        <div className="space-y-6 lg:col-span-9">
          {sectionFeedback && (
            <div
              role={sectionFeedback.tone === "error" ? "alert" : "status"}
              className={cn(
                "flex items-center gap-2.5 rounded-xl border px-4 py-2.5 text-xs font-medium",
                sectionFeedback.tone === "success"
                  ? "border-success-100 bg-success-50 text-success-600"
                  : "border-danger-100 bg-danger-50 text-danger-600"
              )}
            >
              {sectionFeedback.tone === "success" ? (
                <Check className="h-4 w-4 shrink-0" />
              ) : (
                <AlertCircle className="h-4 w-4 shrink-0" />
              )}
              <span>{sectionFeedback.text}</span>
            </div>
          )}

          {/* 1. PROFILE */}
          {activeSection === "profile" && (
            <form onSubmit={handleSaveProfile} className="space-y-6" role="tabpanel">
              <Card>
                <CardHeader>
                  <div>
                    <CardTitle>Profile</CardTitle>
                    <CardDescription>
                      Your personal identity and UPI settlement handle shown to flatmates
                    </CardDescription>
                  </div>
                  {isProfileDirty && <Badge variant="warning">Unsaved edits</Badge>}
                </CardHeader>
                <CardContent className="space-y-5">
                  <div className="flex flex-wrap items-center gap-4 rounded-2xl border border-border bg-surface-muted/60 p-4">
                    {showAvatarImage ? (
                      /* eslint-disable-next-line @next/next/no-img-element */
                      <img
                        src={profile.image!}
                        alt={name || "User avatar"}
                        referrerPolicy="no-referrer"
                        onError={() => setAvatarFailed(true)}
                        className="h-14 w-14 rounded-2xl border border-border object-cover"
                      />
                    ) : (
                      <Avatar
                        name={name || "User"}
                        size="lg"
                        colorClass="bg-royal-700 text-white"
                      />
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-base font-bold text-navy-900">
                        {name || profile.name}
                      </p>
                      <div className="mt-1 flex flex-wrap items-center gap-2">
                        <p className="truncate text-xs text-ink-500">{profile.email}</p>
                        <Badge variant={profile.emailVerified ? "success" : "warning"}>
                          {profile.emailVerified ? "Email Verified" : "Email Unverified"}
                        </Badge>
                      </div>
                    </div>
                  </div>

                  {!profile.emailVerified && (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-sky-soft-200 bg-sky-soft-50 px-3.5 py-2.5 text-xs text-royal-900">
                      <span className="inline-flex items-center gap-2">
                        <MailCheck className="h-4 w-4 shrink-0 text-royal-700" />
                        <span>
                          {verifyFeedback
                            ? verifyFeedback.text
                            : "Verify your email address to protect account recovery."}
                        </span>
                      </span>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-7 bg-white text-xs"
                        disabled={resendingVerify}
                        onClick={() => void handleResendVerification()}
                      >
                        {resendingVerify ? "Sending..." : "Resend link"}
                      </Button>
                    </div>
                  )}

                  {profileFeedback && (
                    <div
                      role={profileFeedback.tone === "error" ? "alert" : "status"}
                      className={cn(
                        "flex items-start gap-2.5 rounded-xl border px-3.5 py-2.5 text-xs font-medium",
                        profileFeedback.tone === "success"
                          ? "border-success-100 bg-success-50 text-success-600"
                          : "border-danger-100 bg-danger-50 text-danger-600"
                      )}
                    >
                      {profileFeedback.tone === "success" ? (
                        <Check className="mt-0.5 h-4 w-4 shrink-0" />
                      ) : (
                        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                      )}
                      <span>{profileFeedback.text}</span>
                    </div>
                  )}

                  <div className="grid gap-4 sm:grid-cols-2">
                    <div>
                      <Label htmlFor="prof-name">Full Name</Label>
                      <Input
                        id="prof-name"
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        required
                      />
                      {fieldErrors.name && (
                        <p className="mt-1 text-xs font-medium text-danger-600">
                          {fieldErrors.name}
                        </p>
                      )}
                    </div>
                    <div>
                      <Label htmlFor="prof-phone">Mobile Number</Label>
                      <Input
                        id="prof-phone"
                        placeholder="+91 98450 21490"
                        value={phone}
                        onChange={(e) => setPhone(e.target.value)}
                      />
                      {fieldErrors.phone && (
                        <p className="mt-1 text-xs font-medium text-danger-600">
                          {fieldErrors.phone}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="grid gap-4 sm:grid-cols-2">
                    <div>
                      <Label htmlFor="prof-occupation">Occupation / Course</Label>
                      <Input
                        id="prof-occupation"
                        placeholder="e.g., Software Engineer / B.Tech"
                        value={occupation}
                        onChange={(e) => setOccupation(e.target.value)}
                      />
                      {fieldErrors.occupation && (
                        <p className="mt-1 text-xs font-medium text-danger-600">
                          {fieldErrors.occupation}
                        </p>
                      )}
                    </div>
                    <div>
                      <Label htmlFor="prof-city">City</Label>
                      <Input
                        id="prof-city"
                        placeholder="e.g., Bengaluru"
                        value={city}
                        onChange={(e) => setCity(e.target.value)}
                      />
                      {fieldErrors.city && (
                        <p className="mt-1 text-xs font-medium text-danger-600">
                          {fieldErrors.city}
                        </p>
                      )}
                    </div>
                  </div>

                  <div>
                    <Label htmlFor="prof-email">Email Address</Label>
                    <Input id="prof-email" type="email" value={profile.email} disabled />
                    <p className="mt-1 text-[11px] text-ink-400">
                      Email address changes are locked to keep account identity verified.
                    </p>
                  </div>

                  <div className="border-t border-border pt-4">
                    <div className="mb-3 flex items-center gap-2 text-xs font-bold text-navy-900">
                      <Wallet className="h-4 w-4 text-royal-700" />
                      Settlement Preferences (India · INR)
                    </div>
                    <div>
                      <Label htmlFor="prof-upi">UPI ID for receiving reimbursements</Label>
                      <Input
                        id="prof-upi"
                        placeholder="name@okaxis"
                        value={upiId}
                        onChange={(e) => setUpiId(e.target.value)}
                      />
                      {fieldErrors.upiId ? (
                        <p className="mt-1 text-xs font-medium text-danger-600">
                          {fieldErrors.upiId}
                        </p>
                      ) : (
                        <p className="mt-1 text-[11px] text-ink-400">
                          Used to generate direct UPI payment links in Balances &amp; Settlements.
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border pt-4">
                    {isProfileDirty && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={isPending}
                        onClick={resetProfileForm}
                      >
                        Discard changes
                      </Button>
                    )}
                    <Button type="submit" disabled={!isProfileDirty || isPending}>
                      {isPending ? (
                        <>
                          <Loader2 className="h-4 w-4 animate-spin" />
                          Saving...
                        </>
                      ) : (
                        "Save Changes"
                      )}
                    </Button>
                  </div>
                </CardContent>
              </Card>
            </form>
          )}

          {/* 2. ACCOUNT & SECURITY */}
          {activeSection === "security" && (
            <div className="space-y-6" role="tabpanel">
              <Card>
                <CardHeader>
                  <div>
                    <CardTitle>Connected Login Methods</CardTitle>
                    <CardDescription>
                      Authentication methods currently linked to your account
                    </CardDescription>
                  </div>
                  <Badge variant={profile.emailVerified ? "success" : "warning"}>
                    {profile.emailVerified ? "Verified" : "Unverified"}
                  </Badge>
                </CardHeader>
                <CardContent className="space-y-3">
                  <div className="flex flex-wrap gap-2">
                    {profile.connectedProviders.length > 0 ? (
                      profile.connectedProviders.map((provider) => (
                        <span
                          key={provider}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-sky-soft-200 bg-sky-soft-50 px-3 py-1.5 text-xs font-semibold text-royal-900"
                        >
                          <ShieldCheck className="h-3.5 w-3.5 text-royal-700" />
                          {provider === "google"
                            ? "Google OAuth"
                            : provider === "credential"
                              ? "Email & Password"
                              : provider}
                        </span>
                      ))
                    ) : (
                      <p className="text-xs text-ink-500">No linked providers found.</p>
                    )}
                  </div>
                  {!profile.emailVerified && (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-sky-soft-200 bg-sky-soft-50 px-3.5 py-2.5 text-xs text-royal-900">
                      <span>
                        {verifyFeedback
                          ? verifyFeedback.text
                          : "Verify your email to strengthen account recovery."}
                      </span>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-7 bg-white text-xs"
                        disabled={resendingVerify}
                        onClick={() => void handleResendVerification()}
                      >
                        {resendingVerify ? "Sending..." : "Resend link"}
                      </Button>
                    </div>
                  )}
                </CardContent>
              </Card>

              {profile.hasPassword && (
                <Card>
                  <CardHeader>
                    <div className="flex items-center gap-2.5">
                      <KeyRound className="h-4 w-4 text-royal-700" />
                      <div>
                        <CardTitle>Change Password</CardTitle>
                        <CardDescription>
                          Updating your password signs out other active devices
                        </CardDescription>
                      </div>
                    </div>
                  </CardHeader>
                  <CardContent>
                    <form onSubmit={(e) => void handleChangePassword(e)} className="space-y-4">
                      {passwordFeedback && (
                        <div
                          role={passwordFeedback.tone === "error" ? "alert" : "status"}
                          className={cn(
                            "rounded-xl border px-3.5 py-2.5 text-xs font-medium",
                            passwordFeedback.tone === "success"
                              ? "border-success-100 bg-success-50 text-success-600"
                              : "border-danger-100 bg-danger-50 text-danger-600"
                          )}
                        >
                          {passwordFeedback.text}
                        </div>
                      )}
                      <div>
                        <Label htmlFor="cp-current">Current Password</Label>
                        <Input
                          id="cp-current"
                          type="password"
                          autoComplete="current-password"
                          value={currentPassword}
                          onChange={(e) => setCurrentPassword(e.target.value)}
                          disabled={changingPassword}
                        />
                      </div>
                      <div className="grid gap-4 sm:grid-cols-2">
                        <div>
                          <Label htmlFor="cp-new">New Password</Label>
                          <Input
                            id="cp-new"
                            type="password"
                            autoComplete="new-password"
                            placeholder="Minimum 8 characters"
                            value={newPassword}
                            onChange={(e) => setNewPassword(e.target.value)}
                            disabled={changingPassword}
                          />
                        </div>
                        <div>
                          <Label htmlFor="cp-confirm">Confirm New Password</Label>
                          <Input
                            id="cp-confirm"
                            type="password"
                            autoComplete="new-password"
                            value={confirmNewPassword}
                            onChange={(e) => setConfirmNewPassword(e.target.value)}
                            disabled={changingPassword}
                          />
                        </div>
                      </div>
                      <div className="flex justify-end">
                        <Button
                          type="submit"
                          size="sm"
                          disabled={
                            changingPassword ||
                            !currentPassword ||
                            !newPassword ||
                            !confirmNewPassword
                          }
                        >
                          {changingPassword ? (
                            <>
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              Updating...
                            </>
                          ) : (
                            "Update Password"
                          )}
                        </Button>
                      </div>
                    </form>
                  </CardContent>
                </Card>
              )}

              <Card>
                <CardHeader>
                  <div>
                    <CardTitle>Active Sessions ({sessions.length})</CardTitle>
                    <CardDescription>
                      Devices currently signed in with your RoomieFlow account
                    </CardDescription>
                  </div>
                  {otherSessionsCount > 0 && (
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={Boolean(sessionBusyId)}
                      onClick={() => setRevokeOthersConfirmOpen(true)}
                    >
                      Sign out other devices
                    </Button>
                  )}
                </CardHeader>
                <CardContent className="space-y-2.5">
                  {sessions.length === 0 ? (
                    <p className="text-xs text-ink-500">No active sessions found.</p>
                  ) : (
                    sessions.map((s) => {
                      const label = describeSessionDevice(s.userAgent);
                      const isMobile = /iPhone|Android/i.test(s.userAgent);
                      const DeviceIcon = isMobile ? Smartphone : Laptop;
                      return (
                        <div
                          key={s.id}
                          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-surface-muted/60 px-3.5 py-3"
                        >
                          <div className="flex min-w-0 items-center gap-3">
                            <div
                              className={cn(
                                "flex h-9 w-9 shrink-0 items-center justify-center rounded-xl",
                                s.isCurrent
                                  ? "bg-royal-700 text-white"
                                  : "bg-surface-subtle text-ink-500"
                              )}
                            >
                              <DeviceIcon className="h-4 w-4" />
                            </div>
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-2">
                                <p className="truncate text-xs font-bold text-navy-900">
                                  {label}
                                </p>
                                {s.isCurrent && <Badge variant="success">Current device</Badge>}
                              </div>
                              <p className="text-[11px] text-ink-500">
                                Last active {formatISTDateTime(s.updatedAt)}
                                {s.ipAddress ? ` · ${s.ipAddress}` : ""}
                              </p>
                            </div>
                          </div>
                          {s.isCurrent ? (
                            <Button
                              variant="outline"
                              size="sm"
                              disabled={signingOut}
                              onClick={() => void handleSignOut()}
                            >
                              <LogOut className="h-3.5 w-3.5" />
                              {signingOut ? "Signing out..." : "Sign out"}
                            </Button>
                          ) : (
                            <Button
                              variant="danger"
                              size="sm"
                              disabled={Boolean(sessionBusyId)}
                              onClick={() => setPendingRevokeSession({ id: s.id, label })}
                            >
                              {sessionBusyId === s.id ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : (
                                "Revoke"
                              )}
                            </Button>
                          )}
                        </div>
                      );
                    })
                  )}
                </CardContent>
              </Card>

              <Card className="border-danger-100">
                <CardContent className="flex flex-wrap items-center justify-between gap-3 p-5">
                  <div>
                    <p className="text-sm font-bold text-danger-600">Danger Zone</p>
                    <p className="text-xs text-ink-500">
                      Permanently remove your account from Privacy &amp; Data settings.
                    </p>
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    className="border-danger-100 text-danger-600 hover:bg-danger-50"
                    onClick={() => selectSection("privacy")}
                  >
                    Open Privacy &amp; Data
                    <ArrowRight className="h-3.5 w-3.5" />
                  </Button>
                </CardContent>
              </Card>
            </div>
          )}

          {/* 3. NOTIFICATIONS */}
          {activeSection === "notifications" && (
            <div className="space-y-6" role="tabpanel">
              <Card>
                <CardHeader>
                  <div>
                    <CardTitle>In-App Notification Preferences</CardTitle>
                    <CardDescription>
                      {isPrefPending
                        ? "Saving preference..."
                        : "Changes save automatically to your account"}
                    </CardDescription>
                  </div>
                </CardHeader>
                <CardContent className="space-y-3">
                  {[
                    {
                      key: "rentReminders" as const,
                      label: "Rent & bill reminders",
                      desc: "Alerts before due dates, on due day, and when bills are overdue",
                    },
                    {
                      key: "expenseAlerts" as const,
                      label: "Expense & settlement updates",
                      desc: "When flatmates log expenses, edit items, or update settlements",
                    },
                    {
                      key: "choreDigest" as const,
                      label: "Household task reminders",
                      desc: "Upcoming, due-today, and overdue alerts for assigned tasks",
                    },
                    {
                      key: "weeklySummary" as const,
                      label: "Weekly spend digest",
                      desc: "Saved preference only — automated weekly digest delivery is not enabled yet",
                    },
                  ].map((item) => {
                    const enabled = prefs[item.key];
                    return (
                      <button
                        key={item.key}
                        type="button"
                        role="switch"
                        aria-checked={enabled}
                        onClick={() => void togglePref(item.key)}
                        disabled={isPrefPending}
                        className="flex w-full items-center justify-between gap-4 rounded-xl border border-border bg-surface-muted/60 px-4 py-3.5 text-left transition-colors hover:border-sky-soft-200 cursor-pointer disabled:opacity-70"
                      >
                        <div>
                          <p className="text-sm font-bold text-navy-900">{item.label}</p>
                          <p className="mt-0.5 text-xs text-ink-500">{item.desc}</p>
                        </div>
                        <span
                          className={cn(
                            "relative inline-flex h-5 w-9 shrink-0 rounded-full transition-colors",
                            enabled ? "bg-royal-700" : "bg-border-strong"
                          )}
                        >
                          <span
                            className={cn(
                              "inline-block h-4 w-4 translate-y-0.5 rounded-full bg-white shadow transition-transform",
                              enabled ? "translate-x-4.5" : "translate-x-0.5"
                            )}
                          />
                        </span>
                      </button>
                    );
                  })}
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <div>
                    <CardTitle>Email Delivery Status</CardTitle>
                    <CardDescription>
                      Transactional emails for verification, password resets, and account notices
                    </CardDescription>
                  </div>
                  <Badge variant={emailDeliveryConfigured ? "success" : "muted"}>
                    {emailDeliveryConfigured ? "Configured" : "Not configured"}
                  </Badge>
                </CardHeader>
                <CardContent>
                  <p className="text-xs leading-relaxed text-ink-500">
                    {emailDeliveryConfigured
                      ? "Email delivery is active for this environment. Security notifications (verification, password reset, account deletion) are sent to your verified email address."
                      : "Email delivery is not configured in this environment. All reminders and updates are delivered directly inside your RoomieFlow Notifications inbox."}
                  </p>
                </CardContent>
              </Card>
            </div>
          )}

          {/* 4. APPEARANCE */}
          {activeSection === "appearance" && (
            <div className="space-y-6" role="tabpanel">
              <Card>
                <CardHeader>
                  <div>
                    <CardTitle>Appearance</CardTitle>
                    <CardDescription>
                      Current display theme for RoomieFlow
                    </CardDescription>
                  </div>
                  <Badge variant="default">Light Mode</Badge>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="rounded-2xl border border-royal-600 bg-sky-soft-50/50 p-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-center gap-3">
                        <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-navy-900 text-sky-soft-300">
                          <Palette className="h-5 w-5" />
                        </div>
                        <div>
                          <p className="text-sm font-bold text-navy-900">
                            RoomieFlow Light (Active)
                          </p>
                          <p className="text-xs text-ink-500">
                            Dark navy sidebar, royal blue actions, white surfaces, soft sky highlights
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5" aria-hidden="true">
                        <span className="h-6 w-6 rounded-lg bg-navy-900 ring-1 ring-border" />
                        <span className="h-6 w-6 rounded-lg bg-royal-700 ring-1 ring-border" />
                        <span className="h-6 w-6 rounded-lg bg-sky-soft-100 ring-1 ring-border" />
                        <span className="h-6 w-6 rounded-lg bg-white ring-1 ring-border" />
                      </div>
                    </div>
                  </div>
                  <p className="text-xs leading-relaxed text-ink-500">
                    Dark and System theme modes are not yet available in this version of
                    RoomieFlow. No inactive toggle is shown until full dark-mode tokens are
                    supported across every screen.
                  </p>
                </CardContent>
              </Card>
            </div>
          )}

          {/* 5. ROOM PREFERENCES */}
          {activeSection === "room" && (
            <div className="space-y-6" role="tabpanel">
              <Card>
                <CardHeader>
                  <div>
                    <CardTitle>Active Flat</CardTitle>
                    <CardDescription>
                      Default room loaded across Dashboard, Expenses, Bills, and Household Tasks
                    </CardDescription>
                  </div>
                  {activeRoom && <Badge variant="navy">{activeRoom.role}</Badge>}
                </CardHeader>
                <CardContent className="space-y-4">
                  {!activeRoom ? (
                    <EmptyState
                      icon={Home}
                      title="No room joined yet"
                      description="Create or join a shared flat to manage room preferences and settings."
                      action={
                        <Link
                          href="/rooms"
                          className={buttonVariants({ variant: "primary", size: "sm" })}
                        >
                          Go to Rooms &amp; Members
                        </Link>
                      }
                    />
                  ) : (
                    <>
                      <div className="grid gap-3 rounded-2xl border border-border bg-surface-muted/60 p-4 sm:grid-cols-2 lg:grid-cols-4">
                        <div>
                          <p className="text-[11px] font-medium text-ink-500">Flat Name</p>
                          <p className="mt-0.5 truncate text-sm font-bold text-navy-900">
                            {activeRoom.name}
                          </p>
                          <p className="text-[11px] text-ink-500">
                            {activeRoom.type} · {activeRoom.city}
                          </p>
                        </div>
                        <div>
                          <p className="text-[11px] font-medium text-ink-500">Members</p>
                          <p className="mt-0.5 text-sm font-bold text-navy-900 tabular-nums">
                            {activeRoom.memberCount}
                          </p>
                        </div>
                        <div>
                          <p className="text-[11px] font-medium text-ink-500">Rent Cycle Day</p>
                          <p className="mt-0.5 text-sm font-bold text-navy-900 tabular-nums">
                            Day {activeRoom.rentCycleDay}
                          </p>
                        </div>
                        <div>
                          <p className="text-[11px] font-medium text-ink-500">Monthly Budget</p>
                          <p className="mt-0.5 text-sm font-bold text-navy-900 tabular-nums">
                            {activeRoom.monthlyBudgetPaise > 0
                              ? formatINR(activeRoom.monthlyBudgetPaise)
                              : "Not set"}
                          </p>
                        </div>
                      </div>

                      <div className="flex flex-wrap gap-2">
                        <Link
                          href={`/rooms/${encodeURIComponent(activeRoom.id)}`}
                          className={buttonVariants({ variant: "primary", size: "sm" })}
                        >
                          {activeRoom.role === "OWNER" || activeRoom.role === "ADMIN"
                            ? "Manage Room & Rules"
                            : "View Room Details"}
                          <LinkPendingArrow>
                            <ArrowRight className="h-3.5 w-3.5" />
                          </LinkPendingArrow>
                        </Link>
                        {(activeRoom.role === "OWNER" || activeRoom.role === "ADMIN") && (
                          <Link
                            href="/bills"
                            className={buttonVariants({ variant: "outline", size: "sm" })}
                          >
                            <CalendarClock className="h-3.5 w-3.5" />
                            Manage Recurring Bills
                          </Link>
                        )}
                        <Link
                          href="/rooms"
                          className={buttonVariants({ variant: "outline", size: "sm" })}
                        >
                          All Rooms
                        </Link>
                      </div>

                      {rooms.length > 1 && (
                        <div className="border-t border-border pt-4">
                          <p className="mb-2.5 text-xs font-bold text-navy-900">
                            Switch Active Flat
                          </p>
                          <div className="grid gap-2 sm:grid-cols-2">
                            {rooms.map((room) => {
                              const isCurrent = room.id === activeRoom.id;
                              return (
                                <button
                                  key={room.id}
                                  type="button"
                                  disabled={isCurrent || Boolean(switchingRoomId)}
                                  onClick={() => void handleSwitchRoom(room.id)}
                                  className={cn(
                                    "flex items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-left transition-colors",
                                    isCurrent
                                      ? "border-royal-600 bg-sky-soft-50 text-royal-900"
                                      : "border-border bg-white text-ink-700 hover:border-sky-soft-200 cursor-pointer"
                                  )}
                                >
                                  <div className="min-w-0">
                                    <p className="truncate text-xs font-bold">{room.name}</p>
                                    <p className="text-[11px] text-ink-500">
                                      {room.city} · {room.role}
                                    </p>
                                  </div>
                                  {switchingRoomId === room.id ? (
                                    <Loader2 className="h-4 w-4 animate-spin text-royal-700" />
                                  ) : isCurrent ? (
                                    <Badge variant="default">Active</Badge>
                                  ) : null}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </>
                  )}
                </CardContent>
              </Card>
            </div>
          )}

          {/* 6. PRIVACY & DATA */}
          {activeSection === "privacy" && (
            <div className="space-y-6" role="tabpanel">
              <Card>
                <CardHeader>
                  <div>
                    <CardTitle>Your Account Data</CardTitle>
                    <CardDescription>
                      How RoomieFlow stores and protects your personal information
                    </CardDescription>
                  </div>
                </CardHeader>
                <CardContent className="space-y-3 text-xs leading-relaxed text-ink-600">
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="rounded-xl border border-border bg-surface-muted/60 p-3.5">
                      <p className="font-bold text-navy-900">Personal Data Stored</p>
                      <p className="mt-1">
                        Name, email, phone, occupation, city, UPI handle, notification preferences,
                        active sessions, and private assistant threads.
                      </p>
                    </div>
                    <div className="rounded-xl border border-border bg-surface-muted/60 p-3.5">
                      <p className="font-bold text-navy-900">Shared Ledger Integrity</p>
                      <p className="mt-1">
                        When an account with financial history is deleted, personal identity is
                        anonymized as &ldquo;Deleted Member&rdquo; so shared room balances remain
                        mathematically exact.
                      </p>
                    </div>
                  </div>
                  <p className="text-ink-500">
                    Need a copy of your room expenses? Export CSV directly from the{" "}
                    <Link href="/analytics" className="font-semibold text-royal-700 hover:underline">
                      Analytics
                    </Link>{" "}
                    page.
                  </p>
                </CardContent>
              </Card>

              <Card className="border-danger-100 bg-white">
                <CardHeader>
                  <div className="flex items-center gap-2.5">
                    <Trash2 className="h-4 w-4 text-danger-600" />
                    <div>
                      <CardTitle className="text-danger-600">Danger Zone</CardTitle>
                      <CardDescription>
                        Permanently delete your RoomieFlow account and personal data
                      </CardDescription>
                    </div>
                  </div>
                </CardHeader>
                <CardContent className="space-y-4">
                  {loadingDeletionStatus ? (
                    <div className="flex items-center gap-2 rounded-xl border border-border bg-surface-muted/60 p-3.5 text-xs text-ink-500">
                      <Loader2 className="h-4 w-4 animate-spin text-royal-700" />
                      Checking room ownership and balance status...
                    </div>
                  ) : deletionStatusError ? (
                    <div
                      role="alert"
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-danger-100 bg-danger-50 p-3.5 text-xs font-medium text-danger-700"
                    >
                      <span>{deletionStatusError}</span>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-8 bg-white"
                        onClick={() => loadDeletionStatusIfNeeded(true)}
                      >
                        Retry
                      </Button>
                    </div>
                  ) : liveDeletionStatus && !liveDeletionStatus.canDelete ? (
                    <div className="space-y-1.5 rounded-xl border border-warning-100 bg-warning-50 p-3.5 text-xs text-amber-900">
                      <p className="font-semibold">
                        Resolve these items before deleting your account:
                      </p>
                      {liveDeletionStatus.soleOwnerRooms.map((r) => (
                        <p key={`owner-${r.id}`}>
                          • Transfer ownership of <strong>{r.name}</strong>
                        </p>
                      ))}
                      {liveDeletionStatus.pendingSettlementRooms.map((r) => (
                        <p key={`pend-${r.id}`}>
                          • Resolve pending settlements in <strong>{r.name}</strong>
                        </p>
                      ))}
                      {liveDeletionStatus.unsettledRooms.map((r) => (
                        <p key={`bal-${r.id}`}>
                          • Settle your remaining balance in <strong>{r.name}</strong>
                        </p>
                      ))}
                    </div>
                  ) : (
                    <p className="text-xs leading-relaxed text-ink-500">
                      This permanently removes your profile, login methods, active sessions,
                      notifications, and private assistant threads.
                    </p>
                  )}

                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="border-danger-100 text-danger-600 hover:bg-danger-50"
                    disabled={
                      loadingDeletionStatus ||
                      Boolean(deletionStatusError) ||
                      Boolean(liveDeletionStatus && !liveDeletionStatus.canDelete)
                    }
                    onClick={() => {
                      setDeleteError(null);
                      setDeleteConfirmText("");
                      setDeletePassword("");
                      setDeleteOpen(true);
                    }}
                  >
                    <Trash2 className="h-4 w-4" />
                    Delete Account
                  </Button>
                </CardContent>
              </Card>
            </div>
          )}
        </div>
      </div>

      {/* Confirm Revoke Single Session Modal */}
      {pendingRevokeSession && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="revoke-single-session-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-navy-950/60 p-4 backdrop-blur-xs"
        >
          <Card className="max-h-[90dvh] w-full max-w-md overflow-y-auto shadow-[var(--shadow-elevated)]">
            <CardHeader>
              <div>
                <CardTitle id="revoke-single-session-title">
                  Sign out this device?
                </CardTitle>
                <CardDescription>
                  Revokes the active session for <strong>{pendingRevokeSession.label}</strong>.
                </CardDescription>
              </div>
            </CardHeader>
            <CardContent className="flex justify-end gap-2">
              <Button
                variant="outline"
                size="sm"
                disabled={Boolean(sessionBusyId)}
                onClick={() => setPendingRevokeSession(null)}
              >
                Cancel
              </Button>
              <Button
                variant="danger"
                size="sm"
                disabled={Boolean(sessionBusyId)}
                onClick={() => {
                  const targetId = pendingRevokeSession.id;
                  setPendingRevokeSession(null);
                  void handleRevokeSession(targetId);
                }}
              >
                Sign out device
              </Button>
            </CardContent>
          </Card>
        </div>
      )}

      {/* Confirm Revoke Other Sessions Modal */}
      {revokeOthersConfirmOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="revoke-sessions-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-navy-950/60 p-4 backdrop-blur-xs"
        >
          <Card className="max-h-[90dvh] w-full max-w-md overflow-y-auto shadow-[var(--shadow-elevated)]">
            <CardHeader>
              <div>
                <CardTitle id="revoke-sessions-title">Sign out all other devices?</CardTitle>
                <CardDescription>
                  Ends {otherSessionsCount} other active session
                  {otherSessionsCount === 1 ? "" : "s"}. This device will remain signed in.
                </CardDescription>
              </div>
            </CardHeader>
            <CardContent className="flex justify-end gap-2">
              <Button
                variant="outline"
                size="sm"
                disabled={Boolean(sessionBusyId)}
                onClick={() => setRevokeOthersConfirmOpen(false)}
              >
                Cancel
              </Button>
              <Button
                variant="danger"
                size="sm"
                disabled={Boolean(sessionBusyId)}
                onClick={() => void handleRevokeOtherSessions()}
              >
                {sessionBusyId === "ALL_OTHER" ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  "Sign out others"
                )}
              </Button>
            </CardContent>
          </Card>
        </div>
      )}

      {/* Permanent Account Deletion Modal */}
      {deleteOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-account-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-navy-950/60 p-4 backdrop-blur-xs"
        >
          <Card className="max-h-[90dvh] w-full max-w-md overflow-y-auto shadow-[var(--shadow-elevated)]">
            <CardHeader>
              <div>
                <CardTitle id="delete-account-title" className="text-danger-600">
                  Delete your account?
                </CardTitle>
                <CardDescription>
                  This action is permanent and signs you out on all devices.
                </CardDescription>
              </div>
            </CardHeader>
            <CardContent>
              <form onSubmit={(e) => void handleDeleteAccount(e)} className="space-y-4">
                {deleteError && (
                  <div
                    role="alert"
                    className="rounded-xl border border-danger-100 bg-danger-50 p-3 text-xs font-medium text-danger-600"
                  >
                    {deleteError}
                  </div>
                )}

                {profile.hasPassword && (
                  <div>
                    <Label htmlFor="del-password">Current Password</Label>
                    <Input
                      id="del-password"
                      type="password"
                      autoComplete="current-password"
                      value={deletePassword}
                      onChange={(e) => setDeletePassword(e.target.value)}
                      disabled={deleting}
                      required
                    />
                  </div>
                )}

                <div>
                  <Label htmlFor="del-confirm">
                    Type <code className="font-mono font-bold text-danger-600">DELETE</code> to
                    confirm
                  </Label>
                  <Input
                    id="del-confirm"
                    value={deleteConfirmText}
                    onChange={(e) => setDeleteConfirmText(e.target.value)}
                    placeholder="DELETE"
                    disabled={deleting}
                    required
                  />
                </div>

                <div className="flex justify-end gap-2 pt-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={deleting}
                    onClick={() => setDeleteOpen(false)}
                  >
                    Cancel
                  </Button>
                  <Button
                    type="submit"
                    size="sm"
                    disabled={deleting || deleteConfirmText.trim() !== "DELETE"}
                    className="bg-danger-600 text-white hover:bg-danger-700"
                  >
                    {deleting ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        Deleting...
                      </>
                    ) : (
                      "Permanently Delete"
                    )}
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
