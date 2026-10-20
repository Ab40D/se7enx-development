/**
 * Pure helpers for the device explorer: filtering, sorting, facets and favorites over the
 * Home Assistant catalog. No React, no network (unit-tested).
 */
import type { HaCatalogEntity } from "./contract";

export type Availability = "available" | "unavailable" | "disabled" | "not_loaded";
export type Scope = "all" | "added" | "notAdded" | "favorites";

export interface ExplorerFilters {
  q: string;
  domain: string | null;
  area: string | null; // area id, "" = entities without a room
  floor: string | null; // floor id, "" = entities without a floor
  integration: string | null;
  availability: Availability | "all";
  scope: Scope;
  /** HA marks some entities as configuration/diagnostic or hidden; they are shown on request only. */
  showAuxiliary: boolean;
}

export const DEFAULT_FILTERS: ExplorerFilters = {
  q: "",
  domain: null,
  area: null,
  floor: null,
  integration: null,
  availability: "all",
  scope: "all",
  showAuxiliary: false,
};

export const favoriteKey = {
  entity: (entityId: string) => `ha:${entityId}`,
  device: (deviceId: string) => `dev:${deviceId}`,
};

/** Domains people control most come first; everything else follows alphabetically (never hidden). */
export const DOMAIN_ORDER = [
  "light",
  "switch",
  "cover",
  "climate",
  "fan",
  "lock",
  "media_player",
  "scene",
  "script",
  "automation",
  "button",
  "select",
  "number",
  "vacuum",
  "lawn_mower",
  "valve",
  "alarm_control_panel",
  "water_heater",
  "humidifier",
  "siren",
  "input_boolean",
  "input_select",
  "input_number",
  "input_button",
  "sensor",
  "binary_sensor",
  "camera",
  "update",
] as const;

function domainRank(domain: string): number {
  const i = (DOMAIN_ORDER as readonly string[]).indexOf(domain);
  return i === -1 ? DOMAIN_ORDER.length : i;
}

export function isAuxiliary(e: HaCatalogEntity): boolean {
  return !!e.entityCategory || e.hiddenInHa;
}

function normalize(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "");
}

export function matchesFilters(e: HaCatalogEntity, f: ExplorerFilters, favorites: ReadonlySet<string>): boolean {
  if (f.domain && e.domain !== f.domain) return false;
  if (f.area !== null && (e.area?.id ?? "") !== f.area) return false;
  if (f.floor !== null && (e.floor?.id ?? "") !== f.floor) return false;
  if (f.integration && (e.integration ?? "") !== f.integration) return false;
  if (f.availability !== "all" && e.availability !== f.availability) return false;
  if (f.scope === "added" && e.adopted.length === 0) return false;
  if (f.scope === "notAdded" && e.adopted.length > 0) return false;
  if (f.scope === "favorites" && !favorites.has(favoriteKey.entity(e.entityId))) return false;
  // configuration/diagnostic/hidden entities only when asked for, or when explicitly searched for
  const q = normalize(f.q.trim());
  if (!f.showAuxiliary && isAuxiliary(e) && !q && f.scope !== "favorites") return false;
  if (!q) return true;
  return [e.entityId, e.name, e.area?.name ?? "", e.device?.name ?? "", e.domain].some((s) => normalize(s).includes(q));
}

export function sortEntities(list: HaCatalogEntity[], favorites: ReadonlySet<string>): HaCatalogEntity[] {
  return [...list].sort((a, b) => {
    const fa = favorites.has(favoriteKey.entity(a.entityId)) ? 0 : 1;
    const fb = favorites.has(favoriteKey.entity(b.entityId)) ? 0 : 1;
    if (fa !== fb) return fa - fb;
    const da = domainRank(a.domain) - domainRank(b.domain);
    if (da !== 0) return da;
    if (a.domain !== b.domain) return a.domain.localeCompare(b.domain);
    return a.name.localeCompare(b.name) || a.entityId.localeCompare(b.entityId);
  });
}

export function filterAndSort(entities: Iterable<HaCatalogEntity>, f: ExplorerFilters, favorites: ReadonlySet<string>): HaCatalogEntity[] {
  const list: HaCatalogEntity[] = [];
  for (const e of entities) if (matchesFilters(e, f, favorites)) list.push(e);
  return sortEntities(list, favorites);
}

export interface Facet {
  value: string;
  label: string;
  count: number;
}

/** Counts per domain / room / floor / integration, so every filter shows how much it contains. */
export function facets(entities: Iterable<HaCatalogEntity>): { domains: Facet[]; areas: Facet[]; floors: Facet[]; integrations: Facet[] } {
  const maps = { domains: new Map<string, Facet>(), areas: new Map<string, Facet>(), floors: new Map<string, Facet>(), integrations: new Map<string, Facet>() };
  const bump = (m: Map<string, Facet>, value: string, label: string) => {
    const f = m.get(value);
    if (f) f.count += 1;
    else m.set(value, { value, label, count: 1 });
  };
  for (const e of entities) {
    bump(maps.domains, e.domain, e.domain);
    bump(maps.areas, e.area?.id ?? "", e.area?.name ?? "");
    bump(maps.floors, e.floor?.id ?? "", e.floor?.name ?? "");
    if (e.integration) bump(maps.integrations, e.integration, e.integration);
  }
  const byLabel = (a: Facet, b: Facet) => (a.value === "" ? 1 : b.value === "" ? -1 : a.label.localeCompare(b.label));
  return {
    domains: [...maps.domains.values()].sort((a, b) => domainRank(a.value) - domainRank(b.value) || a.value.localeCompare(b.value)),
    areas: [...maps.areas.values()].sort(byLabel),
    floors: [...maps.floors.values()].sort(byLabel),
    integrations: [...maps.integrations.values()].sort(byLabel),
  };
}

export function toggleFavorite(favorites: readonly string[], key: string): string[] {
  return favorites.includes(key) ? favorites.filter((k) => k !== key) : [...favorites, key].slice(-500);
}
