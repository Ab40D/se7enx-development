import { describe, expect, it } from "vitest";
import { BridgeEventSchema } from "@/lib/bridge/contract";
import { HaCatalogEntitySchema, HubDeviceSchema, type HaCatalogEntity } from "@/lib/hub/contract";
import { DEFAULT_FILTERS, facets, favoriteKey, filterAndSort, toggleFavorite } from "@/lib/hub/entity-model";
import { describeReported, describeRequested } from "@/lib/hub/format";

function entity(over: Partial<HaCatalogEntity> & { entityId: string }): HaCatalogEntity {
  const domain = over.entityId.split(".")[0];
  return HaCatalogEntitySchema.parse({
    name: over.entityId,
    domain,
    type: domain,
    availability: "available",
    area: null,
    floor: null,
    ...over,
  });
}

const kitchen = { id: "kitchen", name: "Kitchen" };
const ground = { id: "ground", name: "Ground", level: 0 };
const list = [
  entity({ entityId: "sensor.power_1", name: "Power 1" }),
  entity({ entityId: "switch.relay", name: "Relay", area: kitchen, floor: ground, integration: "shelly", commands: ["turn_on", "turn_off", "toggle"] }),
  entity({ entityId: "light.kitchen", name: "Kitchen light", area: kitchen, floor: ground, adopted: ["light-kitchen"] }),
  entity({ entityId: "weather.home", name: "Weather", known: false, type: "generic" }),
  entity({ entityId: "sensor.rssi", name: "Signal", entityCategory: "diagnostic" }),
  entity({ entityId: "light.porch", name: "Porch", availability: "unavailable" }),
  entity({ entityId: "sensor.disabled", name: "Disabled", availability: "disabled" }),
];

describe("explorer filtering", () => {
  it("never drops switches or unknown domains, sorts by usefulness and hides diagnostics by default", () => {
    const shown = filterAndSort(list, DEFAULT_FILTERS, new Set());
    expect(shown.map((e) => e.entityId)).toEqual(["light.kitchen", "light.porch", "switch.relay", "sensor.disabled", "sensor.power_1", "weather.home"]);
    expect(filterAndSort(list, { ...DEFAULT_FILTERS, showAuxiliary: true }, new Set())).toHaveLength(7);
    // a search finds auxiliary entities too
    expect(filterAndSort(list, { ...DEFAULT_FILTERS, q: "rssi" }, new Set()).map((e) => e.entityId)).toEqual(["sensor.rssi"]);
  });

  it("filters by domain, room, floor, integration, availability and scope", () => {
    const ids = (f: Partial<typeof DEFAULT_FILTERS>) => filterAndSort(list, { ...DEFAULT_FILTERS, ...f }, new Set()).map((e) => e.entityId);
    expect(ids({ domain: "switch" })).toEqual(["switch.relay"]);
    expect(ids({ area: "kitchen" })).toEqual(["light.kitchen", "switch.relay"]);
    expect(ids({ area: "" })).toEqual(["light.porch", "sensor.disabled", "sensor.power_1", "weather.home"]);
    expect(ids({ floor: "ground", integration: "shelly" })).toEqual(["switch.relay"]);
    expect(ids({ availability: "unavailable" })).toEqual(["light.porch"]);
    expect(ids({ scope: "added" })).toEqual(["light.kitchen"]);
    expect(ids({ scope: "notAdded", domain: "light" })).toEqual(["light.porch"]);
    expect(ids({ q: "KITCHEN" })).toEqual(["light.kitchen", "switch.relay"]); // name and room
  });

  it("puts favorites first and filters by them", () => {
    const favs = new Set([favoriteKey.entity("weather.home")]);
    expect(filterAndSort(list, DEFAULT_FILTERS, favs)[0]?.entityId).toBe("weather.home");
    expect(filterAndSort(list, { ...DEFAULT_FILTERS, scope: "favorites" }, favs).map((e) => e.entityId)).toEqual(["weather.home"]);
    expect(toggleFavorite(["ha:a"], "ha:a")).toEqual([]);
    expect(toggleFavorite([], "ha:a")).toEqual(["ha:a"]);
  });

  it("counts facets including entities without a room", () => {
    const f = facets(list);
    expect(f.domains[0]).toEqual({ value: "light", label: "light", count: 2 });
    expect(f.areas.find((a) => a.value === "kitchen")?.count).toBe(2);
    expect(f.areas.at(-1)).toEqual({ value: "", label: "", count: 5 });
    expect(f.integrations).toEqual([{ value: "shelly", label: "shelly", count: 1 }]);
  });
});

describe("contract tolerance", () => {
  it("maps unknown device types to generic instead of failing the whole list", () => {
    const parsed = HubDeviceSchema.parse({
      id: "x",
      name: "X",
      type: "hologram_projector",
      integration: "homeassistant",
      simulated: false,
      capabilities: [],
      commands: [],
      controlEnabled: false,
      controlAllowed: false,
      hidden: false,
      metadata: {},
      connection: { status: "online", lastSeen: null, lastError: null },
      state: { reported: {}, reportedAt: null, source: null, requested: null, requestedAt: null, pending: false },
      config: {},
      credentialsStored: false,
      diagnostics: {},
    });
    expect(parsed.type).toBe("generic");
    expect(parsed.constraints).toEqual({}); // older hubs omit the new fields
    expect(parsed.sensitiveCommands).toEqual([]);
  });

  it("parses catalog events", () => {
    const ev = BridgeEventSchema.safeParse({
      type: "catalog.changed",
      data: { integration: "homeassistant", changed: [{ entityId: "switch.a", name: "A", domain: "switch", type: "switch", availability: "available" }], removed: ["light.b"], resync: false },
    });
    expect(ev.success).toBe(true);
  });
});

describe("state descriptions", () => {
  it("describes climate, locks, media, robots, alarms and stateless entities", () => {
    expect(describeReported("climate", { on: true, hvacMode: "heat", targetTemperature: 21.5, currentTemperature: 20 }, "en", "°C")).toEqual(["Heat", "target 21.5 °C", "now 20 °C"]);
    expect(describeReported("lock", { lockState: "jammed" }, "fr")).toEqual(["Bloquée"]);
    expect(describeReported("media_player", { on: true, playback: "playing", volume: 35, source: "TV" }, "en")).toEqual(["Playing", "volume 35%", "TV"]);
    expect(describeReported("vacuum", { activity: "docked", battery: 90 }, "en")).toEqual(["Docked", "battery 90%"]);
    expect(describeReported("alarm", { alarmState: "armed_away" }, "ar")).toEqual(["مفعّل (خارج المنزل)"]);
    expect(describeReported("cover", { coverState: "open", moving: "stopped" }, "dz")).toEqual(["محلول"]);
    expect(describeReported("select", { option: "boost" }, "en")).toEqual(["boost"]);
    expect(describeReported("number", { value: 55 }, "en", "°C")).toEqual(["55 °C"]);
    expect(describeReported("climate", { hvacMode: "custom_eco" }, "en")).toEqual(["custom_eco"]); // integration-defined: shown as sent
    expect(describeReported("generic", { value: "sunny" }, "en")).toEqual(["sunny"]);
    expect(describeReported("scene", { lastActivated: new Date(Date.now() - 2000).toISOString() }, "en")[0]).toMatch(/^last /);
  });

  it("describes requested values, including markers sent as plain values", () => {
    expect(describeRequested({ targetTemperature: 22.5 }, "en")).toBe("22.5");
    expect(describeRequested({ hvacMode: "cool" }, "en")).toBe("cool");
    expect(describeRequested({ oscillating: true }, "en")).toBe("oscillating");
    expect(describeRequested({ muted: false }, "fr")).toBe("son actif");
  });
});
