import { describe, expect, it } from "vitest";
import { buildHealth } from "@/lib/home/health-model";
import type { HubDevice } from "@/lib/hub/contract";

const device = (patch: Partial<HubDevice>): HubDevice =>
  ({
    id: "d1",
    name: "Device",
    type: "light",
    integration: "simulated",
    simulated: true,
    capabilities: [],
    commands: [],
    controlEnabled: true,
    controlAllowed: true,
    hidden: false,
    metadata: {},
    connection: { status: "online", lastSeen: null, lastError: null },
    state: { reported: {}, reportedAt: new Date().toISOString(), source: "simulated", requested: null, requestedAt: null, pending: false },
    config: {},
    credentialsStored: false,
    diagnostics: {},
    constraints: {},
    meta: {},
    sensitiveCommands: [],
    ...patch,
  }) as HubDevice;

describe("building health model", () => {
  it("sums only reported power and counts lights/covers", () => {
    const h = buildHealth(
      [
        device({ id: "l1", state: { reported: { on: true, brightness: 50 }, reportedAt: new Date().toISOString(), source: "s", requested: null, requestedAt: null, pending: false } }),
        device({ id: "p1", name: "Meter", type: "sensor", meta: { deviceClass: "power" }, state: { reported: { value: 240 }, reportedAt: new Date().toISOString(), source: "s", requested: null, requestedAt: null, pending: false } }),
        device({ id: "o1", name: "Plug", type: "outlet", state: { reported: { on: true, power: 60 }, reportedAt: new Date().toISOString(), source: "s", requested: null, requestedAt: null, pending: false } }),
        device({ id: "c1", name: "Blind", type: "cover", state: { reported: { position: 40 }, reportedAt: new Date().toISOString(), source: "s", requested: null, requestedAt: null, pending: false } }),
      ],
      [],
      Date.now(),
    );
    expect(h.powerW).toBe(300);
    expect(h.lightsOn).toBe(1);
    expect(h.coversOpen).toBe(1);
    expect(h.issues).toEqual([]);
  });

  it("reports offline devices, smoke alarms, stale sensors and failed integrations", () => {
    const old = new Date(Date.now() - 2 * 3600 * 1000).toISOString();
    const h = buildHealth(
      [
        device({ id: "x1", name: "Porch", connection: { status: "offline", lastSeen: null, lastError: { code: "E", message: "unreachable" } } }),
        device({ id: "x2", name: "Smoke", type: "sensor", meta: { deviceClass: "smoke" }, state: { reported: { on: true }, reportedAt: new Date().toISOString(), source: "s", requested: null, requestedAt: null, pending: false } }),
        device({ id: "x3", name: "Temp", type: "sensor", meta: { deviceClass: "temperature" }, state: { reported: { value: 20 }, reportedAt: old, source: "s", requested: null, requestedAt: null, pending: false } }),
      ],
      [{ name: "mqtt", state: "error", detail: "broker unreachable" }],
      Date.now(),
    );
    expect(h.offline).toBe(1);
    expect(h.issues.map((i) => i.kind)).toEqual(["alarm", "offline", "integration", "stale"]);
    expect(h.temperatures[0]?.value).toBe(20);
  });

  it("never invents power when nothing reports it", () => {
    const h = buildHealth([device({})], [], Date.now());
    expect(h.powerW).toBeNull();
  });
});
