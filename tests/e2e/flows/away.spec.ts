/** "I'm away" (D-089), as Demo Residents B and C on dev. Everything added here is cancelled again. */
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { act, asC, healthy } from "./helpers";

test.describe.configure({ mode: "default" });

const day = (ahead: number) => new Date(Date.now() + ahead * 86400000 + 5.5 * 3600000).toISOString().slice(0, 10);
const go = (page: Page, url: string) => page.goto(url, { waitUntil: "networkidle" });
const accessible = async (page: Page) => {
  const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  expect(violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => `${v.id}: ${v.nodes[0].target}`)).toEqual([]);
};
const cancelAll = async (page: Page) => {
  await go(page, "/household/away");
  for (let i = 0; i < 10; i++) {
    const b = page.getByRole("button", { name: /^(I'm back|Cancel this)$/ }).first();
    if (!(await b.count())) return;
    await act(page, b);
    await go(page, "/household/away");
  }
};
const fillAway = async (page: Page, first: [string, string] | null, back: [string, string]) => {
  const miss = page.getByRole("group", { name: "First meal you'll miss" }), home = page.getByRole("group", { name: "First meal you're back for" });
  if (first) {
    await miss.getByLabel("Date").fill(first[0]);
    await miss.getByLabel("Meal").selectOption(first[1]);
  }
  await home.getByLabel("Date").fill(back[0]);
  await home.getByLabel("Meal").selectOption(back[1]);
};
const servings = async (page: Page, date: string) => {
  await go(page, `/household/meals/cook-sheet?date=${date}`);
  return (await page.locator("span.text-lg.font-semibold").allInnerTexts()).map(Number);
};

test.beforeEach(async ({ page }) => cancelAll(page));
test.afterEach(async ({ page }) => cancelAll(page));

test("away now: from the + button, out of the meals, on everyone's Home, and back with one tap", async ({ page, browser }) => {
  test.setTimeout(180_000);
  const before = await servings(page, day(1));
  await go(page, "/");
  await page.getByRole("button", { name: "Quick add" }).click();
  await page.getByRole("dialog").getByRole("link", { name: /I'm away/ }).click();
  await page.waitForURL("**/household/away");
  await healthy(page);
  await fillAway(page, null, [day(2), "dinner"]);
  await act(page, page.getByRole("button", { name: "I'm away", exact: true }));
  await expect(page.getByRole("status").filter({ hasText: "You're out of those meals" })).toBeVisible();
  await accessible(page);

  expect(await servings(page, day(1))).toEqual(before.map((n) => n - 1));
  await go(page, `/household/meals?week=${day(1)}`);
  await expect(page.getByText("you're away").first()).toBeVisible();

  const c = await asC(browser);
  await go(c, "/");
  const card = c.getByRole("region", { name: /Out of office|Away/ });
  await expect(card.getByText(/^Demo Resident B is away until .+ dinner\.$/)).toBeVisible();
  await expect(card.getByRole("button")).toHaveCount(0);
  await accessible(c);
  await go(c, "/household/issues/new");
  await expect(c.getByRole("complementary", { name: "Who's away" })).toContainText("Demo Resident B is away");
  await go(c, "/household/calendar");
  await expect(c.getByRole("complementary", { name: "Who's away" })).toContainText("Demo Resident B is away");
  await go(c, "/inbox");
  await expect(c.getByText(/Demo Resident B is away from/).first()).toBeVisible();

  await go(page, "/");
  await act(page, page.getByRole("button", { name: "I'm back" }));
  await expect(page.getByRole("button", { name: "I'm back" })).toHaveCount(0);
  expect(await servings(page, day(1))).toEqual(before);
  await go(c, "/");
  await expect(c.getByText(/Demo Resident B is away/)).toHaveCount(0);
  await c.context().close();
});

test("away later: mistakes keep what was typed, the return can move, and one meal can be kept", async ({ page }) => {
  test.setTimeout(180_000);
  await go(page, "/household/away");
  await fillAway(page, [day(20), "dinner"], [day(20), "lunch"]);
  await act(page, page.getByRole("button", { name: "I'm away", exact: true }));
  await expect(page.getByRole("alert").filter({ hasText: "has to come after" })).toBeVisible();
  const miss = page.getByRole("group", { name: "First meal you'll miss" });
  await expect(miss.getByLabel("Date")).toHaveValue(day(20));
  await expect(miss.getByLabel("Meal")).toHaveValue("dinner");
  await fillAway(page, null, [day(22), "lunch"]);
  await act(page, page.getByRole("button", { name: "I'm away", exact: true }));
  await expect(page.getByText(/^You're away from .+ dinner until .+ lunch\.$/)).toBeVisible();

  await page.getByText("Change when you're back").click();
  const dates = page.getByRole("region", { name: "Your dates" });
  await dates.getByLabel("Date").fill(day(23));
  await dates.getByLabel("Meal").selectOption("breakfast");
  await act(page, dates.getByRole("button", { name: "Save the new time" }));
  await expect(page.getByText(/^You're away from .+ dinner until .+ breakfast\.$/)).toBeVisible();

  const before = await servings(page, day(21));
  await go(page, `/household/meals?week=${day(21)}`);
  const that = page.locator(`section[aria-labelledby="day-${day(21)}"]`);
  await expect(that.getByText("you're away")).toHaveCount(3);
  await act(page, that.getByRole("button", { name: "I'm in: Lunch" }));
  expect(await servings(page, day(21))).toEqual([before[0], before[1] + 1, before[2]]);
  await go(page, "/");
  await expect(page.getByRole("button", { name: "I'm back" })).toHaveCount(0); // three weeks off: not on Home yet
});
