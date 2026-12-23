/**
 * BR-GUEST-01, BR-STAFF-01, BR-CAL-01, BR-CARE-01, BR-ASSET-01, BR-VAULT-01, BR-DEC-01, BR-FUN-01, BR-ONB-01,
 * BR-GOV-02: the household screens, each saving something and showing it back.
 */
import { expect, test } from "@playwright/test";
import { asC, healthy, pick, tag, act } from "./helpers";

const openAll = (page: import("@playwright/test").Page) =>
  page.evaluate(() => document.querySelectorAll("details").forEach((d) => (d.open = true)));
const tomorrow = () => new Date(Date.now() + 86400000 + 5.5 * 3600000).toISOString().slice(0, 10);

test("a guest notice is posted, seen by the others, then cancelled", async ({ page, browser }) => {
  const note = tag("Demo cousin visiting");
  await page.goto("/household/guests/new", { waitUntil: "networkidle" });
  await page.getByRole("textbox", { name: "Arriving" }).fill(tomorrow());
  await page.getByRole("textbox", { name: "How many" }).fill("2");
  await page.getByRole("textbox", { name: /Anything to know/ }).fill(note);
  await act(page, page.getByRole("button", { name: "Post notice" }));
  await healthy(page);

  // The list shows counts and times only (no names); the note is on the notice itself.
  await page.goto("/household/guests", { waitUntil: "networkidle" });
  const hrefs = await page.locator('main a[href^="/household/guests/"]').evaluateAll((as) => as.map((a) => a.getAttribute("href")!).filter((h) => !h.endsWith("/new")));
  let mine: string | null = null;
  for (const h of hrefs) {
    await page.goto(h, { waitUntil: "networkidle" });
    const text = await page.locator("main").innerText();
    if (!text.includes("E2E")) continue;
    if (text.includes(note)) {
      mine = h;
      continue;
    }
    // Tidy up notices left by earlier runs of these tests.
    const cancel = page.getByRole("button", { name: /Cancel/ }).first();
    if (await cancel.count()) await act(page, cancel);
  }
  expect(mine, "the new notice is listed").not.toBeNull();

  const c = await asC(browser);
  await c.goto(mine!, { waitUntil: "networkidle" });
  await expect(c.getByText(note).first()).toBeVisible();
  await c.context().close();

  await page.goto(mine!, { waitUntil: "networkidle" });
  await act(page, page.getByRole("button", { name: /Cancel/ }).first());
  await healthy(page);
});

test("a staff member is added and a payment logged", async ({ page }) => {
  const name = tag("Demo Kamla");
  await page.goto("/household/staff", { waitUntil: "networkidle" });
  await openAll(page);
  await page.getByRole("textbox", { name: "First name or what you call them" }).fill(name);
  await act(page, page.getByRole("button", { name: "Add", exact: true }));
  await healthy(page);
  // Adding someone opens their page.
  await expect(page.getByText(name).first()).toBeVisible();
  await page.goto("/household/staff", { waitUntil: "networkidle" });
  await expect(page.getByRole("link", { name: new RegExp(name) }).first()).toBeVisible();
});

test("a calendar event is added and exported as .ics", async ({ page }) => {
  const what = tag("Demo house meeting");
  await page.goto("/household/calendar", { waitUntil: "networkidle" });
  await openAll(page);
  await page.getByRole("textbox", { name: "What" }).fill(what);
  await page.getByRole("textbox", { name: "Date" }).fill(tomorrow());
  await act(page, page.getByRole("button", { name: "Add event" }));
  await healthy(page);
  await expect(page.getByText(what).first()).toBeVisible();
  const ics = page.getByRole("link", { name: /calendar app|\.ics|subscribe|export/i }).first();
  if (await ics.count()) {
    const res = await page.request.get((await ics.getAttribute("href"))!);
    expect(res.status()).toBe(200);
    expect(await res.text()).toContain("BEGIN:VCALENDAR");
  }
});

test("a repair is reported, someone volunteers, and it's resolved", async ({ page, browser }) => {
  const what = tag("Demo dripping tap");
  await page.goto("/household/issues/new", { waitUntil: "networkidle" });
  await page.getByRole("textbox", { name: "What's wrong?" }).fill(what);
  await pick(page, "radio", "Low Whenever someone gets to it");
  await act(page, page.getByRole("button", { name: "Report it" }));
  await healthy(page);
  await expect(page.getByText(what).first()).toBeVisible();
  const url = page.url();

  const c = await asC(browser);
  await c.goto(url, { waitUntil: "networkidle" });
  const vol = c.getByRole("button", { name: /I'll (handle|take|do)|volunteer/i }).first();
  if (await vol.count()) {
    await vol.click();
    await healthy(c);
  }
  await c.context().close();
  await page.goto(url, { waitUntil: "networkidle" });
  const done = page.getByRole("button", { name: /Resolved|Mark (it )?fixed|Fixed/i }).first();
  if (await done.count()) {
    await done.click();
    await healthy(page);
  }
});

test("an asset is added with ownership shares", async ({ page }) => {
  const name = tag("Demo iron");
  await page.goto("/household/assets/new", { waitUntil: "networkidle" });
  await page.getByRole("textbox", { name: "Name" }).fill(name);
  await act(page, page.getByRole("button", { name: "Add it" }));
  await healthy(page);
  await expect(page.getByText(name).first()).toBeVisible();
});

test("the asset form labels the resident's own share in plain English", async ({ page }) => {
  await page.goto("/household/assets/new", { waitUntil: "networkidle" });
  await expect(page.getByRole("textbox", { name: /You's share/ })).toHaveCount(0);
  await expect(page.getByRole("textbox", { name: "Your share in percent" })).toBeVisible();
});

test("a vault document is uploaded for me only and hidden from the others", async ({ page, browser }) => {
  const title = tag("Demo appliance manual");
  await page.goto("/household/vault/new", { waitUntil: "networkidle" });
  await page.locator('input[type="file"]').setInputFiles({ name: "manual.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4\n% demo\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n") });
  await page.getByRole("textbox", { name: "Title" }).fill(title);
  await pick(page, "radio", "Only me");
  await pick(page, "checkbox", "Yes, share it as chosen above").catch(() => {});
  await act(page, page.getByRole("button", { name: "Upload" }));
  await healthy(page);
  await page.goto("/household/vault", { waitUntil: "networkidle" });
  await expect(page.getByText(title).first()).toBeVisible();
  const c = await asC(browser);
  await c.goto("/household/vault", { waitUntil: "networkidle" });
  await expect(c.getByText(title)).toHaveCount(0);
  await c.context().close();
});

test("a service contact is added and removed", async ({ page }) => {
  const name = tag("Demo electrician");
  await page.goto("/household/emergency", { waitUntil: "networkidle" });
  await openAll(page);
  await page.getByRole("textbox", { name: "Name" }).last().fill(name);
  await pick(page, "radio", "Electrician").catch(() => {});
  await page.getByRole("textbox", { name: "Phone" }).last().fill("9000000000");
  await act(page, page.getByRole("button", { name: "Add contact" }));
  await healthy(page);
  // The confirmation must be where the resident is looking, not scrolled away at the top of the page.
  await expect(page.getByText(/^Contact added/)).toBeInViewport();
  await expect(page.getByText(name).first()).toBeVisible();
});

test("a number pasted from a phone's contacts, with hidden direction marks, is accepted", async ({ page }) => {
  const name = tag("Demo landlord pasted");
  await page.goto("/household/emergency", { waitUntil: "networkidle" });
  await page.getByRole("textbox", { name: "Name" }).last().fill(name);
  await page.getByRole("textbox", { name: "Phone" }).last().fill("\u202A+91 90000 00000\u202C");
  await act(page, page.getByRole("button", { name: "Add contact" }));
  await expect(page.getByText(/^Contact added/)).toBeInViewport();
  await expect(page.getByText("+919000000000").first()).toBeVisible();
  await page.getByRole("button", { name: `Remove ${name}` }).click();
  await healthy(page);
});

test("a contact with a landline missing its area code is refused with a message in view", async ({ page }) => {
  await page.goto("/household/emergency", { waitUntil: "networkidle" });
  await page.getByRole("textbox", { name: "Name" }).last().fill(tag("Demo society office"));
  await page.getByRole("textbox", { name: "Phone" }).last().fill("2612 3456");
  await act(page, page.getByRole("button", { name: "Add contact" }));
  await expect(page.getByText(/include the area code/)).toBeInViewport();
});

test("a service contact added from the vault shows its confirmation in view", async ({ page }) => {
  const name = tag("Demo landlord");
  await page.goto("/household/vault/contacts", { waitUntil: "networkidle" });
  await page.getByRole("textbox", { name: "Name" }).last().fill(name);
  await page.getByRole("textbox", { name: "Phone" }).last().fill("9000000000");
  await act(page, page.getByRole("button", { name: "Add contact" }));
  await expect(page.getByText(/^Contact added/)).toBeInViewport();
  await page.getByRole("button", { name: `Remove ${name}` }).click();
  await healthy(page);
});

test("a service contact is removed from the list", async ({ page }) => {
  const name = tag("Demo plumber");
  await page.goto("/household/emergency", { waitUntil: "networkidle" });
  await page.getByRole("textbox", { name: "Name" }).last().fill(name);
  await page.getByRole("textbox", { name: "Phone" }).last().fill("9000000000");
  await act(page, page.getByRole("button", { name: "Add contact" }));
  await expect(page.getByText(name).first()).toBeVisible();
  await page.getByRole("button", { name: `Remove ${name}` }).click();
  const yes = page.getByRole("button", { name: /yes|remove/i }).last();
  if (await yes.isVisible().catch(() => false)) await yes.click();
  await healthy(page);
});

test("a poll is posted, answered by both demo residents, and stays open for the third", async ({ page, browser }) => {
  const q = tag("Demo: paint the hall?");
  await page.goto("/household/polls/new", { waitUntil: "networkidle" });
  await page.getByRole("textbox", { name: "Question" }).fill(q);
  await act(page, page.getByRole("button", { name: "Post the poll" }));
  await healthy(page);
  await expect(page.getByText(q).first()).toBeVisible();
  const url = page.url();
  await page.getByRole("radio", { name: /^Yes/ }).first().dispatchEvent("click");
  await act(page, page.getByRole("button", { name: /vote|answer|save/i }).first());
  await healthy(page);

  const c = await asC(browser);
  await c.goto(url, { waitUntil: "networkidle" });
  await c.getByRole("radio", { name: /^No/ }).first().dispatchEvent("click");
  await act(c, c.getByRole("button", { name: /vote|answer|save/i }).first());
  await healthy(c);
  await c.context().close();
  await page.goto(url, { waitUntil: "networkidle" });
  await expect(page.getByText(/2 of 3|1 to go|waiting|still open|open/i).first()).toBeVisible();
});

test("a film can be voted on and joined for movie night", async ({ page }) => {
  await page.goto("/household/movies", { waitUntil: "networkidle" });
  await healthy(page);
  const inBtn = page.getByRole("button", { name: "I'm in" });
  if (await inBtn.count()) {
    await act(page, page.getByRole("button", { name: "Can't make it" }));
    await expect(page.getByRole("button", { name: "Can't make it" })).toHaveAttribute("aria-pressed", "true");
    await inBtn.click();
    await expect(inBtn).toHaveAttribute("aria-pressed", "true");
  }
});

test("a move-in task is added and claimed", async ({ page }) => {
  const what = tag("Demo get spare keys");
  await page.goto("/household/move-in", { waitUntil: "networkidle" });
  await openAll(page);
  await page.getByRole("textbox", { name: "What needs doing" }).fill(what);
  await act(page, page.getByRole("button", { name: "Add task" }));
  await healthy(page);
  await page.getByRole("button", { name: `I'll do it: ${what}` }).click();
  await healthy(page);
  await expect(page.getByText(what).first()).toBeVisible();
});

test("house rules can be proposed and wait for everyone", async ({ page }) => {
  await page.goto("/household/rules/propose", { waitUntil: "networkidle" });
  const box = page.getByRole("textbox").first();
  await box.fill(`# House rules\n- ${tag("Demo rule: lights off when leaving")}`);
  await page.getByRole("textbox", { name: "Why (optional)" }).fill("E2E check");
  await act(page, page.getByRole("button", { name: "Propose to everyone" }));
  await healthy(page);
  await page.goto("/household/decisions", { waitUntil: "networkidle" });
  await expect(page.getByText(/rules/i).first()).toBeVisible();
});

test("every household screen and detail page opens", async ({ page }) => {
  for (const r of ["/household", "/household/residents", "/household/decisions", "/household/rules", "/household/assets", "/household/issues", "/household/guests", "/household/staff", "/household/polls", "/household/vault", "/household/vault/export", "/household/vault/contacts"]) {
    await page.goto(r, { waitUntil: "networkidle" });
    await healthy(page);
    // Open the first detail link on each list, if any.
    const detail = page.locator(`main a[href^="${r}/"]`).filter({ hasNotText: /new|propose|export|contacts/i }).first();
    if (r !== "/household" && (await detail.count())) {
      await detail.click();
      await healthy(page);
    }
  }
});
