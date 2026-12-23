/**
 * Building Health + Energy model: pure derivations from hub-reported data only.
 *
 * Nothing here invents measurements: power is the sum of what devices *report* right now,
 * "stale" means a device has not reported within the threshold, and issues are exactly the
 * offline devices, active alarms, failed integrations and sensors that stopped reporting.
 */
import type { HubDevice } from "@/lib/hub/contract";
import { cardStatus } from "./dashboard-model";

export interface HealthIssue {
  severity: "critical" | "warning" | "info";
  kind: "alarm" | "offline" | "stale" | "integration";
  subject: string;
  detail: string;
}

export interface BuildingHealth {
  total: number;
  online: number;
  offline: number;
  lightsOn: number;
  coversOpen: number;
  /** Sum of currently reported power (W) across power sensors and outlets; null if nothing reports power. */
  powerW: number | null;
  powerDevices: { id: string; name: string; watts: number }[];
  temperatures: { id: string; name: string; value: number; unit: string }[];
  issues: HealthIssue[];
}

export const STALE_MS = 30 * 60 * 1000;

function num(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

export function buildHealth(
  devices: HubDevice[],
  integrations: { name: string; state: string; detail: string }[],
  now: number,
): BuildingHealth {
  const visible = devices.filter((d) => !d.hidden);
  const issues: HealthIssue[] = [];
  const powerDevices: BuildingHealth["powerDevices"] = [];
  const temperatures: BuildingHealth["temperatures"] = [];
  let lightsOn = 0;
  let coversOpen = 0;
  let offline = 0;

  for (const d of visible) {
    const status = cardStatus(d);
    const reported = d.state.reported;
    if (d.connection.status !== "online" && d.connection.status !== "unknown") {
      offline++;
      issues.push({ severity: "warning", kind: "offline", subject: d.name, detail: d.connection.lastError?.message ?? d.connection.status });
    } else if (d.state.reportedAt) {
      const age = now - Date.parse(d.state.reportedAt);
      if (Number.isFinite(age) && age > STALE_MS && d.type === "sensor") {
        issues.push({ severity: "info", kind: "stale", subject: d.name, detail: `no report for ${Math.round(age / 60000)} min` });
      }
    }
    if (d.type === "light" && status === "on") lightsOn++;
    if (d.type === "cover" && (num(reported.position) ?? 0) > 0) coversOpen++;
    if (d.type === "sensor" && d.meta.deviceClass === "smoke" && reported.on === true) {
      issues.push({ severity: "critical", kind: "alarm", subject: d.name, detail: "smoke reported" });
    }
    if (d.type === "alarm" && typeof reported.alarmState === "string" && reported.alarmState.startsWith("triggered")) {
      issues.push({ severity: "critical", kind: "alarm", subject: d.name, detail: reported.alarmState });
    }
    // Reported power: dedicated power sensors and outlets/switches that report watts.
    const watts = d.type === "sensor" && d.meta.deviceClass === "power" ? num(reported.value) : d.type === "outlet" || d.type === "switch" ? num(reported.power) : null;
    if (watts !== null) powerDevices.push({ id: d.id, name: d.name, watts });
    const temp = d.type === "sensor" && d.meta.deviceClass === "temperature" ? num(reported.value) : d.type === "climate" ? num(reported.currentTemperature) : null;
    if (temp !== null) temperatures.push({ id: d.id, name: d.name, value: temp, unit: typeof reported.unit === "string" ? reported.unit : "°C" });
  }

  for (const i of integrations) {
    if (i.state === "error" || i.state === "auth_failed" || i.state === "disconnected") {
      issues.push({ severity: "warning", kind: "integration", subject: i.name, detail: i.detail || i.state });
    }
  }

  const severityRank = { critical: 0, warning: 1, info: 2 } as const;
  issues.sort((a, b) => severityRank[a.severity] - severityRank[b.severity]);

  return {
    total: visible.length,
    online: visible.length - offline,
    offline,
    lightsOn,
    coversOpen,
    powerW: powerDevices.length ? powerDevices.reduce((sum, d) => sum + d.watts, 0) : null,
    powerDevices: powerDevices.sort((a, b) => b.watts - a.watts),
    temperatures,
    issues,
  };
}
