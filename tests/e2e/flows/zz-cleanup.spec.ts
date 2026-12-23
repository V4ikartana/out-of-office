/**
 * Runs after the other flows (file order): withdraws the proposals they opened, so the dev household's
 * decisions list isn't left waiting on its third member. Also checks withdrawing works and changes nothing.
 */
import { expect, test } from "@playwright/test";
import { act, healthy } from "./helpers";

test("proposals made by these tests are withdrawn", async ({ page }) => {
  await page.goto("/household/decisions", { waitUntil: "networkidle" });
  const open = await page
    .locator('main a[href^="/household/decisions/"]')
    .filter({ hasText: /Waiting for answers/ })
    .filter({ hasText: /proposed by you/ })
    .evaluateAll((as) => as.map((a) => a.getAttribute("href")!));
  for (const href of open) {
    await page.goto(href, { waitUntil: "networkidle" });
    const text = await page.locator("main").innerText();
    // Only what the flows propose: their budgets, rules and plans carry the demo/E2E markers or the test reason.
    if (!/E2E|household supplies|lights off when leaving/i.test(text)) continue;
    await act(page, page.getByRole("button", { name: /Withdraw this proposal/ }));
    await healthy(page);
    await expect(page.getByText(/Withdrawn/).first()).toBeVisible();
  }
});

test("days off left by a run that stopped early are removed", async ({ page }) => {
  await page.goto("/household/days-off", { waitUntil: "networkidle" });
  const left = await page.locator('main a[href^="/household/days-off/"]').filter({ hasText: /E2E/ }).evaluateAll((as) => as.map((a) => a.getAttribute("href")!));
  for (const href of left) {
    await page.goto(href, { waitUntil: "networkidle" });
    await page.getByText("Change or remove this day").click();
    await page.getByRole("button", { name: "Remove this day" }).click();
    await act(page, page.getByRole("button", { name: /^Yes, remove/ }));
    await expect(page.getByRole("status").filter({ hasText: "Removed." })).toBeVisible();
  }
});
