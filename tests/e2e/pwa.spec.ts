import { expect, test } from "@playwright/test";

test.describe("installable app (BR-COM-01)", () => {
  test("manifest is valid and every icon exists as a PNG of the stated size", async ({
    request,
  }) => {
    const res = await request.get("/manifest.webmanifest");
    expect(res.ok()).toBe(true);
    const m = await res.json();
    expect(m).toMatchObject({
      short_name: "OOO",
      start_url: "/",
      scope: "/",
      display: "standalone",
    });
    expect(
      m.icons.some((i: { purpose?: string }) => i.purpose === "maskable"),
    ).toBe(true);
    for (const icon of [
      ...m.icons,
      { src: "/icons/apple-touch-icon.png", sizes: "180x180" },
    ]) {
      const img = await request.get(icon.src);
      expect(img.headers()["content-type"]).toBe("image/png");
      const buf = await img.body();
      const [w, h] = [buf.readUInt32BE(16), buf.readUInt32BE(20)]; // PNG IHDR
      expect(`${w}x${h}`).toBe(icon.sizes);
    }
  });

  test("service worker is served uncached with a strict CSP", async ({
    request,
  }) => {
    const res = await request.get("/sw.js");
    expect(res.headers()["cache-control"]).toContain("no-store");
    expect(res.headers()["content-security-policy"]).toBe(
      "default-src 'self'; script-src 'self'",
    );
  });

  test("security headers are on every page", async ({ request }) => {
    const res = await request.get("/login");
    expect(res.headers()["x-content-type-options"]).toBe("nosniff");
    expect(res.headers()["x-frame-options"]).toBe("DENY");
    expect(res.headers()["permissions-policy"]).toContain("geolocation=()");
    expect(res.headers()["cache-control"]).toContain("no-store");
  });
});

test.describe("signed-out access", () => {
  for (const path of [
    "/",
    "/finance",
    "/finance/expenses",
    "/finance/expenses/new",
    "/finance/expenses/00000000-0000-4000-8000-000000000001",
    "/finance/settlements",
    "/finance/settlements/new",
    "/finance/cashback",
    "/finance/statements",
    "/finance/statements/2026-12",
    "/finance/export",
    "/finance/rent",
    "/finance/rent/rooms",
    "/finance/rent/allocations/new",
    "/finance/rent/charges/2026-12",
    "/household/groceries",
    "/household/move-in",
    "/household/meals",
    "/household/meals/plan",
    "/household/meals/cook-sheet",
    "/household/calendar",
    "/household/guests",
    "/household/guests/new",
    "/inbox",
    "/household/staff",
    "/profile/notifications",
    "/household/decisions",
    "/household/rules",
    "/household/rules/propose",
    "/household/issues",
    "/household/issues/new",
    "/household/emergency",
    "/household/assets",
    "/household/assets/new",
    "/household/polls",
    "/household/polls/new",
    "/household/movies",
    "/household/vault",
    "/household/vault/new",
    "/profile/offboarding",
    "/finance/budgets",
    "/household/pantry",
    "/finance/expenses/receipt",
    "/finance/bills",
    "/finance/deposits",
    "/finance/digest", "/finance/me", "/household/residents",
    "/profile/food",
    "/intern",
    "/household",
    "/profile",
    "/profile/install",
  ]) {
    test(`${path} sends you to sign in`, async ({ page }) => {
      await page.goto(path);
      await expect(page).toHaveURL(/\/login(\?|$)/);
      // Deep links come back after sign-in; Home needs no return path.
      expect(new URL(page.url()).searchParams.get("next") ?? "/").toBe(path);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    });
  }

  test("CSV export never downloads anything signed out", async ({
    request,
  }) => {
    const res = await request.get("/api/finance/export?dataset=ledger", {
      maxRedirects: 0,
    });
    expect([302, 303, 307, 401]).toContain(res.status());
    expect(res.headers()["content-type"] ?? "").not.toContain("text/csv");
  });

  test("calendar export never downloads anything signed out (FSD-CAL-01-AC3)", async ({
    request,
  }) => {
    const res = await request.get("/api/calendar/ics", { maxRedirects: 0 });
    expect([302, 303, 307, 401]).toContain(res.status());
    expect(res.headers()["content-type"] ?? "").not.toContain("text/calendar");
  });

  test("login fits a phone screen without sideways scrolling", async ({
    page,
  }) => {
    await page.goto("/login");
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
  });
});

test.describe("offline (FSD-COM-01-AC2)", () => {
  test("shows the offline page, and the cache holds only public files", async ({
    page,
    context,
  }) => {
    await page.goto("/login");
    await page.evaluate(async () => {
      const reg = await navigator.serviceWorker.ready;
      return reg.active?.state;
    });
    await page.reload(); // let the now-active worker control the page

    await context.setOffline(true);
    await page.goto("/finance");
    await expect(
      page.getByRole("heading", { name: "You're offline." }),
    ).toBeVisible();
    // Styled from cache, not a bare HTML fallback.
    const bg = await page.evaluate(
      () => getComputedStyle(document.body).backgroundColor,
    );
    expect(bg).not.toBe("rgba(0, 0, 0, 0)");
    await context.setOffline(false);

    const cached = await page.evaluate(async () => {
      const urls: string[] = [];
      for (const key of await caches.keys()) {
        for (const req of await (await caches.open(key)).keys())
          urls.push(new URL(req.url).pathname);
      }
      return urls;
    });
    expect(cached).toContain("/offline");
    for (const path of cached) {
      expect(
        path === "/offline" ||
          path.startsWith("/icons/") ||
          path.startsWith("/_next/static/"),
      ).toBe(true);
    }
  });
});
