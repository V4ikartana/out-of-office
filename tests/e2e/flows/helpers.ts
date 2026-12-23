/**
 * Shared bits for the feature flows. These run as Demo Residents B and C on the dev database only
 * (the setup refuses production). Every record they make carries a run tag so parallel runs never collide.
 */
import { expect, type Browser, type Page } from "@playwright/test";

const STATES = { b: "tests/e2e/.auth/demo-b.json", c: "tests/e2e/.auth/demo-c.json" } as const;

export const RUN = `E2E ${Date.now().toString(36).slice(-5)}`;
export const tag = (what: string) => `${what} ${RUN}`;

/** A page signed in as Demo Resident C, for approvals, confirmations and privacy checks. */
export async function asC(browser: Browser): Promise<Page> {
  const ctx = await browser.newContext({ storageState: STATES.c, viewport: { width: 393, height: 852 }, isMobile: true, hasTouch: true });
  return ctx.newPage();
}

/** No crash screen, and the page has its heading. */
export async function healthy(page: Page) {
  await expect(page.getByText(/Application error|Something went wrong|This page could not be found/)).toHaveCount(0);
  await expect(page.locator("h1").first()).toBeVisible();
}

/** Type an amount in rupees into a labelled field. */
export async function fill(page: Page, label: string | RegExp, value: string) {
  const box = page.getByLabel(label, { exact: typeof label === "string" }).first();
  await box.fill(value);
}

/** Choose a styled radio or checkbox (the input is visually hidden inside its label chip). */
export async function pick(scope: Page | import("@playwright/test").Locator, role: "radio" | "checkbox", name: string | RegExp) {
  const input = scope.getByRole(role, { name, exact: typeof name === "string" }).first();
  const want = !(role === "checkbox" && (await input.isChecked()));
  // A tap before the page's scripts have loaded is undone when they load, so keep at it until it sticks.
  await expect(async () => {
    if ((await input.isChecked()) !== want) await input.dispatchEvent("click");
    await new Promise((r) => setTimeout(r, 300));
    expect(await input.isChecked()).toBe(want);
  }).toPass({ timeout: 15000 });
}

/**
 * Press a button that saves something and wait for the save (the server action's POST) to finish, plus any
 * navigation it causes. Buttons that only open something on the page give up waiting after a few seconds.
 */
export async function act(page: Page, button: import("@playwright/test").Locator, wait = 45_000) {
  const done = page.waitForResponse((r) => r.request().method() === "POST" && new URL(r.url()).origin === new URL(page.url()).origin, { timeout: wait }).catch(() => null);
  await button.click();
  const res = await done;
  if (res) await res.finished().catch(() => {});
  await page.waitForLoadState("load").catch(() => {});
  await page.waitForTimeout(300);
}

/**
 * The dev household's one non-demo member, whoever they are. Tests untick or fill them by this pattern
 * instead of a real name, so the suite runs in any household and no resident's name sits in the code.
 */
export const OTHER_MEMBER = /^(?!Demo Resident)\S/;
export const otherMemberAmount = /^Amount for (?!Demo Resident).+ in rupees$/;
