/**
 * Lighting model (pure): what a light can do — from the hub's real capabilities/constraints, never
 * assumed — and how it looks — from REPORTED state only (requested values are shown separately).
 *
 * Also: colour maths (kelvin/HSV/hex), localisable colour names, presets filtered per light, and
 * the safe common operations of a group of devices (mixed groups expose only what all support).
 */
import type { HubCommand, HubDevice } from "./contract";

export type LightKind = "onoff" | "dimmable" | "ct" | "rgb" | "rgbw" | "rgbcct";
export type Rgb = readonly [number, number, number];
export interface KelvinRange {
  min: number;
  max: number;
}

export interface LightFeatures {
  kind: LightKind;
  onOff: boolean;
  brightness: boolean;
  color: boolean;
  /** null when the light has no colour temperature */
  colorTemp: KelvinRange | null;
  /** dedicated white mode (RGBW/RGB+CCT) */
  white: boolean;
  effects: string[];
}

type LightLike = Pick<HubDevice, "commands" | "constraints">;

const KINDS: readonly LightKind[] = ["onoff", "dimmable", "ct", "rgb", "rgbw", "rgbcct"];
/** Used only when a light offers colour temperature but does not report its range. */
export const DEFAULT_CT: KelvinRange = { min: 2700, max: 6500 };
const WARM_DEFAULT: Rgb = [255, 201, 138];
const NEUTRAL_WHITE: Rgb = [255, 244, 229];

const clamp255 = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

function kelvinRange(v: unknown): KelvinRange | null {
  if (!v || typeof v !== "object") return null;
  const { min, max } = v as Record<string, unknown>;
  return isNum(min) && isNum(max) && min < max ? { min: Math.round(min), max: Math.round(max) } : null;
}

export function isRgb(v: unknown): v is Rgb {
  return Array.isArray(v) && v.length === 3 && v.every((x) => isNum(x) && x >= 0 && x <= 255);
}

export function lightFeatures(d: LightLike): LightFeatures {
  const has = (c: HubCommand) => d.commands.includes(c);
  const k = d.constraints ?? {};
  const color = has("set_color");
  const colorTemp = has("set_color_temp") ? (kelvinRange(k.colorTemp) ?? DEFAULT_CT) : null;
  const brightness = has("set_brightness");
  const effects = has("set_effect") && Array.isArray(k.effects) ? k.effects.filter((e): e is string => typeof e === "string") : [];
  const declared = typeof k.lightKind === "string" && (KINDS as readonly string[]).includes(k.lightKind) ? (k.lightKind as LightKind) : null;
  const derived: LightKind = color && colorTemp ? "rgbcct" : color ? "rgb" : colorTemp ? "ct" : brightness ? "dimmable" : "onoff";
  return {
    kind: declared ?? derived,
    onOff: has("turn_on") || has("turn_off"),
    brightness,
    color,
    colorTemp,
    white: has("set_white"),
    effects,
  };
}

/** True when the light has anything beyond on/off and brightness (wheel, CT, white, effects). */
export function hasColourControls(f: LightFeatures): boolean {
  return f.color || f.colorTemp !== null || f.white || f.effects.length > 0;
}

// ------------------------------------------------------------------------------------ colour maths

/** Correlated colour temperature -> display RGB (Tanner Helland's approximation, 1000-40000 K). */
export function kelvinToRgb(kelvin: number): Rgb {
  const t = Math.max(1000, Math.min(40000, kelvin)) / 100;
  let r: number, g: number, b: number;
  if (t <= 66) {
    r = 255;
    g = 99.4708025861 * Math.log(t) - 161.1195681661;
    b = t <= 19 ? 0 : 138.5177312231 * Math.log(t - 10) - 305.0447927307;
  } else {
    r = 329.698727446 * Math.pow(t - 60, -0.1332047592);
    g = 288.1221695283 * Math.pow(t - 60, -0.0755148492);
    b = 255;
  }
  return [clamp255(r), clamp255(g), clamp255(b)];
}

/** h 0-360, s and v 0-1. */
export function hsvToRgb(h: number, s: number, v = 1): Rgb {
  const hh = (((h % 360) + 360) % 360) / 60;
  const c = v * s;
  const x = c * (1 - Math.abs((hh % 2) - 1));
  const m = v - c;
  const [r, g, b] = hh < 1 ? [c, x, 0] : hh < 2 ? [x, c, 0] : hh < 3 ? [0, c, x] : hh < 4 ? [0, x, c] : hh < 5 ? [x, 0, c] : [c, 0, x];
  return [clamp255((r + m) * 255), clamp255((g + m) * 255), clamp255((b + m) * 255)];
}

export function rgbToHsv([r, g, b]: Rgb): { h: number; s: number; v: number } {
  const [rr, gg, bb] = [r / 255, g / 255, b / 255];
  const max = Math.max(rr, gg, bb);
  const min = Math.min(rr, gg, bb);
  const d = max - min;
  let h = 0;
  if (d > 0) {
    if (max === rr) h = 60 * (((gg - bb) / d) % 6);
    else if (max === gg) h = 60 * ((bb - rr) / d + 2);
    else h = 60 * ((rr - gg) / d + 4);
  }
  return { h: (h + 360) % 360, s: max === 0 ? 0 : d / max, v: max };
}

export function rgbToHex([r, g, b]: Rgb): string {
  return `#${[r, g, b].map((x) => clamp255(x).toString(16).padStart(2, "0")).join("")}`;
}

export function hexToRgb(hex: string): Rgb | null {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m || !m[1]) return null;
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** Hue name key (lighting.color.*) of a colour; low saturation is "white". */
export type ColorName = "red" | "orange" | "amber" | "yellow" | "lime" | "green" | "teal" | "cyan" | "azure" | "blue" | "violet" | "purple" | "magenta" | "pink" | "white";
const HUE_NAMES: readonly [number, ColorName][] = [
  [12, "red"],
  [32, "orange"],
  [45, "amber"],
  [65, "yellow"],
  [90, "lime"],
  [150, "green"],
  [170, "teal"],
  [195, "cyan"],
  [215, "azure"],
  [250, "blue"],
  [270, "violet"],
  [290, "purple"],
  [320, "magenta"],
  [345, "pink"],
  [360, "red"],
];
export function colorName(rgb: Rgb): ColorName {
  const { h, s } = rgbToHsv(rgb);
  if (s < 0.18) return "white";
  return HUE_NAMES.find(([limit]) => h < limit)?.[1] ?? "red";
}

export type WhiteName = "warm" | "neutral" | "cool";
export function whiteName(kelvin: number): WhiteName {
  return kelvin < 3300 ? "warm" : kelvin <= 5000 ? "neutral" : "cool";
}

export type LevelName = "dim" | "medium" | "bright";
export function levelName(brightness: number): LevelName {
  return brightness < 34 ? "dim" : brightness < 67 ? "medium" : "bright";
}

// --------------------------------------------------------------------------------- reported look

export type LookMode = "color" | "ct" | "white" | "default";

export interface LightLook {
  /** null = not reported */
  on: boolean | null;
  brightness: number | null;
  mode: LookMode;
  /** the reported colour (colour mode), else null */
  rgb: Rgb | null;
  kelvin: number | null;
  effect: string | null;
  /** what to draw (3D lamp, glow): derived from the reported mode; warm white by default */
  display: Rgb;
}

const COLOUR_MODES = new Set(["hs", "xy", "rgb", "rgbw", "rgbww"]);

/** How the light looks according to its REPORTED state (never the requested one). */
export function reportedLook(reported: Record<string, unknown>): LightLook {
  const on = typeof reported.on === "boolean" ? reported.on : null;
  const brightness = isNum(reported.brightness) ? Math.max(0, Math.min(100, Math.round(reported.brightness))) : null;
  const rgb = isRgb(reported.rgb) ? ([...reported.rgb] as unknown as Rgb) : null;
  const kelvin = isNum(reported.colorTempK) && reported.colorTempK > 0 ? Math.round(reported.colorTempK) : null;
  const cm = typeof reported.colorMode === "string" ? reported.colorMode : null;
  const effect = typeof reported.effect === "string" && reported.effect !== "none" && reported.effect !== "off" ? reported.effect : null;
  let mode: LookMode;
  if (cm === "white") mode = "white";
  else if (cm === "color_temp") mode = kelvin !== null ? "ct" : "default";
  else if (cm && COLOUR_MODES.has(cm)) mode = rgb ? "color" : "default";
  else if (cm === "onoff" || cm === "brightness") mode = "default";
  else mode = rgb ? "color" : kelvin !== null ? "ct" : "default";
  const display: Rgb = mode === "color" && rgb ? rgb : mode === "ct" && kelvin !== null ? kelvinToRgb(kelvin) : mode === "white" ? NEUTRAL_WHITE : WARM_DEFAULT;
  return { on, brightness, mode, rgb: mode === "color" ? rgb : null, kelvin: mode === "ct" ? kelvin : null, effect, display };
}

// ----------------------------------------------------------------------------------------- presets

export type PresetId = "warm" | "neutral" | "daylight" | "red" | "amber" | "green" | "cyan" | "blue" | "purple" | "pink";
export interface ColorPreset {
  id: PresetId;
  rgb?: Rgb;
  kelvin?: number;
}
export const COLOR_PRESETS: readonly ColorPreset[] = [
  { id: "warm", kelvin: 2700 },
  { id: "neutral", kelvin: 4000 },
  { id: "daylight", kelvin: 6000 },
  { id: "red", rgb: [255, 0, 0] },
  { id: "amber", rgb: [255, 150, 0] },
  { id: "green", rgb: [0, 255, 60] },
  { id: "cyan", rgb: [0, 220, 255] },
  { id: "blue", rgb: [0, 60, 255] },
  { id: "purple", rgb: [150, 0, 255] },
  { id: "pink", rgb: [255, 0, 140] },
];

export interface LightAction {
  command: HubCommand;
  params: Record<string, unknown>;
}

/** The command for a preset on this light, or null when the light cannot show it. */
export function presetAction(p: ColorPreset, f: Pick<LightFeatures, "color" | "colorTemp">): LightAction | null {
  if (p.kelvin !== undefined) {
    if (f.colorTemp) return { command: "set_color_temp", params: { kelvin: Math.max(f.colorTemp.min, Math.min(f.colorTemp.max, p.kelvin)) } };
    return null; // whites are never faked on RGB-only lights
  }
  return p.rgb && f.color ? { command: "set_color", params: { rgb: [...p.rgb] } } : null;
}

export function presetSwatch(p: ColorPreset): Rgb {
  return p.rgb ?? kelvinToRgb(p.kelvin ?? 2700);
}

export const MAX_CUSTOM_COLORS = 8;
/** Adds a custom colour (hex), most recent first, de-duplicated, bounded. */
export function addCustomColor(list: readonly string[], hex: string): string[] {
  const norm = hex.toLowerCase();
  if (!hexToRgb(norm)) return [...list];
  return [norm, ...list.filter((h) => h !== norm)].slice(0, MAX_CUSTOM_COLORS);
}

// ------------------------------------------------------------------------------------------ groups

/** Operations a group may fan out. Anything sensitive (locks, garage doors, alarms…) is never grouped. */
export const GROUP_SAFE: readonly HubCommand[] = ["turn_on", "turn_off", "set_brightness", "set_color", "set_color_temp", "set_white", "set_effect", "open", "close", "stop", "set_position"];

export interface GroupOps {
  commands: HubCommand[];
  colorTemp: KelvinRange | null;
  effects: string[];
}

type GroupMember = Pick<HubDevice, "commands" | "constraints" | "sensitiveCommands">;

/** Commands every member supports (minus sensitive ones); CT range and effects are intersected. */
export function commonOps(devices: readonly GroupMember[]): GroupOps {
  if (devices.length === 0) return { commands: [], colorTemp: null, effects: [] };
  let commands = GROUP_SAFE.filter((c) => devices.every((d) => d.commands.includes(c) && !d.sensitiveCommands.includes(c)));
  let colorTemp: KelvinRange | null = null;
  if (commands.includes("set_color_temp")) {
    const ranges = devices.map((d) => lightFeatures(d).colorTemp ?? DEFAULT_CT);
    const min = Math.max(...ranges.map((r) => r.min));
    const max = Math.min(...ranges.map((r) => r.max));
    if (min < max) colorTemp = { min, max };
    else commands = commands.filter((c) => c !== "set_color_temp");
  }
  let effects: string[] = [];
  if (commands.includes("set_effect")) {
    const lists = devices.map((d) => lightFeatures(d).effects);
    effects = (lists[0] ?? []).filter((e) => lists.every((l) => l.includes(e)));
    if (effects.length === 0) commands = commands.filter((c) => c !== "set_effect");
  }
  return { commands, colorTemp, effects };
}
