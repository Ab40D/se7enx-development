"use client";
/**
 * HSV colour wheel (hue = angle, saturation = radius). The selection is local while the user drags
 * or uses the arrow keys; ONE colour is committed on release / Enter — never a command per pixel.
 *
 * Two markers: the user's selection and the colour the device REPORTED (confirmed). They are
 * different things and are drawn differently.
 */
import { useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { hsvToRgb, rgbToHex, rgbToHsv, type Rgb } from "@/lib/hub/light-model";
import { useT } from "@/lib/i18n";
import { cn } from "@/lib/utils";

interface Hs {
  h: number;
  s: number;
}

const WHEEL_BG =
  "radial-gradient(circle closest-side, #ffffff 0%, rgba(255,255,255,0.85) 12%, rgba(255,255,255,0) 100%), conic-gradient(from 0deg, #ff0000, #ffff00, #00ff00, #00ffff, #0000ff, #ff00ff, #ff0000)";

function place(hs: Hs) {
  const a = (hs.h * Math.PI) / 180;
  return { left: `${50 + Math.sin(a) * hs.s * 50}%`, top: `${50 - Math.cos(a) * hs.s * 50}%` };
}

export function ColorWheel({
  id,
  value,
  confirmed,
  disabled,
  onCommit,
  className,
}: {
  id: string;
  /** colour the selection marker starts from (last selection, else the reported colour) */
  value: Rgb | null;
  /** colour reported by the device, null when unknown/off */
  confirmed: Rgb | null;
  disabled?: boolean;
  onCommit: (rgb: Rgb) => void;
  className?: string;
}) {
  const { t } = useT();
  const ref = useRef<HTMLDivElement>(null);
  const [live, setLive] = useState<Hs | null>(null);
  const base = value ? rgbToHsv(value) : null;
  const sel: Hs | null = live ?? (base ? { h: base.h, s: base.s } : null);
  const conf = confirmed ? rgbToHsv(confirmed) : null;

  const fromPoint = (x: number, y: number): Hs | null => {
    const el = ref.current;
    if (!el) return null;
    const r = el.getBoundingClientRect();
    const dx = x - (r.left + r.width / 2);
    const dy = y - (r.top + r.height / 2);
    return { h: ((Math.atan2(dx, -dy) * 180) / Math.PI + 360) % 360, s: Math.min(1, Math.hypot(dx, dy) / (r.width / 2)) };
  };
  const commit = (hs: Hs) => {
    setLive(null);
    onCommit(hsvToRgb(hs.h, hs.s, 1));
  };

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (disabled) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setLive(fromPoint(e.clientX, e.clientY));
  };
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (disabled || live === null || !e.currentTarget.hasPointerCapture(e.pointerId)) return;
    setLive(fromPoint(e.clientX, e.clientY));
  };
  const onPointerUp = (e: PointerEvent<HTMLDivElement>) => {
    if (disabled || live === null) return;
    const hs = fromPoint(e.clientX, e.clientY) ?? live;
    commit(hs);
  };
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (disabled) return;
    const cur = sel ?? { h: 0, s: 1 };
    const step = e.shiftKey ? 15 : 5;
    let next: Hs | null = null;
    if (e.key === "ArrowRight") next = { ...cur, h: (cur.h + step) % 360 };
    else if (e.key === "ArrowLeft") next = { ...cur, h: (cur.h - step + 360) % 360 };
    else if (e.key === "ArrowUp") next = { ...cur, s: Math.min(1, cur.s + step / 100) };
    else if (e.key === "ArrowDown") next = { ...cur, s: Math.max(0, cur.s - step / 100) };
    else if ((e.key === "Enter" || e.key === " ") && live) {
      e.preventDefault();
      commit(live);
      return;
    } else if (e.key === "Escape") {
      setLive(null);
      return;
    }
    if (next) {
      e.preventDefault();
      setLive(next);
    }
  };

  const valueText = sel ? t("lighting.wheelValue", { hue: Math.round(sel.h), sat: Math.round(sel.s * 100) }) : t("lighting.colorUnknown");
  const selHex = sel ? rgbToHex(hsvToRgb(sel.h, sel.s, 1)) : null;

  return (
    <div className={cn("flex flex-col items-center gap-2", className)}>
      <div
        ref={ref}
        id={id}
        role="slider"
        tabIndex={disabled ? -1 : 0}
        aria-label={t("lighting.wheel")}
        aria-valuemin={0}
        aria-valuemax={359}
        aria-valuenow={sel ? Math.round(sel.h) : undefined}
        aria-valuetext={valueText}
        aria-describedby={`${id}-hint`}
        aria-disabled={disabled || undefined}
        data-testid="color-wheel"
        dir="ltr"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={() => setLive(null)}
        onKeyDown={onKeyDown}
        onBlur={() => setLive(null)}
        className={cn(
          "relative aspect-square w-full max-w-[15rem] touch-none select-none rounded-full shadow-[0_0_0_1px_rgb(255_255_255/0.08),0_0_40px_-8px_rgb(56_217_245/0.35)] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-accent/40",
          disabled ? "cursor-not-allowed opacity-45 grayscale-[35%]" : "cursor-crosshair",
        )}
        style={{ background: WHEEL_BG }}
      >
        {conf && confirmed ? (
          <span
            aria-hidden
            title={t("lighting.confirmedMarker")}
            data-testid="wheel-confirmed"
            className="pointer-events-none absolute h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-ink-950 shadow-[0_0_0_2px_#fff]"
            style={{ ...place(conf), backgroundColor: rgbToHex(confirmed) }}
          />
        ) : null}
        {sel && selHex ? (
          <span
            aria-hidden
            data-testid="wheel-selected"
            className={cn(
              "pointer-events-none absolute h-7 w-7 -translate-x-1/2 -translate-y-1/2 rounded-full border-[3px] border-white shadow-[0_0_0_1px_rgb(0_0_0/0.5),0_4px_14px_rgb(0_0_0/0.45)]",
              live && "scale-110",
            )}
            style={{ ...place(sel), backgroundColor: selHex }}
          />
        ) : null}
      </div>
      <p id={`${id}-hint`} className="max-w-[16rem] text-center text-[11px] leading-snug text-ink-400">
        {t("lighting.wheelHint")}
      </p>
      <p className="flex items-center gap-3 text-[11px] text-ink-300" aria-hidden>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-3 w-3 rounded-full border-2 border-white" /> {t("lighting.selectedMarker")}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full border-2 border-ink-950 shadow-[0_0_0_2px_#fff]" /> {t("lighting.confirmedMarker")}
        </span>
      </p>
    </div>
  );
}
