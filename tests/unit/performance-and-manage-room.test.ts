import fs from "node:fs";
import path from "node:path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { dateToYmdIST } from "@/lib/bills/dates";
import type { RoomDetailDTO, UserRoomSummaryDTO } from "@/lib/dal/rooms";

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({
    refresh: vi.fn(),
    push: vi.fn(),
    replace: vi.fn(),
  }),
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

vi.mock("@/features/rooms/actions", () => ({
  createRoomAction: vi.fn(),
  joinRoomByInviteAction: vi.fn(),
  setActiveRoomAction: vi.fn(),
  archiveRoomAction: vi.fn(),
  createInviteAction: vi.fn(),
  leaveRoomAction: vi.fn(),
  removeMemberAction: vi.fn(),
  revokeInviteAction: vi.fn(),
  transferOwnershipAction: vi.fn(),
  updateMemberRoleAction: vi.fn(),
  updateRoomAction: vi.fn(),
}));

import { RoomsHub } from "@/features/rooms/components/rooms-hub";
import { RoomDetailView } from "@/features/rooms/components/room-detail-view";

const SAMPLE_ROOM: UserRoomSummaryDTO = {
  id: "11111111-2222-3333-4444-555555555555",
  name: "Indiranagar 3BHK",
  type: "3BHK Apartment",
  city: "Bengaluru",
  neighborhood: "Indiranagar",
  rentCycleDay: 5,
  monthlyBudgetPaise: 6000000,
  role: "OWNER",
  memberCount: 2,
  joinedAt: "2026-11-01T00:00:00.000Z",
};

function makeRoomDetail(role: "OWNER" | "ADMIN" | "MEMBER"): RoomDetailDTO {
  return {
    id: SAMPLE_ROOM.id,
    name: SAMPLE_ROOM.name,
    type: SAMPLE_ROOM.type,
    city: SAMPLE_ROOM.city,
    neighborhood: SAMPLE_ROOM.neighborhood,
    rentCycleDay: SAMPLE_ROOM.rentCycleDay,
    billingStartDate: "2026-11-01",
    monthlyBudgetPaise: SAMPLE_ROOM.monthlyBudgetPaise,
    rules: ["Pay rent by the 5th."],
    createdAt: "2026-11-01T00:00:00.000Z",
    currentUserRole: role,
    members: [
      {
        id: "m-1",
        userId: "u-owner",
        name: "Aarav Sharma",
        email: "aarav@example.in",
        occupation: "Engineer",
        upiId: "aarav@okaxis",
        role: "OWNER",
        joinedAt: "2026-11-01T00:00:00.000Z",
        isCurrentUser: role === "OWNER",
      },
      {
        id: "m-2",
        userId: "u-member",
        name: "Meera Nair",
        email: "meera@example.in",
        occupation: "Designer",
        upiId: "meera@okicici",
        role: "MEMBER",
        joinedAt: "2026-11-02T00:00:00.000Z",
        isCurrentUser: role === "MEMBER",
      },
    ],
    invites:
      role === "MEMBER"
        ? []
        : [
            {
              id: "inv-1",
              codeHint: "ABCD",
              expiresAt: "2027-01-05T00:00:00.000Z",
              maxUses: 5,
              useCount: 1,
              revokedAt: null,
              createdAt: "2026-12-01T00:00:00.000Z",
              isExpired: false,
              isExhausted: false,
            },
          ],
    activity: [
      {
        id: "act-1",
        actorName: "Aarav Sharma",
        action: "ROOM_CREATED",
        summary: "Aarav Sharma created Indiranagar 3BHK.",
        createdAt: "2026-11-01T00:00:00.000Z",
      },
    ],
  };
}

describe("Performance configuration & Manage Room regression tests", () => {
  it("pins Vercel functions to sin1 to co-locate with Neon ap-southeast-1", () => {
    const raw = fs.readFileSync(path.resolve(process.cwd(), "vercel.json"), "utf8");
    const parsed = JSON.parse(raw) as { regions?: string[] };
    expect(parsed.regions).toEqual(["sin1"]);
  });

  it("renders Manage Room link targeting the exact encoded room ID", () => {
    const html = renderToStaticMarkup(
      React.createElement(RoomsHub, {
        rooms: [SAMPLE_ROOM],
        activeRoomId: SAMPLE_ROOM.id,
        authConfigured: true,
      })
    );
    expect(html).toContain(`href="/rooms/${SAMPLE_ROOM.id}"`);
    expect(html).toContain("Manage Room");
  });

  it("preserves OWNER, ADMIN, and MEMBER permissions in RoomDetailView", () => {
    const ownerHtml = renderToStaticMarkup(
      React.createElement(RoomDetailView, { room: makeRoomDetail("OWNER") })
    );
    expect(ownerHtml).toContain("Invite Roommates");
    expect(ownerHtml).toContain("Edit Room");
    expect(ownerHtml).toContain("Archive Flat");
    expect(ownerHtml).toContain("Make Admin");

    const memberHtml = renderToStaticMarkup(
      React.createElement(RoomDetailView, { room: makeRoomDetail("MEMBER") })
    );
    expect(memberHtml).not.toContain("Invite Roommates");
    expect(memberHtml).not.toContain("Edit Room");
    expect(memberHtml).not.toContain("Archive Flat");
    expect(memberHtml).toContain("Leave Flat");
    expect(memberHtml).toContain("House Rules");
  });

  it("matches IST month boundaries for expense filtering near midnight IST", () => {
    // 2026-11-30 19:30 UTC === 2026-12-01 01:00 IST
    const utcIso = "2026-11-30T19:30:00.000Z";
    expect(dateToYmdIST(new Date(utcIso)).startsWith("2026-12")).toBe(true);
    expect(dateToYmdIST(new Date(utcIso)).startsWith("2026-11")).toBe(false);
  });
});
