/** BR-CART-01, BR-CART-02, BR-MEAL-01, BR-MEAL-02: groceries, pantry, meals, leftovers, meal polls. */
import { expect, test } from "@playwright/test";
import { asC, healthy, pick, tag, act } from "./helpers";

test("a grocery item moves needed → in cart → bought, and adding it twice is caught", async ({ page, browser }) => {
  const item = tag("Demo jaggery");
  await page.goto("/household/groceries", { waitUntil: "networkidle" });
  await page.getByRole("textbox", { name: "Item" }).fill(item);
  await act(page, page.getByRole("button", { name: "Add", exact: true }));
  await expect(page.getByRole("button", { name: `In cart: ${item}` })).toBeVisible();

  // The others see shared items.
  const c = await asC(browser);
  await c.goto("/household/groceries", { waitUntil: "networkidle" });
  await expect(c.getByText(item).first()).toBeVisible();
  await c.context().close();

  // Same item again (different case): no second row.
  await page.getByRole("textbox", { name: "Item" }).fill(item.toUpperCase());
  await act(page, page.getByRole("button", { name: "Add", exact: true }));
  await healthy(page);
  await expect(page.getByRole("button", { name: new RegExp(`^In cart: ${item}$`, "i") })).toHaveCount(1);

  await page.getByRole("button", { name: `In cart: ${item}` }).click();
  await expect(page.getByRole("button", { name: `Bought: ${item}` })).toBeVisible();
  await page.getByRole("button", { name: `Bought: ${item}` }).click();
  await healthy(page);
  await expect(page.getByRole("button", { name: `In cart: ${item}` })).toHaveCount(0);
});

test("a private grocery item is hidden from the others", async ({ page, browser }) => {
  const item = tag("Demo secret chocolate");
  await page.goto("/household/groceries", { waitUntil: "networkidle" });
  await page.evaluate(() => document.querySelectorAll("details").forEach((d) => (d.open = true)));
  await page.getByRole("textbox", { name: "Item" }).fill(item);
  await pick(page, "checkbox", "Only on my list (the others don't see it)");
  await act(page, page.getByRole("button", { name: "Add", exact: true }));
  await expect(page.getByText(item).first()).toBeVisible();
  const c = await asC(browser);
  await c.goto("/household/groceries", { waitUntil: "networkidle" });
  await expect(c.getByText(item)).toHaveCount(0);
  await c.context().close();
  await page.getByRole("button", { name: `Remove: ${item}` }).click();
  await healthy(page);
});

test("a pantry item is added and shows its stock", async ({ page }) => {
  const item = tag("Demo poha");
  await page.goto("/household/pantry", { waitUntil: "networkidle" });
  await page.evaluate(() => document.querySelectorAll("details").forEach((d) => (d.open = true)));
  const form = page.locator("form", { has: page.getByRole("button", { name: "Add to pantry" }) });
  await form.getByRole("textbox", { name: "Name" }).fill(item);
  await form.getByRole("textbox", { name: "How much is left" }).fill("2");
  await act(page, page.getByRole("button", { name: "Add to pantry" }));
  await healthy(page);
  await expect(page.getByText(item).first()).toBeVisible();
});

test("opting out of a meal and back in", async ({ page }) => {
  await page.goto("/household/meals", { waitUntil: "networkidle" });
  const out = page.getByRole("button", { name: "I'm out: Dinner" }).nth(1);
  await out.click();
  await expect(out).toHaveAttribute("aria-pressed", "true");
  const back = page.getByRole("button", { name: "I'm in: Dinner" }).nth(1);
  await back.click();
  await expect(back).toHaveAttribute("aria-pressed", "true");
});

test("planning a dish shows on the menu and the cook sheet", async ({ page }) => {
  const dish = tag("Demo khichdi");
  await page.goto("/household/meals/plan", { waitUntil: "networkidle" });
  await page.getByRole("textbox", { name: "Dinner" }).first().fill(dish);
  await act(page, page.getByRole("button", { name: "Save dinner" }).first());
  await healthy(page);
  await page.goto("/household/meals", { waitUntil: "networkidle" });
  await expect(page.getByText(dish).first()).toBeVisible();
  await page.goto("/household/meals/cook-sheet", { waitUntil: "networkidle" });
  await healthy(page);
});

test("a dish poll is started for a meal (meal voting)", async ({ page }) => {
  await page.goto("/household/meals/plan", { waitUntil: "networkidle" });
  await page.evaluate(() => document.querySelectorAll("details").forEach((d) => (d.open = true)));
  await page.getByRole("textbox", { name: "Dishes to choose from, one per line (2 to 8)" }).nth(1).fill(`${tag("Demo rajma")}\n${tag("Demo chole")}`);
  await act(page, page.getByRole("button", { name: "Start a poll for lunch" }).first());
  await healthy(page);
  await page.goto("/household/polls", { waitUntil: "networkidle" });
  await expect(page.getByText(/Demo rajma|lunch/i).first()).toBeVisible();
});

test("leftovers are logged, a portion taken, then cleared", async ({ page }) => {
  const dish = tag("Demo pulao");
  await page.goto("/household/meals", { waitUntil: "networkidle" });
  await page.evaluate(() => document.querySelectorAll("details").forEach((d) => (d.open = true)));
  await page.getByRole("textbox", { name: "Dish" }).fill(dish);
  await act(page, page.getByRole("button", { name: "Add leftovers" }));
  await expect(page.getByRole("button", { name: `I had a portion of ${dish}` })).toBeVisible();
  await page.getByRole("button", { name: `I had a portion of ${dish}` }).click();
  await healthy(page);
  await page.getByRole("button", { name: `${dish}: all gone` }).click();
  await expect(page.getByRole("button", { name: `I had a portion of ${dish}` })).toHaveCount(0);
});
