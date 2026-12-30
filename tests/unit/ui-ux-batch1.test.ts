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
  usePathname: () => "/dashboard",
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

import { AppShell } from "@/components/layout/app-shell";

function readSrc(relPath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relPath), "utf8");
}

describe("UI/UX Batch 1 regression tests (4 P0s + P1 quick wins)", () => {
  it("P0-1: RoomDetailView uses stable IDs instead of mutable rule text as React keys in editRules", () => {
    const src = readSrc("src/features/rooms/components/room-detail-view.tsx");
    const editSection = src.slice(src.indexOf("editRules.map((rule, idx)"));
    expect(editSection).not.toContain("key={`${idx}-${rule}`}");
    expect(editSection).toContain("key={rule.id}");
    expect(editSection).toContain('if (e.key === "Enter")');
  });

  it("P0-2: Bills, Tasks, and Balances render errors inside active modals", () => {
    const bills = readSrc("src/features/bills/components/bills-view.tsx");
    expect(bills).toContain("const [modalError, setModalError]");
    expect((bills.match(/\{modalError && \(/g) ?? []).length).toBeGreaterThanOrEqual(3);

    const chores = readSrc("src/features/chores/components/chores-view.tsx");
    expect(chores).toContain("const [modalError, setModalError]");
    expect((chores.match(/\{modalError && \(/g) ?? []).length).toBeGreaterThanOrEqual(2);

    const balances = readSrc("src/features/expenses/components/balances-view.tsx");
    expect(balances).toContain("const [settleModalError, setSettleModalError]");
    expect(balances).toContain("{settleModalError && (");
  });

  it("P0-3: Modals across Bills, Tasks, Rooms, Balances, and Settings enforce max-h-[90dvh] scrolling", () => {
    const checks = [
      ["src/features/bills/components/bills-view.tsx", 3],
      ["src/features/chores/components/chores-view.tsx", 2],
      ["src/features/rooms/components/rooms-hub.tsx", 2],
      ["src/features/rooms/components/room-detail-view.tsx", 2],
      ["src/features/expenses/components/balances-view.tsx", 1],
      ["src/features/expenses/components/expense-form-modal.tsx", 1],
      ["src/features/expenses/components/expense-detail-view.tsx", 1],
      ["src/features/profile/components/settings-view.tsx", 2],
    ] as const;

    for (const [file, minCount] of checks) {
      const src = readSrc(file);
      const count = (src.match(/max-h-\[90dvh\]/g) ?? []).length;
      expect(count, `${file} should have >= ${minCount} max-h-[90dvh] modals`).toBeGreaterThanOrEqual(
        minCount
      );
      expect(src, `${file} should have overflow-y-auto`).toContain("overflow-y-auto");
    }
  });

  it("P0-4 & P1-5: globals.css defines missing semantic tokens, higher contrast, and dark-surface focus rings", () => {
    const css = readSrc("src/app/globals.css");
    for (const token of [
      "--color-ink-600:",
      "--color-success-700:",
      "--color-success-200:",
      "--color-warning-700:",
      "--color-danger-700:",
    ]) {
      expect(css).toContain(token);
    }
    expect(css).toContain("--color-ink-400: #526071;"); // strengthened contrast; web-theme.test.ts calculates WCAG ratios
    expect(css).toContain("overflow-x: clip;");
    expect(css).toContain("outline-color: #93c5fd;");

    const badge = readSrc("src/components/ui/badge.tsx");
    expect(badge).toContain("text-success-700");
    expect(badge).toContain("text-warning-700");
    expect(badge).toContain("text-danger-700");
  });

  it("P1-6: Shared useDialogAccessibility hook is wired across modals and mobile drawer", () => {
    for (const file of [
      "src/components/layout/app-shell.tsx",
      "src/features/rooms/components/rooms-hub.tsx",
      "src/features/rooms/components/room-detail-view.tsx",
      "src/features/expenses/components/expense-form-modal.tsx",
      "src/features/expenses/components/expense-detail-view.tsx",
      "src/features/expenses/components/balances-view.tsx",
      "src/features/bills/components/bills-view.tsx",
      "src/features/chores/components/chores-view.tsx",
    ]) {
      expect(readSrc(file), `${file} should use useDialogAccessibility`).toContain(
        "useDialogAccessibility"
      );
    }
    const hook = readSrc("src/lib/hooks/use-dialog-accessibility.ts");
    expect(hook).toContain('event.key === "Escape"');
    expect(hook).toContain("busyRef.current");
    expect(hook).toContain("previousFocusRef");
  });

  it("P1-7: Expenses split filter and Balances member grid handle 1024px tablet widths cleanly", () => {
    const expenses = readSrc("src/features/expenses/components/expenses-view.tsx");
    expect(expenses).not.toContain('<div className="lg:col-span-1">');

    const balances = readSrc("src/features/expenses/components/balances-view.tsx");
    expect(balances).toContain("sm:grid-cols-2 xl:grid-cols-4");
  });

  it("P1-8: Dashboard active room resolution matches AppShell fallback", () => {
    const dashboard = readSrc("src/app/(app)/dashboard/page.tsx");
    expect(dashboard).toContain(
      "rooms.find((r) => r.id === activeRoomId) ?? rooms[0] ?? null"
    );
  });

  it("P1-9: Outdated Phase 0, Chore Rotation, and Neon PostgreSQL user-facing copy removed", () => {
    expect(readSrc("src/app/(marketing)/page.tsx")).not.toContain("Phase 0");
    expect(readSrc("src/app/(marketing)/page.tsx")).not.toContain("chore rotation");
    expect(readSrc("src/app/(marketing)/layout.tsx")).not.toContain("Chore Rotation");
    expect(readSrc("src/features/expenses/components/expense-detail-view.tsx")).not.toContain(
      "Neon PostgreSQL"
    );
    expect(readSrc("src/lib/auth/index.ts")).not.toContain("Neon PostgreSQL");
    expect(readSrc("src/components/layout/app-shell.tsx")).not.toContain("Neon PostgreSQL");
  });

  it("P1-10: AppShell removes mock-data fallback and renders safe unavailable state when currentUser is null", () => {
    const shellSrc = readSrc("src/components/layout/app-shell.tsx");
    expect(shellSrc).not.toContain("@/lib/mock-data");
    expect(shellSrc).not.toContain("getCurrentUser");

    const Shell = AppShell as React.FunctionComponent<
      Omit<React.ComponentProps<typeof AppShell>, "children">
    >;
    const html = renderToStaticMarkup(
      React.createElement(
        Shell,
        {
          currentUser: null,
          authConfigured: true,
          unreadNotificationCount: 0,
          rooms: [],
          activeRoomId: null,
        },
        React.createElement("div", null, "Page body")
      )
    );
    expect(html).not.toContain("Arjun Mehta");
    expect(html).toContain("Account unavailable");
  });
});
