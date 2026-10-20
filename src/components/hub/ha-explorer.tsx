"use client";

/**
 * Device explorer for the Home Assistant catalog: every entity the hub's HA token can see, live,
 * with search, filters (domain, room, floor, integration, availability), favorites and bulk add.
 * Entities are read-only here until they are added as SE7ENX devices AND real control is enabled
 * for them; the hub enforces the same rule (server-side allowlist).
 */
import { Activity, Plus, RefreshCw, Star } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Badge, Callout, Checkbox, Input } from "@/components/ui/primitives";
import { describeError } from "@/lib/adapters/types";
import { useAuth, useCan } from "@/lib/core/auth-store";
import type { HaCatalogEntity, HaDiagnostics, HubCommand, HubDevice } from "@/lib/hub/contract";
import { DEFAULT_FILTERS, facets, favoriteKey, filterAndSort, toggleFavorite, type ExplorerFilters } from "@/lib/hub/entity-model";
import { describeReported } from "@/lib/hub/format";
import { hubClient, useHub } from "@/lib/hub/hub-store";
import { useT, type MessageKey } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { EntityControls } from "./entity-controls";

const PAGE = 60;
const AVAILABILITY_TONE = { available: "ok", unavailable: "warn", disabled: "neutral", not_loaded: "danger" } as const;
const KNOWN_AVAILABILITY = new Set(Object.keys(AVAILABILITY_TONE));

function useFavorites(): [Set<string>, (key: string) => void] {
  const me = useAuth((s) => s.me);
  const update = useAuth((s) => s.updatePreferences);
  const [local, setLocal] = useState<string[]>([]);
  const stored = me?.preferences.favorites;
  const list = useMemo(() => (me ? (stored ?? []) : local), [me, stored, local]);
  const set = useMemo(() => new Set(list), [list]);
  const toggle = (key: string) => {
    const next = toggleFavorite(list, key);
    if (me) void update({ favorites: next });
    else setLocal(next); // paired/legacy session without an account: this browser tab only
  };
  return [set, toggle];
}

function domainLabel(t: (k: MessageKey) => string, domain: string): string {
  const key = `ha.domain.${domain}` as MessageKey;
  const label = t(key);
  return label === key ? domain : label;
}

export function HaExplorer({ compact = false }: { compact?: boolean }) {
  const { t, locale } = useT();
  const catalog = useHub((s) => s.catalog);
  const devices = useHub((s) => s.devices);
  const loadCatalog = useHub((s) => s.loadCatalog);
  const syncCatalog = useHub((s) => s.syncCatalog);
  const adoptEntities = useHub((s) => s.adoptEntities);
  const command = useHub((s) => s.command);
  const busy = useHub((s) => s.busy);
  const canConfigure = useCan("device.configure");
  const canControl = useCan("device.control");
  const [favorites, toggleFav] = useFavorites();
  const [filters, setFilters] = useState<ExplorerFilters>(DEFAULT_FILTERS);
  const [limit, setLimit] = useState(compact ? 30 : PAGE);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [working, setWorking] = useState(false);
  const [note, setNote] = useState<{ tone: "ok" | "danger"; text: string } | null>(null);
  const [diag, setDiag] = useState<HaDiagnostics | null>(null);
  const [diagOpen, setDiagOpen] = useState(false);

  const haState = useHub((s) => s.integrations.find((i) => i.name === "homeassistant")?.state);
  useEffect(() => {
    if (catalog.status === "idle") void loadCatalog();
  }, [catalog.status, loadCatalog]);
  useEffect(() => {
    // HA (re)connected while the loaded catalog is stale: reload it once
    if (haState === "connected" && catalog.status === "ready" && !catalog.connected) void loadCatalog();
  }, [haState, catalog.status, catalog.connected, loadCatalog]);

  const all = useMemo(() => Object.values(catalog.entities), [catalog.entities]);
  const shown = useMemo(() => filterAndSort(all, filters, favorites), [all, filters, favorites]);
  const f = useMemo(() => facets(all), [all]);
  const patch = (p: Partial<ExplorerFilters>) => {
    setFilters((cur) => ({ ...cur, ...p }));
    setLimit(compact ? 30 : PAGE);
  };

  async function act(fn: () => Promise<string | null>) {
    setWorking(true);
    setNote(null);
    try {
      const text = await fn();
      if (text) setNote({ tone: "ok", text });
    } catch (err) {
      setNote({ tone: "danger", text: describeError(err).message });
    } finally {
      setWorking(false);
    }
  }

  const adopt = (ids: string[]) =>
    act(async () => {
      const res = await adoptEntities(ids);
      setSelected(new Set());
      return t("ha.explorer.added", { n: res.added.length, skipped: res.skipped.length });
    });

  if (catalog.status === "forbidden") return <Callout tone="neutral">{t("ha.explorer.forbidden")}</Callout>;
  if (catalog.status === "unavailable") return <Callout tone="warn">{t("ha.explorer.unsupported")}</Callout>;
  if (catalog.status === "error" && !all.length)
    return (
      <Callout tone="danger" title={t("ha.explorer.loadFailed")}>
        <p className="text-xs">{catalog.error}</p>
        <Button className="mt-2" size="sm" variant="secondary" onClick={() => void loadCatalog()}>
          {t("ha.explorer.retry")}
        </Button>
      </Callout>
    );
  if (catalog.status === "loading" && !all.length) return <p className="text-sm text-ink-300">{t("ha.explorer.loading")}</p>;

  const notAddedShown = shown.filter((e) => e.adopted.length === 0 && e.availability !== "disabled");
  const selectClass = "h-9 max-w-full rounded-lg border border-ink-600 bg-ink-850 px-2 text-sm text-ink-100";

  return (
    <div className="space-y-3" data-testid="ha-explorer">
      {!catalog.connected ? <Callout tone="warn">{t("ha.explorer.stale")}</Callout> : null}
      {catalog.truncated ? <Callout tone="warn">{t("ha.explorer.truncated", { total: catalog.total })}</Callout> : null}

      <div className="flex flex-wrap items-end gap-2">
        <div className="min-w-48 flex-1">
          <label htmlFor="ha-search" className="sr-only">
            {t("ha.explorer.search")}
          </label>
          <Input id="ha-search" type="search" value={filters.q} onChange={(e) => patch({ q: e.target.value })} placeholder={t("ha.explorer.search")} className="h-9" data-testid="ha-search" />
        </div>
        <select aria-label={t("ha.explorer.domain")} className={selectClass} value={filters.domain ?? ""} onChange={(e) => patch({ domain: e.target.value || null })} data-testid="ha-filter-domain">
          <option value="">{t("ha.explorer.allDomains", { n: all.length })}</option>
          {f.domains.map((d) => (
            <option key={d.value} value={d.value}>
              {domainLabel(t, d.value)} ({d.count})
            </option>
          ))}
        </select>
        {f.areas.length > 1 || (f.areas[0] && f.areas[0].value !== "") ? (
          <select aria-label={t("ha.explorer.room")} className={selectClass} value={filters.area ?? "*"} onChange={(e) => patch({ area: e.target.value === "*" ? null : e.target.value })} data-testid="ha-filter-area">
            <option value="*">{t("ha.explorer.allRooms")}</option>
            {f.areas.map((a) => (
              <option key={a.value || "none"} value={a.value}>
                {a.value ? a.label : t("ha.explorer.noRoom")} ({a.count})
              </option>
            ))}
          </select>
        ) : null}
        {f.floors.length > 1 || (f.floors[0] && f.floors[0].value !== "") ? (
          <select aria-label={t("ha.explorer.floor")} className={selectClass} value={filters.floor ?? "*"} onChange={(e) => patch({ floor: e.target.value === "*" ? null : e.target.value })}>
            <option value="*">{t("ha.explorer.allFloors")}</option>
            {f.floors.map((a) => (
              <option key={a.value || "none"} value={a.value}>
                {a.value ? a.label : t("ha.explorer.noFloor")} ({a.count})
              </option>
            ))}
          </select>
        ) : null}
        {!compact && f.integrations.length > 1 ? (
          <select aria-label={t("ha.explorer.integration")} className={selectClass} value={filters.integration ?? ""} onChange={(e) => patch({ integration: e.target.value || null })}>
            <option value="">{t("ha.explorer.allIntegrations")}</option>
            {f.integrations.map((a) => (
              <option key={a.value} value={a.value}>
                {a.label} ({a.count})
              </option>
            ))}
          </select>
        ) : null}
        <select aria-label={t("ha.explorer.availability")} className={selectClass} value={filters.availability} onChange={(e) => patch({ availability: e.target.value as ExplorerFilters["availability"] })}>
          <option value="all">{t("ha.explorer.anyAvailability")}</option>
          {(["available", "unavailable", "disabled", "not_loaded"] as const).map((a) => (
            <option key={a} value={a}>
              {t(`ha.availability.${a}`)}
            </option>
          ))}
        </select>
      </div>

      <div className="flex flex-wrap items-center gap-2" role="group" aria-label={t("ha.explorer.scope")}>
        {(["all", "added", "notAdded", "favorites"] as const).map((s) => (
          <Button key={s} size="sm" variant={filters.scope === s ? "secondary" : "ghost"} aria-pressed={filters.scope === s} onClick={() => patch({ scope: s })} data-testid={`ha-scope-${s}`}>
            {t(`ha.explorer.scopes.${s}`)}
          </Button>
        ))}
        <Checkbox id="ha-aux" checked={filters.showAuxiliary} onCheckedChange={(v) => patch({ showAuxiliary: v })}>
          {t("ha.explorer.auxiliary")}
        </Checkbox>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-ink-300">
        <p aria-live="polite" data-testid="ha-count">
          {t("ha.explorer.showing", { shown: Math.min(limit, shown.length), matching: shown.length, total: all.length })}
        </p>
        <div className="flex flex-wrap gap-2">
          {canConfigure && notAddedShown.length ? (
            <Button size="sm" variant="ghost" onClick={() => setSelected(new Set(notAddedShown.slice(0, 500).map((e) => e.entityId)))}>
              {t("ha.explorer.selectShown", { n: Math.min(500, notAddedShown.length) })}
            </Button>
          ) : null}
          {canConfigure && selected.size ? (
            <Button size="sm" variant="secondary" disabled={working} onClick={() => void adopt([...selected])} data-testid="ha-add-selected">
              <Plus className="h-3.5 w-3.5" aria-hidden />
              {t("ha.explorer.addSelected", { n: selected.size })}
            </Button>
          ) : null}
          <Button size="sm" variant="ghost" disabled={working} onClick={() => void act(async () => (await syncCatalog(), t("ha.explorer.synced")))} data-testid="ha-sync">
            <RefreshCw className="h-3.5 w-3.5" aria-hidden />
            {t("ha.explorer.sync")}
          </Button>
          {!compact ? (
            <Button
              size="sm"
              variant="ghost"
              aria-expanded={diagOpen}
              onClick={() => {
                setDiagOpen((o) => !o);
                if (!diagOpen)
                  void hubClient()
                    .haDiagnostics()
                    .then(setDiag)
                    .catch((err) => setNote({ tone: "danger", text: describeError(err).message }));
              }}
            >
              <Activity className="h-3.5 w-3.5" aria-hidden />
              {t("ha.explorer.diagnostics")}
            </Button>
          ) : null}
        </div>
      </div>

      {note ? (
        <p className={cn("text-xs", note.tone === "ok" ? "text-ok" : "text-danger")} role="status">
          {note.text}
        </p>
      ) : null}

      {diagOpen && diag ? <Diagnostics diag={diag} /> : null}

      <ul className="space-y-2" aria-label={t("ha.explorer.list")}>
        {shown.slice(0, limit).map((e) => (
          <EntityRow
            key={e.entityId}
            e={e}
            favorite={favorites.has(favoriteKey.entity(e.entityId))}
            onFavorite={() => toggleFav(favoriteKey.entity(e.entityId))}
            selectable={canConfigure && e.adopted.length === 0 && e.availability !== "disabled"}
            selected={selected.has(e.entityId)}
            onSelect={(v) =>
              setSelected((cur) => {
                const next = new Set(cur);
                if (v) next.add(e.entityId);
                else next.delete(e.entityId);
                return next;
              })
            }
            onAdd={canConfigure ? () => void adopt([e.entityId]) : undefined}
            working={working}
            device={e.adopted[0] ? devices[e.adopted[0]] : undefined}
            canControl={canControl}
            busy={e.adopted[0] ? !!busy[e.adopted[0]] : false}
            onCommand={(deviceId, c, params, opts) => void command(deviceId, c, params, "manual", opts)}
            locale={locale}
          />
        ))}
      </ul>
      {shown.length === 0 ? <p className="text-sm text-ink-300">{t("ha.explorer.empty")}</p> : null}
      {shown.length > limit ? (
        <Button size="sm" variant="ghost" onClick={() => setLimit((l) => l + PAGE)} data-testid="ha-more">
          {t("ha.explorer.more", { n: shown.length - limit })}
        </Button>
      ) : null}
    </div>
  );
}

function EntityRow({
  e,
  favorite,
  onFavorite,
  selectable,
  selected,
  onSelect,
  onAdd,
  working,
  device,
  canControl,
  busy,
  onCommand,
  locale,
}: {
  e: HaCatalogEntity;
  favorite: boolean;
  onFavorite: () => void;
  selectable: boolean;
  selected: boolean;
  onSelect: (v: boolean) => void;
  onAdd?: () => void;
  working: boolean;
  device: HubDevice | undefined;
  canControl: boolean;
  busy: boolean;
  onCommand: (deviceId: string, c: HubCommand, params?: Record<string, unknown>, opts?: { confirmed?: boolean }) => void;
  locale: ReturnType<typeof useT>["locale"];
}) {
  const { t } = useT();
  const summary = describeReported(e.type, e.reported, locale, e.unit ?? null);
  const availability = KNOWN_AVAILABILITY.has(e.availability) ? (e.availability as keyof typeof AVAILABILITY_TONE) : "not_loaded";
  const controllable = !!device && device.controlAllowed && canControl;
  return (
    <li className="rounded-xl border border-ink-700/70 bg-ink-900/50 p-3" data-testid={`ha-entity-${e.entityId}`}>
      <div className="flex flex-wrap items-start gap-2">
        {selectable ? (
          <input type="checkbox" className="mt-1 h-4 w-4 accent-[rgb(56_217_245)]" checked={selected} onChange={(ev) => onSelect(ev.target.checked)} aria-label={t("ha.explorer.select", { name: e.name })} />
        ) : null}
        <button type="button" onClick={onFavorite} aria-pressed={favorite} aria-label={t(favorite ? "ha.explorer.unfavorite" : "ha.explorer.favorite", { name: e.name })} className="mt-0.5 rounded p-0.5 text-ink-400 hover:text-warn focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60">
          <Star className={cn("h-4 w-4", favorite && "fill-warn text-warn")} aria-hidden />
        </button>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium text-ink-50" dir="auto">
            {e.name}
          </p>
          <p className="truncate text-[11px] text-ink-400">
            <span className="font-mono" dir="ltr">
              {e.entityId}
            </span>
            {e.area?.name ? ` · ${e.area.name}` : ""}
            {e.floor?.name ? ` · ${e.floor.name}` : ""}
            {e.integration ? ` · ${e.integration}` : ""}
          </p>
          <p className="mt-1 text-xs text-ink-200" aria-live="polite">
            {e.availability === "available" ? summary.join(" · ") || t("hub.card.noState") : null}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {!e.known ? <Badge tone="neutral">{t("ha.explorer.generic")}</Badge> : null}
          {e.sensitiveCommands.length ? <Badge tone="warn">{t("ha.explorer.sensitive")}</Badge> : null}
          <Badge tone={AVAILABILITY_TONE[availability]} dot>
            {t(`ha.availability.${availability}`)}
          </Badge>
          {e.adopted.length ? (
            <Badge tone="accent">{t("ha.explorer.isAdded")}</Badge>
          ) : onAdd && e.availability !== "disabled" ? (
            <Button size="sm" variant="secondary" disabled={working} onClick={onAdd} data-testid={`ha-add-${e.entityId}`}>
              <Plus className="h-3.5 w-3.5" aria-hidden />
              {t("ha.explorer.add")}
            </Button>
          ) : null}
        </div>
      </div>
      {device && e.commands.length ? (
        controllable ? (
          <div className="mt-3">
            <EntityControls
              idBase={`x-${device.id}`}
              name={device.name}
              commands={device.commands}
              constraints={device.constraints}
              reported={device.state.reported}
              sensitive={device.sensitiveCommands}
              unit={e.unit ?? null}
              disabled={busy}
              onCommand={(c, params, opts) => onCommand(device.id, c, params, opts)}
            />
          </div>
        ) : (
          <p className="mt-2 text-[11px] text-ink-400">{t(device.controlEnabled ? "ha.explorer.controlBlocked" : "ha.explorer.enableHint")}</p>
        )
      ) : null}
    </li>
  );
}

function Diagnostics({ diag }: { diag: HaDiagnostics }) {
  const { t } = useT();
  return (
    <div className="space-y-2 rounded-xl border border-ink-700/70 bg-ink-900/60 p-3 text-xs" data-testid="ha-diagnostics">
      <p className="text-ink-200">
        {t("ha.diag.summary", {
          version: diag.haVersion ?? "?",
          total: diag.entities.total,
          unavailable: diag.entities.unavailable,
          disabled: diag.entities.disabled,
          events: diag.eventsReceived ?? 0,
        })}
      </p>
      <p className="text-ink-300">
        {t("ha.diag.registries")}{" "}
        {Object.entries(diag.registries).map(([k, v]) => (
          <span key={k} className={cn("me-2 font-mono", v === "ok" ? "text-ok" : "text-warn")} dir="ltr">
            {k}:{v}
          </span>
        ))}
      </p>
      {diag.entities.genericDomains.length ? <p className="text-ink-300">{t("ha.diag.generic", { domains: diag.entities.genericDomains.join(", ") })}</p> : null}
      {diag.issues.length ? (
        <ul className="list-disc space-y-1 ps-4 text-warn">
          {diag.issues.map((i) => (
            <li key={i.code + i.message}>{i.message}</li>
          ))}
        </ul>
      ) : (
        <p className="text-ok">{t("ha.diag.noIssues")}</p>
      )}
    </div>
  );
}
