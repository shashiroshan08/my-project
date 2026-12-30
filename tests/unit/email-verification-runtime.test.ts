import { describe, expect, it } from "vitest";
import { betterAuth } from "better-auth";

describe("Better Auth email ownership gate", () => {
  it("does not issue a session until the verification link is used", async () => {
    const links: string[] = [];
    const baseURL = "http://localhost:3000";
    const auth = betterAuth({
      baseURL,
      secret: "roomieflow-test-secret-at-least-32-chars",
      emailAndPassword: { enabled: true, requireEmailVerification: true },
      emailVerification: {
        sendOnSignUp: true,
        sendOnSignIn: true,
        autoSignInAfterVerification: true,
        async sendVerificationEmail({ url }) { links.push(url); },
      },
      rateLimit: { enabled: false },
    });
    function post(route: string, body: Record<string, string>) {
      return auth.handler(new Request(baseURL + "/api/auth/" + route, {
        method: "POST",
        headers: { "Content-Type": "application/json", Origin: baseURL },
        body: JSON.stringify(body),
      }));
    }
    const email = "qa@example.invalid";
    const password = "local-test-password-123";
    const signUp = await post("sign-up/email", { name: "Verification QA", email, password, callbackURL: "/" });
    expect(signUp.status).toBe(200);
    expect((await signUp.json()).token).toBeNull();
    expect(signUp.headers.get("set-cookie")).toBeNull();
    expect(links).toHaveLength(1);
    const before = await post("sign-in/email", { email, password });
    expect(before.status).toBe(403);
    expect((await before.json()).code).toBe("EMAIL_NOT_VERIFIED");
    expect(before.headers.get("set-cookie")).toBeNull();
    expect(links).toHaveLength(2);
    const verified = await auth.handler(new Request(links[1]));
    expect(verified.status).toBe(302);
    const after = await post("sign-in/email", { email, password });
    expect(after.status).toBe(200);
    const data = await after.json();
    expect(data.token).toBeTruthy();
    expect(data.user.emailVerified).toBe(true);
    const duplicate = await post("sign-up/email", {
      name: "Duplicate QA", email: email.toUpperCase(), password: "different-password-123", callbackURL: "/",
    });
    expect(duplicate.status).toBe(200);
    expect((await duplicate.json()).token).toBeNull();
    expect(duplicate.headers.get("set-cookie")).toBeNull();
    expect(links).toHaveLength(2);
    const wrongPassword = await post("sign-in/email", { email, password: "different-password-123" });
    expect(wrongPassword.status).toBe(401);
    const original = await post("sign-in/email", { email, password });
    expect(original.status).toBe(200);
    const originalData = await original.json();
    expect(originalData.user.id).toBe(data.user.id);
    expect(originalData.user.name).toBe("Verification QA");
  });
});
