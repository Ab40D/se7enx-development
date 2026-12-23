"use client";
/**
 * Home dashboard — the main entry point: every configured device as a card (state from the
 * device itself), summaries, favorites / recently used / room / category filters, Add Device,
 * device details ("Specs"), and group control that only offers operations all selected devices
 * support. Data-driven: devices appear here as soon as they are configured.
 */
import { Activity, AlertTriangle, Blinds, Boxes, CheckSquare, Lightbulb, Plug, Plus, Power, Search, Shield, Sparkles, Square, Star, Thermometer, Tv, WifiOff, X } from "lucide-react";
import Image from "next/image";
import { Dialog } from "radix-ui";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { DeviceCard } from "@/components/hub/device-card";
import { AddDeviceDialog } from "@/components/hub/add-device-dialog";
import { BuildingTwin } from "@/components/twin/building-twin";
import { HealthCenter } from "@/components/home/health-center";
import { Button } from "@/components/ui/button";
import { CommitSlider } from "@/components/ui/commit-slider";
import { Callout, Card } from "@/components/ui/primitives";
import { useAuth, useCan } from "@/lib/core/auth-store";
import { useNow } from "@/lib/device";
import { errorCategory } from "@/lib/experience/errors";
import { useExperience } from "@/lib/experience/store";
import {
  CATEGORY_ORDER,
  cardStatus,
  categoryOf,
  DEFAULT_HOME_FILTERS,
  deviceImage,
  filterDevices,
  glowOf,
  keyMetric,
  roomOf,
  sections,
  summarize,
  type CardStatus,
  type Category,
  type HomeFilters,
  type Metric,
} from "@/lib/home/dashboard-model";
import type { HubCommand, HubDevice } from "@/lib/hub/contract";
import { favoriteKey } from "@/lib/hub/entity-model";
import { APPLIANCE, useHub, type CommandResultView } from "@/lib/hub/hub-store";
import { COLOR_PRESETS, commonOps, presetSwatch, rgbToHex } from "@/lib/hub/light-model";
import { useFavorites } from "@/lib/hub/use-favorites";
import { useT } from "@/lib/i18n";
import { DEMO } from "@/lib/demo/config";
import { GettingStarted } from "@/components/site/getting-started";
import { ProductSections } from "@/components/site/product-sections";
import { useUi } from "@/lib/state/ui-store";
import { cn } from "@/lib/utils";

const CATEGORY_ICON: Record<Category, typeof Lightbulb> = {
  lights: Lightbulb,
  power: Plug,
  covers: Blinds,
  climate: Thermometer,
  sensors: Activity,
  security: Shield,
  media: Tv,
  scenes: Sparkles,
  other: Boxes,
};

const DOT: Record<CardStatus, string> = {
  on: "bg-ok shadow-[0_0_8px_rgb(74_222_128/0.8)]",
  open: "bg-ok shadow-[0_0_8px_rgb(74_222_128/0.8)]",
  online: "bg-ok",
  off: "bg-danger",
  closed: "bg-danger",
  unknown: "bg-ink-500",
  offline: "bg-ink-500",
};

const ONE_SHOT: readonly HubCommand[] = ["activate", "press", "trigger"];

function useMetricText() {
  const { t, pct } = useT();
  return (m: Metric) => {
    const value = m.unit === "%" ? pct(m.value) : `${m.value}${m.unit ? ` ${m.unit}` : ""}`;
    return m.kind === "value" ? value : t(`home.metric.${m.kind}`, { value });
  };
}

function Segmented<T extends string>({ label, value, options, onChange, testId }: { label: string; value: T; options: { value: T; label: string }[]; onChange: (v: T) => void; testId: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex rounded-xl border border-ink-700 bg-ink-900/70 p-0.5" data-testid={testId}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          onClick={() => onChange(o.value)}
          className={cn(
            "rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60",
            value === o.value ? "bg-ink-700 text-ink-50" : "text-ink-300 hover:text-ink-100",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

function SummaryChip({ icon, label, value, tone, testId }: { icon: ReactNode; label: string; value: number; tone: "warm" | "gold" | "danger" | "warn"; testId: string }) {
  const active = value > 0;
  const toneCls = { warm: "text-warm border-warm/40", gold: "text-[#f5b84b] border-[#f5b84b]/40", danger: "text-danger border-danger/40", warn: "text-warn border-warn/40" }[tone];
  return (
    <li className={cn("flex items-center gap-2 rounded-xl border bg-ink-900/60 px-3 py-2", active ? toneCls : "border-ink-700 text-ink-300")} data-testid={testId} data-value={value}>
      <span aria-hidden>{icon}</span>
      <span className="font-mono text-lg font-semibold tabular-nums leading-none">{value}</span>
      <span className="text-[11px] font-medium uppercase tracking-wider">{label}</span>
    </li>
  );
}

function DeviceTile({
  d,
  favorite,
  onFavorite,
  selecting,
  selected,
  selectable,
  onSelect,
  onOpen,
  canControl,
}: {
  d: HubDevice;
  favorite: boolean;
  onFavorite: () => void;
  selecting: boolean;
  selected: boolean;
  selectable: boolean;
  onSelect: () => void;
  onOpen: () => void;
  canControl: boolean;
}) {
  const { t } = useT();
  const command = useHub((s) => s.command);
  const busy = useHub((s) => !!s.busy[d.id]);
  const result = useHub((s) => s.results[d.id]);
  const metricText = useMetricText();
  const status = cardStatus(d);
  const metric = keyMetric(d);
  const glow = glowOf(d);
  const img = deviceImage(d);
  const Icon = CATEGORY_ICON[categoryOf(d)];
  const active = status === "on" || status === "open";
  const control = canControl && d.controlAllowed;
  const sensitive = (c: HubCommand) => d.sensitiveCommands.includes(c);
  const quickPower =
    control && (status === "on" || status === "off") && d.commands.includes("turn_on") && d.commands.includes("turn_off") && !sensitive("turn_on") && !sensitive("turn_off");
  const oneShot = control ? ONE_SHOT.find((c) => d.commands.includes(c) && !sensitive(c)) : undefined;

  return (
    <article
      data-testid={`tile-${d.id}`}
      data-status={status}
      data-glow={glow ?? ""}
      aria-labelledby={`tile-${d.id}-name`}
      className={cn(
        "relative flex min-h-[15.5rem] flex-col rounded-2xl border bg-gradient-to-b from-ink-850/95 to-ink-900/95 p-3 transition-[box-shadow,border-color] duration-500",
        glow ? "" : "border-ink-700/80",
        selected && "ring-2 ring-accent",
      )}
      style={glow ? { borderColor: `${glow}b3`, boxShadow: `0 0 0 1px ${glow}40, 0 0 26px -6px ${glow}99, inset 0 0 28px -16px ${glow}` } : undefined}
    >
      {selecting ? (
        <button
          type="button"
          onClick={onSelect}
          disabled={!selectable}
          aria-pressed={selected}
          aria-label={t("home.selectDevice", { name: d.name })}
          data-testid={`select-${d.id}`}
          className="absolute inset-0 z-10 flex items-start justify-end rounded-2xl p-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed"
        >
          <span className={cn("rounded-md bg-ink-950/80 p-0.5", selectable ? "text-accent" : "text-ink-600")} aria-hidden>
            {selected ? <CheckSquare className="h-5 w-5" /> : <Square className="h-5 w-5" />}
          </span>
        </button>
      ) : null}
      <header className="flex items-start justify-between gap-2">
        <h3 id={`tile-${d.id}-name`} className="min-w-0 truncate text-sm font-semibold text-ink-50" dir="auto" title={d.name}>
          {d.name}
        </h3>
        <button
          type="button"
          onClick={onFavorite}
          aria-pressed={favorite}
          aria-label={favorite ? t("home.unfavorite", { name: d.name }) : t("home.favorite", { name: d.name })}
          className={cn("-me-1 -mt-1 rounded-md p-1 hover:text-warm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60", favorite ? "text-warm" : "text-ink-500")}
        >
          <Star className="h-4 w-4" fill={favorite ? "currentColor" : "none"} aria-hidden />
        </button>
      </header>
      <p className="mt-1 flex min-w-0 items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-ink-200" data-testid={`tile-${d.id}-status`}>
        <span className={cn("h-2 w-2 shrink-0 rounded-full", DOT[status])} aria-hidden />
        <span>{t(`home.status.${status}`)}</span>
        {metric ? (
          <>
            <span className="text-ink-600" aria-hidden>
              |
            </span>
            <span className="truncate normal-case tracking-normal text-ink-300" dir="auto">
              {metricText(metric)}
            </span>
          </>
        ) : null}
      </p>
      <div className="relative mx-auto my-2 flex aspect-square w-full max-w-[8.5rem] items-center justify-center">
        {glow ? (
          <span
            aria-hidden
            className="pointer-events-none absolute inset-[-12%] rounded-full blur-xl transition-opacity duration-500"
            style={{ background: `radial-gradient(circle, ${glow}66 0%, ${glow}22 45%, transparent 70%)` }}
          />
        ) : null}
        {img ? (
          // the renders have a black background: "lighten" blends it into the card (no square halo)
          <Image
            src={img}
            alt=""
            fill
            sizes="136px"
            className={cn("object-contain mix-blend-lighten transition-[filter,opacity] duration-500", active ? "" : "opacity-60 saturate-[0.35]")}
          />
        ) : (
          <Icon className={cn("h-14 w-14", active ? "text-accent" : "text-ink-500")} aria-hidden style={glow ? { color: glow, filter: `drop-shadow(0 0 12px ${glow})` } : undefined} />
        )}
      </div>
      <div className="mb-2 flex flex-wrap gap-1">
        {d.simulated ? <span className="rounded-full border border-sim/50 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-sim">{t("home.simulated")}</span> : null}
        {d.commands.length === 0 ? <span className="rounded-full border border-ink-600 px-1.5 py-0.5 text-[10px] text-ink-400">{t("home.readOnly")}</span> : null}
        {roomOf(d) ? <span className="truncate rounded-full border border-ink-700 px-1.5 py-0.5 text-[10px] text-ink-400">{roomOf(d)?.name}</span> : null}
      </div>
      {result && !result.ok ? (
        <p className="mb-1 truncate text-[11px] text-danger" role="status">
          {t(`errors.${errorCategory(result.code, result.status)}.message`)}
        </p>
      ) : result?.outcome === "accepted" ? (
        <p className="mb-1 truncate text-[11px] text-warn" role="status">
          {t("hub.outcome.accepted")}
        </p>
      ) : null}
      <footer className="mt-auto flex items-center gap-2">
        <Button variant="secondary" size="sm" className="flex-1" onClick={onOpen} data-testid={`specs-${d.id}`}>
          {t("home.specs")}
        </Button>
        {quickPower ? (
          <Button
            variant={status === "on" ? "on" : "off"}
            size="sm"
            disabled={busy}
            onClick={() => void command(d.id, status === "on" ? "turn_off" : "turn_on", {}, "manual")}
            aria-label={`${d.name}: ${t(status === "on" ? "cmd.turn_off" : "cmd.turn_on")}`}
            data-testid={`power-${d.id}`}
          >
            <Power className="h-4 w-4" aria-hidden />
          </Button>
        ) : oneShot ? (
          <Button variant="outline" size="sm" disabled={busy} onClick={() => void command(d.id, oneShot, {}, "manual")} aria-label={`${d.name}: ${t(oneShot === "activate" ? "ctl.activate" : oneShot === "press" ? "ctl.press" : "ctl.trigger")}`}>
            <Sparkles className="h-4 w-4" aria-hidden />
          </Button>
        ) : null}
      </footer>
    </article>
  );
}

function GroupBar({ selected, onClear }: { selected: HubDevice[]; onClear: () => void }) {
  const { t, pct, dir } = useT();
  const command = useHub((s) => s.command);
  const [running, setRunning] = useState(false);
  const [results, setResults] = useState<{ id: string; name: string; res: CommandResultView | null }[]>([]);
  const ops = commonOps(selected);
  const has = (c: HubCommand) => ops.commands.includes(c);
  const anySensitive = selected.some((d) => d.sensitiveCommands.length > 0);

  const run = async (c: HubCommand, params: Record<string, unknown> = {}) => {
    setRunning(true);
    // one command per device, sent once (the hub applies its own per-device rate limit and checks)
    const out = await Promise.all(selected.map(async (d) => ({ id: d.id, name: d.name, res: await command(d.id, c, params, "manual") })));
    setResults(out);
    setRunning(false);
  };
  const outcome = (r: CommandResultView | null) => {
    if (!r) return { text: t("lighting.group.busy"), cls: "text-warn" };
    if (!r.ok) return { text: t("lighting.group.failed", { reason: t(`errors.${errorCategory(r.code, r.status)}.message`) }), cls: "text-danger" };
    const key = r.outcome === "already_satisfied" ? "already" : (r.outcome ?? "accepted");
    return { text: t(`lighting.group.${key}`), cls: key === "confirmed" ? "text-ok" : key === "accepted" ? "text-warn" : "text-ink-200" };
  };

  return (
    <section
      className="sticky bottom-3 z-20 space-y-3 rounded-2xl border border-accent/40 bg-ink-900/95 p-4 shadow-[0_0_40px_-10px_rgb(56_217_245/0.6)] backdrop-blur"
      aria-label={t("lighting.group.title")}
      data-testid="group-bar"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-sm font-semibold text-ink-50">{t("lighting.group.count", { count: selected.length })}</p>
          <p className="text-[11px] text-ink-300">{ops.commands.length ? t("lighting.group.common") : t("lighting.group.none")}</p>
          {anySensitive ? <p className="text-[11px] text-warn">{t("lighting.group.excluded")}</p> : null}
        </div>
        <Button variant="ghost" size="sm" onClick={onClear}>
          <X className="h-3.5 w-3.5" aria-hidden /> {t("lighting.group.clear")}
        </Button>
      </div>
      <div className="flex flex-wrap items-center gap-2" data-testid="group-ops" data-ops={ops.commands.join(",")}>
        {has("turn_on") ? (
          <Button size="sm" variant="on" disabled={running} onClick={() => void run("turn_on")} data-testid="group-on">
            <Power className="h-3.5 w-3.5" aria-hidden /> {t("cmd.turn_on")}
          </Button>
        ) : null}
        {has("turn_off") ? (
          <Button size="sm" variant="off" disabled={running} onClick={() => void run("turn_off")} data-testid="group-off">
            {t("cmd.turn_off")}
          </Button>
        ) : null}
        {(["open", "close", "stop"] as const).map((c) =>
          has(c) ? (
            <Button key={c} size="sm" variant="secondary" disabled={running} onClick={() => void run(c)}>
              {t(c === "open" ? "hub.card.open" : c === "close" ? "hub.card.close" : "hub.card.stop")}
            </Button>
          ) : null,
        )}
        {has("set_white") ? (
          <Button size="sm" variant="secondary" disabled={running} onClick={() => void run("set_white")}>
            {t("lighting.whiteMode")}
          </Button>
        ) : null}
        {has("set_color")
          ? COLOR_PRESETS.filter((p) => p.rgb).map((p) => (
              <button
                key={p.id}
                type="button"
                disabled={running}
                aria-label={t(`lighting.preset.${p.id}`)}
                title={t(`lighting.preset.${p.id}`)}
                onClick={() => void run("set_color", { rgb: [...(p.rgb ?? [])] })}
                className="h-7 w-7 rounded-full border border-ink-500 disabled:opacity-40"
                style={{ backgroundColor: rgbToHex(presetSwatch(p)) }}
                data-testid={`group-preset-${p.id}`}
              />
            ))
          : null}
        {has("set_effect") ? (
          <select
            aria-label={t("lighting.effect")}
            disabled={running}
            defaultValue=""
            onChange={(e) => e.target.value && void run("set_effect", { effect: e.target.value })}
            className="h-8 rounded-lg border border-ink-600 bg-ink-900 px-2 text-xs text-ink-100"
          >
            <option value="">{t("lighting.effect")}</option>
            {ops.effects.map((e) => (
              <option key={e} value={e}>
                {e}
              </option>
            ))}
          </select>
        ) : null}
      </div>
      {has("set_brightness") || (has("set_color_temp") && ops.colorTemp) || has("set_position") ? (
        <div className="grid gap-3 sm:grid-cols-2">
          {has("set_brightness") ? (
            <CommitSlider id="group-b" label={t("lighting.brightness")} value={50} disabled={running} dir={dir} onCommit={(v) => void run("set_brightness", { brightness: v })} format={pct} />
          ) : null}
          {has("set_color_temp") && ops.colorTemp ? (
            <CommitSlider
              id="group-ct"
              label={t("lighting.colorTemp")}
              value={Math.round((ops.colorTemp.min + ops.colorTemp.max) / 2)}
              min={ops.colorTemp.min}
              max={ops.colorTemp.max}
              step={50}
              inverted
              hideRange
              trackBackground={dir === "rtl" ? "linear-gradient(to left, #cfe4ff, #ffb46b)" : "linear-gradient(to right, #cfe4ff, #ffb46b)"}
              disabled={running}
              dir={dir}
              onCommit={(v) => void run("set_color_temp", { kelvin: v })}
              format={(v) => `${v} K`}
            />
          ) : null}
          {has("set_position") ? (
            <CommitSlider id="group-pos" label={t("hub.card.position")} value={50} disabled={running} dir={dir} onCommit={(v) => void run("set_position", { position: v })} format={pct} />
          ) : null}
        </div>
      ) : null}
      {results.length ? (
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-ink-400">{t("lighting.group.results")}</p>
          <ul className="mt-1 grid gap-0.5 text-xs" data-testid="group-results">
            {results.map((r) => {
              const o = outcome(r.res);
              return (
                <li key={r.id} className="flex justify-between gap-3" data-testid={`group-result-${r.id}`}>
                  <span className="truncate text-ink-100" dir="auto">
                    {r.name}
                  </span>
                  <span className={o.cls}>{o.text}</span>
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}
    </section>
  );
}

function DeviceDialog({ id, onClose }: { id: string | null; onClose: () => void }) {
  const { t, dir } = useT();
  const device = useHub((s) => (id ? s.devices[id] : undefined));
  const now = useNow(5000);
  return (
    <Dialog.Root open={!!device} onOpenChange={(v) => !v && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-ink-950/70 backdrop-blur-sm" />
        <Dialog.Content
          dir={dir}
          data-testid="device-dialog"
          className="fixed inset-x-3 top-[5vh] z-50 mx-auto max-h-[90vh] max-w-2xl overflow-y-auto rounded-2xl border border-ink-600 bg-ink-900 p-4 shadow-2xl focus:outline-none sm:p-5"
        >
          <div className="mb-3 flex items-start justify-between gap-3">
            <div>
              <Dialog.Title className="text-base font-semibold text-ink-50">{t("home.details")}</Dialog.Title>
              <Dialog.Description className="text-xs text-ink-300" dir="auto">
                {device?.name}
              </Dialog.Description>
            </div>
            <Dialog.Close asChild>
              <Button variant="ghost" size="icon" aria-label={t("common.close")}>
                <X className="h-4 w-4" aria-hidden />
              </Button>
            </Dialog.Close>
          </div>
          {device ? <DeviceCard device={device} now={now} rich /> : null}
          {device?.type === "light" ? (
            <div className="mt-3 flex justify-end">
              <Button
                variant="outline"
                size="sm"
                data-testid="open-twin"
                onClick={() => {
                  useExperience.getState().selectDevice(device.id);
                  useUi.getState().setTab("experience");
                  onClose();
                }}
              >
                <Lightbulb className="h-3.5 w-3.5" aria-hidden /> {t("home.openTwin")}
              </Button>
            </div>
          ) : null}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function GuestHome() {
  const { t } = useT();
  const setTab = useUi((s) => s.setTab);
  const openWizard = useUi((s) => s.openWizard);
  return (
    <Card className="p-5" data-testid="home-guest">
      <h2 className="text-lg font-semibold text-ink-50">{t("home.guestTitle")}</h2>
      <p className="mt-1 text-sm text-ink-300">{t("home.guestBody")}</p>
      <div className="mt-4 flex flex-col gap-2 sm:flex-row">
        <Button variant="primary" onClick={() => (APPLIANCE ? useAuth.getState().stopGuest() : openWizard())}>
          {t("auth.guest.signIn")}
        </Button>
        <Button
          variant="outline"
          onClick={() => {
            useExperience.getState().selectSim();
            setTab("experience");
          }}
        >
          {t("intro.explore")}
        </Button>
      </div>
    </Card>
  );
}

export function HomeDashboard() {
  const { t } = useT();
  const status = useHub((s) => s.status);
  const error = useHub((s) => s.error);
  const order = useHub((s) => s.order);
  const devices = useHub((s) => s.devices);
  const connect = useHub((s) => s.connect);
  const canConfigure = useCan("device.configure");
  const canControl = useCan("device.control");
  const [favorites, toggleFav] = useFavorites();
  const [filters, setFilters] = useState<HomeFilters>(DEFAULT_HOME_FILTERS);
  const [groupBy, setGroupBy] = useState<"all" | "rooms" | "categories">("all");
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [openId, setOpenId] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);

  useEffect(() => {
    if (status === "idle") void connect();
  }, [status, connect]);

  const all = useMemo(() => order.map((id) => devices[id]).filter((d): d is HubDevice => !!d && !d.hidden), [order, devices]);
  const summary = useMemo(() => summarize(all), [all]);
  const shown = useMemo(() => filterDevices(all, filters, favorites, favoriteKey.device), [all, filters, favorites]);
  const groups = useMemo(() => sections(shown, groupBy, t("home.filter.noRoom"), (c) => t(`home.category.${c}`)), [shown, groupBy, t]);
  const rooms = useMemo(() => {
    const map = new Map<string, string>();
    for (const d of all) {
      const r = roomOf(d);
      if (r) map.set(r.id, r.name);
    }
    return [...map.entries()].sort((a, b) => a[1].localeCompare(b[1]));
  }, [all]);
  const categories = useMemo(() => CATEGORY_ORDER.filter((c) => all.some((d) => categoryOf(d) === c)), [all]);
  const selectedDevices = selected.map((id) => devices[id]).filter((d): d is HubDevice => !!d);

  if (status === "needs_pairing") return <GuestHome />;
  if (status === "idle" || status === "connecting") {
    return (
      <Card>
        <p className="p-4 text-sm text-ink-300">{t("hub.panel.connecting")}</p>
      </Card>
    );
  }
  if (status === "error" || status === "unsupported") {
    return (
      <Callout tone="danger" title={t("hub.panel.cannotLoad")} role="alert">
        {error?.message}
        <Button className="mt-2" variant="secondary" size="sm" onClick={() => void connect()}>
          {t("hub.panel.retry")}
        </Button>
      </Callout>
    );
  }

  const set = (patch: Partial<HomeFilters>) => setFilters((f) => ({ ...f, ...patch }));
  const toggleSelect = (id: string) => setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));

  return (
    <div className="space-y-4" data-testid="home-dashboard">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="font-mono text-sm font-semibold uppercase tracking-[0.24em] text-ink-100">{t("home.title")}</h2>
          <p className="mt-1 max-w-2xl text-xs text-ink-300">{t("home.subtitle")}</p>
        </div>
        <ul className="flex flex-wrap gap-2" aria-label={t("home.summary.label")}>
          <SummaryChip icon={<Lightbulb className="h-4 w-4" />} label={t("home.summary.lightsOn")} value={summary.lightsOn} tone="warm" testId="summary-lightsOn" />
          <SummaryChip icon={<Blinds className="h-4 w-4" />} label={t("home.summary.coversOpen")} value={summary.coversOpen} tone="gold" testId="summary-coversOpen" />
          <SummaryChip icon={<WifiOff className="h-4 w-4" />} label={t("home.summary.offline")} value={summary.offline} tone="danger" testId="summary-offline" />
          <SummaryChip icon={<AlertTriangle className="h-4 w-4" />} label={t("home.summary.alerts")} value={summary.alerts} tone="warn" testId="summary-alerts" />
        </ul>
      </div>

      <BuildingTwin onOpen={setOpenId} />

      <HealthCenter />

      <div className="flex flex-wrap items-center gap-2" role="toolbar" aria-label={t("home.filter.label")}>
        <Segmented
          label={t("home.filter.label")}
          value={filters.scope}
          testId="home-scope"
          onChange={(v) => set({ scope: v })}
          options={[
            { value: "all", label: t("home.filter.all") },
            { value: "favorites", label: t("home.filter.favorites") },
            { value: "recent", label: t("home.filter.recent") },
          ]}
        />
        <Segmented
          label={t("home.view.label")}
          value={groupBy}
          testId="home-groupby"
          onChange={setGroupBy}
          options={[
            { value: "all", label: t("home.view.all") },
            { value: "rooms", label: t("home.view.rooms") },
            { value: "categories", label: t("home.view.categories") },
          ]}
        />
        {rooms.length ? (
          <select
            aria-label={t("home.filter.room")}
            value={filters.room ?? ""}
            onChange={(e) => set({ room: e.target.value || null })}
            className="h-8 rounded-lg border border-ink-600 bg-ink-900 px-2 text-xs text-ink-100"
            data-testid="home-room"
          >
            <option value="">{t("home.filter.anyRoom")}</option>
            {rooms.map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
            <option value="none">{t("home.filter.noRoom")}</option>
          </select>
        ) : null}
        {categories.length > 1 ? (
          <select
            aria-label={t("home.filter.category")}
            value={filters.category ?? ""}
            onChange={(e) => set({ category: (e.target.value || null) as Category | null })}
            className="h-8 rounded-lg border border-ink-600 bg-ink-900 px-2 text-xs text-ink-100"
            data-testid="home-category"
          >
            <option value="">{t("home.filter.anyCategory")}</option>
            {categories.map((c) => (
              <option key={c} value={c}>
                {t(`home.category.${c}`)}
              </option>
            ))}
          </select>
        ) : null}
        <label className="relative flex items-center">
          <span className="sr-only">{t("home.search")}</span>
          <Search className="pointer-events-none absolute start-2 h-3.5 w-3.5 text-ink-400" aria-hidden />
          <input
            type="search"
            value={filters.query}
            onChange={(e) => set({ query: e.target.value })}
            placeholder={t("home.search")}
            className="h-8 w-44 rounded-lg border border-ink-600 bg-ink-900 ps-7 pe-2 text-xs text-ink-100 placeholder:text-ink-500"
            data-testid="home-search"
          />
        </label>
        {canControl && all.length > 1 ? (
          <Button
            variant={selecting ? "primary" : "outline"}
            size="sm"
            className="ms-auto"
            onClick={() => {
              setSelecting((v) => !v);
              setSelected([]);
            }}
            data-testid="home-select"
          >
            <CheckSquare className="h-3.5 w-3.5" aria-hidden /> {selecting ? t("home.selectDone") : t("home.selectMode")}
          </Button>
        ) : null}
      </div>

      <div className="rounded-3xl border border-ink-700/80 bg-ink-950/60 p-3 shadow-[inset_0_1px_0_rgb(255_255_255/0.03)] sm:p-4">
        {all.length === 0 ? (
          <div className="p-6 text-center" data-testid="home-empty">
            <p className="text-base font-semibold text-ink-50">{t("home.empty")}</p>
            <p className="mx-auto mt-1 max-w-md text-sm text-ink-300">{t("home.emptyBody")}</p>
          </div>
        ) : shown.length === 0 ? (
          <p className="p-6 text-center text-sm text-ink-300">{t("home.emptyFiltered")}</p>
        ) : (
          <div className="space-y-5">
            {groups.map((g) => (
              <section key={g.key} aria-label={g.label ?? undefined}>
                {g.label ? <h3 className="mb-2 px-1 text-[11px] font-semibold uppercase tracking-[0.18em] text-ink-400">{g.label}</h3> : null}
                <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
                  {g.devices.map((d) => (
                    <DeviceTile
                      key={d.id}
                      d={d}
                      favorite={favorites.has(favoriteKey.device(d.id))}
                      onFavorite={() => toggleFav(favoriteKey.device(d.id))}
                      selecting={selecting}
                      selected={selected.includes(d.id)}
                      selectable={d.controlAllowed && d.commands.length > 0}
                      onSelect={() => toggleSelect(d.id)}
                      onOpen={() => setOpenId(d.id)}
                      canControl={canControl}
                    />
                  ))}
                </div>
              </section>
            ))}
          </div>
        )}
        <p className="mt-3 px-1 text-[11px] text-ink-500">{t("home.count", { shown: shown.length, total: all.length })}</p>
        {canConfigure ? (
          <div className="mt-4 flex justify-center">
            <button
              type="button"
              onClick={() => setAdding(true)}
              data-testid="home-add"
              className="flex items-center gap-2 rounded-2xl border border-accent/60 bg-ink-900 px-8 py-3 text-sm font-semibold uppercase tracking-[0.14em] text-accent shadow-[0_0_0_1px_rgb(56_217_245/0.25),0_0_34px_-6px_rgb(56_217_245/0.7)] transition hover:bg-accent/10 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-accent/40"
            >
              <Plus className="h-5 w-5" aria-hidden /> {t("home.addDevice")}
            </button>
          </div>
        ) : null}
      </div>

      {selecting && selectedDevices.length ? <GroupBar selected={selectedDevices} onClear={() => setSelected([])} /> : null}
      {DEMO ? <><GettingStarted /><ProductSections /></> : null}
      <DeviceDialog id={openId} onClose={() => setOpenId(null)} />
      {canConfigure ? <AddDeviceDialog open={adding} onOpenChange={setAdding} /> : null}
    </div>
  );
}
