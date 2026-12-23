/** The receipt after saving an expense (D-085): it prints, tears into the shares, and never gets in the way. */
import { expect, test, type Page } from "@playwright/test";
import { OTHER_MEMBER, act, pick, tag } from "./helpers";
import { countSounds } from "../sounds";

async function addExpense(page: Page, what: string) {
  await page.goto("/finance/expenses/new");
  await page.getByRole("textbox", { name: "Amount", exact: true }).fill("100.01");
  await page.getByRole("textbox", { name: "What was it for?" }).fill(what);
  await pick(page.getByRole("group", { name: "Split between" }), "checkbox", OTHER_MEMBER);
  await act(page, page.getByRole("button", { name: "Add expense" }));
  const anyway = page.getByRole("button", { name: /save anyway/ });
  if (await anyway.isVisible().catch(() => false)) await act(page, anyway);
  await expect(page).toHaveURL(/added=1/);
}

async function reverse(page: Page) {
  await act(page, page.getByRole("button", { name: /Reverse/ }).first());
  await page.getByRole("textbox", { name: /Why\?/ }).fill("E2E check: reversing a test expense");
  await act(page, page.getByRole("button", { name: "Yes, reverse it" }));
  await expect(page).toHaveURL(/reversed=1/);
}

test("a saved expense prints a receipt that tears away, once", async ({ page }) => {
  const sounds = await countSounds(page);
  await addExpense(page, tag("Demo receipt"));
  const tear = page.getByRole("button", { name: /tap to tear/ });
  await expect(tear).toBeEnabled();
  const printed = await sounds();
  expect(printed, "printer").toBeGreaterThan(0);
  await expect(page.locator(".receipt-paper")).toContainText("₹50.01");
  await expect(page.locator(".receipt-paper")).toContainText("₹50.00");
  // The real figures are already on the page, whatever the receipt is doing.
  await expect(page.locator("[data-share]")).toHaveCount(2);
  await tear.click();
  expect(await sounds(), "tear").toBeGreaterThan(printed);
  await expect(page.locator(".receipt")).toHaveCount(0);
  await expect(page.locator("[data-share]")).toHaveCount(2);
  await page.reload();
  await expect(page.locator("[data-share]")).toHaveCount(2);
  await expect(page.locator(".receipt")).toHaveCount(0);
  await reverse(page);
});

test("with reduced motion the expense just says it's added", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await addExpense(page, tag("Demo calm receipt"));
  await expect(page.getByText("Added. Balances are updated.")).toBeVisible();
  await expect(page.locator(".receipt")).toHaveCount(0);
  await reverse(page);
});
