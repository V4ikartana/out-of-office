/**
 * The living flat (D-085), as a demo resident. Read-only: every screen is reachable by name from its room,
 * emergency numbers stay one plain tap away, and calmer settings still work.
 */
import { expect, test } from "@playwright/test";
import { ROOM_LISTS } from "../../src/domain/flat/lists";
import { countSounds } from "./sounds";

const ROOMS = {
  money: { sign: /Cost Centre/, path: "/finance", list: "More money tools" },
  downtime: { sign: /Mandatory Downtime/, path: "/household/movies", list: "Also in Downtime" },
  food: { sign: /Food for Thought/, path: "/household/meals", list: "Also in the kitchen" },
  house: { sign: /^Household/, path: "/household", list: "Household" },
} as const;

for (const [room, r] of Object.entries(ROOMS) as [keyof typeof ROOMS, (typeof ROOMS)[keyof typeof ROOMS]][]) {
  test(`every screen in the ${room} room opens by tapping from Home`, async ({ page }) => {
    test.setTimeout(150_000);
    await page.goto("/");
    await page.getByRole("navigation", { name: "Rooms" }).getByRole("link", { name: r.sign }).click();
    await expect(page).toHaveURL(new RegExp(`${r.path}$`));
    for (const item of ROOM_LISTS[room]) {
      if (item.flag === "pantry" && !(await page.getByRole("navigation", { name: r.list, exact: true }).getByRole("link", { name: "Pantry" }).count())) continue;
      const link = page.getByRole("navigation", { name: r.list, exact: true }).locator(`a[href="${item.href}"]`);
      await link.click();
      await expect(page, item.title).toHaveURL(new RegExp(`${item.href}$`));
      await expect(page.locator("h1").first()).toBeVisible();
      await expect(page.getByText(/Application error|Something went wrong|This page could not be found/)).toHaveCount(0);
      await page.goBack();
      await expect(page).toHaveURL(new RegExp(`${r.path}$`));
    }
  });
}

test("emergency numbers are one tap from Home, with no drawing and no sound", async ({ page }) => {
  const sounds = await countSounds(page);
  await page.goto("/");
  const sos = page.locator("main").getByRole("link", { name: "Emergency numbers", exact: true });
  await expect(sos).toBeInViewport({ ratio: 1 });
  await sos.click();
  await expect(page).toHaveURL(/\/household\/emergency$/);
  await expect(page.getByRole("link", { name: /112/ }).first()).toBeInViewport();
  await expect(page.locator(".flat-stage")).toBeHidden();
  expect(await sounds()).toBe(0);
});

test("the room links sit on their rooms, at any width", async ({ page }) => {
  for (const width of [320, 393, 1280]) {
    await page.setViewportSize({ width, height: 852 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/");
    await expect(page.locator(".flat-fact").first()).toBeVisible();
    const off = await page.evaluate(() => {
      const rooms = [...document.querySelectorAll(".flat-room")]; // intern, money, downtime, food, house
      return ["money", "downtime", "food", "house"].map((k, i) => {
        const a = document.querySelector(`.flat-door[data-room=${k}]`)!.getBoundingClientRect();
        const b = rooms[i + 1].querySelector(".flat-dim")!.getBoundingClientRect();
        return Math.max(Math.abs(a.left - b.left), Math.abs(a.top - b.top), Math.abs(a.right - b.right), Math.abs(a.bottom - b.bottom));
      });
    });
    expect(Math.max(...off), `${width}px: ${off}`).toBeLessThan(3);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  }
});

test("the back link leads where the page was opened from", async ({ page }) => {
  for (const [from, name, to] of [["/profile/agents", "Profile", "/profile"], ["/profile", "The flat", "/"], ["/inbox", "The flat", "/"], ["/finance/ledger", "The Cost Centre", "/finance"]]) {
    await page.goto(from);
    await expect(page.locator(".flat-up")).toHaveAttribute("href", to);
    await expect(page.locator(".flat-up")).toContainText(name);
  }
});

test("the lids and Home show the same next three meals, each its own", async ({ page }) => {
  await page.goto("/household/meals");
  const lids = page.locator(".plates button");
  await expect(lids).toHaveCount(3);
  await expect(lids.last()).toBeVisible(); // streamed in hidden first, when the text has no line breaks yet
  const names = (await lids.allInnerTexts()).map((t) => t.split("\n")[0]);
  expect([...names].sort()).toEqual(["Breakfast", "Dinner", "Lunch"]);
  for (const l of await lids.all()) await l.click();
  const dishes = (await lids.allInnerTexts()).map((t) => t.split("\n").filter(Boolean).at(-1)!);
  await page.goto("/");
  const rows = page.locator('.flat-below a[href="/household/meals"] li');
  await expect(rows).toHaveCount(3);
  for (const [i, n] of names.entries()) {
    await expect(rows.nth(i)).toContainText(n);
    if (!/Nothing planned/.test(dishes[i])) await expect(rows.nth(i)).toContainText(dishes[i]);
  }
});

test("a lid lifts with a sound, and stays silent when sound is off", async ({ page, browser }) => {
  const sounds = await countSounds(page);
  await page.goto("/household/meals");
  const lid = page.locator(".plates button").first();
  await lid.click(); // the first tap is what lets a browser start audio
  await expect(lid).toHaveAttribute("aria-expanded", "true");
  await lid.click();
  await expect.poll(sounds).toBeGreaterThan(0);

  const quiet = await (await browser.newContext({ storageState: "tests/e2e/.auth/demo-b.json" })).newPage();
  await quiet.addInitScript(() => localStorage.setItem("ooo-display", JSON.stringify({ sound: false })));
  const none = await countSounds(quiet);
  await quiet.goto("/household/meals");
  for (let i = 0; i < 3; i++) await quiet.locator(".plates button").first().click();
  await expect(quiet.locator(".plates button").first()).toHaveAttribute("aria-expanded", "true");
  expect(await none()).toBe(0);
  await quiet.context().close();
});
