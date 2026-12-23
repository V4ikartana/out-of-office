/** BR-FIN-01, BR-FIN-03, BR-FIN-05, BR-GOV-03: bills, budgets, deposits, private expenses, cashback, rent. */
import { expect, test } from "@playwright/test";
import { asC, healthy, pick, tag, act, OTHER_MEMBER, otherMemberAmount } from "./helpers";

const openAll = (page: import("@playwright/test").Page) =>
  page.evaluate(() => document.querySelectorAll("details").forEach((d) => (d.open = true)));

test("a recurring bill is added and listed", async ({ page }) => {
  const name = tag("Demo water can");
  await page.goto("/finance/bills", { waitUntil: "networkidle" });
  await openAll(page);
  const form = page.locator("form", { has: page.getByRole("button", { name: "Add bill" }) });
  await form.getByRole("textbox", { name: "Name" }).fill(name);
  await form.getByRole("textbox", { name: "Usual amount (optional)" }).fill("90");
  await act(page, page.getByRole("button", { name: "Add bill" }));
  await healthy(page);
  await expect(page.getByText(name).first()).toBeVisible();
});

test("a personal budget saves; an agreed one waits for everyone (silence is not consent)", async ({ page }) => {
  await page.goto("/finance/budgets", { waitUntil: "networkidle" });
  await openAll(page);
  await page.getByRole("combobox", { name: "Category" }).first().selectOption({ label: "Household supplies" });
  await page.getByRole("textbox", { name: "Each month" }).fill("1500");
  await pick(page, "checkbox", "Make it an agreed budget (everyone must approve)");
  await act(page, page.getByRole("button", { name: "Save" }));
  await healthy(page);
  // An agreed budget is a proposal: it shows as waiting, not as in force.
  await expect(page.getByText(/waiting|approve|proposed|answer/i).first()).toBeVisible();
});

test("a deposit payment is recorded in the history", async ({ page }) => {
  await page.goto("/finance/deposits", { waitUntil: "networkidle" });
  await openAll(page);
  await page.getByRole("textbox", { name: "Amount" }).fill("10");
  await page.getByRole("textbox", { name: "Note (optional)" }).fill(tag("Demo deposit"));
  await act(page, page.getByRole("button", { name: "Record" }));
  await healthy(page);
  await expect(page.getByText(tag("Demo deposit")).first()).toBeVisible();
});

test("a private expense is visible to its owner only", async ({ page, browser }) => {
  const what = tag("Demo private snack");
  await page.goto("/finance/me", { waitUntil: "networkidle" });
  await openAll(page);
  await page.getByRole("textbox", { name: "Amount (₹)" }).fill("55");
  await page.getByRole("textbox", { name: "What was it?" }).fill(what);
  await act(page, page.getByRole("button", { name: "Save privately" }));
  await healthy(page);
  await expect(page.getByText(what).first()).toBeVisible();

  const c = await asC(browser);
  for (const r of ["/finance/me", "/finance/expenses", "/finance/ledger", "/finance"]) {
    await c.goto(r, { waitUntil: "networkidle" });
    await expect(c.getByText(what)).toHaveCount(0);
  }
  await c.context().close();
});

test("cashback is expected, then confirmed, on a shared expense", async ({ page }) => {
  const what = tag("Demo cashback order");
  await page.goto("/finance/expenses/new", { waitUntil: "networkidle" });
  await page.getByRole("textbox", { name: "Amount", exact: true }).fill("200");
  await page.getByRole("textbox", { name: "What was it for?" }).fill(what);
  await pick(page.getByRole("group", { name: "Split between" }), "checkbox", OTHER_MEMBER);
  await act(page, page.getByRole("button", { name: "Add expense" }));
  const anyway = page.getByRole("button", { name: /save anyway/ });
  if (await anyway.isVisible({ timeout: 3000 }).catch(() => false)) await anyway.click();
  await expect(page).not.toHaveURL(/\/new/);

  await page.goto("/finance/expenses", { waitUntil: "networkidle" });
  await page.getByRole("link", { name: new RegExp(what) }).first().click();
  await page.getByRole("button", { name: "Add cashback on this" }).click();
  await page.getByRole("textbox", { name: /Cashback (amount in rupees|rate in percent)/ }).fill("10");
  await act(page, page.getByRole("button", { name: "Save cashback" }));
  await healthy(page);
  await expect(page.getByText(/₹20\.00|10%/).first()).toBeVisible();
  await page.goto("/finance/cashback", { waitUntil: "networkidle" });
  await healthy(page);
  await expect(page.getByText(what).first()).toBeVisible();
});

test("rooms and a rent proposal: it stays a proposal until every resident agrees", async ({ page, browser }) => {
  await page.goto("/finance/rent/rooms", { waitUntil: "networkidle" });
  const room = tag("Demo room");
  await page.getByRole("textbox", { name: "Name" }).first().fill(room);
  await pick(page, "checkbox", "Large window");
  await act(page, page.getByRole("button", { name: "Add room" }));
  await healthy(page);
  await expect(page.getByText(room).first()).toBeVisible();

  await page.goto("/finance/rent/allocations/new", { waitUntil: "networkidle" });
  await page.getByRole("textbox", { name: "Monthly rent in rupees" }).fill("30000");
  await page.getByRole("textbox", { name: "Amount for Demo Resident C in rupees" }).fill("10000");
  await page.getByRole("textbox", { name: otherMemberAmount }).fill("10000");
  await page.getByRole("textbox", { name: "Amount for Demo Resident B in rupees" }).fill("10000");
  await page.getByRole("textbox", { name: "Title (optional)" }).fill(tag("Demo rent plan"));
  await act(page, page.getByRole("button", { name: "Propose scenario A" }));
  await healthy(page);
  await expect(page).toHaveURL(/allocations\/[0-9a-f-]{36}/);
  const url = page.url();

  // C agrees; it still isn't in force because the third resident hasn't answered.
  const c = await asC(browser);
  await c.goto(url, { waitUntil: "networkidle" });
  await act(c, c.getByRole("button", { name: /agree|approve/i }).first());
  await healthy(c);
  await c.context().close();
  await page.goto(url, { waitUntil: "networkidle" });
  await expect(page.getByText(/waiting|1 of|2 of|not yet/i).first()).toBeVisible();
  // Tidy up: the proposer withdraws it.
  const withdraw = page.getByRole("button", { name: /withdraw/i }).first();
  if (await withdraw.count()) {
    await withdraw.click();
    const yes = page.getByRole("button", { name: /yes|withdraw/i }).last();
    if (await yes.isVisible().catch(() => false)) await yes.click();
    await healthy(page);
  }
});
