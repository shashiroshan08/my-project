import crypto from "node:crypto";
import { expect, test } from "@playwright/test";

test.describe("Phase 6 security headers, CSP & auth lifecycle", () => {
  test("serves hardened security headers and CSP with zero violations on public pages", async ({
    page,
    request,
  }) => {
    const violations: string[] = [];
    page.on("pageerror", (err) => violations.push(`pageerror: ${err.message}`));
    page.on("console", (msg) => {
      if (msg.type() === "error" || msg.text().toLowerCase().includes("content security policy")) {
        violations.push(`console(${msg.type()}): ${msg.text()}`);
      }
    });

    for (const route of ["/", "/login", "/signup", "/forgot-password", "/verify-email"]) {
      const res = await page.goto(route, { waitUntil: "networkidle" });
      expect(res, `Response missing for ${route}`).not.toBeNull();
      const headers = res!.headers();

      expect(headers["x-content-type-options"]).toBe("nosniff");
      expect(headers["x-frame-options"]).toBe("DENY");
      expect(headers["referrer-policy"]).toBe("strict-origin-when-cross-origin");
      expect(headers["cross-origin-opener-policy"]).toBe("same-origin-allow-popups");
      expect(headers["cross-origin-resource-policy"]).toBe("same-origin");

      const csp =
        headers["content-security-policy"] ||
        headers["content-security-policy-report-only"] ||
        "";
      expect(csp, `CSP header missing for ${route}`).toContain("script-src 'self' 'nonce-");
      expect(csp).toContain("frame-ancestors 'none'");
      expect(csp).not.toContain("script-src 'self' 'unsafe-inline'");
    }

    // Protected route redirects cleanly
    await page.goto("/dashboard");
    await expect(page).toHaveURL(/\/login\?next=%2Fdashboard/);

    // Health and export API headers
    const health = await request.get("/api/health");
    expect(health.status()).toBe(200);
    expect(health.headers()["cache-control"]).toContain("no-store");

    const exp = await request.get("/api/exports/expenses?roomId=test");
    expect(exp.status()).toBe(401);

    expect(violations, `Violations found:\n${violations.join("\n")}`).toEqual([]);
  });

  test("forgot-password OTP flow renders and submits the secure reset form", async ({ page }) => {
    await page.route("**/api/auth/email-otp/request-password-reset", async route => {
      expect(route.request().postDataJSON()).toEqual({email:"nobody-exists@example.in"});
      await route.fulfill({status:200,json:{success:true}});
    });
    await page.route("**/api/auth/email-otp/reset-password", async route => {
      const body = route.request().postDataJSON();
      expect(body.email).toBe("nobody-exists@example.in");
      expect(body.password).toBe("New-password-123");
      if (body.otp !== "001234") await route.fulfill({status:400,json:{code:"INVALID_OTP",message:"Invalid OTP"}});
      else await route.fulfill({status:200,json:{success:true}});
    });
    await page.goto("/forgot-password");
    await page.fill("#forgot-email", "nobody-exists@example.in");
    await page.getByRole("button", { name: /send otp/i }).click();
    await expect(page.getByRole("status")).toContainText("If an account matches");
    await expect(page.getByRole("button",{name:/resend in/i})).toBeDisabled();
    await page.fill("#reset-otp", "987654");
    await page.fill("#otp-password", "New-password-123");
    await page.fill("#otp-confirm-password", "New-password-123");
    await page.getByRole("button", { name: /verify otp & reset password/i }).click();
    await expect(page.getByRole("alert").filter({ hasText: "incorrect or expired" })).toBeVisible();
    await page.fill("#reset-otp", "001234");
    await page.getByRole("button", { name: /verify otp & reset password/i }).click();
    await expect(page.getByText("Password updated",{exact:true})).toBeVisible();
    await expect(page.getByRole("link",{name:"Sign In",exact:true})).toHaveAttribute("href","/login?reset=1");
  });

  test("signup shows privacy-safe recovery guidance on the same page", async ({ page }) => {
    // Both new and existing email signups return the same no-session shape.
    await page.route("**/api/auth/sign-up/email", async (route) => {
      await route.fulfill({ status: 200, json: { token: null, user: { emailVerified: false } } });
    });
    await page.goto("/signup");
    await page.locator("#signup-name").fill("Signup QA");
    await page.locator("#signup-email").fill("signup@example.invalid");
    await page.locator("#signup-password").fill("New-password-123");
    await page.getByRole("button", { name: "Create Account", exact: true }).click();
    await expect(page).toHaveURL(/\/signup$/);
    await expect(page.getByRole("status")).toContainText("Account already exists?");
    await expect(page.getByRole("link", { name: "Sign in", exact: true })).toHaveAttribute("href", "/login");
    await expect(page.getByRole("link", { name: "Forgot password", exact: true })).toHaveAttribute("href", "/forgot-password");
    await expect(page.getByRole("link", { name: "Resend verification link" })).toHaveAttribute("href", "/verify-email");
    await expect(page.locator("#signup-password")).toBeHidden();
    await page.getByRole("button", { name: "Use a different email" }).click();
    await expect(page.locator("#signup-email")).toBeVisible();
    await expect(page.locator("#signup-email")).toHaveValue("");
    await expect(page.locator("#signup-password")).toHaveValue("");
  });

  test("full signup -> dashboard -> unverified banner -> settings -> delete temp account", async ({
    page,
  }) => {
    const violations: string[] = [];
    page.on("console", (msg) => {
      if (msg.text().toLowerCase().includes("content security policy")) {
        violations.push(msg.text());
      }
    });

    const unique = crypto.randomUUID().slice(0, 8);
    const email = `e2e-${unique}@test.roomieflow.local`;
    const password = `TestPass!${unique}`;

    await page.goto("/signup");
    await page.fill("#signup-name", "E2E Temp User");
    await page.fill("#signup-email", email);
    await page.fill("#signup-password", password);
    await page.getByRole("button", { name: /create account/i }).click();

    await expect(page).toHaveURL(/\/dashboard/, { timeout: 20_000 });
    await expect(page.getByText(/verify your email/i)).toBeVisible();

    // Check analytics & assistant routes render cleanly under CSP
    await page.goto("/analytics", { waitUntil: "networkidle" });
    await page.goto("/assistant", { waitUntil: "networkidle" });
    await page.goto("/settings", { waitUntil: "networkidle" });

    await expect(page.getByText("Unverified")).toBeVisible();
    // Verify Settings sections & lazy Privacy/Delete flow
    await page.getByRole("tab", { name: /privacy & data/i }).click();
    await expect(page.getByText("Danger Zone")).toBeVisible();

    // Verify Rooms hub -> Create flat -> Manage Room navigation as OWNER
    await page.goto("/rooms", { waitUntil: "networkidle" });
    await page.getByRole("button", { name: /create new flat/i }).click();
    await page.fill("#room-name", `E2E Flat ${unique}`);
    await page.getByRole("dialog").getByRole("button", { name: /^create flat$/i }).click();
    await expect(page).toHaveURL(/\/rooms\/[0-9a-f-]+/, { timeout: 20_000 });
    await expect(page.getByText("Invite Roommates")).toBeVisible();

    // Go back to /rooms and click Manage Room link explicitly
    await page.goto("/rooms", { waitUntil: "networkidle" });
    await page.getByRole("link", { name: /manage room/i }).first().click();
    await expect(page).toHaveURL(/\/rooms\/[0-9a-f-]+/, { timeout: 20_000 });
    await expect(page.getByText("House Rules")).toBeVisible();

    // Delete the temp account via the real UI flow (solo room cascades automatically)
    await page.goto("/settings?section=privacy", { waitUntil: "networkidle" });
    await page.getByRole("button", { name: /^delete account$/i }).click();
    await page.fill("#del-password", password);
    await page.fill("#del-confirm", "DELETE");
    await page.getByRole("button", { name: /permanently delete/i }).click();

    await expect(page).toHaveURL(/\/\?accountDeleted=1/, { timeout: 20_000 });

    // Old protected route redirects back to login
    await page.goto("/dashboard");
    await expect(page).toHaveURL(/\/login/);

    expect(violations, `CSP violations:\n${violations.join("\n")}`).toEqual([]);
  });
});
