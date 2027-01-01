import { expect, test, type Page } from "@playwright/test";

async function noHorizontalOverflow(page: Page) {
  const report = await page.evaluate(() => {
    const width = window.innerWidth;
    return {
      width, overflow: document.documentElement.scrollWidth - width,
      widest: [...document.querySelectorAll("body *")].map(el => ({ el, rect: el.getBoundingClientRect() }))
        .filter(({rect}) => rect.right > width + 2 && rect.width > 0)
        .sort((a,b) => b.rect.right - a.rect.right)
        .slice(0,6).map(({el,rect}) => ({tag:el.tagName,cls:el.getAttribute("class")?.slice(0,130),right:Math.round(rect.right)})),
    };
  });
  expect(report.overflow, JSON.stringify(report)).toBeLessThanOrEqual(2);
}

test.describe("Soft UI redesign on isolated RoomieFlow", () => {
  test.skip(process.env.ROOMIEFLOW_NEU_QA !== "1", "Use only the isolated local QA database");
  test("landing and auth screens remain readable and responsive", async ({ page }, testInfo) => {
    test.setTimeout(120_000);
    expect(new URL(testInfo.project.use.baseURL!).hostname).toBe("127.0.0.1");
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.goto("/");
    await expect(page.locator(".rf-neu-preview")).toBeVisible();
    await expect(page.locator(".rf-neu-preview")).not.toHaveCSS("box-shadow", "none");
    await noHorizontalOverflow(page);
    await page.screenshot({ style: "nextjs-portal { display: none !important; }", path: "test-results/neumorphism-landing-desktop.png" });
    await page.setViewportSize({ width: 390, height: 844 });
    await noHorizontalOverflow(page);
    await page.screenshot({ style: "nextjs-portal { display: none !important; }", path: "test-results/neumorphism-landing-mobile.png" });
    await page.goto("/login");
    await expect(page.locator(".rf-app-theme")).toHaveAttribute("data-theme", "light");
    await expect(page.locator("#login-email")).not.toHaveCSS("box-shadow", "none");
    expect(await page.locator("#login-email").evaluate(el => getComputedStyle(el).boxShadow)).toContain("inset");
    await page.locator("#login-email").focus();
    await expect(page.locator("#login-email")).toBeFocused();
    await noHorizontalOverflow(page);
    await page.screenshot({ style: "nextjs-portal { display: none !important; }", path: "test-results/neumorphism-login-light.png" });
    await page.getByRole("button", { name: "Switch to dark theme" }).click();
    await expect(page.locator(".rf-app-theme")).toHaveAttribute("data-theme", "dark");
    await page.reload();
    await expect(page.locator(".rf-app-theme")).toHaveAttribute("data-theme", "dark");
    await noHorizontalOverflow(page);
    await page.screenshot({ style: "nextjs-portal { display: none !important; }", path: "test-results/neumorphism-login-dark.png" });
    await page.goto("/forgot-password");
    await expect(page.getByRole("button", { name: "Send OTP" })).toBeVisible();
    await expect(page.locator(".rf-neu-card")).not.toHaveCSS("box-shadow", "none");
    await noHorizontalOverflow(page);
  });

  test("real synthetic account, room, dashboard and navigation in both themes", async ({ page }, testInfo) => {
    test.setTimeout(180_000);
    expect(new URL(testInfo.project.use.baseURL!).hostname).toBe("127.0.0.1");
    const errors: string[] = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.goto("/signup");
    await page.locator("#signup-name").fill("Design QA");
    await page.locator("#signup-email").fill("design-qa@example.invalid");
    await page.locator("#signup-password").fill("Isolated-QA-pass123");
    await page.getByRole("button", { name: "Create Account", exact: true }).click();
    await expect(page).toHaveURL(/\/dashboard/, { timeout: 45_000 });
    await page.goto("/rooms");
    await page.getByRole("button", { name: /create new flat/i }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.locator("#room-name").fill("Neumorphism QA Flat");
    await page.locator("#room-city").fill("Ranchi");
    await page.locator("#room-budget").fill("10000");
    await page.getByRole("dialog").getByRole("button", { name: /^create flat$/i }).click();
    await expect(page).toHaveURL(/\/rooms\/[0-9a-f-]+/, { timeout: 45_000 });
    await page.goto("/dashboard");
    await expect(page.getByText("Your Net Balance", { exact: true })).toBeVisible();
    await expect(page.locator(".rf-neu-sidebar [aria-current=page]")).toHaveClass(/rf-neu-nav-active/);
    const assistantLabel = page.locator(".rf-neu-sidebar a[href='/assistant'] .truncate");
    expect(await assistantLabel.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    await expect(page.locator(".rf-neu-card").first()).not.toHaveCSS("box-shadow", "none");
    await expect(page.locator(".rf-neu-card").first()).not.toHaveCSS("background-image", "none");
    await expect(page.locator(".rf-neu-molded-icon").first()).not.toHaveCSS("box-shadow", "none");
    await expect(page.getByText(/Neumorphism QA Flat · [A-Za-z]+ \d{4}/)).toBeVisible();
    await page.locator("header").getByRole("button", { name: "Switch to dark theme" }).click();
    await expect(page.locator(".rf-app-theme")).toHaveAttribute("data-theme", "dark");
    await page.locator("header").getByRole("button", { name: "Switch to light theme" }).click();
    await expect(page.locator(".rf-app-theme")).toHaveAttribute("data-theme", "light");
    await page.screenshot({ style: "nextjs-portal { display: none !important; }", path: "test-results/neumorphism-dashboard-light.png" });
    await noHorizontalOverflow(page);
    await page.getByRole("button", { name: "Add Expense", exact: true }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.locator("#exp-form-title").fill("QA groceries");
    await page.locator("#exp-form-amount").fill("500");
    await page.screenshot({ style: "nextjs-portal { display: none !important; }", path: "test-results/neumorphism-expense-form.png" });
    await page.getByRole("dialog").getByRole("button", { name: "Add Expense", exact: true }).click();
    await expect(page.getByRole("dialog")).toBeHidden({ timeout: 45_000 });
    await page.goto("/settings?section=appearance");
    await page.getByRole("button", { name: /Dark Calm navy surfaces/i }).click();
    await expect(page.locator(".rf-app-theme")).toHaveAttribute("data-theme", "dark");
    await page.goto("/dashboard");
    await expect(page.locator(".rf-app-theme")).toHaveAttribute("data-theme", "dark");
    await expect(page.getByRole("group", { name: "Select a spending period" })).toBeVisible();
    await page.screenshot({ style: "nextjs-portal { display: none !important; }", path: "test-results/neumorphism-dashboard-dark.png" });
    for (const width of [320, 360, 390, 768, 1024]) {
      await page.setViewportSize({ width, height: 844 });
      await noHorizontalOverflow(page);
      const bounds = await page.locator("header").getByRole("button", { name: "Add Expense" }).boundingBox();
      expect(bounds && bounds.x + bounds.width <= width + 1, `header at ${width}px`).toBe(true);
    }
    await page.setViewportSize({ width: 390, height: 844 });
    const overview = page.getByRole("region", { name: "Household overview" });
    const cards = overview.locator(".rf-neu-kpi-content");
    await expect(cards).toHaveCount(4);
    const firstCard = await cards.nth(0).boundingBox();
    const secondCard = await cards.nth(1).boundingBox();
    expect(firstCard && secondCard && Math.abs(firstCard.y - secondCard.y) < 2 && secondCard.x > firstCard.x).toBe(true);
    await noHorizontalOverflow(page);
    await expect(page.getByRole("navigation", { name: "Mobile quick navigation" })).toBeVisible();
    await expect(page.getByRole("navigation", { name: "Mobile quick navigation" }).locator("[aria-current=page]")).toHaveText("Home");
    await page.screenshot({ style: "nextjs-portal { display: none !important; }", path: "test-results/neumorphism-dashboard-mobile-dark.png" });
    await page.getByRole("navigation", { name: "Mobile quick navigation" }).getByRole("link", { name: "Expenses" }).click();
    await expect(page.getByText("QA groceries", { exact: true })).toBeVisible();
    await page.screenshot({ style: "nextjs-portal { display: none !important; }", path: "test-results/neumorphism-expenses-mobile-dark.png" });
    for (const route of ["/bills", "/chores", "/analytics", "/assistant", "/notifications", "/rooms", "/settings"]) {
      const response = await page.goto(route);
      expect(response?.status(), route).toBe(200);
      await expect(page.locator(".rf-app-theme")).toHaveAttribute("data-theme", "dark");
      await expect(page.locator("main h1").first(), route).toBeVisible();
      await noHorizontalOverflow(page);
    }
    await page.getByRole("button", { name: "More navigation options" }).click();
    const drawer = page.getByRole("dialog", { name: "Navigation menu" });
    await expect(drawer).toBeVisible();
    await drawer.getByRole("button", { name: "Switch to light theme" }).click();
    await expect(page.locator(".rf-app-theme")).toHaveAttribute("data-theme", "light");
    await drawer.getByRole("button", { name: "Switch to dark theme" }).click();
    await expect(page.locator(".rf-app-theme")).toHaveAttribute("data-theme", "dark");
    await page.getByRole("button", { name: "Close navigation" }).click();
    await expect(page.getByRole("dialog", { name: "Navigation menu" })).toBeHidden();
    await page.goto("/chores");
    const taskTabs = page.getByRole("tablist", { name: "Task views" });
    await taskTabs.getByRole("tab", { name: /My Tasks/ }).click();
    await expect(taskTabs.getByRole("tab", { name: /My Tasks/ })).toHaveAttribute("aria-selected", "true");
    await expect(taskTabs).not.toHaveCSS("box-shadow", "none");
    await page.goto("/notifications");
    const notifyTabs = page.getByRole("tablist", { name: "Filter notifications" });
    await notifyTabs.getByRole("tab", { name: /Unread/ }).click();
    await expect(notifyTabs.getByRole("tab", { name: /Unread/ })).toHaveAttribute("aria-selected", "true");
    expect(errors).toEqual([]);
  });
});
