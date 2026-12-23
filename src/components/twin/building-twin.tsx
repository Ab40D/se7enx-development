"use client";

/**
 * 2D digital twin: every floor and room of the building model with the REPORTED state of its
 * devices. Light glow uses the reported colour; unknown or offline state is never drawn as on.
 * Lights, plugs and fans can be switched from the plan; everything else opens its device card.
 */
import { Activity, Blinds, Boxes, Fan, Flame, Lightbulb, Lock, LockOpen, Plug, Shield, ShieldAlert, Thermometer } from "lucide-react";
import { createElement, useEffect, useState } from "react";
import { useBuilding } from "@/lib/core/building-store";
import { useAuth, useCan } from "@/lib/core/auth-store";
import { cardStatus, glowOf, hasAlert, keyMetric } from "@/lib/home/dashboard-model";
import type { HubDevice } from "@/lib/hub/contract";
import { useHub } from "@/lib/hub/hub-store";
import { useT } from "@/lib/i18n";
import { cn } from "@/lib/utils";

const SWITCHABLE = new Set(["light", "outlet", "switch", "fan"]);

function deviceIcon(d: HubDevice, className: string) {
  const Icon = iconType(d);
  return createElement(Icon, { className, "aria-hidden": true });
}

function iconType(d: HubDevice) {
  switch (d.type) {
    case "light":
      return Lightbulb;
    case "outlet":
    case "switch":
      return Plug;
    case "cover":
      return Blinds;
    case "climate":
      return Thermometer;
    case "fan":
      return Fan;
    case "lock":
      return d.state.reported.lockState === "locked" ? Lock : LockOpen;
    case "alarm":
      return d.state.reported.alarmState === "disarmed" ? Shield : ShieldAlert;
    case "sensor":
      return d.meta.deviceClass === "smoke" ? Flame : Activity;
    default:
      return Boxes;
  }
}

function Marker({ d, onOpen, canControl }: { d: HubDevice; onOpen: (id: string) => void; canControl: boolean }) {
  const { t, pct } = useT();
  const command = useHub((s) => s.command);
  const status = cardStatus(d);
  const glow = glowOf(d);
  const metric = keyMetric(d);
  const alert = hasAlert(d) || (d.type === "sensor" && d.meta.deviceClass === "smoke" && d.state.reported.on === true);
  const toggles = canControl && d.controlAllowed && SWITCHABLE.has(d.type) && (status === "on" || status === "off");
  const value = metric && d.type !== "outlet" ? (metric.unit === "%" ? pct(metric.value) : `${metric.value}${metric.unit ? ` ${metric.unit}` : ""}`) : null;
  return (
    <button
      type="button"
      onClick={() => (toggles ? void command(d.id, status === "on" ? "turn_off" : "turn_on") : onOpen(d.id))}
      aria-pressed={toggles ? status === "on" : undefined}
      aria-label={`${d.name}: ${t(`home.status.${status}`)}${value ? `, ${value}` : ""}`}
      title={d.name}
      data-testid={`twin-${d.id}`}
      data-status={status}
      className={cn(
        "flex min-h-9 items-center gap-1.5 rounded-lg border border-ink-700 bg-ink-950/80 px-2 text-[11px] text-ink-200 transition-[box-shadow,border-color,color] duration-500 hover:border-ink-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent",
        alert && "animate-pulse border-danger text-danger",
      )}
      style={glow && !alert ? { borderColor: glow, color: glow, boxShadow: `0 0 16px -4px ${glow}` } : undefined}
    >
      {deviceIcon(d, "h-4 w-4 shrink-0")}
      {value ? (
        <span className="font-mono tabular-nums" dir="ltr">
          {value}
        </span>
      ) : null}
      {d.type === "cover" && typeof d.state.reported.position === "number" ? (
        <span aria-hidden className="h-1 w-8 overflow-hidden rounded bg-ink-700">
          <span className="block h-full bg-[#f5b84b] transition-[width] duration-500" style={{ width: `${d.state.reported.position}%` }} />
        </span>
      ) : null}
    </button>
  );
}

export function BuildingTwin({ onOpen }: { onOpen: (id: string) => void }) {
  const { t } = useT();
  const [floorFilter, setFloorFilter] = useState<string>("all");
  const [focusedRoom, setFocusedRoom] = useState<string | null>(null);
  const snapshot = useBuilding((s) => s.snapshot);
  const signedIn = useAuth((s) => s.status === "signed_in");
  const canView = useCan("building.view");
  const canControl = useCan("device.control");
  const devices = useHub((s) => s.devices);

  useEffect(() => {
    if (signedIn && canView && !useBuilding.getState().snapshot) void useBuilding.getState().load();
  }, [signedIn, canView]);

  if (!signedIn || !snapshot) return null;
  const inRoom = (roomId: string) => Object.values(devices).filter((d) => d.metadata.roomId === roomId && !d.hidden);
  if (!snapshot.rooms.some((r) => inRoom(r.id).length)) return null;
  const floors = [...snapshot.floors].sort((a, b) => b.level - a.level);

  return (
    <section aria-label={t("twin.title")} className="rounded-3xl border border-ink-700/80 bg-ink-950/60 p-3 sm:p-4" data-testid="building-twin">
      <h3 className="font-mono text-xs font-semibold uppercase tracking-[0.2em] text-ink-100">{t("twin.title")}</h3>
      <p className="mt-1 text-[11px] text-ink-400">{t("twin.hint")}</p>
      <div className="mt-3 flex flex-wrap gap-1.5" role="group" aria-label={t("twin.title")}>
        <button type="button" aria-pressed={floorFilter === "all"} onClick={() => setFloorFilter("all")}
          className={cn("rounded-lg border px-2.5 py-1 text-[11px] font-semibold", floorFilter === "all" ? "border-accent bg-accent/10 text-accent" : "border-ink-600 text-ink-200")}>
          {t("twin.allFloors")}
        </button>
        {floors.map((f) => (
          <button key={f.id} type="button" aria-pressed={floorFilter === f.id} onClick={() => setFloorFilter(f.id)} dir="auto"
            className={cn("rounded-lg border px-2.5 py-1 text-[11px] font-semibold", floorFilter === f.id ? "border-accent bg-accent/10 text-accent" : "border-ink-600 text-ink-200")}>
            {f.name}
          </button>
        ))}
      </div>
      <div className="mt-3 space-y-3">
        {floors.filter((f) => floorFilter === "all" || f.id === floorFilter).map((floor) => {
          const rooms = snapshot.rooms.filter((r) => r.floorId === floor.id);
          if (!rooms.length) return null;
          return (
            <div key={floor.id}>
              <h4 className="mb-1 text-[11px] font-semibold uppercase tracking-[0.18em] text-ink-400" dir="auto">
                {floor.name}
              </h4>
              <ul className="grid grid-cols-1 gap-1 rounded-xl border-2 border-ink-600 bg-ink-600/40 p-1 min-[480px]:grid-cols-2 lg:grid-cols-4">
                {rooms.map((room) => {
                  const list = inRoom(room.id);
                  const lit = list.filter((d) => d.type === "light" && cardStatus(d) === "on");
                  const glow = lit[0] ? glowOf(lit[0]) : null;
                  const level = lit.length ? Math.max(...lit.map((d) => Number(d.state.reported.brightness) || 100)) / 100 : 0;
                  return (
                    <li
                      key={room.id}
                      data-testid={`room-${room.id}`}
                      data-lit={lit.length > 0}
                      data-focused={focusedRoom === room.id}
                      className={cn("relative min-h-28 overflow-hidden rounded-lg bg-ink-900 p-2 transition-shadow lg:last:odd:col-span-2", focusedRoom === room.id && "shadow-[0_0_0_2px_var(--color-accent)]")}
                    >
                      <span
                        aria-hidden
                        className="pointer-events-none absolute inset-0 transition-opacity duration-700"
                        style={{ opacity: glow ? 0.12 + level * 0.3 : 0, background: glow ? `radial-gradient(circle at 50% 30%, ${glow}, transparent 75%)` : undefined }}
                      />
                      <button type="button" onClick={() => setFocusedRoom(focusedRoom === room.id ? null : room.id)}
                        aria-pressed={focusedRoom === room.id}
                        className="relative rounded text-start text-xs font-semibold text-ink-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60" dir="auto">
                        {room.name}
                      </button>
                      <div className="relative mt-2 flex flex-wrap gap-1.5">
                        {list
                          .filter((d) => d.type !== "scene")
                          .map((d) => (
                            <Marker key={d.id} d={d} onOpen={onOpen} canControl={canControl} />
                          ))}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
          );
        })}
      </div>
    </section>
  );
}
