/**
 * Home dashboard + advanced lighting against the real hub (appliance build).
 *
 * - Simulated devices are the hub's explicitly labelled sample devices (SE7ENX_SAMPLE_DEVICES=true).
 * - The Home Assistant part runs against bridge/tools/fake_homeassistant.py (FAKE HA, real
 *   WebSocket protocol) when FAKE_HA_URL / FAKE_HA_TOKEN are set; it is not a real installation.
 * Idempotent: the hub keeps its state between runs.
 */
import { expect, test, type Page } from "@playwright/test";

const CODE = process.env.APPLIANCE_PAIRING_CODE ?? "";
const FAKE_HA_URL = process.env.FAKE_HA_URL ?? "";
const FAKE_HA_TOKEN = process.env.FAKE_HA_TOKEN ?? "";
const OWNER = { name: "Amina B.", username: "amina", password: "violet tram sings at dawn 42" };

async function signInOwner(page: Page) {
  await page.addInitScript(() => localStorage.setItem("se7enx.intro.v1", "seen"));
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

test("home dashboard: entry point, honest cards, details, colour through the 3D view, safe group control", async ({ page }) => {
  test.skip(!CODE, "APPLIANCE_PAIRING_CODE not set");
  await signInOwner(page);

  // the dashboard is the entry point for signed-in users; there is no standalone Building tab
  await expect(page.getByTestId("home-dashboard")).toBeVisible();
  await expect(page.getByRole("tab", { name: "Home" })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("tab", { name: /Building/ })).toHaveCount(0);
  for (const chip of ["summary-lightsOn", "summary-coversOpen", "summary-offline", "summary-alerts"]) await expect(page.getByTestId(chip)).toBeVisible();

  // data-driven cards for the simulated sample devices, labelled as simulated
  const light = page.getByTestId("tile-sim-living-light");
  await expect(light).toBeVisible();
  await expect(light.getByText("Simulated", { exact: true })).toBeVisible();
  await expect(page.getByTestId("tile-sim-hall-temperature")).toContainText("Read-only");

  // start from a known state: off (the hub reports it; the tile shows OFF and no glow)
  if ((await light.getAttribute("data-status")) === "on") await page.getByTestId("power-sim-living-light").click();
  await expect(light).toHaveAttribute("data-status", "off");
  await expect(light).toHaveAttribute("data-glow", "");

  // Specs: the device details with the full light panel (only what this light supports)
  await page.getByTestId("specs-sim-living-light").click();
  const dialog = page.getByTestId("device-dialog");
  await expect(dialog.getByTestId("light-panel")).toHaveAttribute("data-kind", "rgbcct");
  await expect(dialog.getByTestId("effect-select")).toBeVisible();
  await dialog.getByTestId("open-twin").click();
  await expect(dialog).toHaveCount(0);

  // 3D view (image-2 layout): pick a colour; the twin follows the REPORTED colour (simulated outcome)
  await expect(page.getByTestId("experience-panel")).toBeVisible();
  await expect(page.getByTestId("hw-badge")).toHaveText("SIMULATION");
  const panel = page.getByTestId("light-panel");
  await panel.getByTestId("light-mode-color").click();
  await panel.getByTestId("preset-cyan").click();
  await expect(page.getByTestId("exec-status")).toHaveAttribute("data-state", "simulated");
  await expect(page.getByTestId("exec-requested")).toContainText("Cyan");
  await expect(page.getByTestId("confirmed-state")).toHaveAttribute("data-color", "#00dcff");
  await expect(page.getByTestId("lamp-label")).toHaveAttribute("data-color", "#00dcff");
  // colour temperature: Cool -> Warm slider, an out-of-range value can never be sent (slider bounds = device range)
  await panel.getByTestId("light-mode-white").click();
  await expect(panel.getByTestId("ct-slider")).toBeVisible();

  // back on Home: the card glows in the reported colour, the summary counts it
  await page.getByRole("tab", { name: "Home" }).click();
  await expect(light).toHaveAttribute("data-status", "on");
  await expect(light).toHaveAttribute("data-glow", "#00dcff");
  await expect(page.getByTestId("summary-lightsOn")).not.toHaveAttribute("data-value", "0");

  // group control: a light and an outlet share only on/off; the result is reported per device
  await page.getByTestId("home-select").click();
  await page.getByTestId("select-sim-living-light").click();
  await page.getByTestId("select-sim-desk-outlet").click();
  await expect(page.getByTestId("group-ops")).toHaveAttribute("data-ops", "turn_on,turn_off");
  await page.getByTestId("group-off").click();
  await expect(page.getByTestId("group-result-sim-living-light")).toContainText(/simulated|already in that state/);
  await expect(page.getByTestId("group-result-sim-desk-outlet")).toContainText(/simulated|already in that state/);
  await expect(light).toHaveAttribute("data-status", "off");
  await page.getByTestId("home-select").click();
  await expect(page.getByTestId("group-bar")).toHaveCount(0);

  // the room organisation is optional and lives in Devices
  await page.getByRole("tab", { name: "Devices" }).click();
  await expect(page.getByTestId("rooms-toggle")).toBeVisible();
});

test("home dashboard: Home Assistant RGB+CCT light (FAKE HA) — effects and white mode confirmed by HA state", async ({ page, baseURL }) => {
  test.skip(!CODE || !FAKE_HA_URL || !FAKE_HA_TOKEN, "APPLIANCE_PAIRING_CODE / FAKE_HA_URL / FAKE_HA_TOKEN not set");
  await signInOwner(page);
  const headers = { Origin: baseURL!, "Content-Type": "application/json" };
  const api = page.request;
  // the HA integration may already be configured by ha-explorer.spec; configure it if not
  const status = await (await api.get("/api/v1/integrations/homeassistant", { headers })).json();
  if (status?.status?.state !== "connected") {
    const put = await api.put("/api/v1/integrations/homeassistant", { headers, data: { url: FAKE_HA_URL, token: FAKE_HA_TOKEN, verifyTls: true } });
    expect(put.status()).toBe(200);
    await expect.poll(async () => (await (await api.get("/api/v1/integrations/homeassistant", { headers })).json()).status.state, { timeout: 20_000 }).toBe("connected");
  }
  const adopt = await api.post("/api/v1/integrations/homeassistant/adopt", { headers, data: { entityIds: ["light.studio"] } });
  expect(adopt.status()).toBe(200);
  await api.patch("/api/v1/devices/light-studio", { headers, data: { controlEnabled: true, acknowledgeRealControl: true } });

  await expect(page.getByTestId("tile-light-studio")).toBeVisible();
  await page.getByTestId("specs-light-studio").click();
  const dialog = page.getByTestId("device-dialog");
  const panel = dialog.getByTestId("light-panel");
  await expect(panel).toHaveAttribute("data-kind", "rgbcct");
  await expect(panel.getByTestId("light-kind")).toHaveText("RGB + tunable white light");

  // effect: only the entity's own effect_list is offered; the result must be confirmed by HA's state
  const select = panel.getByTestId("effect-select");
  const options = await select.locator("option").allInnerTexts();
  expect(options).toEqual(expect.arrayContaining(["Rainbow", "Candle"]));
  const current = await select.inputValue();
  const next = current === "Candle" ? "Rainbow" : "Candle";
  await select.selectOption(next);
  await expect(dialog.getByRole("status").filter({ hasText: "Confirmed by the device" })).toBeVisible();
  await expect(select).toHaveValue(next);

  // white mode (the light lists "white" in supported_color_modes)
  await panel.getByTestId("light-mode-white").click();
  await panel.getByTestId("light-white").click();
  await expect(dialog.getByRole("status").filter({ hasText: /Confirmed by the device|Already in this state/ })).toBeVisible();
  await expect(panel.getByTestId("light-white")).toHaveAttribute("aria-pressed", "true");
});
