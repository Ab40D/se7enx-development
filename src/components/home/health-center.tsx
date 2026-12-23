"use client";

/**
 * Building Health + Energy centre: a single honest overview derived only from hub-reported
 * data — offline devices, active alarms, failed integrations, stale sensors, currently
 * measured power and room temperatures — plus a per-device timeline (commands and outcomes).
 * Demo values are the simulated hub's reported values; nothing is invented or extrapolated.
 */
import { Activity, AlertTriangle, Clock3, HeartPulse, Thermometer, WifiOff, Zap } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Badge, Card, CardHeader } from "@/components/ui/primitives";
import { describeError } from "@/lib/adapters/types";
import type { TimelineEntry } from "@/lib/bridge/client";
import { hubClient, useHub } from "@/lib/hub/hub-store";
import { buildHealth } from "@/lib/home/health-model";
import { useT } from "@/lib/i18n";
import { cn } from "@/lib/utils";


export function HealthCenter() {
  const { t, locale } = useT();
  const devices = useHub((s) => s.devices);
  const order = useHub((s) => s.order);
  const integrations = useHub((s) => s.integrations);
  const status = useHub((s) => s.status);
  const [now, setNow] = useState(() => Date.now());
  const [deviceId, setDeviceId] = useState("");
  const [entries, setEntries] = useState<TimelineEntry[]>([]);
  const [timelineError, setTimelineError] = useState<string | null>(null);

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(id);
  }, []);

  const list = useMemo(() => order.flatMap((id) => (devices[id] ? [devices[id]] : [])), [devices, order]);
  const health = useMemo(() => buildHealth(list, integrations, now), [list, integrations, now]);

  useEffect(() => {
    if (!deviceId || status !== "ready") return;
    let live = true;
    void hubClient()
      .deviceTimeline(deviceId)
      .then((r) => { if (live) { setEntries(r.entries); setTimelineError(null); } })
      .catch((err) => { if (live) { setEntries([]); setTimelineError(describeError(err).message); } });
    return () => { live = false; };
  }, [deviceId, status, list]);

  if (status !== "ready" || list.length === 0) return null;

  const when = (at: number | string) => {
    const d = typeof at === "number" ? new Date(at * 1000) : new Date(at);
    return Number.isNaN(d.getTime()) ? "" : d.toLocaleString(locale, { hour12: false });
  };

  return (
    <Card data-testid="health-center">
      <CardHeader title={t("health.title")} subtitle={t("health.subtitle")} icon={<HeartPulse className="h-4 w-4" />} />
      <div className="grid gap-3 p-4 pt-0 lg:grid-cols-[1fr_1fr]">
        <div className="space-y-3">
          <ul className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
            <li className="rounded-xl border border-ink-700 bg-ink-900/50 p-2.5">
              <p className="flex items-center gap-1 text-ink-400"><Activity className="h-3.5 w-3.5" aria-hidden /> {t("health.online")}</p>
              <p className="mt-1 font-mono text-lg text-ink-50" data-testid="health-online">{health.online}/{health.total}</p>
            </li>
            <li className="rounded-xl border border-ink-700 bg-ink-900/50 p-2.5">
              <p className="flex items-center gap-1 text-ink-400"><WifiOff className="h-3.5 w-3.5" aria-hidden /> {t("health.offline")}</p>
              <p className={cn("mt-1 font-mono text-lg", health.offline ? "text-danger" : "text-ink-50")} data-testid="health-offline">{health.offline}</p>
            </li>
            <li className="rounded-xl border border-ink-700 bg-ink-900/50 p-2.5">
              <p className="flex items-center gap-1 text-ink-400"><Zap className="h-3.5 w-3.5" aria-hidden /> {t("health.powerNow")}</p>
              <p className="mt-1 font-mono text-lg text-ink-50" dir="ltr" data-testid="health-power">{health.powerW !== null ? `${Math.round(health.powerW)} W` : "—"}</p>
            </li>
            <li className="rounded-xl border border-ink-700 bg-ink-900/50 p-2.5">
              <p className="flex items-center gap-1 text-ink-400"><Thermometer className="h-3.5 w-3.5" aria-hidden /> {t("health.temperatures")}</p>
              <p className="mt-1 truncate font-mono text-sm text-ink-50" dir="ltr">
                {health.temperatures.slice(0, 2).map((x) => `${x.value}${x.unit}`).join(" · ") || "—"}
              </p>
            </li>
          </ul>
          {health.powerDevices.length ? (
            <ul className="space-y-1 text-xs text-ink-300" data-testid="health-power-devices">
              {health.powerDevices.slice(0, 4).map((d) => (
                <li key={d.id} className="flex justify-between gap-2"><span dir="auto">{d.name}</span><span className="font-mono" dir="ltr">{Math.round(d.watts)} W</span></li>
              ))}
            </ul>
          ) : <p className="text-xs text-ink-400">{t("health.noPower")}</p>}
          <div>
            <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-ink-300">
              <AlertTriangle className="h-3.5 w-3.5" aria-hidden /> {t("health.issues")}
            </h3>
            {health.issues.length === 0 ? (
              <p className="mt-1 text-xs text-ok" data-testid="health-no-issues">{t("health.noIssues")}</p>
            ) : (
              <ul className="mt-1.5 space-y-1.5" data-testid="health-issues">
                {health.issues.slice(0, 6).map((issue, i) => (
                  <li key={i} className={cn("flex items-start justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-xs",
                    issue.severity === "critical" ? "border-danger/50 text-danger" : issue.severity === "warning" ? "border-warn/50 text-warn" : "border-ink-700 text-ink-200")}>
                    <span dir="auto">{issue.subject}</span>
                    <span className="shrink-0 text-[10px] opacity-80" dir="auto">{issue.detail}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
        <div>
          <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-ink-300">
            <Clock3 className="h-3.5 w-3.5" aria-hidden /> {t("health.timeline")}
          </h3>
          <select aria-label={t("health.timeline")} value={deviceId} onChange={(e) => setDeviceId(e.target.value)}
            className="mt-1.5 w-full rounded-lg border border-ink-600 bg-ink-900 px-2 py-1.5 text-sm text-ink-100" data-testid="timeline-device">
            <option value="">—</option>
            {list.map((d) => (d ? <option key={d.id} value={d.id}>{d.name}</option> : null))}
          </select>
          {timelineError ? <p className="mt-2 text-xs text-warn">{timelineError}</p> : null}
          {deviceId && !timelineError && entries.length === 0 ? <p className="mt-2 text-xs text-ink-400">{t("health.timelineEmpty")}</p> : null}
          <ol className="mt-2 max-h-56 space-y-1 overflow-y-auto" data-testid="device-timeline">
            {entries.slice(0, 12).map((e) => (
              <li key={String(e.id)} className="rounded-lg border border-ink-700/70 px-2.5 py-1.5 text-[11px] text-ink-200">
                <span className="font-mono text-ink-400" dir="ltr">{when(e.at)}</span>{" "}
                <Badge tone={e.outcome === "failed" || e.outcome === "denied" ? "danger" : "neutral"}>{e.outcome}</Badge>{" "}
                <span className="font-mono" dir="ltr">{e.action}</span>
                {typeof e.details.command === "string" ? <span className="font-mono" dir="ltr"> · {e.details.command}</span> : null}
                {e.actor ? <span className="text-ink-400" dir="auto"> · {e.actor}</span> : null}
              </li>
            ))}
          </ol>
        </div>
      </div>
    </Card>
  );
}
