import { describe, expect, it, vi } from "vitest";
import { ACCOUNT_LINKING_POLICY, evaluateOAuthAccountLink } from "@/lib/auth/account-linking";
import { handleOAuthUserInfo } from "../../node_modules/better-auth/dist/oauth2/link-account.mjs";

function makeFakeContext(existingUser: {
  id: string;
  email: string;
  emailVerified: boolean;
  name: string;
}) {
  const accounts = [
    {
      id: "cred-1",
      userId: existingUser.id,
      providerId: "credential",
      accountId: existingUser.id,
      password: "hashed-existing-password",
    },
  ];
  const users = [{ ...existingUser }];
  const sessions: { id: string; userId: string }[] = [];

  return {
    users,
    accounts,
    sessions,
    context: {
      baseURL: "http://localhost:3000",
      trustedProviders: [...ACCOUNT_LINKING_POLICY.trustedProviders],
      socialProviders: [{ id: "google", options: {} }],
      secretConfig: {},
      logger: {
        warn: vi.fn(),
        error: vi.fn(),
        info: vi.fn(),
      },
      options: {
        account: {
          accountLinking: {
            enabled: ACCOUNT_LINKING_POLICY.enabled,
            trustedProviders: [...ACCOUNT_LINKING_POLICY.trustedProviders],
            requireLocalEmailVerified: ACCOUNT_LINKING_POLICY.requireLocalEmailVerified,
            allowDifferentEmails: ACCOUNT_LINKING_POLICY.allowDifferentEmails,
          },
        },
        user: {
          async validateUserInfo({ user: candidate, source }: { user: { id: string; email?: string; emailVerified?: boolean }; source: { method: string; action?: string; oauth?: { providerId: string } } }) {
            if (source.method !== "oauth" || source.action !== "link-account") return;
            const local = users.find((u) => u.id === candidate.id);
            const decision = evaluateOAuthAccountLink({
              providerId: source.oauth?.providerId ?? "",
              localEmail: local?.email ?? "",
              providerEmail: candidate.email ?? "",
              providerEmailVerified: candidate.emailVerified === true,
            });
            if (!decision.allowed) {
              return { error: "account_not_linked", errorDescription: decision.reason };
            }
          },
        },
      },
      internalAdapter: {
        findOAuthUser: async () => null,
        findAccountOwnerByKey: async ({ providerId, accountId }: { providerId: string; accountId: string }) => {
          const acc = accounts.find(
            (a) => a.providerId === providerId && a.accountId === accountId
          );
          if (!acc) return null;
          const owner = users.find((u) => u.id === acc.userId);
          return owner ? { user: owner, account: acc } : null;
        },
        findAccountByKey: async ({ providerId, accountId }: { providerId: string; accountId: string }) =>
          accounts.find((a) => a.providerId === providerId && a.accountId === accountId) ?? null,
        findUserByEmail: async (email: string) => {
          const found = users.find((u) => u.email.toLowerCase() === email.toLowerCase());
          if (!found) return null;
          return {
            user: found,
            accounts: accounts.filter((a) => a.userId === found.id),
          };
        },
        findUserById: async (id: string) => users.find((u) => u.id === id) ?? null,
        findAccountByProviderId: async (accountId: string, providerId: string) =>
          accounts.find((a) => a.accountId === accountId && a.providerId === providerId) ?? null,
        linkAccount: async (data: { providerId: string; accountId: string; userId: string }) => {
          const created = { id: `acc-${accounts.length + 1}`, ...data };
          accounts.push(created as typeof accounts[number]);
          return created;
        },
        updateUser: async (id: string, data: Partial<typeof existingUser>) => {
          const u = users.find((x) => x.id === id);
          if (u) Object.assign(u, data);
          return u ?? null;
        },
        createUser: async (data: { email: string; name: string; emailVerified?: boolean }) => {
          const created = {
            id: `u-${users.length + 1}`,
            email: data.email,
            name: data.name,
            emailVerified: Boolean(data.emailVerified),
          };
          users.push(created);
          return created;
        },
        createAccount: async (data: { providerId: string; accountId: string; userId: string }) => {
          const created = { id: `acc-${accounts.length + 1}`, ...data };
          accounts.push(created as typeof accounts[number]);
          return created;
        },
        createSession: async (userId: string) => {
          const s = { id: `sess-${sessions.length + 1}`, userId, token: `tok-${sessions.length + 1}` };
          sessions.push(s);
          return s;
        },
      },
    },
  };
}

describe("Better Auth 1.7 runtime handleOAuthUserInfo linking", () => {
  it("links Google to existing unverified email/password account when Google verifies the same email and preserves password", async () => {
    const fake = makeFakeContext({
      id: "u-existing",
      email: "shashi@example.in",
      emailVerified: false,
      name: "Shashi",
    });

    const result = await handleOAuthUserInfo(fake as never, {
      userInfo: {
        id: "google-sub-123",
        email: "shashi@example.in",
        emailVerified: true,
        name: "Shashi",
      },
      account: {
        providerId: "google",
        accountId: "google-sub-123",
      },
      source: {
        method: "oauth",
        oauth: { providerId: "google", profile: {} },
      },
    });

    expect(result.error).toBeNull();
    expect(result.data?.user.id).toBe("u-existing");
    expect(fake.users[0].emailVerified).toBe(true);
    expect(fake.accounts.some((a) => a.providerId === "google")).toBe(true);
    expect(fake.accounts.some((a) => a.providerId === "credential" && a.password === "hashed-existing-password")).toBe(true);
  });

  it("rejects linking when Google reports an unverified email (even if local email is verified)", async () => {
    for (const localVerified of [false, true]) {
      const fake = makeFakeContext({
        id: "u-existing",
        email: "shashi@example.in",
        emailVerified: localVerified,
        name: "Shashi",
      });

      const result = await handleOAuthUserInfo(fake as never, {
        userInfo: {
          id: "google-sub-999",
          email: "shashi@example.in",
          emailVerified: false,
          name: "Shashi",
        },
        account: {
          providerId: "google",
          accountId: "google-sub-999",
        },
        source: {
          method: "oauth",
          oauth: { providerId: "google", profile: {} },
        },
      });

      expect(result.error).toBe("account not linked");
      expect(fake.accounts.some((a) => a.providerId === "google")).toBe(false);
    }
  });

  it("never links a different Google email to the existing local account", async () => {
    const fake = makeFakeContext({
      id: "u-existing",
      email: "shashi@example.in",
      emailVerified: true,
      name: "Shashi",
    });

    const result = await handleOAuthUserInfo(fake as never, {
      userInfo: {
        id: "google-sub-other",
        email: "different@example.in",
        emailVerified: true,
        name: "Other User",
      },
      account: {
        providerId: "google",
        accountId: "google-sub-other",
      },
      source: {
        method: "oauth",
        oauth: { providerId: "google", profile: {} },
      },
    });

    expect(result.data?.user.id).not.toBe("u-existing");
    expect(fake.accounts.filter((a) => a.userId === "u-existing" && a.providerId === "google")).toHaveLength(0);
    expect(fake.accounts.find((a) => a.userId === "u-existing" && a.providerId === "credential")).toBeTruthy();
  });
});
