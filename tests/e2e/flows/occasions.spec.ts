/**
 * Days off, festivals and birthdays (D-087), as Demo Residents B and C on dev. Everything added here is removed
 * again, and removing a birthday removes what was planned for it.
 */
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { act, asC, healthy, tag } from "./helpers";

// One at a time: these change what Home says for the whole demo household.
test.describe.configure({ mode: "default" });

const day = (ahead: number) => new Date(Date.now() + ahead * 86400000 + 5.5 * 3600000).toISOString().slice(0, 10);
const go = (page: Page, url: string) => page.goto(url, { waitUntil: "networkidle" });
const accessible = async (page: Page) => {
  const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  expect(violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => `${v.id}: ${v.nodes[0].target}`)).toEqual([]);
};
async function addDay(page: Page, line: string) {
  await go(page, "/household/days-off");
  await page.evaluate(() => document.querySelectorAll("details").forEach((d) => (d.open = true)));
  await page.getByRole("textbox", { name: /One day on each line/ }).fill(line);
  await page.getByRole("button", { name: "Check the list" }).click();
  await act(page, page.getByRole("button", { name: "Save this day" }));
  await expect(page.getByRole("status").filter({ hasText: "Added." })).toBeVisible();
}
async function removeDay(page: Page, name: string) {
  await page.getByText("Change or remove this day").click();
  await page.getByRole("button", { name: "Remove this day" }).click();
  await act(page, page.getByRole("button", { name: `Yes, remove ${name}` }));
  await expect(page.getByRole("status").filter({ hasText: "Removed." })).toBeVisible();
  await expect(page.getByRole("link", { name })).toHaveCount(0);
}
async function setBirthday(page: Page, date: string) {
  await go(page, "/profile/birthday");
  await page.getByLabel("Day").selectOption(String(Number(date.slice(8))));
  await page.getByLabel("Month").selectOption(String(Number(date.slice(5, 7))));
  await act(page, page.getByRole("button", { name: "Save", exact: true }));
  await expect(page.getByText("Saved. The flat will remember.")).toBeVisible();
}

test("a day off is added from pasted text, answered, given an idea and removed", async ({ page, browser }) => {
  const name = tag("Demo Break"), idea = tag("Demo lunch");
  await addDay(page, `${day(150 + Math.floor(Math.random() * 400))} ${name}`);
  await page.getByRole("link", { name }).click();
  await expect(page.getByRole("heading", { level: 1, name: new RegExp(name) })).toBeVisible();
  await act(page, page.getByRole("button", { name: "Up for plans" }));
  await expect(page.getByRole("button", { name: "Up for plans" })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("textbox", { name: "Your idea" }).fill(idea);
  await act(page, page.getByRole("button", { name: "Add idea" }));
  await expect(page.getByText(idea)).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Your idea" })).toHaveValue("");
  await accessible(page);
  const url = page.url();

  const c = await asC(browser);
  await go(c, url);
  await expect(c.getByText("Demo Resident B", { exact: true })).toBeVisible();
  await act(c, c.locator("li", { hasText: idea }).getByRole("button", { name: "I'm in" }));
  await expect(c.getByText(/You and Demo Resident B are in/)).toBeVisible();
  await expect(c.getByRole("button", { name: /Remove your idea/ })).toHaveCount(0);
  await c.context().close();

  await page.getByRole("link", { name: "Put it on the calendar" }).click();
  await expect(page.locator('input[name="title"]')).toHaveValue(idea);
  await go(page, url);
  // Nobody sees the decorations before the day (D-088).
  await expect(page.getByRole("button", { name: /dressed up/ })).toHaveCount(0);
  await removeDay(page, name);
});

test("a festival today dresses up Home and takes one wish", async ({ page, browser }) => {
  const name = tag("Diwali");
  await addDay(page, `${day(0)} ${name} (festival)`);
  await go(page, "/");
  await expect(page.locator("h1")).toContainText("Happy Diwali");
  await expect(page.locator('.flat-world[data-look="diwali"]')).toBeAttached();
  await accessible(page);
  await act(page, page.getByRole("button", { name: /Say “Happy Diwali” to your flatmates/ }));
  await expect(page.getByText("You sent good wishes.")).toBeVisible();
  await expect(page.getByRole("button", { name: /to your flatmates/ })).toHaveCount(0);

  const c = await asC(browser);
  await go(c, "/inbox");
  await expect(c.getByText(/Demo Resident B: Happy Diwali!/).first()).toBeVisible();
  // Decorations off is this phone's choice; the words stay.
  await c.addInitScript(() => localStorage.setItem("ooo-display", JSON.stringify({ festive: false })));
  await go(c, "/");
  await expect(c.locator("h1")).toContainText("Happy Diwali");
  await expect(c.locator(".flat-look").first()).toBeHidden();
  await c.context().close();

  await page.getByRole("link", { name: /Who's in, and ideas/ }).click();
  await removeDay(page, name);
});

test("a birthday is planned without its owner seeing, then opens on the day", async ({ page, browser }) => {
  const [idea, plan, note] = [tag("Demo cake"), tag("Demo dinner"), tag("Demo note")];
  await setBirthday(page, day(9));
  const c = await asC(browser);
  await go(c, "/household/days-off");
  await c.getByRole("link", { name: /Demo Resident B's birthday/ }).click();
  await c.waitForURL(/\/household\/birthdays\//);
  const url = c.url();
  await c.getByRole("textbox", { name: "Your idea" }).fill(idea);
  await act(c, c.getByRole("button", { name: "Add idea" }));
  await expect(c.getByText(idea)).toBeVisible();
  await c.getByLabel("What", { exact: true }).fill(plan);
  await act(c, c.getByRole("button", { name: "Save the plan" }));
  await expect(c.getByText(plan)).toBeVisible();
  await accessible(c);

  // Its owner: nothing on their page, Home, inbox, days off or the activity record.
  for (const path of [url, "/", "/inbox", "/household/days-off", "/household/decisions"]) {
    await go(page, path);
    await healthy(page);
    const html = await page.content();
    for (const secret of [idea, plan]) expect(html, path).not.toContain(secret);
  }
  await go(page, url);
  await expect(page.getByText(/This page opens on the day/)).toBeVisible();

  // Moving the date to today clears the plan, so nobody can peek. A note left today can be read today.
  await setBirthday(page, day(0));
  await go(page, url);
  expect(await page.content()).not.toContain(plan);
  await go(c, url);
  await expect(c.getByText(plan)).toHaveCount(0);
  await c.getByLabel(/Your note/).fill(note);
  await act(c, c.getByRole("button", { name: "Leave this note" }));
  await expect(c.getByRole("button", { name: "Save changes" })).toBeVisible();
  await go(c, "/");
  await expect(c.getByText(/It's Demo Resident B's birthday/).first()).toBeVisible();
  await c.context().close();

  await go(page, "/");
  await expect(page.locator("h1")).toContainText("Happy birthday");
  await expect(page.locator('.flat-world[data-look="birthday"]')).toBeAttached();
  await expect(page.getByText(note)).toBeVisible();
  await accessible(page);

  await go(page, "/profile/birthday");
  await act(page, page.getByRole("button", { name: "Remove my birthday" }));
  await expect(page.getByText("Removed. The flat won't mention it.")).toBeVisible();
});
