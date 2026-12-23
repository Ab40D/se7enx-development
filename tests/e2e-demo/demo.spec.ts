import { expect, test as base } from "@playwright/test";

/** Every test also asserts: no page errors and no request leaves the demo's own origin. */
const test = base.extend<{ guard: void }>({
  guard: [
    async ({ page, baseURL }, use) => {
      const errors: string[] = [];
      const external: string[] = [];
      page.on("pageerror", (e) => errors.push(e.message));
      page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
      page.on("request", (r) => {
        if (!r.url().startsWith(baseURL!) && !/^(data|blob):/.test(r.url())) external.push(r.url());
      });
      await use();
      expect(errors).toEqual([]);
      expect(external).toEqual([]);
    },
    { auto: true },
  ],
});

test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await page.getByTestId("intro-demo").click();
  await expect(page.getByTestId("building-twin")).toBeVisible();
});

test("opens without registration and is labelled as simulated", async ({ page }) => {
  await expect(page.getByTestId("demo-bar")).toContainText("simulated");
  await expect(page.getByRole("tab", { name: "Connect" })).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
});

test("the twin follows device commands and reset restores the sample data", async ({ page }) => {
  const lamp = page.getByTestId("twin-demo-living-light");
  await expect(lamp).toHaveAttribute("data-status", "on");
  await lamp.click();
  await expect(lamp).toHaveAttribute("data-status", "off");
  await page.getByTestId("demo-reset").click();
  await expect(lamp).toHaveAttribute("data-status", "on");
});

test("smoke scenario raises a visible simulated alarm and can be cleared", async ({ page }) => {
  await page.getByTestId("demo-smoke").click();
  await expect(page.getByTestId("demo-alarm-banner")).toContainText("simulated");
  await page.getByTestId("demo-smoke").click();
  await expect(page.getByTestId("demo-alarm-banner")).toHaveCount(0);
});

test("shows founder attribution and works right to left in Arabic", async ({ page }) => {
  await page.getByTestId("about-open").click();
  await expect(page.getByTestId("about-founder")).toContainText("Founded and Created by Abdelkhalek Mammeri");
  await page.keyboard.press("Escape");
  await page.getByTestId("language-switcher").selectOption("ar");
  await expect(page.locator("[dir=rtl]").first()).toBeVisible();
  await expect(page.getByTestId("demo-bar")).toContainText("محاكاة");
});
