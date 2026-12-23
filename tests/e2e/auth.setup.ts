/**
 * Signs in a DEMO resident for the tap-through tests: a one-time sign-in link made with the Supabase admin API
 * (no email is sent) and opened in the browser, then the session is saved for the other tests.
 * Guards: never on production, only `demo-resident-*@example.test` accounts (a reserved domain).
 */
import { test as setup, expect } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";

export const STATE = "tests/e2e/.auth/demo-b.json";
/** Saved sessions for each demo resident, for flows that need a second or third person. */
export const STATES = { b: STATE, c: "tests/e2e/.auth/demo-c.json" } as const;

// Dev has two demo residents (B and C); the household's third member is a real dev account, never used here.
for (const who of ["b", "c"] as const) {
  setup(`sign in demo resident ${who.toUpperCase()}`, async ({ page }) => {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const secret = process.env.SUPABASE_SECRET_KEY;
    setup.skip(!url || !secret, "No Supabase settings: signed-in tests are skipped.");
    if (process.env.NEXT_PUBLIC_APP_ENV === "prod") throw new Error("Refusing to sign in on production.");
    const email = `demo-resident-${who}@example.test`;
    if (!/^demo-resident-[a-z]@example\.test$/.test(email)) throw new Error("Only demo residents may be used.");
    const admin = createClient(url!, secret!, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data, error } = await admin.auth.admin.generateLink({ type: "magiclink", email });
    if (error) throw new Error(`Could not make a sign-in link: ${error.message}`);
    await page.goto(`/auth/confirm?token_hash=${data.properties.hashed_token}&type=magiclink&next=/`);
    await expect(page).not.toHaveURL(/\/login/);
    await page.context().storageState({ path: STATES[who] });
  });
}
