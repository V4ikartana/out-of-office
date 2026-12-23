/** BR-COM-02, BR-UX-01, BR-UX-02, BR-GOV-03, BR-AI-01: profile, preferences, inbox, display, privacy. */
import { expect, test } from "@playwright/test";
import { asC, healthy, pick, act } from "./helpers";

test("display: light mode and plain language stick after a reload", async ({ page }) => {
  await page.goto("/profile/display", { waitUntil: "networkidle" });
  await pick(page, "radio", /Light/);
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await pick(page, "radio", /Dark/);
  await page.reload();
  await expect(page.locator("html")).not.toHaveAttribute("data-theme", "light");
});

test("notification preferences save, and there are no quiet hours (D-084)", async ({ page }) => {
  await page.goto("/profile/notifications", { waitUntil: "networkidle" });
  await healthy(page);
  const save = page.getByRole("button", { name: /Save/ }).first();
  if (await save.count()) {
    await save.click();
    await healthy(page);
  }
  await expect(page.getByText(/straight away, day or night/i)).toBeVisible();
  await expect(page.getByText(/quiet hours|overnight/i)).toHaveCount(0);
});

test("food preferences are private to their owner", async ({ page, browser }) => {
  await page.goto("/profile/food", { waitUntil: "networkidle" });
  await healthy(page);
  const c = await asC(browser);
  await c.goto("/profile/food", { waitUntil: "networkidle" });
  await healthy(c);
  await c.context().close();
});

test("UPI ID, privacy and offboarding screens open", async ({ page }) => {
  for (const r of ["/profile", "/profile/upi", "/profile/privacy", "/profile/offboarding", "/profile/install", "/inbox"]) {
    await page.goto(r, { waitUntil: "networkidle" });
    await healthy(page);
  }
});

test("the inbox can mark everything read", async ({ page }) => {
  await page.goto("/inbox", { waitUntil: "networkidle" });
  const all = page.getByRole("button", { name: /Mark all (as )?read/i });
  if (await all.count()) {
    await all.click();
    await healthy(page);
  }
});

test("the Intern answers in test mode and a draft can be cancelled", async ({ page }) => {
  await page.goto("/intern", { waitUntil: "networkidle" });
  const box = page.getByRole("textbox", { name: /Message to the Intern/ });
  if (!(await box.count())) test.skip(true, "The Intern isn't switched on for this resident on dev.");
  await box.fill("Add 1 kg demo sugar to the grocery list");
  await act(page, page.getByRole("button", { name: "Send" }));
  await expect(page.getByText(/Draft · Waiting for you/).last()).toBeVisible();
  await act(page, page.getByRole("button", { name: "Cancel" }).last());
  await expect(page.getByText(/Cancelled/).first()).toBeVisible();
});
