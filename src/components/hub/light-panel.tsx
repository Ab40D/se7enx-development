"use client";
/**
 * Rich light controls ("RGB CONTROLS"): colour wheel, colour temperature (Cool → Warm), white mode,
 * brightness, effects, presets and custom colours — ONLY what this light supports (from the hub's
 * capabilities/constraints). Every control sends one command per user action. Markers and labels
 * distinguish the user's selection from the colour the device reported.
 */
import { Plus, Sparkles, SunMedium, X } from "lucide-react";
import { useState } from "react";
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { CommitSlider } from "@/components/ui/commit-slider";
import { Switch } from "@/components/ui/primitives";
import type { HubCommand } from "@/lib/hub/contract";
import {
  addCustomColor,
  COLOR_PRESETS,
  hasColourControls,
  hexToRgb,
  kelvinToRgb,
  presetAction,
  presetSwatch,
  rgbToHex,
  type LightFeatures,
  type LightLook,
  type Rgb,
} from "@/lib/hub/light-model";
import { useT } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { ColorWheel } from "./color-wheel";

interface CustomColors {
  colors: string[];
  add: (hex: string) => void;
  remove: (hex: string) => void;
}

/** Custom colours stay in this browser (not secret, not synced). */
export const useCustomColors = create<CustomColors>()(
  persist(
    (set) => ({
      colors: [],
      add: (hex) => set((s) => ({ colors: addCustomColor(s.colors, hex) })),
      remove: (hex) => set((s) => ({ colors: s.colors.filter((c) => c !== hex) })),
    }),
    { name: "se7enx.light.custom.v1", version: 1, storage: createJSONStorage(() => localStorage) },
  ),
);

const CT_TRACK_LTR = "linear-gradient(to right, #cfe4ff, #fff4e6 50%, #ffb46b)";
const CT_TRACK_RTL = "linear-gradient(to left, #cfe4ff, #fff4e6 50%, #ffb46b)";

export type LightSender = (command: HubCommand, params?: Record<string, unknown>) => void;

export function LightPanel({
  idBase,
  features,
  look,
  disabled,
  onCommand,
  requestedRgb,
  showBrightness = true,
  showPower = true,
  className,
}: {
  idBase: string;
  features: LightFeatures;
  /** reliable reported look, or null when the state is unknown */
  look: LightLook | null;
  disabled: boolean;
  onCommand: LightSender;
  /** colour of a command still in flight (drawn as the selection, never as confirmed) */
  requestedRgb?: Rgb | null;
  showBrightness?: boolean;
  showPower?: boolean;
  className?: string;
}) {
  const { t, pct, dir } = useT();
  const f = features;
  const [mode, setMode] = useState<"color" | "white" | null>(null);
  const [picked, setPicked] = useState<Rgb | null>(null);
  const custom = useCustomColors((s) => s.colors);
  const addCustom = useCustomColors((s) => s.add);
  const removeCustom = useCustomColors((s) => s.remove);

  const whiteCapable = f.colorTemp !== null || f.white;
  const reportedMode = look?.mode === "color" ? "color" : look?.mode === "ct" || look?.mode === "white" ? "white" : null;
  const shownMode: "color" | "white" = !f.color ? "white" : !whiteCapable ? "color" : (mode ?? reportedMode ?? "color");
  const confirmedRgb = look?.on ? look.rgb : null;
  const selection = requestedRgb ?? picked ?? confirmedRgb;
  const isOn = look?.on ?? null;

  const sendColor = (rgb: Rgb) => {
    setPicked(rgb);
    onCommand("set_color", { rgb: [...rgb] });
  };

  const presets = COLOR_PRESETS.map((p) => ({ p, action: presetAction(p, f) })).filter((x) => x.action !== null);
  const title = f.color ? t("lighting.title") : t("lighting.titleWhite");

  return (
    <section className={cn("space-y-4", className)} aria-labelledby={`${idBase}-title`} data-testid="light-panel" data-kind={f.kind}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 id={`${idBase}-title`} className="font-mono text-xs font-semibold uppercase tracking-[0.2em] text-ink-200">
          {title}
        </h3>
        <span className="rounded-full border border-ink-600 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-ink-300" data-testid="light-kind">
          {t(`lighting.kind.${f.kind}`)}
        </span>
      </div>

      {!hasColourControls(f) ? (
        <p className="rounded-xl border border-dashed border-ink-600 p-3 text-xs text-ink-300" data-testid="light-no-colour">
          {f.brightness ? t("lighting.onlyDimmable") : t("lighting.onlyOnOff")}
        </p>
      ) : null}

      {f.color && whiteCapable ? (
        <div role="radiogroup" aria-label={t("lighting.mode.label")} className="grid grid-cols-2 gap-1 rounded-xl border border-ink-700 bg-ink-900/60 p-1">
          {(["color", "white"] as const).map((m) => (
            <button
              key={m}
              type="button"
              role="radio"
              aria-checked={shownMode === m}
              data-testid={`light-mode-${m}`}
              onClick={() => setMode(m)}
              className={cn(
                "flex items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60",
                shownMode === m ? "bg-ink-700 text-ink-50 shadow" : "text-ink-300 hover:text-ink-100",
              )}
            >
              {m === "color" ? <Sparkles className="h-3.5 w-3.5" aria-hidden /> : <SunMedium className="h-3.5 w-3.5" aria-hidden />}
              {t(`lighting.mode.${m}`)}
            </button>
          ))}
        </div>
      ) : null}

      {f.color && shownMode === "color" ? <ColorWheel id={`${idBase}-wheel`} value={selection} confirmed={confirmedRgb} disabled={disabled} onCommit={sendColor} /> : null}

      {shownMode === "white" && f.colorTemp ? (
        <div className="space-y-1" data-testid="ct-control">
          <CommitSlider
            id={`${idBase}-ct`}
            testId="ct-slider"
            label={t("lighting.colorTemp")}
            value={look?.kelvin ?? Math.round((f.colorTemp.min + f.colorTemp.max) / 2)}
            min={f.colorTemp.min}
            max={f.colorTemp.max}
            step={50}
            inverted
            hideRange
            trackBackground={dir === "rtl" ? CT_TRACK_RTL : CT_TRACK_LTR}
            disabled={disabled}
            dir={dir}
            onCommit={(v) => onCommand("set_color_temp", { kelvin: v })}
            format={(v) => `${v} K`}
          />
          <div className="flex justify-between text-[10px] font-semibold uppercase tracking-[0.16em] text-ink-400" aria-hidden>
            <span>{t("lighting.cool")}</span>
            <span>{t("lighting.warm")}</span>
          </div>
        </div>
      ) : null}

      {shownMode === "white" && f.white ? (
        <button
          type="button"
          disabled={disabled}
          aria-pressed={look?.mode === "white"}
          onClick={() => onCommand("set_white")}
          data-testid="light-white"
          className="flex w-full items-center justify-center gap-2 rounded-xl border border-ink-600 bg-ink-900/60 px-3 py-2 text-xs font-semibold text-ink-100 hover:border-ink-400 disabled:opacity-40 aria-pressed:border-warm/60 aria-pressed:text-warm"
        >
          <SunMedium className="h-4 w-4" aria-hidden />
          {t("lighting.whiteMode")}
        </button>
      ) : null}

      {showBrightness && f.brightness ? (
        <CommitSlider
          id={`${idBase}-b`}
          testId="light-brightness"
          label={t("lighting.brightness")}
          value={look?.on ? (look.brightness ?? 100) : 0}
          disabled={disabled}
          dir={dir}
          onCommit={(v) => onCommand("set_brightness", { brightness: v })}
          format={pct}
        />
      ) : null}

      {f.effects.length ? (
        <div className="space-y-1.5">
          <label htmlFor={`${idBase}-fx`} className="text-xs font-medium text-ink-200">
            {t("lighting.effect")}
          </label>
          <select
            id={`${idBase}-fx`}
            data-testid="effect-select"
            disabled={disabled}
            value={look?.effect ?? ""}
            onChange={(e) => e.target.value && onCommand("set_effect", { effect: e.target.value })}
            className="h-9 w-full rounded-lg border border-ink-600 bg-ink-900 px-2 text-sm text-ink-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60 disabled:opacity-50"
          >
            <option value="">{look?.effect ? look.effect : t("lighting.effectNone")}</option>
            {f.effects.map((e) => (
              <option key={e} value={e}>
                {e}
              </option>
            ))}
          </select>
        </div>
      ) : null}

      {presets.length ? (
        <div className="space-y-1.5">
          <p className="text-xs font-medium text-ink-200">{t("lighting.presets")}</p>
          <div className="flex flex-wrap gap-1.5" role="group" aria-label={t("lighting.presets")}>
            {presets.map(({ p, action }) => (
              <button
                key={p.id}
                type="button"
                disabled={disabled}
                data-testid={`preset-${p.id}`}
                aria-label={t(`lighting.preset.${p.id}`)}
                title={t(`lighting.preset.${p.id}`)}
                onClick={() => {
                  if (!action) return;
                  if (action.command === "set_color" && p.rgb) setPicked(p.rgb);
                  if (action.command === "set_color_temp") setMode("white");
                  onCommand(action.command, action.params);
                }}
                className="h-8 w-8 rounded-full border border-ink-500 shadow-inner transition-transform hover:scale-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60 disabled:opacity-40"
                style={{ backgroundColor: rgbToHex(presetSwatch(p)) }}
              />
            ))}
          </div>
        </div>
      ) : null}

      {f.color ? (
        <div className="space-y-1.5">
          <p className="text-xs font-medium text-ink-200">{t("lighting.custom")}</p>
          <div className="flex flex-wrap items-center gap-1.5">
            {custom.map((hex) => {
              const rgb = hexToRgb(hex);
              if (!rgb) return null;
              return (
                <span key={hex} className="group relative">
                  <button
                    type="button"
                    disabled={disabled}
                    data-testid={`custom-${hex.slice(1)}`}
                    aria-label={hex}
                    title={hex}
                    onClick={() => sendColor(rgb)}
                    className="h-8 w-8 rounded-full border border-ink-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60 disabled:opacity-40"
                    style={{ backgroundColor: hex }}
                  />
                  <button
                    type="button"
                    onClick={() => removeCustom(hex)}
                    aria-label={t("lighting.removeCustom", { color: hex })}
                    className="absolute -end-1 -top-1 hidden h-4 w-4 items-center justify-center rounded-full bg-ink-950 text-ink-200 ring-1 ring-ink-500 group-focus-within:flex group-hover:flex"
                  >
                    <X className="h-2.5 w-2.5" aria-hidden />
                  </button>
                </span>
              );
            })}
            <button
              type="button"
              disabled={!selection}
              onClick={() => selection && addCustom(rgbToHex(selection))}
              data-testid="custom-save"
              aria-label={t("lighting.saveCustom")}
              title={t("lighting.saveCustom")}
              className="flex h-8 w-8 items-center justify-center rounded-full border border-dashed border-ink-400 text-ink-200 hover:border-accent hover:text-accent disabled:opacity-40"
            >
              <Plus className="h-4 w-4" aria-hidden />
            </button>
          </div>
          {custom.length === 0 ? <p className="text-[11px] text-ink-400">{t("lighting.customEmpty")}</p> : null}
        </div>
      ) : null}

      {showPower && f.onOff ? (
        <Switch
          id={`${idBase}-power`}
          checked={isOn === true}
          disabled={disabled}
          onCheckedChange={(v) => onCommand(v ? "turn_on" : "turn_off")}
          label={isOn === null ? `${t("home.status.on")} / ${t("home.status.off")}` : isOn ? t("home.status.on") : t("home.status.off")}
          description={isOn === null ? t("lighting.notReported") : undefined}
        />
      ) : null}
    </section>
  );
}

/** Swatch colour for a requested command (colour or white temperature), for the "Requested" card. */
export function requestedSwatch(req: { rgb?: Rgb; kelvin?: number } | undefined): string | null {
  if (req?.rgb) return rgbToHex(req.rgb);
  if (req?.kelvin) return rgbToHex(kelvinToRgb(req.kelvin));
  return null;
}
