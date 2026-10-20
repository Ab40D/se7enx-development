import type { Page } from "@playwright/test";
import { expect, test } from "../e2e/fixtures";

/**
 * Home Assistant entity explorer against a REAL hub serving the appliance UI and a FAKE Home Assistant
 * (bridge/tools/fake_homeassistant.py --rich). Not a real Home Assistant installation.
 *   FAKE_HA_URL=http://127.0.0.1:8123 FAKE_HA_TOKEN=dev-token APPLIANCE_URL=... APPLIANCE_PAIRING_CODE=... \
 *     npx playwright test -c playwright.appliance.config.ts ha-explorer
 */
const CODE = process.env.APPLIANCE_PAIRING_CODE ?? "";
const HA_URL = process.env.FAKE_HA_URL ?? "";
const HA_TOKEN = process.env.FAKE_HA_TOKEN ?? "";
const OWNER = { name: "Amina B.", username: "amina", password: "violet tram sings at dawn 42" };

async function signInOwner(page: Page) {
  await page.goto("/");
  const setup = page.getByTestId("setup-form");
  const signin = page.getByTestId("signin-form");
  await expect(setup.or(signin)).toBeVisible();
  if (await setup.isVisible()) {
    await page.getByLabel("Setup code").fill(CODE);
    await page.getByLabel("Your name").fill(OWNER.name);
    await page.getByLabel("Username", { exact: true }).fill(OWNER.username);
    await page.getByLabel("Password", { exact: true }).fill(OWNER.password);
    await page.getByLabel("Repeat the password").fill(OWNER.password);
    await page.getByTestId("setup-submit").click();
  } else {
    await page.getByLabel("Username or e-mail").fill(OWNER.username);
    await page.getByLabel("Password", { exact: true }).fill(OWNER.password);
    await page.getByTestId("signin-submit").click();
  }
  await expect(page.getByTestId("account-menu")).toBeVisible();
  await page.getByTestId("language-switcher").selectOption("en");
}

/** Adds the entity unless an earlier run did, then enables real control unless already enabled. */
async function addAndEnable(page: Page, explorer: ReturnType<Page["getByTestId"]>, entityId: string, deviceId: string) {
  const row = explorer.getByTestId(`ha-entity-${entityId}`);
  await expect(row).toBeVisible();
  const add = explorer.getByTestId(`ha-add-${entityId}`);
  if (await add.isVisible()) await add.click();
  await expect(row).toContainText("Added");
  const card = page.getByTestId(`device-${deviceId}`);
  await expect(card).toBeVisible();
  const enable = card.getByRole("button", { name: "Enable control…" });
  if (await enable.isVisible()) {
    await enable.click();
    await card.getByText("I understand that this operates real equipment").click();
    await card.getByRole("button", { name: "Enable control", exact: true }).click();
  }
  await expect(card.getByRole("button", { name: "Disable control" })).toBeVisible();
  return card;
}

/** Sends a security-sensitive command through the explicit confirmation. */
async function confirmed(card: ReturnType<Page["getByTestId"]>, deviceId: string, button: string) {
  await card.getByRole("button", { name: button, exact: true }).click();
  await expect(card.getByText("Confirm a security-sensitive action")).toBeVisible();
  await card.getByTestId(`confirm-${deviceId}`).click();
}

test("HA explorer: every domain, filters, add, control, sensitive confirmation", async ({ page }) => {
  test.skip(!CODE || !HA_URL || !HA_TOKEN, "APPLIANCE_PAIRING_CODE, FAKE_HA_URL and FAKE_HA_TOKEN are required");
  await signInOwner(page);
  await page.getByRole("tab", { name: /Devices/ }).click();
  await expect(page.getByTestId("devices-panel")).toBeVisible();

  // connect Home Assistant through the add-device dialog; the token never comes back to the browser
  await page.getByRole("button", { name: /Add device/ }).first().click();
  await page.getByRole("tab", { name: "Home Assistant" }).click();
  await page.getByLabel(/Home Assistant URL/i).fill(HA_URL);
  await page.getByLabel(/access token/i).fill(HA_TOKEN);
  await page.getByRole("button", { name: /Save and connect|Save/ }).first().click();
  const dialogExplorer = page.getByRole("dialog").getByTestId("ha-explorer");
  await expect(dialogExplorer).toBeVisible({ timeout: 20_000 });
  // the switch that used to be cut off by the 200-row limit is listed
  await expect(dialogExplorer.getByTestId("ha-entity-switch.fan")).toBeVisible();
  await page.getByRole("dialog").getByRole("button", { name: "Done" }).click();

  const explorer = page.getByTestId("devices-panel").getByTestId("ha-explorer");
  await expect(explorer).toBeVisible();
  await expect(explorer.getByTestId("ha-count")).toContainText("of 24 matching (24 in total)");
  await expect(explorer.getByTestId("ha-entity-weather.home")).toContainText("Generic · read-only");
  await expect(explorer.getByTestId("ha-entity-sensor.disabled_signal")).toContainText("Disabled in HA");
  await expect(explorer.getByTestId("ha-entity-person.amina")).not.toContainText("36.47"); // no location leaks

  // filter by type, then by room
  await explorer.getByTestId("ha-filter-domain").selectOption("switch");
  await expect(explorer.getByRole("listitem")).toHaveCount(2);
  await explorer.getByTestId("ha-filter-domain").selectOption("");
  await explorer.getByTestId("ha-filter-area").selectOption({ label: "FAKE Bedroom (2)" });
  await expect(explorer.getByRole("listitem")).toHaveCount(2);
  await explorer.getByTestId("ha-filter-area").selectOption("*");

  // add a switch, enable control, switch it: confirmed by HA's state_changed event
  const sw = await addAndEnable(page, explorer, "switch.fan", "switch-fan");
  await sw.getByRole("button", { name: "Off", exact: true }).click();
  await expect(sw).toContainText("Reported: Off");
  await page.waitForTimeout(400); // hub per-device minimum interval
  await sw.getByRole("button", { name: "On", exact: true }).click();
  await expect(sw.getByRole("status")).toContainText("Confirmed by the device");
  await expect(sw.getByRole("slider")).toHaveCount(0); // a relay is never a dimmer

  // a garage door is security-sensitive: nothing is sent before the explicit confirmation
  await explorer.getByTestId("ha-search").fill("garage door");
  const garage = await addAndEnable(page, explorer, "cover.garage_door", "cover-garage-door");
  await garage.getByRole("button", { name: "Close", exact: true }).click();
  await expect(garage.getByText("Confirm a security-sensitive action")).toBeVisible();
  await garage.getByRole("button", { name: "Cancel" }).click(); // cancelling sends nothing
  await expect(garage.getByText("Confirm a security-sensitive action")).toHaveCount(0);
  await confirmed(garage, "cover-garage-door", "Close");
  await expect(garage).toContainText("Reported: Closed");
  await page.waitForTimeout(400);
  await confirmed(garage, "cover-garage-door", "Open");
  await expect(garage.getByRole("status")).toContainText("Confirmed by the device");
  await expect(garage).toContainText("Reported: Open");

  // a thermostat with its own range and step (0.5 °C)
  await explorer.getByTestId("ha-search").fill("thermostat");
  const climate = await addAndEnable(page, explorer, "climate.living", "climate-living");
  const text = (await climate.textContent()) ?? "";
  const before = Number(/target ([0-9.]+) °C/.exec(text)?.[1]);
  expect(before).toBeGreaterThanOrEqual(7);
  const goDown = before >= 29.5; // stay inside the entity's 7-30 °C range
  await climate.getByRole("button", { name: goDown ? "Decrease" : "Increase" }).click();
  await climate.getByRole("button", { name: "Apply" }).click();
  await expect(climate).toContainText(`target ${before + (goDown ? -0.5 : 0.5)} °C`);
  await page.screenshot({ path: "test-results/ha-explorer.png", fullPage: true });
});
