/**
 * Lighting model, colour maths, safe group operations and the experience colour pipeline.
 * The hub is MOCKED (useHub.command is replaced); no network and no hardware are involved.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  const data = new Map<string, string>();
  (globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, String(v)),
    removeItem: (k: string) => void data.delete(k),
    clear: () => data.clear(),
    key: (i: number) => [...data.keys()][i] ?? null,
    get length() {
      return data.size;
    },
  };
});
import { describeLight } from "@/lib/experience/labels";
import { experienceLampView } from "@/lib/experience/lamp-view";
import { experienceCommandFor, snapshotOfDevice, useExperience } from "@/lib/experience/store";
import type { HubDevice } from "@/lib/hub/contract";
import { describeReported, describeRequested } from "@/lib/hub/format";
import { useHub, type CommandResultView } from "@/lib/hub/hub-store";
import {
  addCustomColor,
  COLOR_PRESETS,
  colorName,
  commonOps,
  DEFAULT_CT,
  hexToRgb,
  hsvToRgb,
  kelvinToRgb,
  lightFeatures,
  MAX_CUSTOM_COLORS,
  presetAction,
  reportedLook,
  rgbToHex,
  rgbToHsv,
  type Rgb,
} from "@/lib/hub/light-model";
import { translate, useI18n } from "@/lib/i18n";
import { useAppStore } from "@/lib/state/store";

const RGBCCT = ["turn_on", "turn_off", "toggle", "set_brightness", "adjust_brightness", "set_color", "set_color_temp", "set_effect", "set_white"];

function device(over: Partial<HubDevice> = {}, reported: Record<string, unknown> = { on: true, brightness: 40 }): HubDevice {
  return {
    id: "dev1",
    name: "Strip",
    type: "light",
    integration: "homeassistant",
    simulated: false,
    model: null,
    capabilities: ["on_off", "brightness"],
    commands: ["turn_on", "turn_off", "toggle", "set_brightness", "adjust_brightness"],
    controlEnabled: true,
    controlAllowed: true,
    hidden: false,
    metadata: {},
    connection: { status: "online", lastSeen: null, lastError: null },
    state: { reported, reportedAt: "2026-10-20T10:00:00Z", source: "event", requested: null, requestedAt: null, pending: false },
    config: {},
    credentialsStored: false,
    constraints: {},
    meta: {},
    sensitiveCommands: [],
    diagnostics: {},
    ...over,
  };
}

const rgbcct = (reported?: Record<string, unknown>, over: Partial<HubDevice> = {}) =>
  device(
    {
      commands: RGBCCT,
      capabilities: ["on_off", "brightness", "color", "color_temp", "effect", "white"],
      constraints: { colorTemp: { min: 2200, max: 6500, unit: "K" }, effects: ["off", "Rainbow", "Candle"], lightKind: "rgbcct", colorModes: ["color_temp", "hs", "white"] },
      ...over,
    },
    reported,
  );

beforeEach(() => {
  useExperience.setState({ target: "none", deviceId: null, sim: { on: false, brightness: 70 }, exec: null, history: [], busy: false });
  useHub.setState({ devices: {}, order: [], status: "idle", safety: { active: false } });
  useAppStore.getState().setPaused(false);
  useI18n.setState({ locale: "en" });
});

describe("features come from real capabilities, never assumed", () => {
  it("reads the declared light kind, CT range and effects", () => {
    const f = lightFeatures(rgbcct());
    expect(f).toEqual({ kind: "rgbcct", onOff: true, brightness: true, color: true, colorTemp: { min: 2200, max: 6500 }, white: true, effects: ["off", "Rainbow", "Candle"] });
  });
  it("derives a kind from commands when the hub does not declare one", () => {
    expect(lightFeatures(device({ commands: ["turn_on", "turn_off"] })).kind).toBe("onoff");
    expect(lightFeatures(device()).kind).toBe("dimmable");
    expect(lightFeatures(device({ commands: ["turn_on", "set_color_temp"] })).kind).toBe("ct");
    expect(lightFeatures(device({ commands: ["turn_on", "set_color"] })).kind).toBe("rgb");
  });
  it("a relay is never given colour or brightness; effects need set_effect", () => {
    const relay = lightFeatures(device({ commands: ["turn_on", "turn_off", "toggle"], constraints: { effects: ["x"] } }));
    expect(relay).toMatchObject({ brightness: false, color: false, colorTemp: null, white: false, effects: [] });
  });
  it("uses a conservative CT range only when the device did not report one", () => {
    expect(lightFeatures(device({ commands: ["set_color_temp"] })).colorTemp).toEqual(DEFAULT_CT);
  });
});

describe("colour maths", () => {
  it("kelvin to rgb: warm is orange-ish, daylight near white", () => {
    const [r, g, b] = kelvinToRgb(2700);
    expect(r).toBe(255);
    expect(g).toBeLessThan(r);
    expect(b).toBeLessThan(g);
    const day = kelvinToRgb(6500);
    expect(Math.min(...day)).toBeGreaterThan(235);
  });
  it("hsv/rgb/hex round trips", () => {
    expect(hsvToRgb(0, 1)).toEqual([255, 0, 0]);
    expect(hsvToRgb(120, 1)).toEqual([0, 255, 0]);
    expect(hsvToRgb(240, 1)).toEqual([0, 0, 255]);
    const hsv = rgbToHsv([0, 220, 255]);
    expect(Math.round(hsv.h)).toBe(188);
    expect(rgbToHex([0, 220, 255])).toBe("#00dcff");
    expect(hexToRgb("#00dcff")).toEqual([0, 220, 255]);
    expect(hexToRgb("nope")).toBeNull();
  });
  it("names colours", () => {
    expect(colorName([0, 220, 255])).toBe("cyan");
    expect(colorName([255, 0, 0])).toBe("red");
    expect(colorName([0, 60, 255])).toBe("blue");
    expect(colorName([250, 245, 240])).toBe("white");
  });
});

describe("reported look (what the twin draws)", () => {
  it("colour mode uses the reported rgb", () => {
    const look = reportedLook({ on: true, brightness: 78, colorMode: "hs", rgb: [0, 220, 255], colorTempK: 3000 });
    expect(look).toMatchObject({ mode: "color", rgb: [0, 220, 255], kelvin: null, display: [0, 220, 255] });
  });
  it("colour temperature mode draws the kelvin colour, white mode a neutral white", () => {
    expect(reportedLook({ on: true, colorMode: "color_temp", colorTempK: 2700 }).display).toEqual(kelvinToRgb(2700));
    expect(reportedLook({ on: true, colorMode: "white" }).mode).toBe("white");
  });
  it("nothing reported means the default warm look, not a guessed colour", () => {
    const look = reportedLook({});
    expect(look.on).toBeNull();
    expect(look.mode).toBe("default");
    expect(reportedLook({ on: true, effect: "off" }).effect).toBeNull();
  });
});

describe("presets and custom colours", () => {
  const ctOnly = lightFeatures(device({ commands: ["turn_on", "set_color_temp"], constraints: { colorTemp: { min: 3000, max: 5000 } } }));
  const rgbOnly = lightFeatures(device({ commands: ["turn_on", "set_color"] }));
  const warm = COLOR_PRESETS.find((p) => p.id === "warm")!;
  const cyan = COLOR_PRESETS.find((p) => p.id === "cyan")!;
  it("whites use colour temperature, clamped to the light's range; never faked on RGB-only lights", () => {
    expect(presetAction(warm, ctOnly)).toEqual({ command: "set_color_temp", params: { kelvin: 3000 } });
    expect(presetAction(warm, rgbOnly)).toBeNull();
  });
  it("colour presets need set_color", () => {
    expect(presetAction(cyan, rgbOnly)).toEqual({ command: "set_color", params: { rgb: [0, 220, 255] } });
    expect(presetAction(cyan, ctOnly)).toBeNull();
  });
  it("custom colours are de-duplicated, most recent first, bounded", () => {
    let list: string[] = [];
    for (let i = 0; i < 12; i++) list = addCustomColor(list, rgbToHex([i * 20, 0, 0]));
    expect(list).toHaveLength(MAX_CUSTOM_COLORS);
    list = addCustomColor(list, list[3]!.toUpperCase());
    expect(list[0]).toBe(list[0]!.toLowerCase());
    expect(new Set(list).size).toBe(list.length);
    expect(addCustomColor(list, "bad")).toEqual(list);
  });
});

describe("groups expose only safe common operations", () => {
  it("a mixed group (RGB+CCT light, relay light, switch) gets on/off only", () => {
    const relay = device({ id: "r", commands: ["turn_on", "turn_off", "toggle"] });
    const sw = device({ id: "s", type: "switch", commands: ["turn_on", "turn_off", "toggle"] });
    expect(commonOps([rgbcct(), relay, sw]).commands).toEqual(["turn_on", "turn_off"]);
  });
  it("colour temperature ranges and effect lists are intersected", () => {
    const a = rgbcct();
    const b = rgbcct(undefined, { id: "b", constraints: { colorTemp: { min: 2700, max: 5000 }, effects: ["Candle", "Strobe"] } });
    const ops = commonOps([a, b]);
    expect(ops.commands).toEqual(expect.arrayContaining(["set_color", "set_color_temp", "set_effect", "set_white", "set_brightness"]));
    expect(ops.colorTemp).toEqual({ min: 2700, max: 5000 });
    expect(ops.effects).toEqual(["Candle"]);
  });
  it("disjoint ranges or no shared effect remove the operation", () => {
    const a = rgbcct(undefined, { constraints: { colorTemp: { min: 2000, max: 2500 }, effects: ["A"] } });
    const b = rgbcct(undefined, { id: "b", constraints: { colorTemp: { min: 3000, max: 6000 }, effects: ["B"] } });
    const ops = commonOps([a, b]);
    expect(ops.commands).not.toContain("set_color_temp");
    expect(ops.commands).not.toContain("set_effect");
  });
  it("sensitive commands (garage doors) are never grouped", () => {
    const blind = device({ id: "blind", type: "cover", commands: ["open", "close", "stop", "set_position"] });
    const garage = device({ id: "garage", type: "cover", commands: ["open", "close", "stop"], sensitiveCommands: ["open", "close"] });
    expect(commonOps([blind, garage]).commands).toEqual(["stop"]);
    expect(commonOps([]).commands).toEqual([]);
  });
});

describe("descriptions", () => {
  const t = (k: Parameters<typeof translate>[1], v?: Record<string, string | number>) => translate("en", k, v);
  const pct = (v: number) => `${v}%`;
  it("requested/confirmed text like the reference UI", () => {
    expect(describeLight({ on: true, brightness: 78, rgb: [0, 220, 255] }, t, pct)).toBe("Cyan • Bright • 78%");
    expect(describeLight({ on: true, brightness: 20, kelvin: 2700 }, t, pct)).toBe("Warm white 2700 K • Dim • 20%");
    expect(describeLight({ on: false, brightness: 0 }, t, pct)).toBe("Off");
  });
  it("device cards follow the reported colour mode", () => {
    expect(describeReported("light", { on: true, brightness: 40, colorMode: "hs", rgb: [255, 0, 0], colorTempK: 3000 })).toEqual(["On", "40%", "Red"]);
    expect(describeReported("light", { on: true, brightness: 40, colorMode: "color_temp", colorTempK: 3000 })).toEqual(["On", "40%", "3000 K"]);
    expect(describeRequested({ rgb: [0, 220, 255] })).toBe("Cyan");
    expect(describeRequested({ colorMode: "white" })).toBe("White");
  });
});

describe("experience colour pipeline (mocked hub)", () => {
  const ok = (outcome: CommandResultView["outcome"]): CommandResultView => ({ ok: true, outcome, text: "detail", at: Date.now() });

  it("maps panel commands to experience commands", () => {
    expect(experienceCommandFor("set_color", { rgb: [1, 2, 3] })).toEqual({ kind: "set_color", rgb: [1, 2, 3] });
    expect(experienceCommandFor("set_color_temp", { kelvin: 3000 })).toEqual({ kind: "set_color_temp", kelvin: 3000 });
    expect(experienceCommandFor("set_effect", { effect: "Candle" })).toEqual({ kind: "set_effect", effect: "Candle" });
    expect(experienceCommandFor("set_white")).toEqual({ kind: "set_white" });
    expect(experienceCommandFor("set_color", { rgb: "red" })).toBeNull();
    expect(experienceCommandFor("unlock")).toBeNull();
  });

  it("the browser simulation (a dimmable white light) refuses colour without sending anything", async () => {
    const command = vi.fn();
    useHub.setState({ command });
    useExperience.getState().selectSim();
    const r = await useExperience.getState().execute({ kind: "set_color", rgb: [255, 0, 0] }, "manual");
    expect(r.state).toBe("failed");
    expect(r.error).toBe("unsupported");
    expect(command).not.toHaveBeenCalled();
  });

  it("an unsupported effect or a colour on a CT-only light is refused before the hub", async () => {
    const command = vi.fn().mockResolvedValue(ok("confirmed"));
    const d = device({ commands: ["turn_on", "turn_off", "set_color_temp"], constraints: { colorTemp: { min: 2700, max: 6500 } } });
    useHub.setState({ devices: { [d.id]: d }, order: [d.id], status: "ready", command });
    useExperience.getState().selectDevice(d.id);
    expect((await useExperience.getState().execute({ kind: "set_color", rgb: [0, 0, 255] }, "manual")).error).toBe("unsupported");
    expect((await useExperience.getState().execute({ kind: "set_effect", effect: "Disco" }, "manual")).error).toBe("unsupported");
    expect(command).not.toHaveBeenCalled();
  });

  it("sends a colour once, shows it as requested, and only the reported state colours the twin", async () => {
    const before = rgbcct({ on: true, brightness: 78, colorMode: "color_temp", colorTempK: 3000 });
    const command = vi.fn().mockImplementation(async () => {
      // the hub answers "accepted": nothing reported yet
      return ok("accepted");
    });
    useHub.setState({ devices: { [before.id]: before }, order: [before.id], status: "ready", command });
    useExperience.getState().selectDevice(before.id);
    const cyan: Rgb = [0, 220, 255];
    const r = await useExperience.getState().execute({ kind: "set_color", rgb: cyan }, "manual");
    expect(command).toHaveBeenCalledTimes(1);
    expect(command).toHaveBeenCalledWith("dev1", "set_color", { rgb: [0, 220, 255] }, "manual");
    expect(r.state).toBe("accepted");
    expect(r.requested).toMatchObject({ on: true, rgb: cyan });
    // the twin still shows the REPORTED colour temperature, not the requested cyan
    const target = snapshotOfDevice(useHub.getState().devices.dev1!, false);
    const view = experienceLampView(target, r, "en");
    expect(view.color).toBe(rgbToHex(kelvinToRgb(3000)));
  });

  it("the twin draws no colour for pending, offline or off lights", () => {
    const pending = rgbcct({ on: true, colorMode: "hs", rgb: [0, 0, 255] });
    pending.state.pending = true;
    expect(experienceLampView(snapshotOfDevice(pending, false), null, "en").color ?? null).toBeNull();
    const offline = rgbcct({ on: true, colorMode: "hs", rgb: [0, 0, 255] }, { connection: { status: "offline", lastSeen: null, lastError: null } });
    expect(experienceLampView(snapshotOfDevice(offline, false), null, "en").color ?? null).toBeNull();
    const off = rgbcct({ on: false, colorMode: "hs", rgb: [0, 0, 255] });
    expect(experienceLampView(snapshotOfDevice(off, false), null, "en").color ?? null).toBeNull();
    const on = rgbcct({ on: true, brightness: 50, colorMode: "hs", rgb: [0, 0, 255] });
    expect(experienceLampView(snapshotOfDevice(on, false), null, "en").color).toBe("#0000ff");
  });
});
