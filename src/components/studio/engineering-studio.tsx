"use client";

/**
 * SE7ENX Engineering Studio — the professional workspace inside SE7ENX.
 *
 * KNX: group-address project editor (validated, CSV interchange, stored in this browser),
 * a group monitor and a DPT test console. Zigbee / Matter: full commissioning *demonstrations*
 * in the public demo (clearly labelled simulated, time-limited pairing, nothing is registered
 * on any real network), and honest status on a real hub — SE7ENX reaches Zigbee devices today
 * through Zigbee2MQTT/MQTT or Home Assistant, and does not claim a native Matter controller
 * until one is implemented and tested (see docs/MATTER_INTEGRATION.md).
 *
 * SE7ENX does not replace ETS: device parameter programming and application downloads remain
 * official ETS / manufacturer workflows (docs/KNX_ENGINEERING.md).
 */
import { Activity, Cable, Download, FlaskConical, Radio, ScanSearch, Upload, Wrench, Zap } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Badge, Callout, Card, CardHeader, Input, Label } from "@/components/ui/primitives";
import { DEMO } from "@/lib/demo/config";
import { hubClient, useHub } from "@/lib/hub/hub-store";
import type { Automation } from "@/lib/hub/automation-contract";
import { useBuilding } from "@/lib/core/building-store";
import { useT } from "@/lib/i18n";
import { byteToPercent, decodeOnOff, encodeOnOff, percentToByte, type DptId } from "@/lib/knx/dpt";
import { parseGroupAddress } from "@/lib/knx/group-address";
import { EXAMPLE_PROJECT, projectFromCsv, projectToCsv, STUDIO_DPTS, validateProject, type GaMapping } from "@/lib/studio/knx-project";
import { cn } from "@/lib/utils";

type Section = "knx" | "monitor" | "zigbee" | "matter" | "compatibility";
const STORAGE_KEY = "se7enx.knx-project.v1";

interface Telegram {
  at: string;
  source: string;
  destination: string;
  type: string;
  payload: string;
  decoded: string;
  dpt: string;
}

const COMPATIBILITY: { protocol: string; device: string; capabilities: string; status: string; note: string }[] = [
  { protocol: "KNX", device: "Switching / dimming actuators", capabilities: "on/off, brightness (per mapping)", status: "fake-tested", note: "Explicit GA + DPT mapping and allowlist required; not yet validated on physical bus." },
  { protocol: "MQTT", device: "Generic MQTT + Zigbee2MQTT-style lights", capabilities: "on/off, brightness, colour where reported", status: "fake-tested", note: "Discovery proposals must be adopted by a user." },
  { protocol: "Zigbee", device: "Via Zigbee2MQTT (MQTT) or Home Assistant", capabilities: "Depends on the device and bridge", status: "via integration", note: "No native coordinator stack in the hub yet — see docs/ZIGBEE_INTEGRATION.md." },
  { protocol: "Matter", device: "—", capabilities: "—", status: "planned", note: "No native Matter controller yet. Commissioning UI here is a labelled simulation in demo mode only." },
  { protocol: "Shelly", device: "Gen1 + Gen2+ (local IP)", capabilities: "on/off, power where reported", status: "fake-tested", note: "Local network only." },
  { protocol: "Home Assistant", device: "Every exposed domain", capabilities: "Capability-driven per entity", status: "fake-tested", note: "Server-side token on the hub; tested against a mock." },
  { protocol: "Simulated", device: "SE7ENX demo devices", capabilities: "Lights, covers, HVAC, sensors, scenes", status: "simulated", note: "Demo only; never merged into a real building." },
];

export function EngineeringStudio() {
  const { t } = useT();
  const [section, setSection] = useState<Section>("knx");
  const sections: { id: Section; label: string }[] = [
    { id: "knx", label: t("studio.knx") },
    { id: "monitor", label: t("studio.monitor") },
    { id: "zigbee", label: "Zigbee" },
    { id: "matter", label: "Matter" },
    { id: "compatibility", label: t("studio.compatibility") },
  ];
  return (
    <div className="space-y-4" data-testid="engineering-studio">
      <Card>
        <CardHeader title={t("studio.title")} subtitle={t("studio.subtitle")} icon={<Wrench className="h-4 w-4" />} />
        <div className="p-4 pt-0">
          {DEMO ? <Callout tone="sim">{t("studio.demoNote")}</Callout> : <Callout tone="warn">{t("studio.etsNote")}</Callout>}
          <div className="mt-3 flex flex-wrap gap-1.5" role="tablist" aria-label={t("studio.title")}>
            {sections.map((s) => (
              <button key={s.id} type="button" role="tab" aria-selected={section === s.id} data-testid={`studio-tab-${s.id}`}
                onClick={() => setSection(s.id)}
                className={cn("rounded-lg border px-3 py-1.5 text-xs font-semibold", section === s.id ? "border-accent bg-accent/10 text-accent" : "border-ink-600 text-ink-200 hover:text-ink-50")}>
                {s.label}
              </button>
            ))}
          </div>
        </div>
      </Card>
      {section === "knx" ? <KnxWorkspace /> : null}
      {section === "monitor" ? <GroupMonitor /> : null}
      {section === "zigbee" ? <ZigbeeWorkspace /> : null}
      {section === "matter" ? <MatterWorkspace /> : null}
      {section === "compatibility" ? <CompatibilityCatalogue /> : null}
    </div>
  );
}

function loadProject(): GaMapping[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return JSON.parse(raw) as GaMapping[];
  } catch { /* fall through to the example project */ }
  return EXAMPLE_PROJECT;
}

function KnxWorkspace() {
  const { t } = useT();
  const devices = useHub((s) => s.devices);
  const [rows, setRows] = useState<GaMapping[]>(EXAMPLE_PROJECT);
  const [hydrated, setHydrated] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const id = setTimeout(() => { setRows(loadProject()); setHydrated(true); }, 0);
    return () => clearTimeout(id);
  }, []);
  useEffect(() => {
    if (!hydrated) return;
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(rows)); } catch { /* private mode */ }
  }, [rows, hydrated]);

  const deviceList = useMemo(() => Object.values(devices), [devices]);
  const issues = useMemo(() => validateProject(rows, new Set(deviceList.map((d) => d.id))), [rows, deviceList]);
  const issueFor = (id: string) => issues.filter((i) => i.rowId === id).map((i) => i.message).join(" ");
  const selectCls = "rounded-lg border border-ink-600 bg-ink-900 px-2 py-1.5 text-xs text-ink-100";

  const exportCsv = () => {
    const blob = new Blob([projectToCsv(rows)], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = "se7enx-knx-group-addresses.csv"; a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <Card>
      <CardHeader title={t("studio.gaTitle")} subtitle={t("studio.gaHint")} icon={<Cable className="h-4 w-4" />}
        actions={
          <div className="flex gap-1.5">
            <Button variant="outline" size="sm" onClick={exportCsv} data-testid="knx-export"><Download className="h-3.5 w-3.5" aria-hidden /> CSV</Button>
            <Button variant="outline" size="sm" onClick={() => fileRef.current?.click()} data-testid="knx-import"><Upload className="h-3.5 w-3.5" aria-hidden /> CSV</Button>
            <input ref={fileRef} type="file" accept=".csv,text/csv" className="hidden" aria-label="Import CSV"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void f.text().then((text) => setRows(projectFromCsv(text)));
                e.target.value = "";
              }} />
          </div>
        } />
      <div className="space-y-2 p-4 pt-0">
        <p className="text-xs text-ink-400">{t("studio.etsNote")}</p>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] text-start text-xs" data-testid="knx-project">
            <thead>
              <tr className="text-ink-400">
                <th className="py-1 pe-2 font-medium">{t("studio.address")}</th>
                <th className="py-1 pe-2 font-medium">{t("studio.name")}</th>
                <th className="py-1 pe-2 font-medium">DPT</th>
                <th className="py-1 pe-2 font-medium">{t("studio.roleTitle")}</th>
                <th className="py-1 pe-2 font-medium">{t("studio.device")}</th>
                <th className="py-1 font-medium"><span className="sr-only">{t("common.remove")}</span></th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id} className="border-t border-ink-700/60 align-top">
                  <td className="py-1.5 pe-2">
                    <Input value={row.address} aria-label={t("studio.address")} className="w-24 font-mono" dir="ltr"
                      invalid={Boolean(issueFor(row.id))}
                      onChange={(e) => setRows(rows.map((r) => (r.id === row.id ? { ...r, address: e.target.value } : r)))} />
                    {issueFor(row.id) ? <p className="mt-0.5 max-w-56 text-[10px] text-danger">{issueFor(row.id)}</p> : null}
                  </td>
                  <td className="py-1.5 pe-2"><Input value={row.name} aria-label={t("studio.name")} className="min-w-44" dir="auto" onChange={(e) => setRows(rows.map((r) => (r.id === row.id ? { ...r, name: e.target.value } : r)))} /></td>
                  <td className="py-1.5 pe-2">
                    <select value={row.dpt} aria-label="DPT" className={selectCls} onChange={(e) => setRows(rows.map((r) => (r.id === row.id ? { ...r, dpt: e.target.value } : r)))}>
                      {STUDIO_DPTS.map((d) => <option key={d} value={d}>{d}</option>)}
                    </select>
                  </td>
                  <td className="py-1.5 pe-2">
                    <select value={row.role} aria-label={t("studio.roleTitle")} className={selectCls} onChange={(e) => setRows(rows.map((r) => (r.id === row.id ? { ...r, role: e.target.value as GaMapping["role"] } : r)))}>
                      <option value="command">{t("studio.role.command")}</option>
                      <option value="state">{t("studio.role.state")}</option>
                      <option value="command_state">{t("studio.role.both")}</option>
                    </select>
                  </td>
                  <td className="py-1.5 pe-2">
                    <select value={row.deviceId} aria-label={t("studio.device")} className={selectCls} onChange={(e) => setRows(rows.map((r) => (r.id === row.id ? { ...r, deviceId: e.target.value } : r)))}>
                      <option value="">—</option>
                      {deviceList.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
                    </select>
                  </td>
                  <td className="py-1.5">
                    <Button variant="ghost" size="sm" onClick={() => setRows(rows.filter((r) => r.id !== row.id))} aria-label={`${t("common.remove")} ${row.address}`}>×</Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" data-testid="knx-add"
            onClick={() => setRows([...rows, { id: `ga-${Date.now()}`, address: "0/0/1", name: "", dpt: "1.001", role: "command", deviceId: deviceList[0]?.id ?? "", note: "" }])}>
            {t("studio.addRow")}
          </Button>
          {issues.length ? <Badge tone="danger">{issues.length} {t("studio.issues")}</Badge> : <Badge tone="ok">{t("studio.valid")}</Badge>}
          <span className="text-[11px] text-ink-400">{t("studio.localOnly")}</span>
        </div>
        <DptConsole rows={rows} />
        <TopologyPanel rows={rows} />
      </div>
    </Card>
  );
}

/** Area/Line topology derived from the project (main/middle groups) + device/room/automation mapping. */
function TopologyPanel({ rows }: { rows: GaMapping[] }) {
  const { t } = useT();
  const devices = useHub((s) => s.devices);
  const status = useHub((s) => s.status);
  const snapshot = useBuilding((s) => s.snapshot);
  const [automations, setAutomations] = useState<Automation[]>([]);

  useEffect(() => {
    if (status !== "ready") return;
    let live = true;
    void hubClient().automations().then((r) => { if (live) setAutomations(r.automations); }).catch(() => undefined);
    return () => { live = false; };
  }, [status]);

  const areas = new Map<string, GaMapping[]>();
  for (const row of rows) {
    const parts = row.address.split("/");
    const key = parts.length >= 2 ? `${parts[0]}/${parts[1]}` : parts[0] ?? "?";
    areas.set(key, [...(areas.get(key) ?? []), row]);
  }
  const roomOf = (deviceId: string) => {
    const d = devices[deviceId];
    const room = snapshot?.rooms.find((r) => r.id === d?.metadata.roomId);
    return room?.name ?? d?.metadata.room ?? "—";
  };
  const mappedDevices = [...new Set(rows.map((r) => r.deviceId).filter(Boolean))];
  const automationsFor = (deviceId: string) =>
    automations.filter((a) =>
      a.definition.actions.some((x) => x.deviceId === deviceId) ||
      a.definition.triggers.some((x) => x.deviceId === deviceId),
    );

  return (
    <div className="rounded-xl border border-ink-700 bg-ink-900/50 p-3" data-testid="knx-topology">
      <h3 className="text-xs font-semibold uppercase tracking-wider text-ink-200">{t("studio.topology")}</h3>
      <p className="mt-0.5 text-[11px] text-ink-400">{t("studio.topologyHint")}</p>
      <div className="mt-2 flex flex-wrap gap-1.5">
        {[...areas.entries()].map(([area, list]) => (
          <span key={area} className="rounded-lg border border-ink-600 px-2 py-1 font-mono text-[11px] text-ink-100" dir="ltr">
            {area}{/* */} · {list.length}
          </span>
        ))}
        {areas.size === 0 ? <span className="text-xs text-ink-400">—</span> : null}
      </div>
      <h4 className="mt-3 text-xs font-semibold uppercase tracking-wider text-ink-200">{t("studio.mapping")}</h4>
      {mappedDevices.length === 0 ? <p className="mt-1 text-xs text-ink-400">{t("studio.mappingEmpty")}</p> : (
        <div className="mt-1 overflow-x-auto">
          <table className="w-full min-w-[560px] text-start text-xs">
            <thead><tr className="text-ink-400"><th className="py-1 pe-2">{t("studio.device")}</th><th className="py-1 pe-2">{t("studio.room")}</th><th className="py-1 pe-2">{t("studio.address")}</th><th className="py-1">{t("studio.automationsFor")}</th></tr></thead>
            <tbody>
              {mappedDevices.map((id) => (
                <tr key={id} className="border-t border-ink-700/60 text-ink-200">
                  <td className="py-1.5 pe-2" dir="auto">{devices[id]?.name ?? id}</td>
                  <td className="py-1.5 pe-2" dir="auto">{roomOf(id)}</td>
                  <td className="py-1.5 pe-2 font-mono" dir="ltr">{rows.filter((r) => r.deviceId === id).map((r) => r.address).join(", ")}</td>
                  <td className="py-1.5" dir="auto">{automationsFor(id).map((a) => a.name).join(", ") || "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function DptConsole({ rows }: { rows: GaMapping[] }) {
  const { t } = useT();
  const [ga, setGa] = useState("0/0/1");
  const [dpt, setDpt] = useState<DptId>("1.001");
  const [value, setValue] = useState("on");
  const [dryRun, setDryRun] = useState(true);
  const [log, setLog] = useState<string[]>([]);
  const parsed = parseGroupAddress(ga);
  const known = rows.find((r) => parsed.ok && r.address === parsed.value.canonical);

  const test = (kind: "read" | "write" | "decode") => {
    if (!parsed.ok) { setLog((l) => [parsed.error.message, ...l]); return; }
    if (kind === "decode") {
      const payload = dpt === "1.001" ? (value === "on" ? 1 : 0) : percentToByte(Number(value) || 0);
      const decoded = decodeOnOff(dpt, payload);
      setLog((l) => [`${t("studio.decode")}: ${ga} DPT ${dpt} payload=${JSON.stringify(payload)} → ${decoded ?? "?"}`, ...l].slice(0, 8));
      return;
    }
    const payload = encodeOnOff(dpt, value === "on" ? "on" : "off", Number(value) || 100);
    const line = kind === "read"
      ? `GroupValueRead ${parsed.value.canonical} (${dryRun ? t("studio.dryRun") : "live"})`
      : `GroupValueWrite ${parsed.value.canonical} DPT ${dpt} payload=${JSON.stringify(payload)} (${dryRun ? t("studio.dryRun") : "live"})`;
    setLog((l) => [line, ...l].slice(0, 8));
  };

  return (
    <div className="rounded-xl border border-ink-700 bg-ink-900/50 p-3" data-testid="knx-console">
      <h3 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-ink-200"><Zap className="h-3.5 w-3.5" aria-hidden /> {t("studio.console")}</h3>
      {!DEMO && !dryRun ? <Callout tone="danger" className="mt-2">{t("studio.liveWarn")}</Callout> : null}
      <div className="mt-2 flex flex-wrap items-end gap-2">
        <div><Label htmlFor="console-ga">{t("studio.address")}</Label><Input id="console-ga" value={ga} onChange={(e) => setGa(e.target.value)} className="w-24 font-mono" dir="ltr" invalid={!parsed.ok} /></div>
        <div><Label htmlFor="console-dpt">DPT</Label>
          <select id="console-dpt" value={dpt} onChange={(e) => setDpt(e.target.value as DptId)} className="rounded-lg border border-ink-600 bg-ink-900 px-2 py-1.5 text-sm text-ink-100">
            <option value="1.001">1.001</option><option value="5.001">5.001</option>
          </select></div>
        <div><Label htmlFor="console-value">{t("studio.value")}</Label><Input id="console-value" value={value} onChange={(e) => setValue(e.target.value)} className="w-24" dir="ltr" /></div>
        <label className="flex items-center gap-1.5 text-xs text-ink-200">
          <input type="checkbox" checked={dryRun} onChange={(e) => setDryRun(e.target.checked)} /> {t("studio.dryRun")}
        </label>
        <Button variant="secondary" size="sm" onClick={() => test("read")} data-testid="knx-read">GroupValueRead</Button>
        <Button variant="secondary" size="sm" onClick={() => test("write")} disabled={!DEMO && !dryRun} data-testid="knx-write">GroupValueWrite</Button>
        <Button variant="ghost" size="sm" onClick={() => test("decode")}>{t("studio.decode")}</Button>
      </div>
      {known ? <p className="mt-1 text-[11px] text-ink-400" dir="auto">{known.name} · DPT {known.dpt}</p> : null}
      {dpt === "5.001" && Number(value) >= 0 ? <p className="mt-1 font-mono text-[11px] text-ink-400">{value}% → byte {percentToByte(Number(value) || 0)} · byte→{byteToPercent(percentToByte(Number(value) || 0))}%</p> : null}
      {log.length ? <ol className="mt-2 space-y-1 font-mono text-[11px] text-ink-300" data-testid="knx-console-log">{log.map((l, i) => <li key={i} dir="ltr">{l}</li>)}</ol> : null}
      <p className="mt-2 text-[11px] text-ink-400">{DEMO ? t("studio.consoleDemo") : t("studio.consoleReal")}</p>
    </div>
  );
}

function GroupMonitor() {
  const { t, clock } = useT();
  const [running, setRunning] = useState(false);
  const [filter, setFilter] = useState("");
  const [telegrams, setTelegrams] = useState<Telegram[]>([]);
  const rowsRef = useRef<GaMapping[]>(EXAMPLE_PROJECT);
  useEffect(() => {
    const id = setTimeout(() => { rowsRef.current = loadProject(); }, 0);
    return () => clearTimeout(id);
  }, []);

  useEffect(() => {
    if (!running || !DEMO) return;
    const timer = setInterval(() => {
      const rows = rowsRef.current.length ? rowsRef.current : EXAMPLE_PROJECT;
      const row = rows[Math.floor(Math.random() * rows.length)]!;
      const on = Math.random() > 0.5;
      setTelegrams((prev) => [{
        at: new Date().toISOString(), source: "1.1.10", destination: row.address,
        type: Math.random() > 0.3 ? "GroupValueWrite" : "GroupValueResponse",
        payload: row.dpt === "5.001" ? `[${Math.floor(Math.random() * 255)}]` : on ? "1" : "0",
        decoded: row.dpt === "5.001" ? `${Math.floor(Math.random() * 100)}%` : on ? "on" : "off",
        dpt: row.dpt,
      }, ...prev].slice(0, 40));
    }, 1400);
    return () => clearInterval(timer);
  }, [running]);

  const shown = telegrams.filter((x) => !filter || x.destination.includes(filter) || x.type.includes(filter));
  const exportLog = () => {
    const blob = new Blob([JSON.stringify(shown, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = "se7enx-knx-monitor.json"; a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <Card>
      <CardHeader title={t("studio.monitor")} subtitle={t("studio.monitorHint")} icon={<Activity className="h-4 w-4" />}
        actions={DEMO ? (
          <div className="flex gap-1.5">
            <Button variant={running ? "danger" : "primary"} size="sm" onClick={() => setRunning(!running)} data-testid="monitor-toggle">{running ? t("studio.stop") : t("studio.startSim")}</Button>
            <Button variant="outline" size="sm" onClick={exportLog}><Download className="h-3.5 w-3.5" aria-hidden /> JSON</Button>
          </div>
        ) : null} />
      <div className="p-4 pt-0">
        {!DEMO ? <Callout tone="warn">{t("studio.monitorReal")}</Callout> : <Callout tone="sim">{t("studio.monitorDemo")}</Callout>}
        <div className="mt-3 flex gap-2">
          <Input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder={t("studio.filter")} aria-label={t("studio.filter")} className="max-w-xs" dir="ltr" />
        </div>
        <div className="mt-2 overflow-x-auto">
          <table className="w-full min-w-[680px] text-start font-mono text-[11px]" data-testid="knx-monitor">
            <thead><tr className="text-ink-400"><th className="py-1 pe-2">{t("studio.time")}</th><th className="py-1 pe-2">{t("studio.source")}</th><th className="py-1 pe-2">{t("studio.address")}</th><th className="py-1 pe-2">{t("studio.type")}</th><th className="py-1 pe-2">{t("studio.payload")}</th><th className="py-1 pe-2">{t("studio.decoded")}</th><th className="py-1">DPT</th></tr></thead>
            <tbody>
              {shown.map((x, i) => (
                <tr key={i} className="border-t border-ink-700/60 text-ink-200">
                  <td className="py-1 pe-2">{clock(new Date(x.at).getTime())}</td><td className="py-1 pe-2" dir="ltr">{x.source}</td>
                  <td className="py-1 pe-2" dir="ltr">{x.destination}</td><td className="py-1 pe-2">{x.type}</td>
                  <td className="py-1 pe-2" dir="ltr">{x.payload}</td><td className="py-1 pe-2">{x.decoded}</td><td className="py-1">{x.dpt}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {shown.length === 0 ? <p className="py-3 text-xs text-ink-400">{t("studio.noTelegrams")}</p> : null}
        </div>
      </div>
    </Card>
  );
}

function ZigbeeWorkspace() {
  const { t } = useT();
  const rooms = useBuilding((s) => s.snapshot?.rooms ?? []);
  const [seconds, setSeconds] = useState<number | null>(null);
  const [found, setFound] = useState(false);
  const [room, setRoom] = useState("");
  const [registered, setRegistered] = useState(false);

  useEffect(() => {
    if (seconds === null) return;
    const timer = setTimeout(() => {
      if (seconds <= 1) setSeconds(null);
      else {
        if (seconds === 116) setFound(true);
        setSeconds(seconds - 1);
      }
    }, 1000);
    return () => clearTimeout(timer);
  }, [seconds]);

  if (!DEMO) {
    return (
      <Card>
        <CardHeader title={t("studio.zigbee")} subtitle={t("studio.zigbeeReal")} icon={<Radio className="h-4 w-4" />} />
        <div className="space-y-2 p-4 pt-0 text-sm text-ink-200">
          <p>{t("studio.zigbeeRealBody")}</p>
          <Badge tone="neutral">Zigbee2MQTT · MQTT · Home Assistant</Badge>
        </div>
      </Card>
    );
  }
  return (
    <Card data-testid="zigbee-demo">
      <CardHeader title={t("studio.zigbee")} subtitle={t("studio.zigbeeDemo")} icon={<Radio className="h-4 w-4" />} />
      <div className="space-y-3 p-4 pt-0 text-sm text-ink-200">
        <Callout tone="sim">{t("studio.zigbeeSimNote")}</Callout>
        <ul className="grid gap-2 sm:grid-cols-3">
          <li className="rounded-xl border border-ink-700 p-3"><p className="text-[11px] uppercase tracking-wider text-ink-400">{t("studio.coordinator")}</p><p className="mt-1 font-semibold text-ink-50">Simulated USB coordinator</p><Badge tone="ok" dot>healthy (simulated)</Badge></li>
          <li className="rounded-xl border border-ink-700 p-3"><p className="text-[11px] uppercase tracking-wider text-ink-400">{t("studio.network")}</p><p className="mt-1 font-mono text-xs">PAN 0x1A2B · ch 15 (simulated)</p></li>
          <li className="rounded-xl border border-ink-700 p-3"><p className="text-[11px] uppercase tracking-wider text-ink-400">{t("studio.pairing")}</p>
            {seconds !== null ? <p className="mt-1 font-mono text-lg" data-testid="zigbee-countdown">{seconds}s</p> : <p className="mt-1 text-ink-400">{t("studio.closed")}</p>}</li>
        </ul>
        {seconds === null && !found ? (
          <Button variant="primary" size="sm" onClick={() => { setSeconds(120); setFound(false); setRegistered(false); }} data-testid="zigbee-open">
            <ScanSearch className="h-4 w-4" aria-hidden /> {t("studio.openPairing")}
          </Button>
        ) : null}
        {found && !registered ? (
          <div className="rounded-xl border border-sim/40 bg-sim/[0.06] p-3" data-testid="zigbee-found">
            <p className="font-semibold text-ink-50">{t("studio.zigbeeFound")}</p>
            <p className="mt-1 text-xs text-ink-300">{t("studio.zigbeeFoundBody")}</p>
            <div className="mt-2 flex flex-wrap items-end gap-2">
              <div>
                <Label htmlFor="zigbee-room">{t("studio.room")}</Label>
                <select id="zigbee-room" value={room} onChange={(e) => setRoom(e.target.value)} className="rounded-lg border border-ink-600 bg-ink-900 px-2 py-1.5 text-sm text-ink-100">
                  <option value="">—</option>
                  {rooms.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
                </select>
              </div>
              <Button variant="primary" size="sm" onClick={() => { setRegistered(true); setSeconds(null); }} data-testid="zigbee-register">{t("studio.registerSim")}</Button>
            </div>
          </div>
        ) : null}
        {registered ? <Callout tone="ok">{t("studio.zigbeeRegistered")}</Callout> : null}
        <p className="text-[11px] text-ink-400">{t("studio.zigbeeSafety")}</p>
      </div>
    </Card>
  );
}

function MatterWorkspace() {
  const { t } = useT();
  const [code, setCode] = useState("");
  const [step, setStep] = useState(0);
  const [error, setError] = useState<string | null>(null);

  if (!DEMO) {
    return (
      <Card>
        <CardHeader title={t("studio.matter")} subtitle={t("studio.matterReal")} icon={<FlaskConical className="h-4 w-4" />} />
        <div className="space-y-2 p-4 pt-0 text-sm text-ink-200">
          <p>{t("studio.matterRealBody")}</p>
          <Badge tone="warn">{t("studio.notImplemented")}</Badge>
        </div>
      </Card>
    );
  }
  const valid = /^\d{11}$/.test(code.replace(/[\s-]/g, "")) || /^MT:[A-Z0-9.-]+$/.test(code.trim());
  const commission = () => {
    if (!valid) { setError(t("studio.matterBadCode")); return; }
    setError(null);
    setStep(1);
    setTimeout(() => setStep(2), 700);
    setTimeout(() => setStep(3), 1500);
    setTimeout(() => setStep(4), 2300);
  };
  return (
    <Card data-testid="matter-demo">
      <CardHeader title={t("studio.matter")} subtitle={t("studio.matterDemo")} icon={<FlaskConical className="h-4 w-4" />} />
      <div className="space-y-3 p-4 pt-0 text-sm text-ink-200">
        <Callout tone="sim">{t("studio.matterSimNote")}</Callout>
        <div>
          <Label htmlFor="matter-code">{t("studio.setupCode")}</Label>
          <Input id="matter-code" value={code} onChange={(e) => setCode(e.target.value)} placeholder="1234-567-8901" dir="ltr" className="max-w-xs font-mono" data-testid="matter-code" />
        </div>
        {error ? <Callout tone="danger" role="alert">{error}</Callout> : null}
        <Button variant="primary" size="sm" onClick={commission} disabled={step > 0 && step < 4} data-testid="matter-commission">{t("studio.commission")}</Button>
        {step > 0 ? (
          <ol className="space-y-1 text-xs" data-testid="matter-steps">
            {[t("studio.matterStep1"), t("studio.matterStep2"), t("studio.matterStep3"), t("studio.matterStep4")].map((label, i) => (
              <li key={label} className={cn("rounded-lg border px-3 py-1.5", step > i ? "border-ok/40 text-ok" : "border-ink-700 text-ink-400")}>{step > i ? "✓" : "…"} {label}</li>
            ))}
          </ol>
        ) : null}
        {step >= 4 ? <Callout tone="ok">{t("studio.matterDone")}</Callout> : null}
        <p className="text-[11px] text-ink-400">{t("studio.matterSafety")}</p>
      </div>
    </Card>
  );
}

function CompatibilityCatalogue() {
  const { t } = useT();
  return (
    <Card>
      <CardHeader title={t("studio.compatibility")} subtitle={t("studio.compatibilityHint")} icon={<ScanSearch className="h-4 w-4" />} />
      <div className="overflow-x-auto p-4 pt-0">
        <table className="w-full min-w-[680px] text-start text-xs" data-testid="compatibility-table">
          <thead><tr className="text-ink-400"><th className="py-1 pe-2">{t("studio.protocol")}</th><th className="py-1 pe-2">{t("studio.device")}</th><th className="py-1 pe-2">{t("studio.capabilities")}</th><th className="py-1 pe-2">{t("studio.status")}</th><th className="py-1">{t("studio.note")}</th></tr></thead>
          <tbody>
            {COMPATIBILITY.map((c) => (
              <tr key={`${c.protocol}-${c.device}`} className="border-t border-ink-700/60 align-top text-ink-200">
                <td className="py-2 pe-2 font-semibold text-ink-50">{c.protocol}</td>
                <td className="py-2 pe-2" dir="auto">{c.device}</td>
                <td className="py-2 pe-2" dir="auto">{c.capabilities}</td>
                <td className="py-2 pe-2"><Badge tone={c.status === "simulated" ? "sim" : c.status === "planned" ? "warn" : "neutral"}>{c.status}</Badge></td>
                <td className="py-2" dir="auto">{c.note}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}
