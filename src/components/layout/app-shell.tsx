"use client";

import { useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  BarChart3,
  Bell,
  CalendarClock,
  ChevronDown,
  ClipboardCheck,
  Home,
  Info,
  LayoutDashboard,
  Loader2,
  LogOut,
  Menu,
  Plus,
  ReceiptIndianRupee,
  Scale,
  Settings,
  Sparkles,
  Users,
  X,
} from "lucide-react";
import { RoomieFlowLogo } from "@/components/layout/logo";
import { ThemeQuickToggle } from "@/components/layout/app-theme";
import { Avatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { LinkPendingIndicator } from "@/components/ui/link-pending-indicator";
import { authClient } from "@/lib/auth/client";
import { useDialogAccessibility } from "@/lib/hooks/use-dialog-accessibility";

const LazyExpenseFormModal = dynamic(
  () =>
    import("@/features/expenses/components/expense-form-modal").then(
      (mod) => mod.ExpenseFormModal
    ),
  { ssr: false }
);
import { setActiveRoomAction } from "@/features/rooms/actions";
import type { ExpenseMemberOptionDTO } from "@/lib/dal/expenses";
import type { UserProfileDTO } from "@/lib/dal/profile";
import type { UserRoomSummaryDTO } from "@/lib/dal/rooms";
import { cn } from "@/lib/utils";

interface NavItem {
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  badge?: string;
}

const PRIMARY_NAV: NavItem[] = [
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { href: "/rooms", label: "Rooms & Members", icon: Users },
  { href: "/expenses", label: "Expenses", icon: ReceiptIndianRupee },
  { href: "/expenses/balances", label: "Balances", icon: Scale },
  { href: "/bills", label: "Rent & Bills", icon: CalendarClock },
  { href: "/chores", label: "Household Tasks", icon: ClipboardCheck },
];

const INTELLIGENCE_NAV: NavItem[] = [
  { href: "/assistant", label: "Smart Assistant", icon: Sparkles, badge: "New" },
  { href: "/analytics", label: "Analytics", icon: BarChart3 },
  { href: "/notifications", label: "Notifications", icon: Bell },
  { href: "/settings", label: "Settings", icon: Settings },
];

const MOBILE_BOTTOM_NAV = [
  { href: "/dashboard", label: "Home", icon: Home },
  { href: "/expenses", label: "Expenses", icon: ReceiptIndianRupee },
  { href: "/bills", label: "Bills", icon: CalendarClock },
  { href: "/chores", label: "Tasks", icon: ClipboardCheck },
];

interface AppShellProps {
  children: React.ReactNode;
  currentUser: UserProfileDTO | null;
  authConfigured: boolean;
  unreadNotificationCount: number;
  rooms: UserRoomSummaryDTO[];
  activeRoomId: string | null;
}

export function AppShell({
  children,
  currentUser,
  authConfigured,
  unreadNotificationCount,
  rooms,
  activeRoomId,
}: AppShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [roomDropdownOpen, setRoomDropdownOpen] = useState(false);
  const [switchingRoom, setSwitchingRoom] = useState(false);
  const [expenseOpen, setExpenseOpen] = useState(false);
  const [loadingMembers, setLoadingMembers] = useState(false);
  const [membersByRoom, setMembersByRoom] = useState<
    Record<string, ExpenseMemberOptionDTO[]>
  >({});
  const [signingOut, setSigningOut] = useState(false);
  const [signOutError, setSignOutError] = useState<string | null>(null);
  const [addExpenseError, setAddExpenseError] = useState<string | null>(null);
  const [resendingVerify, setResendingVerify] = useState(false);
  const [verifyNotice, setVerifyNotice] = useState<string | null>(null);
  const roomDropdownRef = useRef<HTMLDivElement | null>(null);

  const mobileDrawerRef = useDialogAccessibility<HTMLElement>({
    open: mobileMenuOpen,
    onClose: () => setMobileMenuOpen(false),
  });

  useEffect(() => {
    if (!roomDropdownOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setRoomDropdownOpen(false);
    };
    const onPointerDown = (e: MouseEvent) => {
      if (
        roomDropdownRef.current &&
        !roomDropdownRef.current.contains(e.target as Node)
      ) {
        setRoomDropdownOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("mousedown", onPointerDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("mousedown", onPointerDown);
    };
  }, [roomDropdownOpen]);

  const handleResendVerification = async () => {
    if (!currentUser?.email || resendingVerify) return;
    setResendingVerify(true);
    setVerifyNotice(null);
    try {
      const { error } = await authClient.sendVerificationEmail({
        email: currentUser.email,
        callbackURL: "/verify-email?verified=1",
      });
      setVerifyNotice(
        error
          ? "Could not send verification email right now. Please try again shortly."
          : "Verification link sent. Check your inbox (and spam folder)."
      );
    } catch {
      setVerifyNotice("Could not reach the authentication server. Please try again.");
    } finally {
      setResendingVerify(false);
    }
  };

  const displayName =
    currentUser?.name ?? (authConfigured ? "Account unavailable" : "Setup required");
  const displaySub =
    currentUser?.upiId ||
    currentUser?.email ||
    (authConfigured ? "Profile not loaded" : "Configure database");
  const activeRoom = rooms.find((room) => room.id === activeRoomId) ?? rooms[0] ?? null;
  const unreadCount = unreadNotificationCount;
  const activeRoomMembers = activeRoom ? membersByRoom[activeRoom.id] ?? [] : [];

  const handleOpenAddExpense = async () => {
    if (!activeRoom || loadingMembers) return;
    setAddExpenseError(null);

    // Always refresh active room members on open so newly joined/removed/renamed roommates stay current
    setLoadingMembers(true);
    try {
      const res = await fetch(
        `/api/rooms/${encodeURIComponent(activeRoom.id)}/members`,
        { cache: "no-store" }
      );
      if (!res.ok) {
        setAddExpenseError("Could not load room members for this expense. Please try again.");
        return;
      }
      const data = (await res.json()) as { members?: ExpenseMemberOptionDTO[] };
      if (!data.members || data.members.length === 0) {
        setAddExpenseError("No active members found for this room.");
        return;
      }
      setMembersByRoom((prev) => ({ ...prev, [activeRoom.id]: data.members! }));
      setExpenseOpen(true);
    } catch {
      setAddExpenseError("Network error while loading room members.");
    } finally {
      setLoadingMembers(false);
    }
  };

  const handleSelectRoom = async (roomId: string) => {
    setRoomDropdownOpen(false);
    if (switchingRoom || roomId === activeRoom?.id) return;
    setSwitchingRoom(true);
    try {
      await setActiveRoomAction(roomId);
    } finally {
      setSwitchingRoom(false);
    }
  };

  const isActive = (href: string) => {
    if (href === "/expenses") {
      return (
        pathname === "/expenses" ||
        (pathname.startsWith("/expenses/") && !pathname.startsWith("/expenses/balances"))
      );
    }
    return pathname === href || pathname.startsWith(`${href}/`);
  };

  const mobileActiveIndex = MOBILE_BOTTOM_NAV.findIndex((item) => isActive(item.href) || (item.href === "/expenses" && pathname.startsWith("/expenses/")));
  const mobileGlassIndex = mobileMenuOpen || mobileActiveIndex < 0 ? 4 : mobileActiveIndex;

  const handleSignOut = async () => {
    if (signingOut) return;
    setSigningOut(true);
    setSignOutError(null);
    try {
      const { error } = await authClient.signOut();
      if (error) {
        setSignOutError("Could not sign out cleanly. Please try again.");
        return;
      }
      router.push("/login");
      router.refresh();
    } catch {
      setSignOutError("Could not reach the authentication server. Please try again.");
    } finally {
      setSigningOut(false);
    }
  };

  const renderNavSection = (title: string, items: NavItem[], onNavigate?: () => void) => (
    <div>
      <p className="mb-2 px-3 text-[10px] font-bold uppercase tracking-widest text-ink-500">
        {title}
      </p>
      <div className="space-y-1">
        {items.map((item) => {
          const active = isActive(item.href);
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={active ? "page" : undefined}
              onClick={onNavigate}
              className={cn(
                "group flex items-center justify-between gap-1.5 rounded-xl px-2.5 py-2.5 text-sm font-semibold transition-all",
                active
                  ? "rf-neu-nav-active bg-surface-subtle text-accent-strong"
                  : "text-ink-700 hover:bg-surface-subtle hover:text-ink-900"
              )}
            >
              <span className="flex min-w-0 items-center gap-2.5">
                <item.icon
                  className={cn(
                    "h-4 w-4 shrink-0",
                    active ? "text-accent-ink" : "text-ink-500 group-hover:text-accent-strong"
                  )}
                />
                <span className="truncate">{item.label}</span>
              </span>
              <LinkPendingIndicator className="text-accent-ink" />
              {item.badge && (
                <span
                  className={cn(
                    "rounded-full px-2 py-0.5 text-[10px] font-bold",
                    active ? "bg-accent-surface-strong text-accent-strong" : "bg-sky-soft-50 text-accent-ink"
                  )}
                >
                  {item.badge}
                </span>
              )}
              {item.href === "/notifications" && unreadCount > 0 && (
                <span className="rounded-full bg-royal-700 px-2 py-0.5 text-[10px] font-bold text-white tabular-nums">
                  {unreadCount}
                </span>
              )}
            </Link>
          );
        })}
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-page">
      {/* Desktop Sidebar */}
      <aside className="rf-neu-sidebar rf-liquid-glass-sidebar fixed inset-y-0 left-0 z-30 hidden w-66 flex-col border-r border-border bg-surface lg:flex">
        <div className="flex h-16 items-center justify-between border-b border-border px-5">
          <Link href="/" aria-label="RoomieFlow home">
            <RoomieFlowLogo variant="dark" size="md" />
          </Link>
        </div>

        {/* Room Switcher */}
        <div ref={roomDropdownRef} className="relative px-3.5 pt-4">
          <button
            type="button"
            aria-expanded={roomDropdownOpen}
            aria-haspopup="menu"
            onClick={() => setRoomDropdownOpen((prev) => !prev)}
            className="rf-neu-inset flex w-full items-center justify-between gap-2 rounded-xl border border-border bg-surface-muted px-3 py-2.5 text-left transition-colors hover:border-royal-500/60"
          >
            <div className="min-w-0">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-ink-500">
                Active Flat
              </p>
              <p className="truncate text-sm font-bold text-ink-900">
                {activeRoom ? activeRoom.name : "No flat yet"}
              </p>
            </div>
            <ChevronDown className="h-4 w-4 shrink-0 text-accent-ink" />
          </button>

          {roomDropdownOpen && (
            <div className="absolute left-3.5 right-3.5 top-full z-40 mt-1.5 rounded-xl border border-border bg-surface p-1.5 shadow-[var(--shadow-elevated)]">
              {rooms.length === 0 ? (
                <Link
                  href="/rooms"
                  onClick={() => setRoomDropdownOpen(false)}
                  className="flex w-full flex-col rounded-lg px-3 py-2 text-left text-ink-700 hover:bg-surface-subtle"
                >
                  <span className="text-xs font-bold text-ink-900">Create or join a flat</span>
                  <span className="text-[11px] text-ink-500">
                    Open Rooms &amp; Members
                  </span>
                </Link>
              ) : (
                <>
                  {rooms.map((room) => (
                    <button
                      key={room.id}
                      type="button"
                      disabled={switchingRoom}
                      onClick={() => void handleSelectRoom(room.id)}
                      className={cn(
                        "flex w-full flex-col rounded-lg px-3 py-2 text-left transition-colors cursor-pointer",
                        room.id === activeRoom?.id
                          ? "bg-sky-soft-50 text-accent-strong"
                          : "text-ink-700 hover:bg-surface-subtle"
                      )}
                    >
                      <span className="text-xs font-bold">{room.name}</span>
                      <span className="text-[11px] text-ink-500">
                        {room.type} · {room.city}
                      </span>
                    </button>
                  ))}
                  <Link
                    href="/rooms"
                    onClick={() => setRoomDropdownOpen(false)}
                    className="mt-1 block rounded-lg border-t border-border px-3 pt-2 pb-1 text-[11px] font-semibold text-accent-ink hover:text-ink-900"
                  >
                    Manage all rooms →
                  </Link>
                </>
              )}
            </div>
          )}
        </div>

        <nav className="scrollbar-subtle flex-1 space-y-6 overflow-y-auto px-3.5 py-5">
          {renderNavSection("Living & Money", PRIMARY_NAV)}
          {renderNavSection("Insights & Account", INTELLIGENCE_NAV)}
        </nav>

        <div className="border-t border-border p-3.5">
          <div className="flex items-center gap-2">
            <Link
              href="/settings"
              className="flex min-w-0 flex-1 items-center gap-3 rounded-xl px-2 py-2 transition-colors hover:bg-surface-subtle"
            >
              <Avatar
                name={displayName}
                src={currentUser?.image ?? null}
                size="sm"
                colorClass="bg-royal-600 text-white ring-surface"
              />
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs font-bold text-ink-900">{displayName}</p>
                <p className="truncate text-[11px] text-ink-500">{displaySub}</p>
              </div>
            </Link>
            {authConfigured && currentUser && (
              <button
                type="button"
                onClick={() => void handleSignOut()}
                disabled={signingOut}
                title="Sign out"
                aria-label="Sign out"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-ink-600 transition-colors hover:bg-surface-subtle hover:text-ink-900 cursor-pointer"
              >
                <LogOut className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>
      </aside>

      {/* Mobile Slide-over Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div
            className="fixed inset-0 bg-navy-950/60 backdrop-blur-[2px]"
            onClick={() => setMobileMenuOpen(false)}
            aria-hidden="true"
          />
          <aside
            ref={mobileDrawerRef}
            role="dialog"
            aria-modal="true"
            aria-label="Navigation menu"
            tabIndex={-1}
            className="relative z-10 flex h-full w-72 max-w-[85vw] flex-col bg-surface shadow-[var(--shadow-elevated)]"
          >
            <div className="flex h-16 items-center justify-between border-b border-border px-4">
              <RoomieFlowLogo variant="dark" size="md" />
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Close navigation"
                className="flex h-9 w-9 items-center justify-center rounded-xl text-ink-600 hover:bg-surface-subtle"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="border-b border-border px-3.5 py-3">
              <p className="mb-1.5 text-[10px] font-bold uppercase tracking-widest text-ink-500">
                Active Flat
              </p>
              {rooms.length === 0 ? (
                <Link
                  href="/rooms"
                  onClick={() => setMobileMenuOpen(false)}
                  className="block rounded-xl border border-border bg-surface-muted px-3 py-2 text-xs font-semibold text-ink-900"
                >
                  Create or join a flat →
                </Link>
              ) : (
                <div className="space-y-1">
                  {rooms.map((room) => (
                    <button
                      key={room.id}
                      type="button"
                      disabled={switchingRoom}
                      onClick={() => {
                        setMobileMenuOpen(false);
                        void handleSelectRoom(room.id);
                      }}
                      className={cn(
                        "flex w-full items-center justify-between rounded-xl px-3 py-2 text-left text-xs font-semibold transition-colors",
                        room.id === activeRoom?.id
                          ? "bg-sky-soft-50 text-accent-strong border border-royal-500/40"
                          : "bg-surface-muted text-ink-700 hover:bg-surface-subtle"
                      )}
                    >
                      <span className="truncate">{room.name}</span>
                      <span className="ml-2 shrink-0 text-[10px] opacity-75">{room.role}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
            <nav className="scrollbar-subtle flex-1 space-y-6 overflow-y-auto px-3.5 py-5">
              {renderNavSection("Living & Money", PRIMARY_NAV, () => setMobileMenuOpen(false))}
              {renderNavSection("Insights & Account", INTELLIGENCE_NAV, () =>
                setMobileMenuOpen(false)
              )}
            </nav>
            <div className="space-y-3 border-t border-border p-4 text-xs text-ink-500">
              <div className="flex items-center justify-between gap-2"><span className="font-semibold text-ink-700">Appearance</span><ThemeQuickToggle /></div>
              <p>
                {currentUser ? (
                  <>
                    Signed in as <span className="font-bold text-ink-900">{displayName}</span>
                  </>
                ) : (
                  <span className="font-semibold text-ink-900">{displayName}</span>
                )}
              </p>
              {authConfigured && currentUser && (
                <Button
                  variant="outline"
                  size="sm"
                  className="w-full border-border bg-surface-muted text-ink-900 hover:bg-surface-subtle"
                  onClick={() => void handleSignOut()}
                  disabled={signingOut}
                >
                  <LogOut className="h-3.5 w-3.5" />
                  {signingOut ? "Signing out..." : "Sign out"}
                </Button>
              )}
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col lg:pl-66">
        {/* Top Bar */}
        <header className="rf-neu-topbar sticky top-0 z-20 flex h-16 items-center justify-between gap-2 border-b border-border bg-surface px-3 sm:gap-3 sm:px-6 lg:px-8">
          <div className="flex min-w-0 items-center gap-2 sm:gap-3">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="rf-neu-control flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-border bg-surface text-ink-900 lg:hidden"
            >
              <Menu className="h-5 w-5" />
            </button>
            <Link href="/dashboard" className="rf-neu-header-logo min-w-0 lg:hidden" aria-label="Go to Dashboard">
              <RoomieFlowLogo variant="dark" size="sm" />
            </Link>
            <div className="hidden items-center gap-2 lg:flex">
              {activeRoom ? (
                <Link
                  href={`/rooms/${activeRoom.id}`}
                  className="rounded-full border border-sky-soft-200 bg-sky-soft-50 px-3 py-1 text-xs font-semibold text-royal-800 hover:bg-sky-soft-100 transition-colors"
                >
                  {activeRoom.neighborhood ? `${activeRoom.neighborhood} · ` : ""}
                  {activeRoom.city}
                </Link>
              ) : (
                <Link
                  href="/rooms"
                  className="rounded-full border border-sky-soft-200 bg-sky-soft-50 px-3 py-1 text-xs font-semibold text-royal-800 hover:bg-sky-soft-100 transition-colors"
                >
                  No active flat · Set up
                </Link>
              )}
              {!currentUser && (
                <span className="rounded-full bg-warning-50 px-2.5 py-1 text-[11px] font-semibold text-warning-700">
                  {authConfigured ? "Account unavailable" : "Setup Pending"}
                </span>
              )}
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2 sm:gap-2.5">
            <div className="hidden md:block"><ThemeQuickToggle compact /></div>
            <Link
              href="/assistant"
              className="hidden items-center gap-1.5 rounded-xl border border-sky-soft-200 bg-sky-soft-50 px-3 py-2 text-xs font-semibold text-royal-800 transition-colors hover:bg-sky-soft-100 sm:inline-flex"
            >
              <Sparkles className="h-3.5 w-3.5 text-royal-700" />
              Assistant
            </Link>

            <Link
              href="/notifications"
              aria-label={
                unreadCount > 0
                  ? `Notifications (${unreadCount} unread)`
                  : "Notifications"
              }
              className="rf-neu-control relative flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-border bg-surface text-ink-700 transition-colors hover:bg-surface-muted hover:text-navy-900"
            >
              <Bell className="h-4 w-4" />
              {unreadCount > 0 && (
                <span
                  aria-hidden="true"
                  className="absolute right-2 top-2 h-2 w-2 rounded-full bg-royal-700 ring-2 ring-white"
                />
              )}
            </Link>

            <Button
              size="sm"
              aria-label="Add Expense"
              className="h-9 px-3 sm:px-3.5"
              title={!activeRoom ? "Create or join a flat first to add expenses" : undefined}
              disabled={!activeRoom || loadingMembers}
              onClick={() => void handleOpenAddExpense()}
            >
              {loadingMembers ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Plus className="h-4 w-4" />
              )}
              <span className="hidden sm:inline">Add Expense</span>
              <span className="sm:hidden">Add</span>
            </Button>
          </div>
        </header>

        {/* Page Body */}
        <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-5 pb-28 sm:px-6 sm:py-6 lg:px-8 lg:pb-10">
          {(signOutError || addExpenseError) && (
            <div
              role="alert"
              className="mb-5 flex items-center justify-between gap-3 rounded-2xl border border-danger-100 bg-danger-50 px-4 py-3 text-xs font-medium text-danger-700"
            >
              <span>{signOutError ?? addExpenseError}</span>
              <button
                type="button"
                aria-label="Dismiss error"
                onClick={() => {
                  setSignOutError(null);
                  setAddExpenseError(null);
                }}
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-danger-700 hover:bg-danger-100"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
          {authConfigured && currentUser && !currentUser.emailVerified && (
            <div
              role="status"
              className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-sky-soft-200 bg-sky-soft-50 px-4 py-3 text-xs text-royal-900"
            >
              <div className="flex items-start gap-2.5">
                <Info className="mt-0.5 h-4 w-4 shrink-0 text-royal-700" />
                <span>
                  <strong>Verify your email</strong> ({currentUser.email}) to secure account
                  recovery and notifications.
                  {verifyNotice ? <span className="ml-1.5 font-semibold">{verifyNotice}</span> : null}
                </span>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-8 bg-white text-xs"
                onClick={() => void handleResendVerification()}
                disabled={resendingVerify}
              >
                {resendingVerify ? "Sending..." : "Resend link"}
              </Button>
            </div>
          )}
          {!authConfigured && (
            <div className="mb-5 flex items-start gap-2.5 rounded-2xl border border-warning-100 bg-warning-50 px-4 py-3 text-xs text-amber-900">
              <Info className="mt-0.5 h-4 w-4 shrink-0 text-warning-700" />
              <span>
                <strong>Database setup required to activate live auth &amp; profiles:</strong>{" "}
                Configure your environment variables and initialize the database schema, then
                restart the server.
              </span>
            </div>
          )}
          {children}
        </main>
      </div>

      {/* Mobile Bottom Navigation */}
      <nav
        aria-label="Mobile quick navigation"
        data-glass-index={mobileGlassIndex}
        className="rf-neu-bottom-nav rf-liquid-glass-nav fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 lg:hidden"
      >
        {MOBILE_BOTTOM_NAV.map((item, index) => {
          const active = index === mobileActiveIndex;
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={active ? "page" : undefined}
              data-glass-selected={index === mobileGlassIndex ? "true" : undefined}
              className={cn(
                "flex flex-col items-center justify-center gap-1 py-2.5 text-[11px] font-semibold transition-colors",
                active ? "text-royal-700" : "text-ink-500"
              )}
            >
              <item.icon className={cn("h-5 w-5", active && "text-royal-700")} />
              <span>{item.label}</span>
            </Link>
          );
        })}
        <button
          type="button"
          aria-expanded={mobileMenuOpen}
          aria-label="More navigation options"
          data-glass-selected={mobileGlassIndex === 4 ? "true" : undefined}
          onClick={() => setMobileMenuOpen(true)}
          className="flex flex-col items-center justify-center gap-1 py-2.5 text-[11px] font-semibold text-ink-500"
        >
          <Menu className="h-5 w-5 text-ink-600" />
          <span>More</span>
        </button>
      </nav>

      {activeRoom && expenseOpen && activeRoomMembers.length > 0 && (
        <LazyExpenseFormModal
          key={activeRoom.id}
          open={expenseOpen}
          onClose={() => setExpenseOpen(false)}
          roomId={activeRoom.id}
          roomName={activeRoom.name}
          members={activeRoomMembers}
        />
      )}
    </div>
  );
}

