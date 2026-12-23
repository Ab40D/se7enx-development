/**
 * Home dashboard model (pure): categories, rooms, honest summaries, card status/metric/glow and
 * filters over the hub's device list. Data-driven: a newly configured device appears without any
 * frontend change. Unknown/offline state is never shown as on/open.
 */
import { asset } from "@/lib/demo/config";
import type { HubDevice } from "@/lib/hub/contract";
import { reportedLook, rgbToHex } from "@/lib/hub/light-model";

export type Category = "lights" | "power" | "covers" | "climate" | "sensors" | "security" | "media" | "scenes" | "other";
export const CATEGORY_ORDER: readonly Category[] = ["lights", "power", "covers", "climate", "sensors", "security", "media", "scenes", "other"];

const CATEGORY_OF_TYPE: Record<string, Category> = {
  light: "lights",
  switch: "power",
  outlet: "power",
  cover: "covers",
  valve: "covers",
  climate: "climate",
  fan: "climate",
  humidifier: "climate",
  water_heater: "climate",
  sensor: "sensors",
  lock: "security",
  alarm: "security",
  siren: "security",
  camera: "security",
  media_player: "media",
  scene: "scenes",
  script: "scenes",
  automation: "scenes",
  button: "scenes",
};

export function categoryOf(d: Pick<HubDevice, "type">): Category {
  return CATEGORY_OF_TYPE[d.type] ?? "other";
}

export interface RoomRef {
  id: string;
  name: string;
}

/** Room from SE7ENX metadata, else the Home Assistant area; null = no room (rooms are optional). */
export function roomOf(d: Pick<HubDevice, "metadata" | "meta">): RoomRef | null {
  if (d.metadata.room) return { id: d.metadata.roomId ?? `name:${d.metadata.room}`, name: d.metadata.room };
  const area = d.meta.area as { id?: unknown; name?: unknown } | null | undefined;
  if (area && typeof area.name === "string" && area.name) return { id: typeof area.id === "string" ? `ha:${area.id}` : `name:${area.name}`, name: area.name };
  return null;
}

/** The reported state can be trusted right now (simulated, or online with nothing pending). */
export function isReliable(d: Pick<HubDevice, "simulated" | "connection">): boolean {
  return d.simulated || d.connection.status === "online";
}

const OFFLINE = new Set(["offline", "unavailable", "unauthorized", "error"]);
export function isOffline(d: Pick<HubDevice, "simulated" | "connection">): boolean {
  return !d.simulated && OFFLINE.has(d.connection.status);
}

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

export function isOpenCover(d: HubDevice): boolean | null {
  const r = d.state.reported;
  const pos = num(r.position);
  if (pos !== null) return pos > 0;
  const cs = typeof r.coverState === "string" ? r.coverState : typeof r.valveState === "string" ? r.valveState : null;
  if (cs === "open" || cs === "opening" || cs === "closing") return true;
  if (cs === "closed") return false;
  return null;
}

const ALERT_CLASSES = new Set(["smoke", "gas", "moisture", "carbon_monoxide", "problem", "safety", "tamper", "heat"]);

/** Something needs attention: a failing connection, a triggered alarm, or an alert-class sensor that is on. */
export function hasAlert(d: HubDevice): boolean {
  if (!d.simulated && (d.connection.status === "error" || d.connection.status === "unauthorized")) return true;
  if (!isReliable(d)) return false;
  const r = d.state.reported;
  if (r.alarmState === "triggered") return true;
  const cls = typeof d.meta.deviceClass === "string" ? d.meta.deviceClass : null;
  return d.type === "sensor" && r.on === true && !!cls && ALERT_CLASSES.has(cls);
}

export interface HomeSummary {
  lightsOn: number;
  coversOpen: number;
  offline: number;
  alerts: number;
}

export function summarize(devices: readonly HubDevice[]): HomeSummary {
  let lightsOn = 0;
  let coversOpen = 0;
  let offline = 0;
  let alerts = 0;
  for (const d of devices) {
    if (isOffline(d)) offline++;
    if (hasAlert(d)) alerts++;
    if (!isReliable(d)) continue;
    if (d.type === "light" && d.state.reported.on === true) lightsOn++;
    if (d.type === "cover" && isOpenCover(d) === true) coversOpen++;
  }
  return { lightsOn, coversOpen, offline, alerts };
}

export type CardStatus = "on" | "off" | "open" | "closed" | "online" | "unknown" | "offline";

export function cardStatus(d: HubDevice): CardStatus {
  if (isOffline(d)) return "offline";
  if (!isReliable(d)) return "unknown";
  const r = d.state.reported;
  if (d.type === "cover" || d.type === "valve") {
    const open = isOpenCover(d);
    return open === null ? "unknown" : open ? "open" : "closed";
  }
  if (typeof r.on === "boolean") return r.on ? "on" : "off";
  if (d.type === "sensor") return Object.keys(r).length ? "online" : "unknown";
  return Object.keys(r).length ? "online" : "unknown";
}

export type MetricKind = "brightness" | "power" | "position" | "temperature" | "value";
export interface Metric {
  kind: MetricKind;
  value: number;
  unit: string | null;
}

export function keyMetric(d: HubDevice): Metric | null {
  if (!isReliable(d)) return null;
  const r = d.state.reported;
  const b = num(r.brightness);
  if (d.type === "light" && b !== null) return { kind: "brightness", value: r.on === false ? 0 : b, unit: "%" };
  const w = num(r.power);
  if (w !== null) return { kind: "power", value: Math.round(w * 10) / 10, unit: "W" };
  const p = num(r.position);
  if (p !== null) return { kind: "position", value: p, unit: "%" };
  const t = num(r.currentTemperature);
  if (t !== null) return { kind: "temperature", value: t, unit: typeof d.meta.unit === "string" ? d.meta.unit : "°C" };
  const v = num(r.value);
  if (d.type === "sensor" && v !== null) return { kind: "value", value: v, unit: typeof r.unit === "string" ? r.unit : typeof d.meta.unit === "string" ? d.meta.unit : null };
  return null;
}

const CYAN = "#38d9f5";
const GOLD = "#f5b84b";

/** Glow of the card border: the light's REPORTED colour when on, cyan for other active devices, gold for open covers. */
export function glowOf(d: HubDevice): string | null {
  const s = cardStatus(d);
  if (d.type === "light" && s === "on") return rgbToHex(reportedLook(d.state.reported).display);
  if (s === "on") return CYAN;
  if (s === "open") return GOLD;
  return null;
}

export type Scope = "all" | "favorites" | "recent";
export interface HomeFilters {
  scope: Scope;
  room: string | null; // RoomRef.id or "none"
  category: Category | null;
  query: string;
}
export const DEFAULT_HOME_FILTERS: HomeFilters = { scope: "all", room: null, category: null, query: "" };
export const RECENT_LIMIT = 8;

/** Most recently commanded devices (the hub records requestedAt for every command, from any client). */
export function recentIds(devices: readonly HubDevice[], limit = RECENT_LIMIT): string[] {
  return devices
    .filter((d) => d.state.requestedAt)
    .sort((a, b) => Date.parse(b.state.requestedAt ?? "") - Date.parse(a.state.requestedAt ?? ""))
    .slice(0, limit)
    .map((d) => d.id);
}

export function filterDevices(devices: readonly HubDevice[], f: HomeFilters, favorites: ReadonlySet<string>, favKey: (id: string) => string): HubDevice[] {
  const q = f.query.trim().toLowerCase();
  const recent = f.scope === "recent" ? recentIds(devices) : null;
  const out = devices.filter((d) => {
    if (d.hidden) return false;
    if (f.scope === "favorites" && !favorites.has(favKey(d.id))) return false;
    if (recent && !recent.includes(d.id)) return false;
    if (f.category && categoryOf(d) !== f.category) return false;
    if (f.room) {
      const room = roomOf(d);
      if (f.room === "none" ? room !== null : room?.id !== f.room) return false;
    }
    if (q && !`${d.name} ${roomOf(d)?.name ?? ""} ${d.type}`.toLowerCase().includes(q)) return false;
    return true;
  });
  if (recent) out.sort((a, b) => recent.indexOf(a.id) - recent.indexOf(b.id));
  return out;
}

export interface Section {
  key: string;
  label: string | null;
  devices: HubDevice[];
}

/** Group the filtered list by room or category; "all" is one unlabeled section. */
export function sections(devices: readonly HubDevice[], by: "all" | "rooms" | "categories", noRoomLabel: string, categoryLabel: (c: Category) => string): Section[] {
  if (by === "all") return [{ key: "all", label: null, devices: [...devices] }];
  const map = new Map<string, Section>();
  if (by === "rooms") {
    for (const d of devices) {
      const room = roomOf(d);
      const key = room?.id ?? "none";
      if (!map.has(key)) map.set(key, { key, label: room?.name ?? noRoomLabel, devices: [] });
      map.get(key)!.devices.push(d);
    }
    return [...map.values()].sort((a, b) => (a.key === "none" ? 1 : b.key === "none" ? -1 : (a.label ?? "").localeCompare(b.label ?? "")));
  }
  for (const d of devices) {
    const c = categoryOf(d);
    if (!map.has(c)) map.set(c, { key: c, label: categoryLabel(c), devices: [] });
    map.get(c)!.devices.push(d);
  }
  return CATEGORY_ORDER.filter((c) => map.has(c)).map((c) => map.get(c)!);
}

/** Product render for a device card (generic, unbranded illustrations; never a claimed model). */
export function deviceImage(d: Pick<HubDevice, "type" | "constraints" | "meta">): string | null {
  const cls = typeof d.meta.deviceClass === "string" ? d.meta.deviceClass : null;
  switch (d.type) {
    case "light": {
      const kind = typeof d.constraints.lightKind === "string" ? d.constraints.lightKind : null;
      return kind === "onoff" || kind === "dimmable" || kind === "ct" ? asset("/devices/bulb.webp") : asset("/devices/pendant.webp");
    }
    case "outlet":
      return asset("/devices/plug.webp");
    case "switch":
      return cls === "outlet" ? asset("/devices/plug.webp") : asset("/devices/relay.webp");
    case "cover":
      return cls === "garage" || cls === "gate" || cls === "door" ? asset("/devices/garage.webp") : asset("/devices/shutter.webp");
    case "climate":
    case "water_heater":
      return asset("/devices/thermostat.webp");
    case "sensor":
      return asset("/devices/sensor.webp");
    default:
      return null;
  }
}
