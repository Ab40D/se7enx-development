"use client";

/**
 * Capability-driven controls. Only what the hub lists in `commands` is rendered, with ranges and
 * option lists from the entity's own `constraints` (a relay never gets a brightness slider).
 * Security-sensitive commands (unlock, garage/gate, valves, alarm) open an explicit confirmation;
 * the hub refuses them without it anyway.
 */
import { ArrowDown, ArrowUp, Home, Lock, LockOpen, Minus, Pause, Play, Plus, Power, ShieldCheck, ShieldOff, SkipBack, SkipForward, Sparkles, Square, SunMedium, Zap } from "lucide-react";
import { useId, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { CommitSlider } from "@/components/ui/commit-slider";
import { Callout, Input, Switch } from "@/components/ui/primitives";
import type { HubCommand } from "@/lib/hub/contract";
import { useT, type MessageKey } from "@/lib/i18n";

export type CommandSender = (command: HubCommand, params?: Record<string, unknown>, opts?: { confirmed?: boolean }) => void;

interface Range {
  min: number;
  max: number;
  step: number;
  unit?: string | null;
}

function range(c: unknown, fallback?: Range): Range | null {
  if (!c || typeof c !== "object") return fallback ?? null;
  const o = c as Record<string, unknown>;
  const min = typeof o.min === "number" ? o.min : fallback?.min;
  const max = typeof o.max === "number" ? o.max : fallback?.max;
  if (min === undefined || max === undefined || !(max > min)) return fallback ?? null;
  const step = typeof o.step === "number" && o.step > 0 ? o.step : (fallback?.step ?? 1);
  return { min, max, step, unit: typeof o.unit === "string" ? o.unit : (fallback?.unit ?? null) };
}

function list(c: unknown): string[] {
  return Array.isArray(c) ? c.filter((x): x is string => typeof x === "string") : [];
}

function num(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

const HVAC_WORDS = new Set(["off", "heat", "cool", "heat_cool", "auto", "dry", "fan_only"]);
const SWATCHES: Array<{ key: MessageKey; rgb: [number, number, number] }> = [
  { key: "ctl.colors.warm", rgb: [255, 180, 107] },
  { key: "ctl.colors.red", rgb: [255, 0, 0] },
  { key: "ctl.colors.orange", rgb: [255, 128, 0] },
  { key: "ctl.colors.yellow", rgb: [255, 230, 0] },
  { key: "ctl.colors.green", rgb: [0, 200, 70] },
  { key: "ctl.colors.cyan", rgb: [0, 210, 230] },
  { key: "ctl.colors.blue", rgb: [30, 80, 255] },
  { key: "ctl.colors.purple", rgb: [150, 60, 255] },
];

function SelectField({ id, label, value, options, disabled, onChange, render }: { id: string; label: string; value: string; options: string[]; disabled: boolean; onChange: (v: string) => void; render?: (v: string) => string }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <label htmlFor={id} className="text-xs font-medium text-ink-200">
        {label}
      </label>
      <select
        id={id}
        value={options.includes(value) ? value : ""}
        disabled={disabled}
        onChange={(e) => e.target.value && onChange(e.target.value)}
        className="h-9 max-w-full rounded-lg border border-ink-600 bg-ink-850 px-2 text-sm text-ink-100 disabled:opacity-50"
      >
        {!options.includes(value) ? <option value="">—</option> : null}
        {options.map((o) => (
          <option key={o} value={o}>
            {render ? render(o) : o}
          </option>
        ))}
      </select>
    </div>
  );
}

/** Local value adjusted with − / + and sent once with "Apply" (no command per click). */
function StepperCommit({ id, label, value, r, disabled, onCommit, format }: { id: string; label: string; value: number | null; r: Range; disabled: boolean; onCommit: (v: number) => void; format: (v: number) => string }) {
  const { t } = useT();
  const [local, setLocal] = useState<number | null>(null);
  const shown = local ?? value ?? r.min;
  const clamp = (v: number) => Math.min(r.max, Math.max(r.min, Math.round(v / r.step) * r.step));
  return (
    <div className="flex flex-wrap items-center gap-2" role="group" aria-labelledby={`${id}-label`}>
      <span id={`${id}-label`} className="text-xs font-medium text-ink-200">
        {label}
      </span>
      <Button variant="ghost" size="sm" disabled={disabled || shown <= r.min} onClick={() => setLocal(clamp(shown - r.step))} aria-label={t("ctl.decrease")}>
        <Minus className="h-3.5 w-3.5" aria-hidden />
      </Button>
      <output className="min-w-16 text-center font-mono text-sm tabular-nums text-accent" dir="ltr" aria-live="polite">
        {format(shown)}
      </output>
      <Button variant="ghost" size="sm" disabled={disabled || shown >= r.max} onClick={() => setLocal(clamp(shown + r.step))} aria-label={t("ctl.increase")}>
        <Plus className="h-3.5 w-3.5" aria-hidden />
      </Button>
      <Button
        variant="secondary"
        size="sm"
        disabled={disabled || local === null || local === value}
        onClick={() => {
          if (local !== null) onCommit(Number(local.toFixed(3)));
          setLocal(null);
        }}
      >
        {t("ctl.apply")}
      </Button>
    </div>
  );
}

interface Pending {
  command: HubCommand;
  params: Record<string, unknown>;
  label: string;
  needsPin: boolean;
}

export function EntityControls({
  idBase,
  name,
  commands,
  constraints,
  reported,
  sensitive,
  unit,
  disabled,
  onCommand,
  hideColour = false,
}: {
  idBase: string;
  name: string;
  commands: string[];
  constraints: Record<string, unknown>;
  reported: Record<string, unknown>;
  sensitive: string[];
  unit?: string | null;
  disabled: boolean;
  onCommand: CommandSender;
  /** the rich light panel renders colour, colour temperature, white and effects instead */
  hideColour?: boolean;
}) {
  const { t, pct, dir } = useT();
  const uid = useId();
  const [pending, setPending] = useState<Pending | null>(null);
  const [pin, setPin] = useState("");
  const has = (c: HubCommand) => commands.includes(c);
  const pinRule = (constraints.pin ?? null) as { required?: boolean; forArm?: boolean } | null;

  function run(command: HubCommand, label: string, params: Record<string, unknown> = {}) {
    if (sensitive.includes(command)) {
      const needsPin = !!pinRule?.required && (command !== "alarm_arm" || pinRule.forArm !== false);
      setPin("");
      setPending({ command, params, label, needsPin });
      return;
    }
    onCommand(command, params);
  }

  const button = (command: HubCommand, labelKey: MessageKey, icon?: ReactNode, params?: Record<string, unknown>, variant: "secondary" | "on" | "off" | "ghost" = "secondary") =>
    has(command) ? (
      <Button key={`${command}-${JSON.stringify(params ?? {})}`} variant={variant} size="sm" disabled={disabled} onClick={() => run(command, t(labelKey), params)}>
        {icon}
        {t(labelKey)}
      </Button>
    ) : null;

  const temp = range(constraints.targetTemperature);
  const humidity = range(constraints.targetHumidity);
  const ct = range(constraints.colorTemp);
  const fan = range(constraints.fanSpeed, { min: 0, max: 100, step: 1, unit: "%" });
  const number = range(constraints.number);
  const hvacModes = list(constraints.hvacModes);
  const presets = list(constraints.presetModes);
  const modes = list(constraints.modes);
  const sources = list(constraints.sources);
  const options = list(constraints.options);
  const armModes = list(constraints.armModes);
  const fmtUnit = (u?: string | null) => (v: number) => `${Number.isInteger(v) ? v : v.toFixed(1)}${u ? ` ${u}` : ""}`;
  const robot = has("start") || has("return_home");

  return (
    <div className="space-y-3">
      {has("turn_on") || has("turn_off") || has("open") || has("close") || (has("stop") && !robot) || has("toggle") ? (
        <div className="flex flex-wrap gap-2">
          {button("turn_on", "hub.card.on", <Power className="h-3.5 w-3.5" aria-hidden />, undefined, "on")}
          {button("turn_off", "hub.card.off", undefined, undefined, "off")}
          {has("toggle") && !has("turn_on") && !has("turn_off") ? button("toggle", "ctl.toggle", <Power className="h-3.5 w-3.5" aria-hidden />) : null}
          {button("open", "hub.card.open", <ArrowUp className="h-3.5 w-3.5" aria-hidden />)}
          {!robot ? button("stop", "hub.card.stop", <Square className="h-3.5 w-3.5" aria-hidden />) : null}
          {button("close", "hub.card.close", <ArrowDown className="h-3.5 w-3.5" aria-hidden />)}
        </div>
      ) : null}

      {has("lock") || has("unlock") || has("open_latch") ? (
        <div className="flex flex-wrap gap-2">
          {button("lock", "ctl.lock", <Lock className="h-3.5 w-3.5" aria-hidden />)}
          {button("unlock", "ctl.unlock", <LockOpen className="h-3.5 w-3.5" aria-hidden />)}
          {button("open_latch", "ctl.openLatch", <LockOpen className="h-3.5 w-3.5" aria-hidden />)}
        </div>
      ) : null}

      {has("activate") || has("press") || has("trigger") ? (
        <div className="flex flex-wrap gap-2">
          {button("activate", "ctl.activate", <Sparkles className="h-3.5 w-3.5" aria-hidden />)}
          {button("press", "ctl.press", <Zap className="h-3.5 w-3.5" aria-hidden />)}
          {button("trigger", "ctl.trigger", <Play className="h-3.5 w-3.5" aria-hidden />)}
        </div>
      ) : null}

      {robot ? (
        <div className="flex flex-wrap gap-2">
          {button("start", "ctl.start", <Play className="h-3.5 w-3.5" aria-hidden />)}
          {button("pause", "ctl.pause", <Pause className="h-3.5 w-3.5" aria-hidden />)}
          {button("stop", "hub.card.stop", <Square className="h-3.5 w-3.5" aria-hidden />)}
          {button("return_home", "ctl.returnHome", <Home className="h-3.5 w-3.5" aria-hidden />)}
        </div>
      ) : null}

      {armModes.length || has("alarm_disarm") ? (
        <div className="flex flex-wrap gap-2">
          {armModes.map((m) => button("alarm_arm", `ctl.arm.${m}` as MessageKey, <ShieldCheck className="h-3.5 w-3.5" aria-hidden />, { mode: m }))}
          {button("alarm_disarm", "ctl.disarm", <ShieldOff className="h-3.5 w-3.5" aria-hidden />)}
        </div>
      ) : null}

      {has("media_play") || has("media_pause") || has("media_stop") || has("media_next") || has("media_previous") ? (
        <div className="flex flex-wrap gap-2">
          {has("media_previous") ? (
            <Button variant="ghost" size="sm" disabled={disabled} onClick={() => run("media_previous", t("ctl.previous"))} aria-label={t("ctl.previous")}>
              <SkipBack className="h-3.5 w-3.5" aria-hidden />
            </Button>
          ) : null}
          {button("media_play", "ctl.play", <Play className="h-3.5 w-3.5" aria-hidden />)}
          {button("media_pause", "ctl.pause", <Pause className="h-3.5 w-3.5" aria-hidden />)}
          {button("media_stop", "hub.card.stop", <Square className="h-3.5 w-3.5" aria-hidden />)}
          {has("media_next") ? (
            <Button variant="ghost" size="sm" disabled={disabled} onClick={() => run("media_next", t("ctl.next"))} aria-label={t("ctl.next")}>
              <SkipForward className="h-3.5 w-3.5" aria-hidden />
            </Button>
          ) : null}
        </div>
      ) : null}

      {has("set_brightness") ? (
        <CommitSlider id={`b-${idBase}`} label={t("hub.card.brightness")} value={num(reported.brightness) ?? 0} disabled={disabled} dir={dir} onCommit={(v) => run("set_brightness", t("hub.card.brightness"), { brightness: v })} format={pct} />
      ) : null}
      {has("dim") ? (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-ink-300">{t("hub.card.relativeDim")}</span>
          <Button variant="ghost" size="sm" disabled={disabled} onClick={() => run("dim", t("hub.card.dimDown"), { direction: "down" })} aria-label={t("hub.card.dimDown")}>
            <Minus className="h-3.5 w-3.5" aria-hidden />
          </Button>
          <Button variant="ghost" size="sm" disabled={disabled} onClick={() => run("dim", t("hub.card.stop"), { direction: "stop" })}>
            {t("hub.card.stop")}
          </Button>
          <Button variant="ghost" size="sm" disabled={disabled} onClick={() => run("dim", t("hub.card.dimUp"), { direction: "up" })} aria-label={t("hub.card.dimUp")}>
            <Plus className="h-3.5 w-3.5" aria-hidden />
          </Button>
        </div>
      ) : null}
      {!hideColour && has("set_color_temp") && ct ? (
        <CommitSlider id={`ct-${idBase}`} label={t("ctl.colorTemp")} value={num(reported.colorTempK) ?? Math.round((ct.min + ct.max) / 2)} min={ct.min} max={ct.max} step={50} disabled={disabled} dir={dir} onCommit={(v) => run("set_color_temp", t("ctl.colorTemp"), { kelvin: v })} format={(v) => `${v} K`} />
      ) : null}
      {!hideColour && has("set_color") ? (
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={t("ctl.color")}>
          <span className="me-1 text-xs font-medium text-ink-200">{t("ctl.color")}</span>
          {SWATCHES.map((s) => (
            <button
              key={s.key}
              type="button"
              disabled={disabled}
              onClick={() => run("set_color", t("ctl.color"), { rgb: s.rgb })}
              aria-label={t(s.key)}
              title={t(s.key)}
              className="h-7 w-7 rounded-full border border-ink-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60 disabled:opacity-40"
              style={{ backgroundColor: `rgb(${s.rgb.join(",")})` }}
            />
          ))}
        </div>
      ) : null}
      {!hideColour && has("set_white") ? (
        <div className="flex flex-wrap gap-2">{button("set_white", "lighting.whiteMode", <SunMedium className="h-3.5 w-3.5" aria-hidden />)}</div>
      ) : null}
      {!hideColour && has("set_effect") && list(constraints.effects).length ? (
        <SelectField
          id={`fx-${idBase}`}
          label={t("lighting.effect")}
          value={typeof reported.effect === "string" ? reported.effect : ""}
          options={list(constraints.effects)}
          disabled={disabled}
          onChange={(v) => run("set_effect", t("lighting.effect"), { effect: v })}
        />
      ) : null}
      {has("set_position") ? (
        <CommitSlider id={`p-${idBase}`} label={t("hub.card.position")} value={num(reported.position) ?? 0} disabled={disabled} dir={dir} onCommit={(v) => run("set_position", t("hub.card.position"), { position: v })} format={pct} />
      ) : null}
      {has("open_tilt") || has("close_tilt") ? (
        <div className="flex flex-wrap gap-2">
          {button("open_tilt", "ctl.tiltOpen", <ArrowUp className="h-3.5 w-3.5" aria-hidden />)}
          {button("close_tilt", "ctl.tiltClose", <ArrowDown className="h-3.5 w-3.5" aria-hidden />)}
        </div>
      ) : null}
      {has("set_tilt") ? (
        <CommitSlider id={`tilt-${idBase}`} label={t("ctl.tilt")} value={num(reported.tilt) ?? 0} disabled={disabled} dir={dir} onCommit={(v) => run("set_tilt", t("ctl.tilt"), { tilt: v })} format={pct} />
      ) : null}

      {has("set_hvac_mode") && hvacModes.length ? (
        <SelectField id={`${uid}-hvac`} label={t("ctl.hvacMode")} value={String(reported.hvacMode ?? "")} options={hvacModes} disabled={disabled} onChange={(v) => run("set_hvac_mode", t("ctl.hvacMode"), { mode: v })} render={(v) => (HVAC_WORDS.has(v) ? t(`hub.word.hvacMode.${v}` as MessageKey) : v)} />
      ) : null}
      {has("set_temperature") && temp ? (
        <StepperCommit id={`${uid}-temp`} label={t("ctl.targetTemp")} value={num(reported.targetTemperature)} r={temp} disabled={disabled} onCommit={(v) => run("set_temperature", t("ctl.targetTemp"), { temperature: v })} format={fmtUnit(temp.unit ?? unit)} />
      ) : null}
      {has("set_humidity") && humidity ? (
        <CommitSlider id={`hum-${idBase}`} label={t("ctl.targetHumidity")} value={num(reported.targetHumidity) ?? humidity.min} min={humidity.min} max={humidity.max} disabled={disabled} dir={dir} onCommit={(v) => run("set_humidity", t("ctl.targetHumidity"), { humidity: v })} format={pct} />
      ) : null}
      {has("set_fan_speed") && fan ? (
        <CommitSlider id={`fan-${idBase}`} label={t("ctl.fanSpeed")} value={num(reported.percentage) ?? 0} min={0} max={100} step={fan.step >= 1 ? fan.step : 1} disabled={disabled} dir={dir} onCommit={(v) => run("set_fan_speed", t("ctl.fanSpeed"), { percentage: Math.round(v) })} format={pct} />
      ) : null}
      {has("set_oscillation") ? (
        <Switch id={`${uid}-osc`} label={t("ctl.oscillate")} checked={reported.oscillating === true} disabled={disabled} onCheckedChange={(v) => run("set_oscillation", t("ctl.oscillate"), { oscillating: v })} />
      ) : null}
      {has("set_preset") && presets.length ? (
        <SelectField id={`${uid}-preset`} label={t("ctl.preset")} value={String(reported.presetMode ?? "")} options={presets} disabled={disabled} onChange={(v) => run("set_preset", t("ctl.preset"), { preset: v })} />
      ) : null}
      {has("set_mode") && modes.length ? (
        <SelectField id={`${uid}-mode`} label={t("ctl.mode")} value={String(reported.mode ?? "")} options={modes} disabled={disabled} onChange={(v) => run("set_mode", t("ctl.mode"), { mode: v })} />
      ) : null}

      {has("set_volume") ? (
        <CommitSlider id={`vol-${idBase}`} label={t("ctl.volume")} value={num(reported.volume) ?? 0} disabled={disabled} dir={dir} onCommit={(v) => run("set_volume", t("ctl.volume"), { volume: v })} format={pct} />
      ) : null}
      {has("set_mute") ? <Switch id={`${uid}-mute`} label={t("ctl.mute")} checked={reported.muted === true} disabled={disabled} onCheckedChange={(v) => run("set_mute", t("ctl.mute"), { muted: v })} /> : null}
      {has("select_source") && sources.length ? (
        <SelectField id={`${uid}-source`} label={t("ctl.source")} value={String(reported.source ?? "")} options={sources} disabled={disabled} onChange={(v) => run("select_source", t("ctl.source"), { source: v })} />
      ) : null}
      {has("select_option") && options.length ? (
        <SelectField id={`${uid}-option`} label={t("ctl.option")} value={String(reported.option ?? "")} options={options} disabled={disabled} onChange={(v) => run("select_option", t("ctl.option"), { option: v })} />
      ) : null}
      {has("set_value") && number ? (
        (number.max - number.min) / number.step <= 1000 ? (
          <CommitSlider id={`num-${idBase}`} label={t("ctl.value")} value={num(reported.value) ?? number.min} min={number.min} max={number.max} step={number.step} disabled={disabled} dir={dir} onCommit={(v) => run("set_value", t("ctl.value"), { value: v })} format={fmtUnit(number.unit)} />
        ) : (
          <StepperCommit id={`${uid}-num`} label={t("ctl.value")} value={num(reported.value)} r={number} disabled={disabled} onCommit={(v) => run("set_value", t("ctl.value"), { value: v })} format={fmtUnit(number.unit)} />
        )
      ) : null}

      {pending ? (
        <Callout tone="danger" title={t("ctl.confirmTitle")} role="alert">
          <p className="mb-2 text-xs">{t("ctl.confirmBody", { action: pending.label, name })}</p>
          {pending.needsPin ? (
            <div className="mb-2 space-y-1">
              <label htmlFor={`${uid}-pin`} className="text-xs font-medium text-ink-100">
                {t("ctl.pin")}
              </label>
              <Input id={`${uid}-pin`} type="password" inputMode="numeric" autoComplete="off" value={pin} maxLength={32} onChange={(e) => setPin(e.target.value)} dir="ltr" className="h-9 max-w-40" />
              <p className="text-[11px] text-ink-300">{t("ctl.pinHint")}</p>
            </div>
          ) : null}
          <div className="flex gap-2">
            <Button
              variant="danger"
              size="sm"
              data-testid={`confirm-${idBase}`}
              disabled={disabled || (pending.needsPin && !/^[A-Za-z0-9*#]{1,32}$/.test(pin))}
              onClick={() => {
                onCommand(pending.command, pending.needsPin ? { ...pending.params, pin } : pending.params, { confirmed: true });
                setPending(null);
                setPin("");
              }}
            >
              {t("ctl.confirm")}
            </Button>
            <Button variant="ghost" size="sm" onClick={() => setPending(null)}>
              {t("hub.card.cancel")}
            </Button>
          </div>
        </Callout>
      ) : null}
    </div>
  );
}
