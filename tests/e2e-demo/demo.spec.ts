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

test("Automation Studio runs a simulated automation with a visible trace", async ({ page }) => {
  await page.getByRole("tab", { name: "Automations" }).click();
  await expect(page.getByTestId("automation-studio")).toBeVisible();
  await expect(page.getByTestId("automation-auto-demo-morning")).toBeVisible();
  await page.getByTestId("automation-dry-auto-demo-morning").evaluate((el) => el.scrollIntoView({ block: "center" }));
  await page.getByTestId("automation-dry-auto-demo-morning").click();
  await expect(page.getByTestId("automation-auto-demo-morning").getByTestId("automation-trace")).toContainText("would send");
  await page.getByTestId("automation-run-auto-demo-leaving").evaluate((el) => el.scrollIntoView({ block: "center" }));
  await page.getByTestId("automation-run-auto-demo-leaving").click();
  await expect(page.getByTestId("automation-auto-demo-leaving")).toContainText("succeeded");
});

test("Engineering Studio validates the KNX project and simulates pairing", async ({ page }) => {
  await page.getByRole("tab", { name: "Studio" }).click();
  await expect(page.getByTestId("engineering-studio")).toBeVisible();
  await expect(page.locator("[data-testid=knx-project] input").first()).toHaveValue("0/0/1");
  // Centered, the button is the hit target (verified); Playwright's own scroll re-parks it under the sticky tab bar on small screens.
  await page.getByTestId("knx-write").evaluate((el) => { (el as HTMLElement).scrollIntoView({ block: "center" }); (el as HTMLElement).click(); });
  await expect(page.getByTestId("knx-console-log")).toContainText("GroupValueWrite");
  await page.getByTestId("studio-tab-zigbee").click();
  await expect(page.getByTestId("zigbee-demo")).toContainText("simulated");
  await page.getByTestId("zigbee-open").click();
  await expect(page.getByTestId("zigbee-found")).toBeVisible({ timeout: 15_000 });
  await page.getByTestId("studio-tab-matter").click();
  await page.getByTestId("matter-code").fill("12345678901");
  await page.getByTestId("matter-commission").click();
  await expect(page.getByTestId("matter-steps")).toContainText("simulated");
  await page.getByTestId("studio-tab-compatibility").click();
  await expect(page.getByTestId("compatibility-table")).toContainText("Matter");
});

test("website sections present the product, downloads and founder honestly", async ({ page }) => {
  await expect(page.getByTestId("site-hub")).toBeVisible();
  await expect(page.getByTestId("site-hero")).toBeVisible();
  await expect(page.getByTestId("site-founder")).toContainText("Abdelkhalek Mammeri");
  await expect(page.getByTestId("site-downloads")).toContainText("checksums");
  await expect(page.getByTestId("dl-android")).toContainText("keystore");
  await expect(page.getByTestId("product-sections")).toContainText("Abdelkhalek Mammeri");
});

test("health centre, twin floor focus and getting-started checklist", async ({ page }) => {
  await expect(page.getByTestId("health-center")).toBeVisible();
  await expect(page.getByTestId("health-power")).toContainText("W");
  await page.getByTestId("twin-demo-living-light").click(); // a command, so the timeline has an entry
  await page.getByTestId("timeline-device").selectOption("demo-living-light");
  await expect(page.getByTestId("device-timeline")).toContainText("device.command");
  await expect(page.getByTestId("getting-started")).toContainText("5");
  // The office building's floor can be focused in the twin.
  await page.getByRole("button", { name: "Office — Ground floor" }).click();
  await expect(page.getByTestId("room-meeting")).toBeVisible();
  await expect(page.getByTestId("room-living")).toHaveCount(0);
});
