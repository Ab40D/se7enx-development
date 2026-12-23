import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import type { Page } from "@playwright/test";
import { expect, test } from "../e2e/fixtures";

/**
 * Camera activation needs no code. On a hub without an owner account (setup state) — and when signed out — a visitor
 * chooses "Explore as guest", opens the Gesture tab and clicks "Enable camera". The camera is requested only by that
 * click and starts only with the browser's permission; denied permission and insecure origins keep it off. The setup
 * code is still required to create the owner account, and the guest controls the simulation only.
 *
 * Runs against a REAL hub serving the appliance UI (APPLIANCE_URL):
 *   - http://127.0.0.1:8787 (localhost is a secure context), or
 *   - the local HTTPS setup (SE7ENX_TLS=local-ca, https://<LAN IP>:8787) with its CA trusted by the browser.
 * Optional: APPLIANCE_INSECURE_URL=http://<LAN IP>:<port> checks that plain LAN HTTP is still refused by the browser.
 * With ffmpeg, Chromium's fake camera plays real-looking hand photos so the gesture pipeline is exercised as well.
 */

const VIDEO = process.env.GESTURE_VIDEO ?? path.join(process.env.XDG_CACHE_HOME ?? path.join(os.homedir(), ".cache"), "se7enx-test", "poses.y4m");

function ensureVideo(): boolean {
  if (existsSync(VIDEO)) return true;
  try {
    execFileSync("bash", ["scripts/make-gesture-video.sh", VIDEO], { stdio: "pipe" });
  } catch {
    return false;
  }
  return existsSync(VIDEO);
}
const haveVideo = ensureVideo();

// No --use-fake-ui-for-media-stream: the browser's own permission decision applies (granted per test, or not).
// Full Chromium (new headless) rather than the headless shell, which has no media permission handler and answers
// every camera request with NotSupportedError unless the fake UI auto-accepts it.
test.use({
  channel: "chromium",
  launchOptions: {
    args: [
      "--use-angle=swiftshader",
      "--enable-unsafe-swiftshader",
      "--use-fake-device-for-media-stream",
      ...(haveVideo ? [`--use-file-for-fake-video-capture=${VIDEO}`] : []),
    ],
  },
});

/** Counts camera requests made by the page, so the test can prove nothing is requested before the click. */
async function countCameraRequests(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as { __cameraRequests: number };
    w.__cameraRequests = 0;
    const md = navigator.mediaDevices;
    if (!md?.getUserMedia) return; // insecure context: the browser hides the API
    const original = md.getUserMedia.bind(md);
    md.getUserMedia = (constraints?: MediaStreamConstraints) => {
      w.__cameraRequests++;
      return original(constraints);
    };
  });
  return () => page.evaluate(() => (window as unknown as { __cameraRequests?: number }).__cameraRequests ?? 0);
}

/** First visit without any code: the setup page (no owner yet) or the sign-in page both offer the guest exit. */
async function enterAsGuest(page: Page, setupPosts: string[]) {
  page.on("request", (r) => {
    if (r.method() === "POST" && new URL(r.url()).pathname.startsWith("/api/v1/auth/")) setupPosts.push(new URL(r.url()).pathname);
  });
  await page.goto("/");
  const setup = page.getByTestId("setup-form");
  const signin = page.getByTestId("signin-form");
  await expect(setup.or(signin)).toBeVisible();
  const firstRun = await setup.isVisible();
  test.info().annotations.push({ type: "hub state", description: firstRun ? "setup (no owner account yet)" : "signed out (owner exists)" });
  if (firstRun) await expect(page.locator("#setup-code")).toBeEmpty(); // the code is never needed for what follows
  await page.getByTestId("continue-guest").click();
  await expect(page.getByTestId("guest-banner")).toBeVisible();
  await expect(setup).toHaveCount(0);
  await expect(signin).toHaveCount(0);
  return firstRun;
}

test("camera: no setup code — guest opens the Gesture tab and Enable camera starts the camera after the browser permission", async ({ page, context }) => {
  test.setTimeout(240_000);
  const requests = await countCameraRequests(page);
  const authPosts: string[] = [];
  await context.grantPermissions(["camera"]); // the visitor answers "Allow" in the browser's prompt
  await enterAsGuest(page, authPosts);

  await page.getByTestId("xp-explore").click(); // gestures drive the simulated light (clearly labelled)
  await expect(page.getByTestId("lamp-label")).toHaveText("SIMULATION · Off");

  await page.getByRole("tab", { name: /Gesture/ }).click();
  const enable = page.getByTestId("enable-camera");
  await expect(enable).toBeEnabled();
  // The env report is collected asynchronously; on loaded CI runners it can take
  // longer than Playwright's 5s default expectation window (flake seen 2026-12-23).
  await expect(page.getByTestId("diag-secure")).toHaveAttribute("data-state", "ok", { timeout: 30_000 });
  expect(await requests(), "the camera is not requested before the click").toBe(0);
  await expect(page.getByTestId("camera-dock")).toHaveCount(0);

  await enable.click();
  // Software-GL camera startup on loaded 2-core CI runners can exceed 5s (flake
  // seen 2026-12-23): the dock appears once the stream pipeline starts.
  await expect(page.getByTestId("camera-dock")).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText("Camera on", { exact: true })).toBeVisible({ timeout: 90_000 }); // stream + hand model running
  expect(await requests(), "exactly one camera request, from the click").toBe(1);
  await expect(page.getByTestId("diag-permission")).toHaveAttribute("data-state", "ok", { timeout: 30_000 });
  await expect(page.getByTestId("diag-devices")).toHaveAttribute("data-state", "ok", { timeout: 30_000 });
  await expect(page.getByTestId("camera-diagnostics")).toContainText(/\d+×\d+/, { timeout: 30_000 }); // live stream resolution

  if (haveVideo) {
    // gesture detection is unchanged: the default "Lights" profile maps thumb up → turn on
    await expect(page.getByTestId("camera-dock-last")).toContainText("Thumb up", { timeout: 150_000 });
    await expect(page.getByTestId("lamp-label")).toHaveText(/SIMULATION · On/);
  }

  await page.getByRole("tabpanel", { name: "Gesture" }).getByRole("button", { name: "Turn camera off" }).click();
  await expect(page.getByTestId("camera-dock")).toHaveCount(0);
  expect(authPosts, "no setup code or sign-in was submitted").toEqual([]);
});

test("camera: without the browser permission the camera stays off and the app explains why", async ({ page, context }) => {
  test.setTimeout(90_000);
  const requests = await countCameraRequests(page);
  await enterAsGuest(page, []);
  await page.getByRole("tab", { name: /Gesture/ }).click();
  // the visitor answers "Block" in the browser's prompt
  const cdp = await context.newCDPSession(page);
  await cdp.send("Browser.setPermission", { permission: { name: "camera" }, setting: "denied", origin: new URL(page.url()).origin });
  await page.getByTestId("enable-camera").click();
  await expect(page.getByRole("alert").filter({ hasText: "Camera permission was denied" })).toBeVisible();
  expect(await requests()).toBe(1);
  await expect(page.getByTestId("camera-dock")).toHaveCount(0);
  await expect(page.getByTestId("enable-camera")).toBeEnabled(); // the visitor can retry after changing the setting
});

test("camera: plain HTTP on the LAN is still refused by the browser (HTTPS or localhost required)", async ({ page }) => {
  const insecure = process.env.APPLIANCE_INSECURE_URL;
  test.skip(!insecure, "APPLIANCE_INSECURE_URL not set");
  const requests = await countCameraRequests(page);
  await page.goto(insecure!);
  await expect(page.getByTestId("setup-form").or(page.getByTestId("signin-form"))).toBeVisible();
  await page.getByTestId("continue-guest").click();
  await page.getByRole("tab", { name: /Gesture/ }).click();
  await expect(page.getByTestId("diag-secure")).toHaveAttribute("data-state", "fail");
  await page.getByTestId("enable-camera").click();
  await expect(page.getByRole("alert").filter({ hasText: "Camera access requires HTTPS (or localhost)." })).toBeVisible();
  expect(await requests()).toBe(0);
  await expect(page.getByTestId("camera-dock")).toHaveCount(0);
});
