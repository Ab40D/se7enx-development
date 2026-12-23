import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AuthStatusSchema, BuildingSnapshotSchema, MeSchema } from "@/lib/core/contract";
import { DemoHub } from "@/lib/demo/demo-hub";
import { createDemoFetch } from "@/lib/demo/install";
import { DeviceListSchema, HubCommandResponseSchema, IntegrationListSchema } from "@/lib/hub/contract";

const command = (hub: DemoHub, id: string, name: string, params: Record<string, unknown> = {}, extra: Record<string, unknown> = {}) =>
  hub.handle("POST", `/devices/${id}/commands`, { command: name, params, ...extra });
const list = (hub: DemoHub) => DeviceListSchema.parse(hub.handle("GET", "/devices").body);
const state = (hub: DemoHub, id: string) => list(hub).devices.find((d) => d.id === id)!.state.reported;

describe("public demo hub", () => {
  let hub: DemoHub;
  beforeEach(() => {
    vi.useFakeTimers();
    hub = new DemoHub();
  });
  afterEach(() => vi.useRealTimers());

  it("answers with the same shapes as the real hub", () => {
    AuthStatusSchema.parse(hub.handle("GET", "/auth/status").body);
    MeSchema.parse(hub.handle("GET", "/auth/me").body);
    BuildingSnapshotSchema.parse(hub.handle("GET", "/building").body);
    IntegrationListSchema.parse(hub.handle("GET", "/integrations").body);
    expect(list(hub).devices.length).toBeGreaterThan(10);
    HubCommandResponseSchema.parse(command(hub, "demo-living-light", "turn_on").body);
  });

  it("labels every device as simulated", () => {
    expect(list(hub).devices.every((d) => d.simulated && d.integration === "simulated")).toBe(true);
  });

  it("applies commands, validates parameters and resets", () => {
    command(hub, "demo-living-light", "set_brightness", { brightness: 30 });
    expect(state(hub, "demo-living-light")).toMatchObject({ on: true, brightness: 30 });
    expect(command(hub, "demo-living-light", "set_brightness", { brightness: 900 }).status).toBeGreaterThanOrEqual(400);
    expect(command(hub, "demo-living-light", "explode").status).toBeGreaterThanOrEqual(400);
    hub.reset();
    expect(state(hub, "demo-living-light").brightness).not.toBe(30);
  });

  it("gives an anonymous visitor no administrative or commissioning access", () => {
    const me = MeSchema.parse(hub.handle("GET", "/auth/me").body);
    expect(me.user.role).toBe("user");
    expect(me.permissions.filter((p) => /manage|users|integrations|commission|configure|audit/.test(p))).toEqual([]);
  });

  it.each([
    ["GET", "/auth/users"],
    ["POST", "/devices"],
    ["POST", "/integrations/homeassistant"],
    ["POST", "/knx/scan"],
    ["GET", "/audit"],
  ])("refuses %s %s", (method, path) => {
    expect(hub.handle(method, path, {}).status).toBeGreaterThanOrEqual(400);
  });

  it("raises a simulated smoke alarm with a visible response and clears it", () => {
    hub.simulateSmoke(true);
    expect(hub.smokeActive()).toBe(true);
    expect(hub.notices[0]).toMatchObject({ kind: "smoke", level: "critical" });
    expect(state(hub, "demo-living-light")).toMatchObject({ on: true, brightness: 100 });
    hub.simulateSmoke(false);
    expect(hub.smokeActive()).toBe(false);
  });

  it("serves only same-origin API paths and never forwards them", async () => {
    const passthrough = vi.fn(async () => new Response("net"));
    const fetchDemo = createDemoFetch(hub, passthrough, "https://demo.example");
    const api = await fetchDemo("https://demo.example/api/v1/devices");
    expect(api.status).toBe(200);
    expect(passthrough).not.toHaveBeenCalled();
    await fetchDemo("https://demo.example/models/x.task");
    expect(passthrough).toHaveBeenCalledOnce();
  });
});
