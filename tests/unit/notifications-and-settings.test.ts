import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  buildNotificationFallbackTarget,
  parseNotificationDedupeKey,
} from "@/lib/notifications/targets";
import {
  describeSessionDevice,
  hasProfileChanges,
  parseSettingsSection,
} from "@/lib/profile/session-helpers";
import type { NotificationDTO } from "@/lib/dal/notifications";
import type { ActiveSessionDTO, UserProfileDTO } from "@/lib/dal/profile";
import type { UserRoomSummaryDTO } from "@/lib/dal/rooms";

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({
    refresh: vi.fn(),
    push: vi.fn(),
    replace: vi.fn(),
  }),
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

const mockGetVerifiedSession = vi.fn();
const mockIsAuthConfigured = vi.fn();
const mockGetDb = vi.fn();

vi.mock("@/lib/dal/auth", () => ({
  getVerifiedSessionForAction: (...args: unknown[]) => mockGetVerifiedSession(...args),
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
vi.mock("@/lib/auth", () => ({
  getAuth: vi.fn(),
}));
vi.mock("@/lib/auth/client", () => ({
  authClient: {
    signOut: vi.fn(),
    changePassword: vi.fn(),
    sendVerificationEmail: vi.fn(),
  },
}));

import { NotificationsView } from "@/features/notifications/components/notifications-view";
import { SettingsView } from "@/features/profile/components/settings-view";
import {
  revokeOtherSessionsAction,
  revokeSessionAction,
} from "@/features/profile/actions";

const BASE_PROFILE: UserProfileDTO = {
  id: "u-1",
  name: "Aarav Sharma",
  firstName: "Aarav",
  email: "aarav@example.in",
  emailVerified: true,
  image: null,
  phone: "+91 98450 21490",
  occupation: "Software Engineer",
  city: "Bengaluru",
  upiId: "aarav@okaxis",
  rentReminders: true,
  expenseAlerts: true,
  choreDigest: true,
  weeklySummary: false,
  hasPassword: true,
  connectedProviders: ["credential", "google"],
};

const BASE_SESSIONS: ActiveSessionDTO[] = [
  {
    id: "sess-current",
    ipAddress: "127.0.0.1",
    userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0.0.0 Safari/537.36",
    createdAt: "2026-12-29T04:00:00.000Z",
    updatedAt: "2026-12-29T05:00:00.000Z",
    expiresAt: "2027-01-29T05:00:00.000Z",
    isCurrent: true,
  },
  {
    id: "sess-mobile",
    ipAddress: "10.0.0.12",
    userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Safari/604.1",
    createdAt: "2026-12-28T04:00:00.000Z",
    updatedAt: "2026-12-28T18:00:00.000Z",
    expiresAt: "2027-01-28T18:00:00.000Z",
    isCurrent: false,
  },
];

const OWNER_ROOM: UserRoomSummaryDTO = {
  id: "room-1",
  name: "Indiranagar 3BHK",
  type: "3BHK Apartment",
  city: "Bengaluru",
  neighborhood: "Indiranagar",
  rentCycleDay: 5,
  monthlyBudgetPaise: 6000000,
  role: "OWNER",
  memberCount: 3,
  joinedAt: "2026-11-01T00:00:00.000Z",
};

describe("Part 1: Notification deep linking across all 6 types", () => {
  it("resolves onboarding and SYSTEM fallback destinations cleanly", () => {
    expect(parseNotificationDedupeKey("onboarding-welcome")).toEqual({
      kind: "STATIC",
      href: "/dashboard",
      label: "Open Dashboard",
    });
    expect(parseNotificationDedupeKey("onboarding-upi")).toEqual({
      kind: "STATIC",
      href: "/settings?section=profile",
      label: "Open Profile Settings",
    });
    expect(parseNotificationDedupeKey("onboarding-notifications-live")).toEqual({
      kind: "STATIC",
      href: "/rooms",
      label: "Open Rooms",
    });

    for (const type of ["EXPENSE", "BILL", "SETTLEMENT", "CHORE", "ROOM", "SYSTEM"] as const) {
      const target = buildNotificationFallbackTarget(type);
      expect(target).not.toBeNull();
      expect(target?.href.startsWith("/")).toBe(true);
    }
  });

  it("renders clickable deep links and graceful unavailable states in NotificationsView", () => {
    const notifications: NotificationDTO[] = [
      {
        id: "n-1",
        type: "EXPENSE",
        title: "New expense: Wi-Fi",
        body: "Meera logged ₹1,000",
        readAt: null,
        createdAt: "2026-12-29T04:00:00.000Z",
        targetHref: "/expenses/exp-1",
        targetLabel: "Open Expense",
        targetUnavailableReason: null,
      },
      {
        id: "n-2",
        type: "EXPENSE",
        title: "Deleted expense",
        body: "Removed from flat",
        readAt: "2026-12-29T04:05:00.000Z",
        createdAt: "2026-12-29T04:00:00.000Z",
        targetHref: null,
        targetLabel: null,
        targetUnavailableReason: "This expense was deleted.",
      },
      {
        id: "n-3",
        type: "SYSTEM",
        title: "Welcome to RoomieFlow",
        body: "Explore your dashboard",
        readAt: null,
        createdAt: "2026-12-29T03:00:00.000Z",
        targetHref: "/dashboard",
        targetLabel: "Open Dashboard",
        targetUnavailableReason: null,
      },
    ];

    const html = renderToStaticMarkup(
      React.createElement(NotificationsView, {
        initialNotifications: notifications,
        authConfigured: true,
      })
    );

    expect(html).toContain("Open Expense");
    expect(html).toContain("Open Dashboard");
    expect(html).toContain("This expense was deleted.");
    expect(html).toContain("Mark read");
    expect(html).toContain("Mark unread");
  });
});

describe("Part 2: Settings helpers, session actions, and UI", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockIsAuthConfigured.mockReturnValue(true);
    mockGetVerifiedSession.mockResolvedValue({
      user: { id: "u-1", name: "Aarav Sharma" },
      session: { id: "sess-current" },
    });
  });

  it("parses sections, detects dirty profile state, and labels devices safely", () => {
    expect(parseSettingsSection("security")).toBe("security");
    expect(parseSettingsSection("unknown")).toBe("profile");

    const initial = {
      name: "Aarav",
      phone: "9845021490",
      occupation: "Engineer",
      city: "Bengaluru",
      upiId: "aarav@okaxis",
    };
    expect(hasProfileChanges(initial, { ...initial, upiId: "AARAV@OKAXIS " })).toBe(false);
    expect(hasProfileChanges(initial, { ...initial, city: "Pune" })).toBe(true);

    expect(describeSessionDevice(BASE_SESSIONS[0].userAgent)).toBe("Chrome on Windows");
    expect(describeSessionDevice(BASE_SESSIONS[1].userAgent)).toBe("Safari on iPhone");
    expect(describeSessionDevice("")).toBe("Unknown browser or device");
  });

  it("prevents revoking the current session directly and revokes other sessions safely", async () => {
    const selfRevoke = await revokeSessionAction("sess-current");
    expect(selfRevoke.ok).toBe(false);

    mockGetDb.mockReturnValue({
      delete: () => ({
        where: () => ({
          returning: async () => [{ id: "sess-mobile" }],
        }),
      }),
    });

    const otherRevoke = await revokeSessionAction("sess-mobile");
    expect(otherRevoke.ok).toBe(true);

    const revokeAllOthers = await revokeOtherSessionsAction();
    expect(revokeAllOthers.ok).toBe(true);
    expect(revokeAllOthers.message).toContain("1 other session");
  });

  it("renders all 6 sections, disables Save Changes when clean, and avoids fake controls", () => {
    const profileHtml = renderToStaticMarkup(
      React.createElement(SettingsView, {
        profile: BASE_PROFILE,
        authConfigured: true,
        activeSessions: BASE_SESSIONS,
        rooms: [OWNER_ROOM],
        activeRoomId: OWNER_ROOM.id,
        emailDeliveryConfigured: false,
        initialSection: "profile",
      })
    );
    expect(profileHtml).toContain("Account &amp; Security");
    expect(profileHtml).toContain("Notifications");
    expect(profileHtml).toContain("Appearance");
    expect(profileHtml).toContain("Room Preferences");
    expect(profileHtml).toContain("Privacy &amp; Data");
    expect(profileHtml).toMatch(/disabled=""[^>]*>Save Changes/);

    const securityHtml = renderToStaticMarkup(
      React.createElement(SettingsView, {
        profile: BASE_PROFILE,
        authConfigured: true,
        activeSessions: BASE_SESSIONS,
        initialSection: "security",
      })
    );
    expect(securityHtml).toContain("Google OAuth");
    expect(securityHtml).toContain("Email &amp; Password");
    expect(securityHtml).toContain("Chrome on Windows");
    expect(securityHtml).toContain("Safari on iPhone");
    expect(securityHtml).toContain("Current device");

    const appearanceHtml = renderToStaticMarkup(
      React.createElement(SettingsView, {
        profile: BASE_PROFILE,
        authConfigured: true,
        initialSection: "appearance",
      })
    );
    expect(appearanceHtml).toContain("Light (Active)");
    expect(appearanceHtml).toContain("Dark");
    expect(appearanceHtml).toContain("System");
    expect(appearanceHtml).not.toContain('role="switch"');

    const notificationsHtml = renderToStaticMarkup(
      React.createElement(SettingsView, {
        profile: BASE_PROFILE,
        authConfigured: true,
        emailDeliveryConfigured: false,
        initialSection: "notifications",
      })
    );
    expect(notificationsHtml).toContain("Not configured");

    // Role-aware Room Preferences
    const ownerRoomHtml = renderToStaticMarkup(
      React.createElement(SettingsView, {
        profile: BASE_PROFILE,
        authConfigured: true,
        rooms: [OWNER_ROOM],
        activeRoomId: OWNER_ROOM.id,
        initialSection: "room",
      })
    );
    expect(ownerRoomHtml).toContain("Manage Room &amp; Rules");
    expect(ownerRoomHtml).toContain("Manage Recurring Bills");

    const memberRoomHtml = renderToStaticMarkup(
      React.createElement(SettingsView, {
        profile: BASE_PROFILE,
        authConfigured: true,
        rooms: [{ ...OWNER_ROOM, role: "MEMBER" }],
        activeRoomId: OWNER_ROOM.id,
        initialSection: "room",
      })
    );
    expect(memberRoomHtml).toContain("View Room Details");
    expect(memberRoomHtml).not.toContain("Manage Recurring Bills");
  });
});
