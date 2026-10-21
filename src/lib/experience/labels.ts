import { colorName, levelName, rgbToHex, whiteName, type LookMode, type Rgb } from "@/lib/hub/light-model";
import type { MessageKey, Vars } from "@/lib/i18n/core";
import type { ExecState, ExperienceCommand } from "./store";

/** Dictionary key for every execution state (UI-independent; icons/tones live in the components). */
export const EXEC_KEY: Record<ExecState, MessageKey> = {
  pending: "exec.pending",
  executing: "exec.executing",
  accepted: "exec.accepted",
  confirmed: "exec.confirmed",
  simulated: "exec.simulated",
  already: "exec.already",
  failed: "exec.failed",
  timeout: "exec.timeout",
  unknown: "exec.unknown",
  offline: "exec.offline",
  blocked: "exec.blocked",
};

type T = (key: MessageKey, vars?: Vars) => string;

/** Localised name of a colour ("Cyan"), for labels and spoken answers. */
export function colourLabel(rgb: Rgb, t: T): string {
  return t(`lighting.color.${colorName(rgb)}`);
}

/** Localised label of an experience command ("Colour Cyan", "Brightness 40%"). */
export function commandLabel(c: ExperienceCommand, t: T, pct: (v: number) => string): string {
  switch (c.kind) {
    case "set_brightness":
      return t("cmd.set_brightness", { value: pct(c.value) });
    case "adjust_brightness":
      return c.delta >= 0 ? t("cmd.brighter", { value: pct(c.delta) }) : t("cmd.dimmer", { value: pct(-c.delta) });
    case "set_color":
      return t("cmd.set_color", { value: `${colourLabel(c.rgb, t)} (${rgbToHex(c.rgb)})` });
    case "set_color_temp":
      return t("cmd.set_color_temp", { value: `${Math.round(c.kelvin)} K` });
    case "set_effect":
      return t("cmd.set_effect", { value: c.effect });
    default:
      return t(`cmd.${c.kind}`);
  }
}

export interface LightDescription {
  on: boolean | null;
  brightness: number | null;
  rgb?: Rgb | null;
  kelvin?: number | null;
  effect?: string | null;
  white?: boolean;
  mode?: LookMode;
}

/** "Cyan • Bright • 78%", "Warm white 2700 K • Dim • 20%", "Off". */
export function describeLight(x: LightDescription, t: T, pct: (v: number) => string): string {
  if (x.on === false) return t("light.off");
  const parts: string[] = [];
  if (x.rgb) parts.push(colourLabel(x.rgb, t));
  else if (x.kelvin) parts.push(`${t(`lighting.white.${whiteName(x.kelvin)}`)} ${Math.round(x.kelvin)} K`);
  else if (x.white || x.mode === "white") parts.push(t("lighting.mode.white"));
  if (x.effect) parts.push(x.effect);
  if (x.brightness !== null && x.brightness > 0) parts.push(`${t(`lighting.level.${levelName(x.brightness)}`)} • ${pct(x.brightness)}`);
  if (!parts.length && x.on) parts.push(t("light.on"));
  return parts.join(" • ");
}
