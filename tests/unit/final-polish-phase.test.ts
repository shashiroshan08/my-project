import fs from "node:fs";
import path from "node:path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({
    refresh: vi.fn(),
    push: vi.fn(),
    replace: vi.fn(),
  }),
  usePathname: () => "/expenses/exp-123",
}));
vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    ...props
  }: {
    href: string;
    children?: React.ReactNode;
    [key: string]: unknown;
  }) => React.createElement("a", { href, ...props }, children),
  useLinkStatus: () => ({ pending: false }),
}));
vi.mock("next/dynamic", () => ({
  default: () => () => null,
}));
vi.mock("@/lib/auth/client", () => ({
  authClient: {
    signOut: vi.fn(),
    sendVerificationEmail: vi.fn(),
  },
}));
vi.mock("@/features/rooms/actions", () => ({
  setActiveRoomAction: vi.fn(),
}));

import { Avatar } from "@/components/ui/avatar";
import { AppShell } from "@/components/layout/app-shell";
import { NotificationsView } from "@/features/notifications/components/notifications-view";
import type { NotificationDTO } from "@/lib/dal/notifications";

function readSrc(relPath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relPath), "utf8");
}

describe("Final Polish Phase regression tests", () => {
  it("Avatar renders safe Google https images with initials fallback and role=img", () => {
    const imgHtml = renderToStaticMarkup(
      React.createElement(Avatar, {
        name: "Aarav Sharma",
        src: "https://lh3.googleusercontent.com/a/example",
      })
    );
    expect(imgHtml).toContain('role="img"');
    expect(imgHtml).toContain("https://lh3.googleusercontent.com/a/example");

    const badSrcHtml = renderToStaticMarkup(
      React.createElement(Avatar, {
        name: "Aarav Sharma",
        src: "javascript:alert(1)",
      })
    );
    expect(badSrcHtml).not.toContain("<img");
    expect(badSrcHtml).toContain("AS");
  });

  it("AppShell highlights Expenses on /expenses/[expenseId], adds unread aria-label, and removes Signed in pill", () => {
    const Shell = AppShell as React.FunctionComponent<
      Omit<React.ComponentProps<typeof AppShell>, "children">
    >;
    const html = renderToStaticMarkup(
      React.createElement(
        Shell,
        {
          currentUser: {
            id: "u-1",
            name: "Aarav Sharma",
            firstName: "Aarav",
            email: "aarav@example.in",
            emailVerified: true,
            image: "https://lh3.googleusercontent.com/a/pic",
            phone: "",
            occupation: "",
            city: "Bengaluru",
            upiId: "aarav@okaxis",
            rentReminders: true,
            expenseAlerts: true,
            choreDigest: true,
            weeklySummary: false,
            hasPassword: true,
            connectedProviders: ["google"],
          },
          authConfigured: true,
          unreadNotificationCount: 4,
          rooms: [],
          activeRoomId: null,
        },
        React.createElement("div", null, "Expense detail")
      )
    );
    expect(html).toContain('aria-label="Notifications (4 unread)"');
    expect(html).toContain('aria-current="page"');
    expect(html).not.toContain(">Signed in<");
    expect(html).toContain("https://lh3.googleusercontent.com/a/pic");
  });

  it("Rooms & Invites fix ordinal grammar, pluralization, draft reset, and per-action pending state", () => {
    const hub = readSrc("src/features/rooms/components/rooms-hub.tsx");
    expect(hub).toContain("formatOrdinalDay(room.rentCycleDay)");
    expect(hub).toContain("activatingRoomId");
    expect(hub).toContain("resetCreateForm");

    const detail = readSrc("src/features/rooms/components/room-detail-view.tsx");
    expect(detail).toContain("formatOrdinalDay(room.rentCycleDay)");
    expect(detail).toContain("openEditModal");
    expect(detail).toContain("busyKey");
    expect(detail).toContain("confirmError");

    const invite = readSrc("src/features/rooms/components/invite-join-card.tsx");
    expect(invite).toContain('=== 1 ? "member" : "members"');
  });

  it("Expenses, Balances, and Bills enforce split labels, error display, payer Cancel, and deep-link scroll", () => {
    const expModal = readSrc("src/features/expenses/components/expense-form-modal.tsx");
    expect(expModal).toContain("Exact share in rupees for");
    expect(expModal).toContain("Percentage share for");
    expect(expModal).toContain("fieldErrors.exactSplits");
    expect(expModal).toContain("fieldErrors.percentageSplits");
    expect(expModal).toContain("Accurate rupee splitting");

    const expView = readSrc("src/features/expenses/components/expenses-view.tsx");
    expect(expView).toContain("Reset filters");

    const balances = readSrc("src/features/expenses/components/balances-view.tsx");
    expect(balances).toContain("confirmDecision");
    expect(balances).toContain("openSettleModal");
    expect(balances).toContain("scrollIntoView");
    expect(balances).toContain('transfer.canConfirmReceived ? "Reject" : "Cancel"');

    const bills = readSrc("src/features/bills/components/bills-view.tsx");
    expect(bills).toContain("Current Month");
    expect(bills).toContain("LinkPendingArrow");
    expect(bills).toContain("scrollIntoView");
    expect(bills).toContain("Exact bill share in rupees for");
  });

  it("Household Tasks includes Edit modal, Archive confirmation, multi-assignee preservation, and expense payer/participants", () => {
    const chores = readSrc("src/features/chores/components/chores-view.tsx");
    expect(chores).toContain("updateChoreAction");
    expect(chores).toContain("Archive household task?");
    expect(chores).toContain("Edit Household Task");
    expect(chores).toContain("task-exp-payer");
    expect(chores).toContain("Split Equally Among");
    expect(chores).toContain("occ.assignees.length > 1");
  });

  it("Notifications uses true server-side unread count and horizontal mobile filter strip", () => {
    const items: NotificationDTO[] = [
      {
        id: "n-1",
        type: "SYSTEM",
        title: "Welcome",
        body: "Read item",
        readAt: "2026-12-29T00:00:00.000Z",
        createdAt: "2026-12-29T00:00:00.000Z",
        targetHref: "/settings",
        targetLabel: "Open Settings",
        targetUnavailableReason: null,
      },
    ];
    const html = renderToStaticMarkup(
      React.createElement(NotificationsView, {
        initialNotifications: items,
        initialTotalCount: 80,
        initialUnreadCount: 7,
        initialHasMore: true,
        authConfigured: true,
      })
    );
    expect(html).toContain("Unread (7)");
    expect(html).toContain("7 unread");
    expect(html).toContain("overflow-x-auto");
    expect(html).toContain('role="tablist"');

    const src = readSrc("src/features/notifications/components/notifications-view.tsx");
    expect(src).toContain("if (!res.ok)");
  });

  it("Smart Assistant supports constrained mobile chat, multiline Enter/Shift+Enter, optimistic bubbles, and thread history", () => {
    const view = readSrc("src/features/assistant/components/assistant-view.tsx");
    expect(view).toContain("h-[calc(100dvh-16rem)]");
    expect(view).toContain('role="log"');
    expect(view).toContain('aria-live="polite"');
    expect(view).toContain("event.shiftKey");
    expect(view).toContain("optimistic-");
    expect(view).toContain("Recent Chats");
    expect(view).not.toContain("Neon database");

    const dal = readSrc("src/lib/dal/assistant.ts");
    expect(dal).toContain("getAssistantThreadsDTO");
    expect(dal).toContain("getAssistantThreadByIdDTO");
  });

  it("Analytics, Dashboard, and Settings handle CSV errors, clickable insights, prior-month bills, deletion errors, and single-session confirm", () => {
    const analytics = readSrc("src/features/analytics/components/analytics-view.tsx");
    expect(analytics).toContain("handleExportCsv");
    expect(analytics).toContain("formatShortRupeeTick");
    expect(analytics).toContain("getInsightHref");
    expect(analytics).toContain("firstNameCounts");

    const miniChart = readSrc("src/features/analytics/components/mini-spend-chart.tsx");
    expect(miniChart).toContain("<SpendTrend");
    const trend = readSrc("src/features/analytics/components/spend-trend.tsx");
    expect(trend).toContain('aria-pressed=');
    expect(trend).toContain('aria-live="polite"');

    const dashboard = readSrc("src/app/(app)/dashboard/page.tsx");
    expect(dashboard).toContain("priorMonthOverdueCount > 0");
    expect(dashboard).toContain("No settlements awaiting confirmation right now.");

    const settings = readSrc("src/features/profile/components/settings-view.tsx");
    expect(settings).toContain("deletionStatusError");
    expect(settings).toContain("pendingRevokeSession");
    expect(settings).toContain("Sign out this device?");
  });
});
