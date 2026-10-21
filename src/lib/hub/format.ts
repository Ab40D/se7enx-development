/**
 * Pure helpers for presenting hub devices truthfully (reported vs requested state), localized.
 * Labels for integrations, connection states and outcomes live in the dictionaries (hub.*).
 */
import { formatPercent, type Locale } from "@/lib/i18n/core";
import { translate } from "@/lib/i18n";
import type { DeviceType } from "./contract";
import { colorName, isRgb, reportedLook } from "./light-model";

/** Device id from a display name: lowercase slug, unique among existing ids. */
export function slugifyId(name: string, existing: Iterable<string> = []): string {
  const base =
    name
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 40) || "device";
  const taken = new Set(existing);
  if (!taken.has(base)) return base;
  for (let i = 2; i < 1000; i++) {
    const candidate = `${base.slice(0, 44)}-${i}`;
    if (!taken.has(candidate)) return candidate;
  }
  return `${base.slice(0, 36)}-${Date.now().toString(36)}`;
}

function num(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

const STATE_WORDS = {
  hvacMode: ["off", "heat", "cool", "heat_cool", "auto", "dry", "fan_only"],
  lockState: ["locked", "unlocked", "locking", "unlocking", "jammed", "open", "opening"],
  playback: ["playing", "paused", "idle", "standby", "buffering", "on", "off"],
  activity: ["cleaning", "docked", "returning", "paused", "idle", "error", "mowing"],
  alarmState: ["disarmed", "armed_home", "armed_away", "armed_night", "armed_vacation", "armed_custom_bypass", "arming", "pending", "triggered", "disarming"],
  coverState: ["open", "closed", "opening", "closing"],
  valveState: ["open", "closed", "opening", "closing"],
} as const;

/** Translated word for a known HA state value, or the raw value (integration-defined modes stay as sent). */
function stateWord(locale: Locale, key: keyof typeof STATE_WORDS, value: string): string {
  return (STATE_WORDS[key] as readonly string[]).includes(value) ? translate(locale, `hub.word.${key}.${value}` as Parameters<typeof translate>[1]) : value;
}

function fmtNum(v: number): string {
  return Number.isInteger(v) ? String(v) : v.toFixed(1);
}

/** Human-readable reported state, e.g. ["On", "40%", "61.5 W"]. Empty when the device reported nothing. */
export function describeReported(type: DeviceType, reported: Record<string, unknown>, locale: Locale = "en", unit?: string | null): string[] {
  const out: string[] = [];
  const str = (k: string) => (typeof reported[k] === "string" ? (reported[k] as string) : null);
  if (typeof reported.on === "boolean" && type !== "climate" && type !== "media_player" && type !== "water_heater") out.push(translate(locale, reported.on ? "hub.state.on" : "hub.state.off"));
  const brightness = num(reported.brightness);
  if (brightness !== null && type === "light") out.push(formatPercent(brightness, locale));
  if (type === "light") {
    // colour details follow the REPORTED colour mode (a light in colour mode may still carry a stale kelvin)
    if (reported.on === true) {
      const look = reportedLook(reported);
      if (look.mode === "color" && look.rgb) out.push(translate(locale, `lighting.color.${colorName(look.rgb)}`));
      else if (look.mode === "ct" && look.kelvin) out.push(`${look.kelvin} K`);
      else if (look.mode === "white") out.push(translate(locale, "lighting.mode.white"));
      if (look.effect) out.push(look.effect);
    }
  } else {
    const kelvin = num(reported.colorTempK);
    if (kelvin !== null) out.push(`${kelvin} K`);
  }
  const position = num(reported.position);
  if (position !== null) out.push(translate(locale, "hub.state.open", { value: formatPercent(position, locale) }));
  else if (str("coverState")) out.push(stateWord(locale, "coverState", str("coverState")!));
  else if (str("valveState")) out.push(stateWord(locale, "valveState", str("valveState")!));
  const tilt = num(reported.tilt);
  if (tilt !== null) out.push(translate(locale, "hub.state.tilt", { value: formatPercent(tilt, locale) }));
  if (position !== null && (reported.moving === "opening" || reported.moving === "closing")) out.push(translate(locale, reported.moving === "opening" ? "hub.state.opening" : "hub.state.closing"));
  if (str("hvacMode")) out.push(stateWord(locale, "hvacMode", str("hvacMode")!));
  if (str("mode") && type === "water_heater") out.push(str("mode")!);
  const u = unit ? ` ${unit}` : "";
  const target = num(reported.targetTemperature);
  if (target !== null) out.push(translate(locale, "hub.state.target", { value: `${fmtNum(target)}${u}` }));
  const current = num(reported.currentTemperature);
  if (current !== null) out.push(translate(locale, "hub.state.current", { value: `${fmtNum(current)}${u}` }));
  const humidity = num(reported.targetHumidity);
  if (humidity !== null) out.push(translate(locale, "hub.state.target", { value: formatPercent(humidity, locale) }));
  const pctFan = num(reported.percentage);
  if (pctFan !== null) out.push(formatPercent(pctFan, locale));
  if (reported.oscillating === true) out.push(translate(locale, "hub.state.oscillating"));
  if (str("presetMode")) out.push(str("presetMode")!);
  if (str("mode") && type === "humidifier") out.push(str("mode")!);
  if (str("lockState")) out.push(stateWord(locale, "lockState", str("lockState")!));
  if (str("playback")) out.push(stateWord(locale, "playback", str("playback")!));
  const volume = num(reported.volume);
  if (volume !== null) out.push(translate(locale, "hub.state.volume", { value: formatPercent(volume, locale) }));
  if (reported.muted === true) out.push(translate(locale, "hub.state.muted"));
  if (str("source")) out.push(str("source")!);
  if (str("title")) out.push(str("title")!);
  if (str("option")) out.push(str("option")!);
  if (str("activity")) out.push(stateWord(locale, "activity", str("activity")!));
  const battery = num(reported.battery);
  if (battery !== null) out.push(translate(locale, "hub.state.battery", { value: formatPercent(battery, locale) }));
  if (str("alarmState")) out.push(stateWord(locale, "alarmState", str("alarmState")!));
  const last = str("lastActivated") ?? str("lastPressed") ?? str("lastTriggered");
  if (last) out.push(translate(locale, "hub.state.last", { time: relativeTime(last, Date.now(), locale) }));
  if (reported.running === true) out.push(translate(locale, "hub.state.running"));
  if (typeof reported.updateAvailable === "boolean") out.push(translate(locale, reported.updateAvailable ? "hub.state.updateAvailable" : "hub.state.upToDate"));
  if (str("cameraState")) out.push(str("cameraState")!);
  const power = num(reported.power);
  if (power !== null) out.push(`${power.toFixed(power < 10 ? 1 : 0)} W`);
  const energy = num(reported.energy);
  if (energy !== null) out.push(energy >= 1000 ? `${(energy / 1000).toFixed(2)} kWh` : `${energy.toFixed(1)} Wh`);
  if ("value" in reported && reported.value !== null && reported.value !== undefined) {
    const v = reported.value;
    const vu = typeof reported.unit === "string" ? ` ${reported.unit}` : unit && type === "number" ? ` ${unit}` : "";
    out.push(typeof v === "number" ? `${fmtNum(v)}${vu}` : `${String(v)}${vu}`);
  }
  const temperature = num(reported.temperature);
  if (temperature !== null && type !== "sensor") out.push(translate(locale, "hub.state.deviceTemp", { value: `${temperature.toFixed(0)} °C` }));
  return out;
}

/** Requested (not yet confirmed) state, e.g. "40%" or "Off". */
export function describeRequested(requested: Record<string, unknown> | null, locale: Locale = "en"): string | null {
  if (!requested) return null;
  const parts: string[] = [];
  if (typeof requested.on === "boolean") parts.push(translate(locale, requested.on ? "hub.state.on" : "hub.state.off"));
  const b = num(requested.brightness);
  if (b !== null) parts.push(formatPercent(b, locale));
  const p = num(requested.position);
  if (p !== null) parts.push(translate(locale, "hub.state.open", { value: formatPercent(p, locale) }));
  for (const key of ["targetTemperature", "percentage", "volume", "value", "colorTempK", "tilt", "targetHumidity"] as const) {
    const v = num(requested[key]);
    if (v !== null) parts.push(key === "colorTempK" ? `${v} K` : fmtNum(v));
  }
  for (const key of ["hvacMode", "presetMode", "mode", "option", "source", "lockState", "playback", "alarmState", "coverState", "valveState"] as const) {
    if (typeof requested[key] === "string") parts.push(requested[key] as string);
  }
  if (isRgb(requested.rgb)) parts.push(translate(locale, `lighting.color.${colorName(requested.rgb)}`));
  if (typeof requested.effect === "string") parts.push(requested.effect);
  if (requested.colorMode === "white") parts.push(translate(locale, "lighting.mode.white"));
  if (typeof requested.oscillating === "boolean") parts.push(translate(locale, requested.oscillating ? "hub.state.oscillating" : "hub.state.notOscillating"));
  if (typeof requested.muted === "boolean") parts.push(translate(locale, requested.muted ? "hub.state.muted" : "hub.state.unmuted"));
  return parts.length ? parts.join(", ") : null;
}

export function relativeTime(iso: string | null, now: number = Date.now(), locale: Locale = "en"): string {
  if (!iso) return translate(locale, "time.never");
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return translate(locale, "time.unknownTime");
  const s = Math.max(0, Math.round((now - t) / 1000));
  if (s < 5) return translate(locale, "time.now");
  if (s < 60) return translate(locale, "time.seconds", { n: s });
  if (s < 3600) return translate(locale, "time.minutes", { n: Math.round(s / 60) });
  if (s < 86400) return translate(locale, "time.hours", { n: Math.round(s / 3600) });
  return new Date(t).toLocaleString(locale === "ar" ? "ar-u-nu-latn" : locale === "dz" ? "ar-DZ-u-nu-latn" : locale);
}
