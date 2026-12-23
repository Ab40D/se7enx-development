import { defineConfig, devices } from "@playwright/test";

/** E2E for the public demo. Build first: npm run build:demo */
const PORT = 3200;

export default defineConfig({
  testDir: "tests/e2e-demo",
  timeout: 60_000,
  expect: { timeout: 10_000 },
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: [["list"]],
  use: {
    // Optional: point at a locally provided Chromium (e.g. in sandboxes without Playwright's CDN).
    ...(process.env.SE7ENX_CHROMIUM_PATH ? { launchOptions: { executablePath: process.env.SE7ENX_CHROMIUM_PATH } } : {}), baseURL: `http://localhost:${PORT}`, trace: "retain-on-failure", contextOptions: { reducedMotion: "reduce" } },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"] } },
    { name: "mobile", use: { ...devices["Pixel 7"] } },
  ],
  webServer: {
    command: `node scripts/serve-static.mjs out ${PORT}`,
    url: `http://127.0.0.1:${PORT}/`,
    reuseExistingServer: !process.env.CI,
  },
});
