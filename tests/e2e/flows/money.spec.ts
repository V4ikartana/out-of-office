/** BR-FIN-02, BR-FIN-04: expenses, every split method, reversal, payments and confirmation. */
import { expect, test } from "@playwright/test";
import { asC, healthy, pick, tag, act, OTHER_MEMBER } from "./helpers";

test.describe.configure({ mode: "serial" });

/** Save the form; if it's flagged as a possible duplicate, the choices must survive and "save anyway" works. */
async function save(page: import("@playwright/test").Page) {
  await act(page, page.getByRole("button", { name: "Add expense" }));
  const anyway = page.getByRole("button", { name: /save anyway/ });
  await Promise.race([page.waitForURL((u) => !u.pathname.endsWith("/new"), { timeout: 15000 }), anyway.waitFor({ timeout: 15000 })]).catch(() => {});
  if (await anyway.isVisible().catch(() => false)) {
    // The duplicate warning must not quietly put people back into the split.
    await expect(page.getByRole("group", { name: "Split between" }).getByRole("checkbox", { name: OTHER_MEMBER })).not.toBeChecked();
    await anyway.click();
  }
  await expect(page).not.toHaveURL(/\/new/);
}

async function newExpense(page: import("@playwright/test").Page, what: string, amount: string) {
  await page.goto("/finance/expenses/new", { waitUntil: "networkidle" });
  await page.getByRole("textbox", { name: "Amount", exact: true }).fill(amount);
  await page.getByRole("textbox", { name: "What was it for?" }).fill(what);
  await page.getByRole("combobox", { name: "Category" }).selectOption({ label: "Household supplies" });
  // Only the two demo residents share it, so the real dev account's balance is never touched.
  await pick(page.getByRole("group", { name: "Split between" }), "checkbox", OTHER_MEMBER);
}

test("an equal split shows each share, appears for both residents, and can be reversed", async ({ page, browser }) => {
  const what = tag("Demo dish soap");
  await newExpense(page, what, "101");
  // ₹101 between two: largest remainder gives one person the extra paisa (D-003).
  await expect(page.getByText("₹50.50").first()).toBeVisible();
  await save(page);
  await healthy(page);

  await page.goto("/finance/expenses", { waitUntil: "networkidle" });
  await page.getByRole("link", { name: new RegExp(what) }).first().click();
  await healthy(page);
  await expect(page.getByText(what).first()).toBeVisible();
  await expect(page.getByText("₹101.00").first()).toBeVisible();

  const c = await asC(browser);
  await c.goto("/finance/expenses", { waitUntil: "networkidle" });
  await expect(c.getByText(what).first()).toBeVisible();

  // The housemate on the expense is told, with their share, and lands on it; whoever added it isn't (D-082).
  await c.goto("/inbox", { waitUntil: "networkidle" });
  const notice = c.getByRole("button", { name: new RegExp(`added “${what}” \\(₹101\\.00, your share ₹50\\.50\\)`) });
  await expect(notice).toHaveCount(1);
  await notice.click();
  await expect(c).toHaveURL(/\/finance\/expenses\/[0-9a-f-]{36}/);
  await page.goto("/inbox", { waitUntil: "networkidle" });
  await expect(page.getByText(new RegExp(`added “${what}”`))).toHaveCount(0);
  await page.goto("/finance/expenses", { waitUntil: "networkidle" });
  await page.getByRole("link", { name: new RegExp(what) }).first().click();

  // Reverse it: the ledger is append-only, so a reversal entry appears rather than the expense vanishing.
  await act(page, page.getByRole("button", { name: /Reverse/ }).first());
  await page.getByRole("textbox", { name: /Why\?/ }).fill("E2E check: reversing a test expense");
  await act(page, page.getByRole("button", { name: "Yes, reverse it" }));
  await healthy(page);
  await expect(page.getByText(/Reversed|reversal/i).first()).toBeVisible();
  await c.goto("/inbox", { waitUntil: "networkidle" });
  await expect(c.getByText(new RegExp(`reversed “${what}”`))).toHaveCount(1);
  await c.context().close();
});

for (const [method, setup, expectText] of [
  ["Exact amounts", async (p: import("@playwright/test").Page) => {
    const boxes = p.getByRole("group", { name: "Split between" }).getByRole("textbox");
    await boxes.nth(0).fill("70");
    await boxes.nth(1).fill("30");
  }, "₹70.00"],
  ["Percentages", async (p: import("@playwright/test").Page) => {
    const boxes = p.getByRole("group", { name: "Split between" }).getByRole("textbox");
    await boxes.nth(0).fill("25");
    await boxes.nth(1).fill("75");
  }, "₹75.00"],
  ["Shares", async (p: import("@playwright/test").Page) => {
    const boxes = p.getByRole("group", { name: "Split between" }).getByRole("textbox");
    await boxes.nth(0).fill("1");
    await boxes.nth(1).fill("3");
  }, "₹75.00"],
] as const) {
  test(`split by ${method.toLowerCase()} previews the right shares and saves`, async ({ page }) => {
    await newExpense(page, tag(`Demo ${method}`), "100");
    await pick(page, "radio", method);
    await setup(page);
    await expect(page.getByText(expectText).first()).toBeVisible();
    await save(page);
    await healthy(page);
  });
}

test("a payment is recorded by one resident and confirmed by the other", async ({ page, browser }) => {
  const c = await asC(browser);
  await c.goto("/finance/settlements/new", { waitUntil: "networkidle" });
  await pick(c, "radio", "Demo Resident B");
  await c.getByRole("textbox", { name: "Amount paid" }).fill("12.34");
  await pick(c, "radio", "Cash");
  await act(c, c.getByRole("button", { name: "Record payment" }));
  await expect(c).not.toHaveURL(/\/new/);
  await healthy(c);
  await c.context().close();

  // B sees it waiting for confirmation, and confirms receipt.
  await page.goto("/finance/settlements", { waitUntil: "networkidle" });
  await expect(page.getByText("₹12.34").first()).toBeVisible();
  await act(page, page.getByRole("button", { name: /Confirm|Got it|received/i }).first());
  await healthy(page);
  await expect(page.getByText(/Confirmed/i).first()).toBeVisible();
});

test("balances, ledger, statements and exports open without errors", async ({ page }) => {
  for (const r of ["/finance", "/finance/ledger", "/finance/statements", "/finance/summary", "/finance/digest", "/finance/me", "/finance/export"]) {
    await page.goto(r, { waitUntil: "networkidle" });
    await healthy(page);
  }
  await page.goto("/finance/statements", { waitUntil: "networkidle" });
  const month = page.getByRole("link", { name: /20\d\d|January|February|March|April|May|June|July|August|September|October|November|December/ }).first();
  if (await month.count()) {
    await month.click();
    await healthy(page);
  }
  // CSV export downloads a file with a header row.
  await page.goto("/finance/export", { waitUntil: "networkidle" });
  const link = page.getByRole("link", { name: /csv|download|export/i }).first();
  if (await link.count()) {
    const href = await link.getAttribute("href");
    const res = await page.request.get(href!);
    expect(res.status()).toBe(200);
    expect((await res.text()).split("\n")[0].length).toBeGreaterThan(5);
  }
});
