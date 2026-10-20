import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import type { Page } from "@playwright/test";
import { expect, test } from "../e2e/fixtures";

/**
 * MQTT through the UI against a REAL Mosquitto broker reachable by the hub (MQTT_HOST/MQTT_PORT, default
 * 127.0.0.1:1883). The "device" is a mosquitto_sub | mosquitto_pub loop that echoes commands as state, like a
 * Zigbee2MQTT light would. Not real Zigbee hardware.
 */
const CODE = process.env.APPLIANCE_PAIRING_CODE ?? "";
const HOST = process.env.MQTT_HOST ?? "";
const PORT = process.env.MQTT_PORT ?? "1883";
const OWNER = { username: "amina", password: "violet tram sings at dawn 42", name: "Amina B." };

async function signIn(page: Page) {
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

test("MQTT: broker, Zigbee2MQTT-style discovery, add, confirmed command, inspector", async ({ page }) => {
  test.skip(!CODE || !HOST, "APPLIANCE_PAIRING_CODE and MQTT_HOST are required");
  const discovery = JSON.stringify({ "~": "e2e/lamp", name: "E2E lamp", uniq_id: "e2e_lamp_1", schema: "json", stat_t: "~", cmd_t: "~/set", brightness: true, bri_scl: 254 });
  execFileSync("mosquitto_pub", ["-h", HOST, "-p", PORT, "-r", "-t", "homeassistant/light/e2e/lamp/config", "-m", discovery]);
  const device: ChildProcess = spawn("bash", ["-c", `mosquitto_sub -h ${HOST} -p ${PORT} -t e2e/lamp/set | while read -r line; do mosquitto_pub -h ${HOST} -p ${PORT} -t e2e/lamp -m "$line"; done`]);
  try {
    await signIn(page);
    await page.getByRole("tab", { name: /Devices/ }).click();
    await page.getByRole("button", { name: /Add device/ }).first().click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("tab", { name: "MQTT" }).click();
    await dialog.getByLabel("Broker host").fill(HOST);
    await dialog.getByLabel("Port").fill(PORT);
    await dialog.getByLabel("Inspector topics (optional)").fill("e2e/#");
    await dialog.getByTestId("mqtt-save").click();
    await expect(dialog.getByTestId("mqtt-state")).toContainText("connected", { timeout: 15_000 });
    const proposal = dialog.getByTestId("mqtt-proposal-e2e_lamp_1");
    await expect(proposal).toBeVisible();
    await expect(proposal).toContainText("e2e/lamp → e2e/lamp/set");
    const add = proposal.getByRole("button", { name: /^Add$/ });
    if (await add.isVisible()) await add.click(); // an earlier run may have added it already
    await expect(proposal.getByRole("button", { name: "Added" })).toBeVisible();
    await dialog.getByRole("button", { name: "Done" }).click();

    const card = page.locator('[data-testid^="device-mqtt-e2e-lamp-1"]').first();
    await expect(card).toBeVisible();
    const enable = card.getByRole("button", { name: "Enable control…" });
    if (await enable.isVisible()) {
      await enable.click();
      await card.getByText("I understand that this operates real equipment").click();
      await card.getByRole("button", { name: "Enable control", exact: true }).click();
    }
    await card.getByRole("button", { name: "Off", exact: true }).click(); // known starting point
    await expect(card).toContainText("Reported: Off");
    await page.waitForTimeout(400); // hub per-device minimum interval
    await card.getByRole("button", { name: "On", exact: true }).click();
    await expect(card.getByRole("status")).toContainText("Confirmed by the device");
    await expect(card).toContainText("Reported: On");

    // the inspector shows the traffic (read-only)
    await expect(page.getByTestId("mqtt-inspector")).toContainText("e2e/lamp/set", { timeout: 10_000 });
  } finally {
    device.kill();
    try {
      execFileSync("pkill", ["-f", "-t e2e/lamp/set"], { stdio: "ignore" });
    } catch {
      // nothing left to stop
    }
  }
});
