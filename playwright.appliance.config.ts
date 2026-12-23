import { defineConfig, devices } from "@playwright/test";

/**
 * Browser tests against a RUNNING appliance container (deploy/appliance/compose.yaml).
 *   APPLIANCE_URL=http://127.0.0.1:8787 APPLIANCE_PAIRING_CODE=XXXX npx playwright test -c playwright.appliance.config.ts
 * The container must be started with SE7ENX_SAMPLE_DEVICES=true.
 */
export default defineConfig({
  testDir: "tests/e2e-appliance",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [["list"]],
  timeout: 60_000,
  // Loaded 2-core CI runners with software GL regularly exceed the 5s default
  // expectation window on heavy pages (rotating flakes, 2026-12-23). Assertions
  // keep their teeth: the expected state must still be reached, within 15s.
  expect: { timeout: 15_000 },
  use: {
    // Optional: point at a locally provided Chromium (e.g. in sandboxes without Playwright's CDN).
    ...(process.env.SE7ENX_CHROMIUM_PATH ? { launchOptions: { executablePath: process.env.SE7ENX_CHROMIUM_PATH } } : {}),
    baseURL: process.env.APPLIANCE_URL ?? "http://127.0.0.1:8787",
    trace: "retain-on-failure",
  },
  projects: [{ name: "desktop", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } } }],
});
