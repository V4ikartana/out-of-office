import { defineConfig, devices } from "@playwright/test";

/**
 * Mobile-first e2e against a production build (`next start`), so the service worker is active.
 * Port 3100 keeps it clear of `npm run dev` on 3000. Run `npm run build` first.
 */
const PORT = 3100;

// Signed-in tests need the dev Supabase settings (never production; the setup refuses it).
try {
  process.loadEnvFile(".env.local");
} catch {}

export default defineConfig({
  testDir: "tests/e2e",
  fullyParallel: true,
  retries: 0,
  reporter: [["list"]],
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: "retain-on-failure",
  },
  projects: [
    { name: "iphone", testIgnore: /tap-through|flat\.spec|auth\.setup|flows\//, use: { ...devices["iPhone 15"], browserName: "chromium" } },
    { name: "setup", testMatch: /auth\.setup\.ts/, use: { ...devices["iPhone 15"], browserName: "chromium" } },
    {
      name: "signed-in",
      testMatch: /^(?!.*flows).*(tap-through|flat)\.spec\.ts/,
      dependencies: ["setup"],
      use: { ...devices["iPhone 15"], browserName: "chromium", storageState: "tests/e2e/.auth/demo-b.json" },
    },
    {
      // Feature flows that save things, as demo residents on the dev database (never production).
      name: "flows",
      // Each step is a round trip from here to the London database, so flows get more time than a page scan.
      timeout: 90_000,
      expect: { timeout: 20_000 },
      testMatch: /flows\/.*\.spec\.ts/,
      testIgnore: /zz-(cleanup|dump)/,
      dependencies: ["setup"],
      use: { ...devices["iPhone 15"], browserName: "chromium", storageState: "tests/e2e/.auth/demo-b.json",
        // Dev Supabase sends an AI app's consent step to localhost:3000 (its Site URL), so the browser takes it to this server.
        launchOptions: { args: [`--host-resolver-rules=MAP localhost:3000 127.0.0.1:${PORT}`] } },
    },
    {
      // After every flow has finished: withdraw what they proposed.
      name: "flows-cleanup",
      testMatch: /flows\/zz-cleanup\.spec\.ts/,
      dependencies: ["flows"],
      timeout: 90_000,
      expect: { timeout: 20_000 },
      use: { ...devices["iPhone 15"], browserName: "chromium", storageState: "tests/e2e/.auth/demo-b.json" },
    },
  ],
  webServer: {
    command: `npx next start -p ${PORT}`,
    url: `http://localhost:${PORT}/offline`,
    reuseExistingServer: false,
    timeout: 60_000,
  },
});
