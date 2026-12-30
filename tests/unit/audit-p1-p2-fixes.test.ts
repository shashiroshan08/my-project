import fs from "node:fs";
import path from "node:path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }), headers: async () => new Headers() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({
    refresh: vi.fn(),
    push: vi.fn(),
    replace: vi.fn(),
  }),
  redirect: (url: string) => {
    const err = new Error(`NEXT_REDIRECT:${url}`);
    throw err;
  },
}));
vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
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

const mockGetSessionCookie = vi.fn();
vi.mock("better-auth/cookies", () => ({
  getSessionCookie: (...args: unknown[]) => mockGetSessionCookie(...args),
}));

vi.mock("@/lib/auth/client", () => ({
  authClient: {
    signIn: { email: vi.fn(), social: vi.fn() },
    signUp: { email: vi.fn() },
  },
}));

const mockGetDb = vi.fn();
vi.mock("@/lib/db", async () => {
  const actual = await vi.importActual<typeof import("@/lib/db/schema")>(
    "@/lib/db/schema"
  );
  return {
    getDb: (...args: unknown[]) => mockGetDb(...args),
    schema: actual,
  };
});

import { proxy } from "@/proxy";
import { filterUsersByNotificationPref } from "@/lib/notifications/prefs";
import { InviteJoinCard } from "@/features/rooms/components/invite-join-card";
import { LoginForm, SignupForm } from "@/features/auth/components/auth-forms";
import { NotificationsView } from "@/features/notifications/components/notifications-view";
import AppSectionError from "@/app/(app)/error";
import AuthLayout from "@/app/(auth)/layout";
import type { InvitePreviewDTO } from "@/lib/dal/rooms";
import type { NotificationDTO } from "@/lib/dal/notifications";

describe("Audit P1/P2 regression tests", () => {
  const origDbUrl = process.env.DATABASE_URL;
  const origSecret = process.env.BETTER_AUTH_SECRET;

  beforeEach(() => {
    vi.clearAllMocks();
    process.env.DATABASE_URL = "postgresql://user:pass@localhost:5432/testdb";
    process.env.BETTER_AUTH_SECRET = "x".repeat(40);
  });

  afterEach(() => {
    process.env.DATABASE_URL = origDbUrl;
    process.env.BETTER_AUTH_SECRET = origSecret;
  });

  it("prevents infinite redirect loops when /login is reached with ?session=expired and a stale cookie", () => {
    mockGetSessionCookie.mockReturnValue("stale-cookie-value");

    // /login?session=expired MUST pass through instead of redirecting back to /dashboard
    const expiredReq = new NextRequest("https://example.com/login?session=expired");
    const expiredRes = proxy(expiredReq);
    expect(expiredRes.status).toBe(200);
    expect(expiredRes.headers.get("location")).toBeNull();

    // Regular /login with a cookie still redirects optimistically to /dashboard
    const normalReq = new NextRequest("https://example.com/login");
    const normalRes = proxy(normalReq);
    expect(normalRes.status).toBe(307);
    expect(normalRes.headers.get("location")).toBe("https://example.com/dashboard");
  });

  it("redirects unauthenticated protected routes to /login?next=...", () => {
    mockGetSessionCookie.mockReturnValue(null);
    const req = new NextRequest("https://example.com/rooms/abc?tab=invites");
    const res = proxy(req);
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe(
      "https://example.com/login?next=%2Frooms%2Fabc%3Ftab%3Dinvites"
    );
  });

  it("renders session expired notice on LoginForm and preserves ?next= across invite -> signup <-> login", () => {
    const preview: InvitePreviewDTO = {
      valid: true,
      roomId: "r-1",
      roomName: "Indiranagar 3BHK",
      roomType: "3BHK Apartment",
      city: "Bengaluru",
      memberCount: 3,
      alreadyMember: false,
    };

    const inviteHtml = renderToStaticMarkup(
      React.createElement(InviteJoinCard, {
        code: "ABCD1234",
        preview,
        isSignedIn: false,
      })
    );
    expect(inviteHtml).toContain("/login?next=%2Finvite%2FABCD1234");
    expect(inviteHtml).toContain("/signup?next=%2Finvite%2FABCD1234");

    const loginHtml = renderToStaticMarkup(
      React.createElement(LoginForm, {
        authConfigured: true,
        nextPath: "/invite/ABCD1234",
        sessionExpired: true,
      })
    );
    expect(loginHtml).toContain("session expired");
    expect(loginHtml).toContain("/signup?next=%2Finvite%2FABCD1234");
    expect(loginHtml).toContain("household tasks");

    const signupHtml = renderToStaticMarkup(
      React.createElement(SignupForm, {
        authConfigured: true,
        nextPath: "/invite/ABCD1234",
      })
    );
    expect(signupHtml).toContain("/login?next=%2Finvite%2FABCD1234");
  });

  it("removes outdated Phase 1 and Chore copy from auth layout and app surfaces", async () => {
    const authHtml = renderToStaticMarkup(
      await AuthLayout({ children: React.createElement("div", null, "form") })
    );
    expect(authHtml).toContain('data-theme="light"');
    expect(authHtml).toContain("Switch to dark theme");
    expect(authHtml).not.toContain("coming in Phase 1");
    expect(authHtml).not.toContain("weekly chore");
    expect(authHtml).toContain("weekly household task");

    const rootLayoutSrc = fs.readFileSync(
      path.resolve(process.cwd(), "src/app/layout.tsx"),
      "utf8"
    );
    expect(rootLayoutSrc).not.toContain("automate chores");
    expect(rootLayoutSrc).toContain("household task tracker");

    const marketingSrc = fs.readFileSync(
      path.resolve(process.cwd(), "src/app/(marketing)/page.tsx"),
      "utf8"
    );
    expect(marketingSrc).not.toContain("Fair Chore Management");
    expect(marketingSrc).toContain("Fair Household Tasks");
    expect(marketingSrc).not.toContain('badge: "Chore"');
  });

  it("renders app-level error boundary with recovery actions", () => {
    const html = renderToStaticMarkup(
      React.createElement(AppSectionError, {
        error: Object.assign(new Error("boom"), { digest: "DIGEST123" }),
        reset: () => {},
      })
    );
    expect(html).toContain("Could not load this view");
    expect(html).toContain("DIGEST123");
    expect(html).toContain("Try again");
    expect(html).toContain('href="/dashboard"');
  });

  it("renders SYSTEM filter tab, accurate helper text, and pagination button in NotificationsView", () => {
    const items: NotificationDTO[] = [
      {
        id: "n-1",
        type: "SYSTEM",
        title: "Welcome",
        body: "Hello",
        readAt: null,
        createdAt: "2026-12-29T00:00:00.000Z",
        targetHref: "/settings",
        targetLabel: "Open Settings",
        targetUnavailableReason: null,
      },
    ];
    const html = renderToStaticMarkup(
      React.createElement(NotificationsView, {
        initialNotifications: items,
        initialTotalCount: 65,
        initialHasMore: true,
        authConfigured: true,
      })
    );
    expect(html).toContain("System");
    expect(html).toContain("All (65)");
    expect(html).toContain("Load older notifications (1 of 65)");
    expect(html).toContain("Click a linked notification to open it");
    expect(html).not.toContain("Click any notification to toggle read or unread status");
  });

  it("filters notification recipients by saved preferences and defaults missing profiles to true", async () => {
    const mockSelect = vi.fn().mockReturnValue({
      from: vi.fn().mockReturnValue({
        where: vi.fn().mockResolvedValue([
          {
            userId: "u-allow",
            rentReminders: true,
            expenseAlerts: true,
            choreDigest: true,
            weeklySummary: false,
          },
          {
            userId: "u-optout",
            rentReminders: true,
            expenseAlerts: false,
            choreDigest: true,
            weeklySummary: false,
          },
        ]),
      }),
    });

    const dbLike = { select: mockSelect } as unknown as Parameters<
      typeof filterUsersByNotificationPref
    >[0];

    const allowed = await filterUsersByNotificationPref(
      dbLike,
      ["u-allow", "u-optout", "u-no-profile"],
      "expenseAlerts"
    );
    expect(allowed).toEqual(["u-allow", "u-no-profile"]);
  });

  it("keeps key architectural guarantees in place across bills, chores, rooms, dashboard, analytics, and cron", () => {
    const billsSrc = fs.readFileSync(
      path.resolve(process.cwd(), "src/features/bills/actions.ts"),
      "utf8"
    );
    expect(billsSrc).toContain('revalidatePath("/analytics")');
    expect(billsSrc).toContain("needsTemplateFallback");
    expect(billsSrc).toContain('filterUsersByNotificationPref');

    const choresSrc = fs.readFileSync(
      path.resolve(process.cwd(), "src/features/chores/actions.ts"),
      "utf8"
    );
    expect(choresSrc).toContain("if (!target.isActive)");
    expect(choresSrc).toContain("archived household task schedule");
    expect(choresSrc).toContain('revalidatePath("/analytics")');

    const analyticsSrc = fs.readFileSync(
      path.resolve(process.cwd(), "src/lib/dal/analytics.ts"),
      "utf8"
    );
    expect(analyticsSrc).toContain("eq(schema.chores.isActive, true)");
    expect(analyticsSrc).toContain("deriveTaskLifecycleStatus");

    const notificationsDalSrc = fs.readFileSync(
      path.resolve(process.cwd(), "src/lib/dal/notifications.ts"),
      "utf8"
    );
    expect(notificationsDalSrc).toContain("NOTIFICATIONS_PAGE_SIZE = 50");
    expect(notificationsDalSrc).toContain("occ.status !== \"COMPLETED\" && !occ.choreIsActive");

    const roomsSrc = fs.readFileSync(
      path.resolve(process.cwd(), "src/features/rooms/actions.ts"),
      "utf8"
    );
    expect(roomsSrc).toContain("checkRoomMemberExitBlockers");
    expect(roomsSrc).toContain("revalidateRoomViews(data.roomId, true)");

    const dashboardSrc = fs.readFileSync(
      path.resolve(process.cwd(), "src/app/(app)/dashboard/page.tsx"),
      "utf8"
    );
    expect(dashboardSrc).toContain("chores.upcomingCount +");

    const cronSrc = fs.readFileSync(
      path.resolve(process.cwd(), "src/app/api/cron/reminders/route.ts"),
      "utf8"
    );
    expect(cronSrc).toContain("CRON_ROOM_CONCURRENCY = 4");
  });
});
