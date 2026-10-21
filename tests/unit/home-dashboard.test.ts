/** Home dashboard model: categories, rooms, honest summaries, card status, filters (pure, no network). */
import { describe, expect, it } from "vitest";
import {
  cardStatus,
  categoryOf,
  DEFAULT_HOME_FILTERS,
  deviceImage,
  filterDevices,
  glowOf,
  keyMetric,
  recentIds,
  roomOf,
  sections,
  summarize,
} from "@/lib/home/dashboard-model";
import type { HubDevice } from "@/lib/hub/contract";

function dev(id: string, over: Partial<HubDevice> = {}, reported: Record<string, unknown> = {}): HubDevice {
  return {
    id,
    name: id,
    type: "light",
    integration: "homeassistant",
    simulated: false,
    model: null,
    capabilities: [],
    commands: ["turn_on", "turn_off"],
    controlEnabled: true,
    controlAllowed: true,
    hidden: false,
    metadata: {},
    connection: { status: "online", lastSeen: null, lastError: null },
    state: { reported, reportedAt: null, source: "event", requested: null, requestedAt: null, pending: false },
    config: {},
    credentialsStored: false,
    constraints: {},
    meta: {},
    sensitiveCommands: [],
    diagnostics: {},
    ...over,
  };
}
const offline = { connection: { status: "offline" as const, lastSeen: null, lastError: null } };

describe("categories and rooms", () => {
  it("maps device types (unknown types go to Other, never hidden)", () => {
    expect(categoryOf(dev("a"))).toBe("lights");
    expect(categoryOf(dev("b", { type: "outlet" }))).toBe("power");
    expect(categoryOf(dev("c", { type: "lock" }))).toBe("security");
    expect(categoryOf(dev("d", { type: "scene" }))).toBe("scenes");
    expect(categoryOf(dev("e", { type: "generic" }))).toBe("other");
  });
  it("room from SE7ENX metadata, else the HA area, else none", () => {
    expect(roomOf(dev("a", { metadata: { room: "Living", roomId: "r1" } }))).toEqual({ id: "r1", name: "Living" });
    expect(roomOf(dev("b", { meta: { area: { id: "kitchen", name: "Kitchen" } } }))).toEqual({ id: "ha:kitchen", name: "Kitchen" });
    expect(roomOf(dev("c"))).toBeNull();
  });
});

describe("honest summaries", () => {
  it("counts only reliable state; offline devices are counted as offline, not as on", () => {
    const list = [
      dev("l1", {}, { on: true, brightness: 80 }),
      dev("l2", offline, { on: true }),
      dev("l3", {}, { on: false }),
      dev("c1", { type: "cover" }, { position: 40 }),
      dev("c2", { type: "cover" }, { position: 0 }),
      dev("s1", { type: "sensor", meta: { deviceClass: "smoke" } }, { on: true }),
      dev("e1", { connection: { status: "error", lastSeen: null, lastError: { code: "X", message: "x" } } }),
    ];
    expect(summarize(list)).toEqual({ lightsOn: 1, coversOpen: 1, offline: 2, alerts: 2 });
  });
  it("simulated devices are reliable (and clearly labelled elsewhere)", () => {
    expect(summarize([dev("sim", { simulated: true, connection: { status: "unknown", lastSeen: null, lastError: null } }, { on: true })]).lightsOn).toBe(1);
  });
});

describe("card status, metric and glow", () => {
  it("never shows unknown or offline state as on/open", () => {
    expect(cardStatus(dev("a", offline, { on: true }))).toBe("offline");
    expect(cardStatus(dev("b", { connection: { status: "unknown", lastSeen: null, lastError: null } }, { on: true }))).toBe("unknown");
    expect(cardStatus(dev("c", {}, {}))).toBe("unknown");
    expect(glowOf(dev("a", offline, { on: true }))).toBeNull();
  });
  it("covers, sensors and switches", () => {
    expect(cardStatus(dev("c", { type: "cover" }, { position: 0 }))).toBe("closed");
    expect(cardStatus(dev("c", { type: "cover" }, { coverState: "open" }))).toBe("open");
    expect(cardStatus(dev("s", { type: "sensor" }, { value: 21.5 }))).toBe("online");
    expect(cardStatus(dev("w", { type: "switch" }, { on: false }))).toBe("off");
  });
  it("key metric like the reference cards", () => {
    expect(keyMetric(dev("l", {}, { on: true, brightness: 80 }))).toEqual({ kind: "brightness", value: 80, unit: "%" });
    expect(keyMetric(dev("l", {}, { on: false, brightness: 80 }))).toEqual({ kind: "brightness", value: 0, unit: "%" });
    expect(keyMetric(dev("p", { type: "outlet" }, { on: true, power: 12.04 }))).toEqual({ kind: "power", value: 12, unit: "W" });
    expect(keyMetric(dev("c", { type: "cover" }, { position: 0 }))).toEqual({ kind: "position", value: 0, unit: "%" });
    expect(keyMetric(dev("x", offline, { on: true, brightness: 80 }))).toBeNull();
  });
  it("glow follows the reported light colour; cyan for other active devices, gold for open covers", () => {
    expect(glowOf(dev("l", {}, { on: true, colorMode: "hs", rgb: [0, 220, 255] }))).toBe("#00dcff");
    expect(glowOf(dev("w", { type: "switch" }, { on: true }))).toBe("#38d9f5");
    expect(glowOf(dev("c", { type: "cover" }, { position: 50 }))).toBe("#f5b84b");
    expect(glowOf(dev("l", {}, { on: false }))).toBeNull();
  });
});

describe("filters and sections", () => {
  const fav = new Set(["dev:b"]);
  const key = (id: string) => `dev:${id}`;
  const list = [
    dev("a", { name: "Ceiling", metadata: { room: "Living", roomId: "r1" } }),
    dev("b", { name: "Desk plug", type: "outlet", state: { reported: {}, reportedAt: null, source: null, requested: { on: true }, requestedAt: "2026-10-20T10:00:00Z", pending: false } }),
    dev("c", { name: "Blind", type: "cover", meta: { area: { id: "bed", name: "Bedroom" } }, state: { reported: {}, reportedAt: null, source: null, requested: null, requestedAt: "2026-10-20T11:00:00Z", pending: false } }),
    dev("h", { hidden: true }),
  ];
  it("favorites, recent (most recent first), room, category, search; hidden devices never shown", () => {
    expect(filterDevices(list, DEFAULT_HOME_FILTERS, fav, key).map((d) => d.id)).toEqual(["a", "b", "c"]);
    expect(filterDevices(list, { ...DEFAULT_HOME_FILTERS, scope: "favorites" }, fav, key).map((d) => d.id)).toEqual(["b"]);
    expect(filterDevices(list, { ...DEFAULT_HOME_FILTERS, scope: "recent" }, fav, key).map((d) => d.id)).toEqual(["c", "b"]);
    expect(recentIds(list)).toEqual(["c", "b"]);
    expect(filterDevices(list, { ...DEFAULT_HOME_FILTERS, room: "none" }, fav, key).map((d) => d.id)).toEqual(["b"]);
    expect(filterDevices(list, { ...DEFAULT_HOME_FILTERS, room: "ha:bed" }, fav, key).map((d) => d.id)).toEqual(["c"]);
    expect(filterDevices(list, { ...DEFAULT_HOME_FILTERS, category: "power" }, fav, key).map((d) => d.id)).toEqual(["b"]);
    expect(filterDevices(list, { ...DEFAULT_HOME_FILTERS, query: "bedroom" }, fav, key).map((d) => d.id)).toEqual(["c"]);
  });
  it("groups by room (no-room last) or by category order", () => {
    const visible = list.filter((d) => !d.hidden);
    expect(sections(visible, "rooms", "No room", (c) => c).map((s) => s.label)).toEqual(["Bedroom", "Living", "No room"]);
    expect(sections(visible, "categories", "No room", (c) => c).map((s) => s.key)).toEqual(["lights", "power", "covers"]);
    expect(sections(visible, "all", "No room", (c) => c)).toHaveLength(1);
  });
  it("generic illustrations by type and capability (no invented model)", () => {
    expect(deviceImage(dev("a", { constraints: { lightKind: "rgbcct" } }))).toBe("/devices/pendant.webp");
    expect(deviceImage(dev("a", { constraints: { lightKind: "onoff" } }))).toBe("/devices/bulb.webp");
    expect(deviceImage(dev("g", { type: "cover", meta: { deviceClass: "garage" } }))).toBe("/devices/garage.webp");
    expect(deviceImage(dev("m", { type: "media_player" }))).toBeNull();
  });
});
