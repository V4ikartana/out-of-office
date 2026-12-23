/**
 * Tap-through of every signed-in screen as a demo resident, with an axe accessibility scan (WCAG 2.1 A/AA).
 * Read-only: nothing is submitted. Fails on serious or critical axe findings (NFR-ACC).
 */
import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

const ROUTES = [
  "/", "/inbox", "/intern",
  "/finance", "/finance/bills", "/finance/budgets", "/finance/cashback", "/finance/deposits", "/finance/digest",
  "/finance/expenses", "/finance/expenses/new", "/finance/expenses/receipt", "/finance/export", "/finance/ledger", "/finance/summary",
  "/finance/me", "/finance/rent", "/finance/rent/allocations/new", "/finance/rent/rooms", "/finance/settlements",
  "/finance/settlements/new", "/finance/statements",
  "/household", "/household/assets", "/household/assets/new", "/household/calendar", "/household/calendar?view=week",
  "/household/away", "/household/days-off", "/household/decisions", "/household/emergency", "/household/groceries", "/household/guests", "/household/guests/new",
  "/household/issues", "/household/issues/new", "/household/meals", "/household/meals/cook-sheet",
  "/household/meals/plan", "/household/move-in", "/household/movies", "/household/pantry", "/household/polls",
  "/household/polls/new", "/household/residents", "/household/rules", "/household/rules/propose", "/household/staff",
  "/household/vault", "/household/vault/new", "/household/vault/contacts", "/household/vault/export",
  "/profile", "/profile/birthday", "/profile/display", "/profile/food", "/profile/install", "/profile/notifications", "/profile/offboarding",
  "/profile/privacy", "/profile/upi", "/profile/agents",
];

// Every screen is scanned in the default dark theme and in light mode (D-075), so contrast holds in both.
for (const theme of ["dark", "light"] as const) {
for (const route of ROUTES) {
  test(`${route} renders and passes axe (${theme})`, async ({ page }) => {
    if (theme === "light") await page.addInitScript(() => localStorage.setItem("ooo-display", JSON.stringify({ theme: "light" })));
    const res = await page.goto(route);
    expect(res?.status(), "HTTP status").toBeLessThan(400);
    await expect(page).not.toHaveURL(/\/login/);
    await expect(page.locator("h1").first()).toBeVisible();
    if (theme === "light") await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
    await expect(page.getByText(/Application error|Something went wrong|This page could not be found/)).toHaveCount(0);
    await page.waitForLoadState("networkidle");
    // Scan what people see once entrance animations settle (cards fade in); endless ones like the wiggle are skipped.
    await page.evaluate(() =>
      Promise.all(
        document
          .getAnimations()
          .filter((a) => Number.isFinite(a.effect?.getComputedTiming().endTime ?? Infinity))
          .map((a) => a.finished.catch(() => undefined)),
      ),
    );
    const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
    const bad = violations
      .filter((v) => v.impact === "serious" || v.impact === "critical")
      .map((v) => `${v.impact} ${v.id}: ${v.help} — ${v.nodes.slice(0, 3).map((n) => n.target.join(" ")).join(" | ")}`);
    expect(bad, bad.join("\n")).toEqual([]);
  });
}
}

test("bottom navigation taps through the five areas", async ({ page }) => {
  await page.goto("/");
  const nav = page.getByRole("navigation", { name: "Primary" });
  for (const [name, path] of [
    [/Cost Centre|Money/, "/finance"],
    [/Downtime|Movies/, "/household/movies"],
    [/Intern/, "/intern"],
    [/Operations|Household/, "/household"],
    [/After Hours|Home/, "/"],
  ] as const) {
    await nav.getByRole("link", { name }).first().click();
    await expect(page).toHaveURL(new RegExp(`${path.replace(/\//g, "\\/")}$`));
    await expect(page.locator("h1").first()).toBeVisible();
  }
});
